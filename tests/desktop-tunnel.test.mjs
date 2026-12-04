import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {connectTicket} from './helpers/lan-streams.mjs';
import {createLanServer} from '../server/lan.ts';
import {MAP_ID, LAN_RULES_ID} from '../src/game/content.ts';

const require = createRequire(import.meta.url);
const {createTunnelHost, createTunnelClient, CHUNK} = require('../desktop/tunnel.cjs');
const setup = {name: 'Host', leader: 'warden', loadout: ['infantry']};
const headers = {'X-Rouge-Map': MAP_ID, 'X-Rouge-Rules': LAN_RULES_ID, 'Content-Type': 'application/json'};

/** A host and a guest main process joined by an in-memory channel; sent packets arrive in order. */
function link(base) {
 const sent = {toGuest: 0, toHost: 0, largest: 0};
 const host = createTunnelHost({
  send: (peer, buffer) => {assert.equal(peer, 'guest'); sent.toGuest++; sent.largest = Math.max(sent.largest, buffer.length); setImmediate(() => guest.receive('host', Buffer.from(buffer))); return true;},
  fetchLocal: (path, init) => fetch(base + path, init),
  allowed: peer => peer === 'guest',
 });
 const guest = createTunnelClient({send: (peer, buffer) => {assert.equal(peer, 'host'); sent.toHost++; setImmediate(() => host.receive('guest', Buffer.from(buffer))); return true;}});
 return {host, guest, sent};
}
async function nextEvent(reader, state, match) {
 const decoder = new TextDecoder();
 for(;;) {
  let end;
  while((end = state.buffer.indexOf('\n\n')) >= 0) {
   const chunk = state.buffer.slice(0, end); state.buffer = state.buffer.slice(end + 2);
   const line = chunk.split('\n').find(l => l.startsWith('data: '));
   if(line) {const event = JSON.parse(line.slice(6)); if(match(event)) return event;}
  }
  const {done, value} = await reader.read();
  if(done) throw new Error('stream ended');
  state.buffer += decoder.decode(value, {stream: true});
 }
}

test('a guest joins, follows and commands a room through the tunnel; snapshots arrive whole', async () => {
 const lan = createLanServer();
 await new Promise(resolve => lan.server.listen(0, '127.0.0.1', resolve));
 const base = `http://127.0.0.1:${lan.server.address().port}`;
 const {host, guest, sent} = link(base);
 const streams = [];
 try {
  const owner = await (await fetch(base + '/api/rooms', {method: 'POST', headers, body: JSON.stringify({setup, aiCount: 2})})).json();
  streams.push(await connectTicket(base + '/api', owner));
  // Joining and following the room only ever go through the tunnel.
  const joined = await guest.request('host', `/api/rooms/${owner.code}/join`, {method: 'POST', headers, body: JSON.stringify({setup: {...setup, name: 'Guest'}})});
  assert.equal(joined.status, 201);
  const ticket = await joined.json();
  assert.equal(ticket.actor, 1);
  const events = await guest.request('host', `/api/rooms/${owner.code}/events`, {headers: {...headers, Authorization: `Bearer ${ticket.token}`}});
  assert.equal(events.status, 200);
  assert.match(events.headers.get('content-type'), /event-stream/);
  const reader = events.body.getReader(), state = {buffer: ''};
  const room = await nextEvent(reader, state, event => event.type === 'room' && event.room.onlineHumans === 2);
  assert.deepEqual(room.room.seats.map(seat => seat.name), ['Host', 'Guest']);
  // The full first snapshot is larger than one packet and is reassembled intact.
  assert.equal((await fetch(`${base}/api/rooms/${owner.code}/start`, {method: 'POST', headers: {...headers, Authorization: `Bearer ${owner.token}`}, body: '{}'})).status, 200);
  const before = sent.toGuest, frame = await nextEvent(reader, state, event => event.type === 'state');
  assert.equal(frame.state.players.length, 4);
  assert.ok(JSON.stringify(frame).length > 200000 && sent.toGuest - before > 3, 'the snapshot spans many packets');
  assert.ok(sent.largest <= CHUNK + 5, `largest packet ${sent.largest}`);
  const command = await guest.request('host', `/api/rooms/${owner.code}/command`, {method: 'POST', headers: {...headers, Authorization: `Bearer ${ticket.token}`},
   body: JSON.stringify({command: {type: 'upgrade', kind: 'infantry', stat: 'attack'}})});
  assert.deepEqual(await command.json(), {ok: true});
  // Closing the stream on the guest closes it on the host, so the seat shows offline.
  assert.equal(host.open, 1);
  await reader.cancel();
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(host.open, 0);
  assert.equal(lan.rooms.get(owner.code).streams.has(1), false);
 } finally {
  for(const stream of streams) stream.abort();
  await lan.close();
 }
});

