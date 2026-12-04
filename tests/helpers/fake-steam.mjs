/** A Steam network for tests of desktop/steam.cjs: machines with Steam IDs share lobbies (type, owner,
 * members, data, joinability) and exchange peer-to-peer packets. A machine's first packet from a peer
 * raises P2PSessionRequest there; callbacks fire synchronously, as steamworks.js delivers them. */
export const STEAM_CALLBACK = {LobbyChatUpdate: 5, P2PSessionRequest: 6, P2PSessionConnectFail: 7, GameLobbyJoinRequested: 8};

export function steamNetwork() {
 const machines = new Map(), lobbies = new Map();
 let nextLobby = 109775241000000000n;
 function view(lobby, viewer) {
  return {
   id: lobby.id,
   async join() {return view(lobby, viewer);},
   leave() {
    lobby.members.delete(viewer);
    for(const member of lobby.members) machines.get(member)?.fire(STEAM_CALLBACK.LobbyChatUpdate, {lobby: lobby.id, user_changed: viewer, making_change: viewer, member_state_change: 1});
   },
   openInviteDialog() {lobby.invitesOpened++;},
   getMemberCount: () => BigInt(lobby.members.size),
   getMemberLimit: () => BigInt(lobby.max),
   getMembers: () => [...lobby.members].map(steamId64 => ({steamId64, steamId32: '', accountId: 0})),
   getOwner: () => ({steamId64: lobby.owner, steamId32: '', accountId: 0}),
   setJoinable(joinable) {lobby.joinable = joinable; return true;},
   getData: key => lobby.data[key] ?? null,
   setData(key, value) {lobby.data[key] = value; return true;},
   deleteData(key) {delete lobby.data[key]; return true;},
   getFullData: () => ({...lobby.data}),
   mergeFullData(data) {Object.assign(lobby.data, data); return true;},
  };
 }
 function machine(steamId, name) {
  const handlers = new Map(), inbox = [], accepted = new Set(), requested = new Set(), presence = {};
  const api = {
   localplayer: {getSteamId: () => ({steamId64: steamId, steamId32: '', accountId: 0}), getName: () => name,
    setRichPresence(key, value) {if(value === undefined || value === null) delete presence[key]; else presence[key] = value;}},
   matchmaking: {
    async createLobby(type, max) {
     const lobby = {id: nextLobby++, type, max, owner: steamId, members: new Set([steamId]), data: {}, joinable: true, invitesOpened: 0};
     lobbies.set(lobby.id, lobby);
     return view(lobby, steamId);
    },
    async joinLobby(id) {
     const lobby = lobbies.get(BigInt(id));
     if(!lobby || !lobby.joinable) throw new Error('lobbyUnavailable');
     lobby.members.add(steamId);
     return view(lobby, steamId);
    },
    async getLobbies() {return [...lobbies.values()].filter(lobby => lobby.type === 2 && lobby.joinable && lobby.members.size).map(lobby => view(lobby, steamId));},
   },
   networking: {
    sendP2PPacket(to, sendType, data) {const target = machines.get(BigInt(to)); if(!target) return false; target.deliver(steamId, Buffer.from(data)); return true;},
    isP2PPacketAvailable: () => inbox.length ? inbox[0].size : 0,
    readP2PPacket: () => inbox.shift(),
    acceptP2PSession(remote) {accepted.add(BigInt(remote));},
   },
   callback: {register(id, handler) {handlers.set(id, handler); return {disconnect() {handlers.delete(id);}};}},
  };
  const entry = {
   steamId, api, presence, accepted,
   deliver(from, data) {
    if(!accepted.has(from) && !requested.has(from)) {requested.add(from); entry.fire(STEAM_CALLBACK.P2PSessionRequest, {remote: from});}
    inbox.push({data, size: data.length, steamId: {steamId64: from, steamId32: '', accountId: 0}});
   },
   fire(id, value) {handlers.get(id)?.(value);},
   /** The steamworks.js module as the Windows client loads it. */
   module: {init: () => api, SteamCallback: STEAM_CALLBACK, electronEnableSteamOverlay() {entry.overlay = true;}},
  };
  machines.set(steamId, entry);
  return entry;
 }
 return {machine, lobbies};
}
