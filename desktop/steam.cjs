'use strict';
/** Steam rooms for the Windows client. The game's /api requests reach this main process through
 * its private origin (main.cjs), so the game itself talks to rooms exactly as it does on a LAN:
 *  - Hosting: the LAN room server runs here on the loopback interface. Creating a room also opens a
 *    public Steam lobby that carries the room code, and the Steam invite window.
 *  - Joining: Join game lists the compatible public lobbies (plus any lobby an invitation brought
 *    us into). Requests for that room travel to the lobby owner over Steam peer-to-peer packets
 *    (tunnel.cjs) and reach the owner's room server; only lobby members are answered.
 *  - Invitations: accepting one in Steam joins the lobby and tells the game which room to open.
 * Without Steam (not installed, not running or not signed in) health and rooms answer 404, so the
 * game shows its offline notices; solo play never needs Steam. */
const {createTunnelHost, createTunnelClient} = require('./tunnel.cjs');

const LOBBY_PUBLIC = 2, SEND_RELIABLE = 2;
// steamworks.js callback ids (SteamCallback), used when the binding does not export the enum.
const CALLBACK = {LobbyChatUpdate: 5, P2PSessionRequest: 6, P2PSessionConnectFail: 7, GameLobbyJoinRequested: 8};
const LEFT = new Set([1, 2, 3, 4]); // a member left, disconnected, was kicked or banned
const ROOM_PATH = /^\/api\/rooms\/([A-F0-9]{6})\/(join|events|start|command|info|config|appearance|kick)$/;
const PRESET_FLAG = /^[a-z]{2,12}$/;
const POLL_MS = 10, SYNC_MS = 3000, RETRY_MS = 5000, MEMBER_WAIT_MS = 5000;
// An unstarted room whose host has been away this long is closed in Steam (it stays on the server).
const HOST_AWAY_MS = 60000;
const MAX_MEMBERS = 250;

const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
const id64 = player => String(player?.steamId64 ?? '');

/** steamworks: the steamworks.js module, or null when it is not packaged. loadServer: resolves the
 * bundled room server module (createLanServer). argv: the process arguments, for +connect_lobby. */
