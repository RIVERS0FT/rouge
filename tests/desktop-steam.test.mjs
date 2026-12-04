import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {steamNetwork, STEAM_CALLBACK} from './helpers/fake-steam.mjs';
import {MAP_ID, LAN_RULES_ID} from '../src/game/content.ts';

const require = createRequire(import.meta.url);
const {createSteamRooms} = require('../desktop/steam.cjs');
const setup = {name: 'Host', leader: 'warden', loadout: ['infantry']};
const headers = {'X-Rouge-Map': MAP_ID, 'X-Rouge-Rules': LAN_RULES_ID, 'Content-Type': 'application/json'};
const loadServer = () => import('../server/lan.ts');
/** The game's request to its own origin, as main.cjs hands it over. */
const call = (rooms, path, init = {}) => rooms.handle(new Request(`https://rouge.invalid${path}`, {...init, headers: {...headers, ...init.headers}}));
async function next(response, match) {
 const reader = response.body.getReader(), decoder = new TextDecoder();
 let buffer = '';
 return {
  reader,
  async read(predicate = match) {
   for(;;) {
    let end;
    while((end = buffer.indexOf('\n\n')) >= 0) {
     const chunk = buffer.slice(0, end); buffer = buffer.slice(end + 2);
     const line = chunk.split('\n').find(l => l.startsWith('data: '));
     if(line) {const event = JSON.parse(line.slice(6)); if(predicate(event)) return event;}
    }
    const {done, value} = await reader.read();
    if(done) throw new Error('stream ended');
    buffer += decoder.decode(value, {stream: true});
   }
  },
 };
}
async function until(check, ms = 6000) {
 for(const end = Date.now() + ms; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) if(check()) return;
 assert.fail('timed out');
}

test('a Steam host opens a public lobby; another client lists it, joins and follows the match over P2P', async () => {
 const network = steamNetwork(), hostMachine = network.machine(1001n, 'Host'), guestMachine = network.machine(1002n, 'Guest');
 const host = createSteamRooms({steamworks: hostMachine.module, appId: 480, loadServer});
 const guest = createSteamRooms({steamworks: guestMachine.module, appId: 480, loadServer});
 const streams = [];
 try {
  assert.deepEqual(await (await call(host, '/api/health')).json(), {ok: true, steam: true});
  const created = await call(host, '/api/rooms', {method: 'POST', body: JSON.stringify({setup: {...setup, flag: {type: 'preset', id: 'fr'}}, aiCount: 2})});
  assert.equal(created.status, 201);
  const ticket = await created.json(), [lobby] = network.lobbies.values();
  assert.equal(lobby.type, 2);
  assert.deepEqual({code: lobby.data.code, rouge: lobby.data.rouge, host: lobby.data.host, ai: lobby.data.ai}, {code: ticket.code, rouge: `${MAP_ID}|${LAN_RULES_ID}`, host: 'Host', ai: '2'});
  assert.equal(lobby.invitesOpened, 1);
  assert.equal(hostMachine.presence.connect, `+connect_lobby ${lobby.id}`);
  // The host's own game follows its room on the local server.
  const hostEvents = await next(await call(host, `/api/rooms/${ticket.code}/events`, {headers: {Authorization: `Bearer ${ticket.token}`}}));
  streams.push(hostEvents.reader);
  await hostEvents.read(event => event.type === 'room' && event.room.onlineHumans === 1);
  // Join game elsewhere lists compatible lobbies only.
  assert.deepEqual((await (await call(guest, '/api/rooms', {headers: {'X-Rouge-Rules': 'older-rules'}})).json()).rooms, []);
  const {rooms} = await (await call(guest, '/api/rooms')).json();
  assert.deepEqual(rooms, [{code: ticket.code, host: 'Host', leader: 'warden', flag: {type: 'preset', id: 'fr'}, humans: 1, online: 1, aiCount: 2, capacity: 0}]);
  // Joining enters the lobby and reaches the host's server through Steam.
  const joined = await call(guest, `/api/rooms/${ticket.code}/join`, {method: 'POST', body: JSON.stringify({setup: {...setup, name: 'Guest'}})});
  assert.equal(joined.status, 201);
  const guestTicket = await joined.json();
  assert.equal(guestTicket.actor, 1);
  assert.ok(lobby.members.has(1002n));
  assert.ok(hostMachine.accepted.has(1002n), 'the host accepts the session of its lobby member');
  const guestEvents = await next(await call(guest, `/api/rooms/${ticket.code}/events`, {headers: {Authorization: `Bearer ${guestTicket.token}`}}));
  streams.push(guestEvents.reader);
  const room = await guestEvents.read(event => event.type === 'room' && event.room.onlineHumans === 2);
  assert.deepEqual(room.room.seats.map(seat => seat.name), ['Host', 'Guest']);
  // The listing follows the room: seats, then the start that closes it.
  await until(() => lobby.data.humans === '2' && Number(lobby.data.capacity) > 0);
  assert.equal((await call(host, `/api/rooms/${ticket.code}/start`, {method: 'POST', headers: {Authorization: `Bearer ${ticket.token}`}, body: '{}'})).status, 200);
  const frame = await guestEvents.read(event => event.type === 'state');
  assert.equal(frame.state.players.length, 4);
  const command = await call(guest, `/api/rooms/${ticket.code}/command`, {method: 'POST', headers: {Authorization: `Bearer ${guestTicket.token}`},
   body: JSON.stringify({command: {type: 'upgrade', kind: 'infantry', stat: 'attack'}})});
  assert.deepEqual(await command.json(), {ok: true});
  await until(() => lobby.data.started === '1' && !lobby.joinable);
  assert.deepEqual((await (await call(guest, '/api/rooms')).json()).rooms, []);
  // Leaving leaves the Steam lobby; the host stops serving that member.
  assert.equal((await call(guest, '/api/steam/leave', {method: 'POST'})).status, 204);
  assert.equal(lobby.members.has(1002n), false);
  assert.equal((await call(guest, `/api/rooms/${ticket.code}/info`, {headers: {Authorization: `Bearer ${guestTicket.token}`}})).status, 404);
 } finally {
  for(const reader of streams) await reader.cancel().catch(() => {});
  await host.close(); await guest.close();
 }
});