test('a body piece larger than one packet is split and reassembled in order', async () => {
 const piece = Buffer.alloc(CHUNK * 2 + 1234), sizes = [];
 for(let i = 0; i < piece.length; i++) piece[i] = i % 251;
 const host = createTunnelHost({send: (peer, buffer) => {sizes.push(buffer.length); setImmediate(() => guest.receive('host', Buffer.from(buffer))); return true;},
  fetchLocal: () => new Response(new ReadableStream({start(controller) {controller.enqueue(new Uint8Array(piece)); controller.close();}}), {headers: {'content-type': 'application/octet-stream'}})});
 const guest = createTunnelClient({send: (peer, buffer) => {setImmediate(() => host.receive('guest', Buffer.from(buffer))); return true;}});
 const response = await guest.request('host', '/api/health');
 assert.deepEqual(Buffer.from(await response.arrayBuffer()), piece);
 assert.ok(sizes.filter(size => size > 1000).length >= 3 && Math.max(...sizes) <= CHUNK + 5, sizes.join(','));
});

test('guests cannot create rooms or reach anything but rooms; a lost host fails open requests', async () => {
 const lan = createLanServer();
 await new Promise(resolve => lan.server.listen(0, '127.0.0.1', resolve));
 const base = `http://127.0.0.1:${lan.server.address().port}`;
 const {guest} = link(base);
 try {
  for(const [path, method] of [['/api/rooms', 'POST'], ['/api/rooms', 'GET'], ['/index.html', 'GET'], ['/api/rooms/ABCDEF/join', 'DELETE']]) {
   const response = await guest.request('host', path, {method, headers, body: method === 'POST' ? '{}' : undefined});
   assert.equal(response.status, 403, `${method} ${path}`);
  }
  assert.equal(lan.rooms.size, 0);
  const health = await guest.request('host', '/api/health');
  assert.equal((await health.json()).map, MAP_ID);
  // Nothing answers: the request fails as soon as the connection is dropped.
  const silent = createTunnelClient({send: () => true});
  const waiting = silent.request('host', '/api/health');
  silent.drop('host');
  await assert.rejects(waiting, /connectionLost/);
  const unsent = createTunnelClient({send: () => false});
  await assert.rejects(unsent.request('host', '/api/health'), /sendFailed/);
  // A peer outside the host's lobby is refused before anything is fetched.
  let fetched = 0;
  const closed = createTunnelHost({send: (peer, buffer) => {setImmediate(() => client.receive('host', Buffer.from(buffer))); return true;}, fetchLocal: () => {fetched++; return fetch(base + '/api/health');}, allowed: () => false});
  const client = createTunnelClient({send: (peer, buffer) => {setImmediate(() => closed.receive('stranger', Buffer.from(buffer))); return true;}});
  await assert.rejects(client.request('host', '/api/health'), /notMember/);
  assert.equal(fetched, 0);
 } finally {
  await lan.close();
 }
});
