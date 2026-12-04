'use strict';
/** Room requests over a message channel between two clients' main processes. A guest's request
 * for a room reaches the host's local room server, and the response, including the room's
 * open-ended event stream, comes back in chunks. Steam peer-to-peer packets carry the messages
 * (steam.cjs); the tests use an in-memory channel. Peers are opaque keys (Steam IDs as strings). */

const REQUEST = 1, HEAD = 2, DATA = 3, END = 4, FAIL = 5, ABORT = 6;
const HEADER = 5; // message type and a 32-bit stream id
// A reliable Steam packet holds up to 1 MB; full state snapshots are split well below that.
const CHUNK = 512 * 1024;
// A host that has not answered a request by then is treated as gone.
const ANSWER_MS = 20000;
// Guests may only use a room they joined: the host's server checks each seat's token itself.
const GUEST_PATH = /^\/api\/(?:health|rooms\/[A-F0-9]{6}\/(?:join|events|start|command|info|config|appearance))$/;
const FORWARDED = ['authorization', 'content-type', 'x-rouge-map', 'x-rouge-rules'];

function message(type, id, payload) {
 const body = payload === undefined ? Buffer.alloc(0) : Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
 const out = Buffer.allocUnsafe(HEADER + body.length);
 out.writeUInt8(type, 0); out.writeUInt32BE(id, 1); body.copy(out, HEADER);
 return out;
}
function read(buffer) {
 if(!Buffer.isBuffer(buffer) || buffer.length < HEADER) return null;
 return {type: buffer.readUInt8(0), id: buffer.readUInt32BE(1), body: buffer.subarray(HEADER)};
}
function json(body) {try {return JSON.parse(body.toString('utf8'));} catch {return null;}}
function pick(headers) {
 const all = headers instanceof Headers ? headers : new Headers(headers), out = {};
 for(const name of FORWARDED) {const value = all.get(name); if(value) out[name] = value;}
 return out;
}

/** The host side: answers guests' requests from the local room server.
 * send(peer, buffer) → false when the packet could not be queued; fetchLocal(path, init) → Response;
 * allowed(peer) → whether this peer may use the host's rooms at all. */
function createTunnelHost({send, fetchLocal, allowed = () => true}) {
 const streams = new Map();
 const key = (peer, id) => `${peer}:${id}`;
 async function answer(peer, id, request) {
  const controller = new AbortController(), stream = key(peer, id);
  streams.set(stream, controller);
  try {
   if(!request || typeof request.path !== 'string' || !GUEST_PATH.test(request.path) || !['GET', 'POST'].includes(request.method)) {
    send(peer, message(HEAD, id, {status: 403, headers: {'content-type': 'application/json'}}));
    send(peer, message(DATA, id, Buffer.from(JSON.stringify({error: 'forbidden'}))));
    send(peer, message(END, id));
    return;
   }
   const headers = pick(request.headers ?? {});
   // Who is asking, set here and never taken from the guest: the room server (on loopback) uses it so
   // a player the host removed cannot rejoin.
   if(/^\d{1,20}$/.test(peer)) headers['x-rouge-peer'] = peer;
   const response = await fetchLocal(request.path, {method: request.method, headers,
    body: request.method === 'POST' ? request.body ?? '' : undefined, signal: controller.signal});
   if(!send(peer, message(HEAD, id, {status: response.status, headers: {'content-type': response.headers.get('content-type') ?? 'application/json'}}))) throw new Error('sendFailed');
   if(response.body) for await (const part of response.body) {
    const bytes = Buffer.from(part);
    for(let at = 0; at < bytes.length; at += CHUNK) if(!send(peer, message(DATA, id, bytes.subarray(at, at + CHUNK)))) throw new Error('sendFailed');
   }
   send(peer, message(END, id));
  } catch(error) {
   if(!controller.signal.aborted) send(peer, message(FAIL, id, {error: error instanceof Error ? error.message : 'failed'}));
  } finally {
   streams.delete(stream);
  }
 }
 return {
  receive(peer, buffer) {
   const packet = read(buffer);
   if(!packet) return;
   if(packet.type === ABORT) {streams.get(key(peer, packet.id))?.abort(); return;}
   if(packet.type !== REQUEST) return;
   if(!allowed(peer)) {send(peer, message(FAIL, packet.id, {error: 'notMember'})); return;}
   void answer(peer, packet.id, json(packet.body));
  },
  /** The peer left or its connection failed: stop everything it had open. */
  drop(peer) {
   for(const [stream, controller] of streams) if(stream.startsWith(`${peer}:`)) controller.abort();
  },
  get open() {return streams.size;},
 };
}

/** The guest side: sends requests to a host and turns its answers into streaming Responses. */
function createTunnelClient({send}) {
 let next = 1;
 const pending = new Map();
 function settle(entry, error) {
  clearTimeout(entry.timer); pending.delete(entry.id);
  if(entry.controller) {try {error ? entry.controller.error(error) : entry.controller.close();} catch {/* Already cancelled. */}}
  else if(error) entry.reject(error);
 }
 return {
  /** Resolves with the host's response; its body streams until the host ends it. */
  request(peer, path, {method = 'GET', headers = {}, body} = {}) {
   const id = next++;
   next = next > 0x7fffffff ? 1 : next;
   return new Promise((resolve, reject) => {
    const entry = {id, peer, resolve, reject, controller: null, timer: 0};
    entry.timer = setTimeout(() => settle(entry, new Error('hostTimeout')), ANSWER_MS);
    pending.set(id, entry);
    if(!send(peer, message(REQUEST, id, {method, path, headers: pick(headers), body}))) settle(entry, new Error('sendFailed'));
   });
  },
  receive(peer, buffer) {
   const packet = read(buffer), entry = packet && pending.get(packet.id);
   if(!entry || entry.peer !== peer) return;
   if(packet.type === HEAD) {
    const head = json(packet.body) ?? {status: 502, headers: {}};
    clearTimeout(entry.timer);
    const body = new ReadableStream({
     start(controller) {entry.controller = controller;},
     cancel() {pending.delete(entry.id); send(peer, message(ABORT, entry.id));},
    });
    entry.resolve(new Response(body, {status: head.status, headers: head.headers}));
   } else if(packet.type === DATA) {
    try {entry.controller?.enqueue(new Uint8Array(packet.body));} catch {/* The reader went away. */}
   } else if(packet.type === END) settle(entry);
   else if(packet.type === FAIL) settle(entry, new Error(json(packet.body)?.error ?? 'failed'));
  },
  /** The host left or the connection failed: every open request and stream ends in an error. */
  drop(peer) {
   for(const entry of [...pending.values()]) if(entry.peer === peer) settle(entry, new Error('connectionLost'));
  },
  get open() {return pending.size;},
 };
}

module.exports = {createTunnelHost, createTunnelClient, GUEST_PATH, CHUNK};