test('an accepted invitation, in game or at launch, joins the lobby and names the room; without Steam rooms are offline', async () => {
 const network = steamNetwork(), hostMachine = network.machine(2001n, 'Host'), friendMachine = network.machine(2002n, 'Friend'), lateMachine = network.machine(2003n, 'Late');
 const host = createSteamRooms({steamworks: hostMachine.module, appId: 480, loadServer});
 const friend = createSteamRooms({steamworks: friendMachine.module, appId: 480, loadServer});
 let late, streams = [];
 try {
  const ticket = await (await call(host, '/api/rooms', {method: 'POST', body: JSON.stringify({setup, aiCount: 1})})).json();
  const [lobby] = network.lobbies.values();
  // A friends-only lobby never reaches the public list; the invitation still brings it.
  lobby.type = 1;
  assert.equal((await call(friend, '/api/health')).status, 200);
  const events = await next(await call(friend, '/api/steam/events'));
  streams.push(events.reader);
  friendMachine.fire(STEAM_CALLBACK.GameLobbyJoinRequested, {lobby_steam_id: lobby.id, friend_steam_id: 2001n});
  assert.deepEqual(await events.read(event => event.type === 'join'), {type: 'join', code: ticket.code});
  assert.ok(lobby.members.has(2002n));
  assert.deepEqual((await (await call(friend, '/api/rooms')).json()).rooms.map(room => room.code), [ticket.code]);
  const joined = await call(friend, `/api/rooms/${ticket.code}/join`, {method: 'POST', body: JSON.stringify({setup: {...setup, name: 'Friend'}})});
  assert.equal(joined.status, 201);
  // Steam starts a closed game with +connect_lobby; the room is named once the game listens.
  late = createSteamRooms({steamworks: lateMachine.module, appId: 480, loadServer, argv: ['rouge.exe', '+connect_lobby', String(lobby.id)]});
  assert.equal((await call(late, '/api/health')).status, 200);
  const lateEvents = await next(await call(late, '/api/steam/events'));
  streams.push(lateEvents.reader);
  assert.deepEqual(await lateEvents.read(event => event.type === 'join'), {type: 'join', code: ticket.code});
  // Without Steam the client is offline for rooms, and nothing is created.
  const offline = createSteamRooms({steamworks: {init() {throw new Error('Steam is not running');}}, appId: 480, loadServer});
  assert.equal((await call(offline, '/api/health')).status, 404);
  assert.equal((await call(offline, '/api/rooms', {method: 'POST', body: JSON.stringify({setup})})).status, 404);
  assert.equal((await call(createSteamRooms({steamworks: null, appId: 480, loadServer}), '/api/rooms')).status, 404);
  await offline.close();
 } finally {
  for(const reader of streams) await reader.cancel().catch(() => {});
  await host.close(); await friend.close(); await late?.close();
 }
});

test('a Steam guest the host removes is told over P2P and cannot rejoin; others still can', async () => {
 const network = steamNetwork(), hostMachine = network.machine(3001n, 'Host'), guestMachine = network.machine(3002n, 'Guest'), otherMachine = network.machine(3003n, 'Other');
 const host = createSteamRooms({steamworks: hostMachine.module, appId: 480, loadServer});
 const guest = createSteamRooms({steamworks: guestMachine.module, appId: 480, loadServer});
 const other = createSteamRooms({steamworks: otherMachine.module, appId: 480, loadServer});
 const streams = [];
 try {
  const ticket = await (await call(host, '/api/rooms', {method: 'POST', body: JSON.stringify({setup, aiCount: 1})})).json();
  await call(guest, '/api/rooms');
  const seat = await (await call(guest, `/api/rooms/${ticket.code}/join`, {method: 'POST', body: JSON.stringify({setup: {...setup, name: 'Guest'}})})).json();
  const events = await next(await call(guest, `/api/rooms/${ticket.code}/events`, {headers: {Authorization: `Bearer ${seat.token}`}}));
  streams.push(events.reader);
  assert.deepEqual(await events.read(event => event.type === 'seat'), {type: 'seat', actor: 1});
  // The host's own game removes the guest through its local room server.
  const removed = await call(host, `/api/rooms/${ticket.code}/kick`, {method: 'POST', headers: {Authorization: `Bearer ${ticket.token}`}, body: JSON.stringify({seat: 1})});
  assert.equal(removed.status, 200);
  assert.deepEqual(await events.read(event => event.type === 'kicked'), {type: 'kicked'});
  // The room knows the guest by Steam ID (set by the host, not the guest), so a new join is refused.
  await call(guest, '/api/rooms');
  const again = await call(guest, `/api/rooms/${ticket.code}/join`, {method: 'POST', headers: {'X-Rouge-Peer': '3999'}, body: JSON.stringify({setup: {...setup, name: 'Guest again'}})});
  assert.deepEqual({status: again.status, body: await again.json()}, {status: 403, body: {error: 'kicked'}});
  await call(other, '/api/rooms');
  assert.equal((await call(other, `/api/rooms/${ticket.code}/join`, {method: 'POST', body: JSON.stringify({setup: {...setup, name: 'Other'}})})).status, 201);
 } finally {
  for(const reader of streams) await reader.cancel().catch(() => {});
  await host.close(); await guest.close(); await other.close();
 }
});