function createSteamRooms({steamworks, appId, loadServer, argv = [], now = Date.now, log = () => {}}) {
 let client = null, retryAt = 0, lan = null, base = '', starting = null;
 const timers = [], hosted = new Map(), joined = new Map(), listed = new Map(), invites = [], listeners = new Set();
 const callbackId = name => steamworks?.SteamCallback?.[name] ?? CALLBACK[name];

 function steam() {
  if(client || !steamworks || now() < retryAt) return client;
  try {client = steamworks.init(appId); begin();}
  catch(error) {client = null; retryAt = now() + RETRY_MS; log(`Steam unavailable: ${error instanceof Error ? error.message : error}`);}
  return client;
 }
 const send = (peer, buffer) => {try {return Boolean(client?.networking.sendP2PPacket(BigInt(peer), SEND_RELIABLE, buffer));} catch {return false;}};
 const fetchLocal = async (path, init) => {await server(); return fetch(base + path, init);};
 /** Whether a peer is in one of the lobbies this machine hosts. */
 const member = peer => [...hosted.values()].some(room => room.lobby.getMembers().some(player => id64(player) === peer));
 const hostOf = peer => [...joined.values()].some(room => room.host === peer);
 const tunnelHost = createTunnelHost({send, fetchLocal, allowed: member});
 const tunnelClient = createTunnelClient({send});

 function begin() {
  const register = (name, handler) => {try {client.callback.register(callbackId(name), handler);} catch(error) {log(`Steam callback ${name}: ${error}`);}};
  register('P2PSessionRequest', ({remote}) => void accept(String(remote)));
  register('P2PSessionConnectFail', ({remote}) => {tunnelHost.drop(String(remote)); tunnelClient.drop(String(remote));});
  register('LobbyChatUpdate', ({lobby, user_changed: user, member_state_change: change}) => {
   if(!LEFT.has(change)) return;
   const peer = String(user), lobbyId = String(lobby);
   if([...hosted.values()].some(room => String(room.lobby.id) === lobbyId)) tunnelHost.drop(peer);
   for(const room of joined.values()) if(String(room.lobby.id) === lobbyId && room.host === peer) tunnelClient.drop(peer);
  });
  register('GameLobbyJoinRequested', ({lobby_steam_id: lobby}) => void invited(lobby));
  timers.push(setInterval(pump, POLL_MS), setInterval(() => void sync(), SYNC_MS));
  // Steam starts the game with +connect_lobby <id> when an invitation is accepted while it is closed.
  const at = argv.indexOf('+connect_lobby');
  if(at >= 0 && /^\d+$/.test(argv[at + 1] ?? '')) void invited(BigInt(argv[at + 1]));
 }
 /** Accept a peer's session once it is a member of a lobby we host (the member list can lag the
  * request), or when it is the host of a room we joined. */
 async function accept(peer) {
  for(const until = now() + MEMBER_WAIT_MS; ;) {
   if(member(peer) || hostOf(peer)) {client?.networking.acceptP2PSession(BigInt(peer)); return;}
   if(now() >= until) return;
   await new Promise(resolve => setTimeout(resolve, 250));
  }
 }
 function pump() {
  try {
   for(let size; (size = client.networking.isP2PPacketAvailable()) > 0;) {
    const packet = client.networking.readP2PPacket(size), peer = id64(packet.steamId), data = Buffer.from(packet.data);
    // Requests are for the room server here; answers belong to requests we sent.
    tunnelHost.receive(peer, data); tunnelClient.receive(peer, data);
   }
  } catch(error) {log(`Steam packets: ${error}`);}
 }
 async function server() {
  if(lan) return lan;
  starting ??= (async () => {
   const {createLanServer} = await loadServer();
   const instance = createLanServer();
   await new Promise((resolve, reject) => {instance.server.once('error', reject); instance.server.listen(0, '127.0.0.1', resolve);});
   base = `http://127.0.0.1:${instance.server.address().port}`;
   lan = instance;
   return instance;
  })().catch(error => {starting = null; throw error;});
  return starting;
 }

 /** Keep each hosted lobby's listing current; close it once the room is gone or its host left. */
 async function sync() {
  for(const [code, room] of hosted) {
   let info = null;
   try {
    const response = await fetchLocal(`/api/rooms/${code}/info`, {headers: {...room.headers, authorization: `Bearer ${room.token}`}});
    if(response.status === 404) {close(code); continue;}
    if(response.ok) info = await response.json();
   } catch {continue;}
   if(!info) continue;
   const host = info.seats.find(seat => seat.id === info.host);
   if(host?.connected) room.seen = now();
   else if(!info.started && now() - room.seen > HOST_AWAY_MS) {close(code); continue;}
   try {
    room.lobby.mergeFullData({humans: String(info.seats.length), online: String(info.onlineHumans), ai: String(info.aiCount), capacity: String(info.capacity),
     started: info.started ? '1' : '0', host: host?.name ?? '', leader: host?.leader ?? ''});
    if(info.started) room.lobby.setJoinable(false);
   } catch(error) {log(`Steam lobby data: ${error}`);}
  }
 }
 function close(code) {
  const room = hosted.get(code);
  if(!room) return;
  hosted.delete(code);
  try {room.lobby.leave();} catch {/* Already gone. */}
  if(!hosted.size) try {client?.localplayer.setRichPresence('connect');} catch {/* Nothing to clear. */}
 }
 function leaveAll() {
  for(const code of [...hosted.keys()]) close(code);
  for(const [code, room] of joined) {joined.delete(code); tunnelClient.drop(room.host); try {room.lobby.leave();} catch {/* Already gone. */}}
 }

 /** An accepted invitation: join its lobby and tell the game which room to open. */
 async function invited(lobbyId) {
  try {
   const lobby = await client.matchmaking.joinLobby(BigInt(lobbyId)), code = lobby.getData('code');
   if(!/^[A-F0-9]{6}$/.test(code ?? '')) {lobby.leave(); return;}
   joined.set(code, {lobby, host: id64(lobby.getOwner())});
   const event = `data: ${JSON.stringify({type: 'join', code})}\n\n`;
   if(listeners.size) for(const controller of listeners) controller.enqueue(new TextEncoder().encode(event));
   else invites.push(event);
  } catch(error) {log(`Steam invitation: ${error}`);}
 }
 function inviteStream() {
  let own;
  const body = new ReadableStream({
   start(controller) {own = controller; listeners.add(controller); controller.enqueue(new TextEncoder().encode(': steam\n\n')); for(const event of invites.splice(0)) controller.enqueue(new TextEncoder().encode(event));},
   cancel() {listeners.delete(own);},
  });
  return new Response(body, {headers: {'content-type': 'text/event-stream', 'cache-control': 'no-cache'}});
 }

 /** A lobby's listing as Join game shows it; flags are limited to presets. */
 function summary(code, lobby) {
  let flag;
  try {const parsed = JSON.parse(lobby.getData('flag') ?? 'null'); if(parsed?.type === 'preset' && PRESET_FLAG.test(parsed.id)) flag = {type: 'preset', id: parsed.id};} catch {/* No flag. */}
  const count = key => Math.max(0, Number(lobby.getData(key)) || 0);
  return {code, host: (lobby.getData('host') ?? '').slice(0, 24), leader: lobby.getData('leader') || 'warden', ...(flag ? {flag} : {}),
   humans: count('humans') || Number(lobby.getMemberCount()), online: count('online') || Number(lobby.getMemberCount()), aiCount: count('ai'), capacity: count('capacity')};
 }
 async function list(request) {
  const key = `${request.headers.get('x-rouge-map')}|${request.headers.get('x-rouge-rules')}`;
  let lobbies = [];
  try {lobbies = await client.matchmaking.getLobbies();} catch(error) {log(`Steam lobby list: ${error}`);}
  listed.clear();
  const rooms = [], seen = new Set();
  // An invitation's lobby comes first: the public list may not reach it.
  for(const lobby of [...[...joined.values()].map(room => room.lobby), ...lobbies]) {
   const code = lobby.getData('code');
   if(seen.has(code) || hosted.has(code) || lobby.getData('rouge') !== key || lobby.getData('started') === '1' || !/^[A-F0-9]{6}$/.test(code ?? '')) continue;
   seen.add(code); listed.set(code, lobby); rooms.push(summary(code, lobby));
  }
  return json({rooms});
 }
 async function host(request) {
  await server();
  const body = await request.text(), headers = {};
  for(const name of ['content-type', 'x-rouge-map', 'x-rouge-rules']) {const value = request.headers.get(name); if(value) headers[name] = value;}
  const response = await fetch(`${base}/api/rooms`, {method: 'POST', headers, body});
  if(response.status !== 201) return new Response(response.body, {status: response.status, headers: {'content-type': 'application/json'}});
  const ticket = await response.json();
  try {
   const {setup, aiCount = 0} = JSON.parse(body), lobby = await client.matchmaking.createLobby(LOBBY_PUBLIC, MAX_MEMBERS);
   lobby.mergeFullData({rouge: `${headers['x-rouge-map']}|${headers['x-rouge-rules']}`, code: ticket.code, host: String(setup.name ?? ''), leader: String(setup.leader ?? ''),
    ...(setup.flag?.type === 'preset' ? {flag: JSON.stringify({type: 'preset', id: setup.flag.id})} : {}), humans: '1', online: '1', ai: String(aiCount), started: '0'});
   hosted.set(ticket.code, {lobby, token: ticket.token, headers, seen: now()});
   client.localplayer.setRichPresence('connect', `+connect_lobby ${lobby.id}`);
   lobby.openInviteDialog();
  } catch(error) {log(`Steam lobby: ${error}`);}
  return json(ticket, 201);
 }
 async function local(request, path) {
  const headers = {};
  for(const name of ['authorization', 'content-type', 'x-rouge-map', 'x-rouge-rules']) {const value = request.headers.get(name); if(value) headers[name] = value;}
  const response = await fetchLocal(path, {method: request.method, headers, body: request.method === 'POST' ? await request.text() : undefined, signal: request.signal});
  return new Response(response.body, {status: response.status, headers: {'content-type': response.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-cache'}});
 }

 /** The game's /api requests in the Windows client. */
 async function handle(request) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  try {
   if(path === '/api/steam/events' && method === 'GET') return inviteStream();
   if(path === '/api/steam/leave' && method === 'POST') {leaveAll(); return new Response(null, {status: 204});}
   if(path === '/api/steam/invite' && method === 'POST') {const room = [...hosted.values()].at(-1); room?.lobby.openInviteDialog(); return new Response(null, {status: room ? 204 : 404});}
   if(!steam()) return json({error: 'notFound'}, 404);
   if(path === '/api/health' && method === 'GET') return json({ok: true, steam: true});
   if(path === '/api/rooms') return method === 'GET' ? await list(request) : method === 'POST' ? await host(request) : json({error: 'methodNotAllowed'}, 405);
   const match = path.match(ROOM_PATH);
   if(!match) return json({error: 'notFound'}, 404);
   const code = match[1];
   if(lan?.rooms.has(code)) return await local(request, path);
   let room = joined.get(code);
   if(!room && match[2] === 'join' && listed.has(code)) {
    const lobby = await client.matchmaking.joinLobby(listed.get(code).id);
    room = {lobby, host: id64(lobby.getOwner())};
    joined.set(code, room);
   }
   if(!room) return json({error: 'roomMissing'}, 404);
   const body = method === 'POST' ? await request.text() : undefined;
   return await tunnelClient.request(room.host, path, {method, headers: request.headers, body});
  } catch(error) {
   log(`Steam room request ${path}: ${error instanceof Error ? error.message : error}`);
   return json({error: 'connectionLost'}, 502);
  }
 }

 return {
  handle,
  /** The Steam overlay (invitations) needs switches set before Electron is ready. */
  enableOverlay() {if(steam()) try {steamworks.electronEnableSteamOverlay();} catch(error) {log(`Steam overlay: ${error}`);}},
  get available() {return Boolean(steam());},
  async close() {
   for(const timer of timers) clearInterval(timer);
   leaveAll();
   if(lan) await lan.close();
  },
 };
}

module.exports = {createSteamRooms};
