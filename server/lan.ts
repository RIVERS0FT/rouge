import {validAppearance} from '../src/game/portrait.ts';
import { createServer, type ServerResponse, type IncomingMessage } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeAISetups, getSpawnCapacity } from '../src/game/spawns.ts';
import { Engine, createGame } from '../src/game/engine.ts';
import { encodeFrame, type SnapshotBase, type StateFrame } from '../src/platform/replication.ts';
import { validateSetup, MAP_ID, LAN_RULES_ID, VERSION } from '../src/game/content.ts';
import type { Player, PlayerSetup } from '../src/game/types.ts';
interface Seat {id:number;setup:PlayerSetup;token:string;requests:number;window:number;peer?:string}
// Players the host removed: their tokens and who they were, so they cannot rejoin this room.
interface Room {code:string;aiCount:number;seats:Seat[];engine:Engine|null;streams:Map<number,ServerResponse>;touched:number;kicked:{tokens:Set<string>;peers:Set<string>}}
const MIME:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
export function createLanServer(options:{dist?:string;maxRooms?:number}={}){
  const bases=new WeakMap<ServerResponse,SnapshotBase>();
  const rooms=new Map<string,Room>(),dist=resolve(options.dist??fileURLToPath(new URL('../dist',import.meta.url)));
  const connected=(r:Room,id:number)=>{const stream=r.streams.get(id);return !!stream&&!stream.destroyed&&!stream.writableEnded;};
  const onlineHumans=(r:Room)=>r.seats.filter(s=>!s.setup.ai&&connected(r,s.id)).length;
  const info=(r:Room)=>({code:r.code,host:0,started:Boolean(r.engine),aiCount:r.aiCount,capacity:getSpawnCapacity(),minPlayers:2,onlineHumans:onlineHumans(r),seats:r.seats.map(s=>({id:s.id,connected:connected(r,s.id),name:s.setup.name,leader:s.setup.leader,...(s.setup.appearance?{appearance:s.setup.appearance}:{}),...(s.setup.flag?{flag:s.setup.flag}:{}),loadout:s.setup.loadout}))});
  // Who sent a request: the Windows client's Steam ID, which only its own main process sets (it then
  // runs this server on loopback, see desktop/tunnel.cjs), or the player's LAN address. Requests through
  // a local proxy, such as the development server, share one address and are not told apart.
  const peerOf=(req:IncomingMessage)=>{
    const address=req.socket.remoteAddress??'',steam=req.headers['x-rouge-peer'];
    if(!/^(?:127\.|::1$|::ffff:127\.)/.test(address))return address||undefined;
    return typeof steam==='string'&&/^\d{1,20}$/.test(steam)?`steam:${steam}`:undefined;
  };
  function json(res:ServerResponse,status:number,data:unknown){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));}
  // Bound each slow client's queued bytes. Disconnect rather than drop a delta;
  // reconnect always starts with a fresh full snapshot and preserves its seat.
  function writable(res:ServerResponse){if(!res.destroyed&&!res.writableEnded&&res.writableLength<1_000_000)return true;res.destroy();return false;}
  function emitEncoded(res:ServerResponse,data:string){if(!writable(res))return false;res.write(data);return true;}
  function serialize(event:unknown){return `data: ${JSON.stringify(event)}\n\n`;}
  function broadcast(room:Room){const data=serialize({type:'room',room:info(room)});for(const res of room.streams.values())emitEncoded(res,data);}
  // A frame ends with its seat-specific players array. Encode the much larger
  // public world once and write the same UTF-8 bytes to each matching stream.
  function publicFrame(frame:StateFrame){
    const {state,...envelope}=frame,{players,...world}=state;
    const head=JSON.stringify(envelope).slice(0,-1),body=JSON.stringify(world).slice(0,-1);
    return {prefix:Buffer.from(`data: ${head},"state":${body},"players":`),players,tails:new Map<number,Buffer>()};
  }
  // Cache only within this synchronous broadcast. Bases use object identity, not
  // tick: a command can change provinces several times within the same tick.
  // Empty-choice viewers share one frame; pending private choices stay per actor.
  function snapshot(room:Room,streams:Iterable<[number,ServerResponse]>=room.streams){
    if(!room.engine)return;
    const frames=new Map<SnapshotBase|undefined,ReturnType<typeof publicFrame>>();
    let nextBase:SnapshotBase|undefined;
    for(const[actor,res]of streams){
      if(!writable(res))continue;
      const base=bases.get(res),seat=room.engine.state.players[actor],viewer=seat?.choices.length?actor:-1;
      let shared=frames.get(base);
      if(!shared){
        const encoded=encodeFrame(room.engine.state,base,-1);nextBase??=encoded.base;
        shared=publicFrame(encoded.frame);frames.set(base,shared);
      }
      let tail=shared.tails.get(viewer);
      if(!tail){
        const players:Player[]=viewer<0?shared.players:shared.players.map(p=>p.id===viewer?{...p,choices:seat.choices}:p);
        tail=Buffer.from(JSON.stringify(players)+'}}\n\n');shared.tails.set(viewer,tail);
      }
      // All successfully sent views describe the same current province state.
      // Converging bases lets the next broadcast reuse deltas across recipients.
      res.write(shared.prefix);res.write(tail);bases.set(res,nextBase!);
    }
  }
  async function body(req:IncomingMessage):Promise<any>{const chunks:Buffer[]=[];let bytes=0;for await(const chunk of req){const data=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=data.length;if(bytes>8192)throw new Error('tooLarge');chunks.push(data);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('invalidJson');}}
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url??'/',`http://${req.headers.host??'localhost'}`);
    try{
      // Same-origin only: the server also serves the built game. No permissive CORS.
      if(req.headers.origin){const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host){json(res,403,{error:'originDenied'});return;}}
      if(url.pathname==='/api/health'){json(res,200,{ok:true,version:VERSION,map:MAP_ID,rules:LAN_RULES_ID});return;}
      if(url.pathname.startsWith('/api/rooms')&&req.headers['x-rouge-map']!==MAP_ID){json(res,409,{error:'incompatibleMap'});return;}
      if(url.pathname.startsWith('/api/rooms')&&req.headers['x-rouge-rules']!==LAN_RULES_ID){json(res,409,{error:'incompatibleRules'});return;}
      if(req.method==='GET'&&url.pathname==='/api/rooms'){
        // Join game lists the rooms a player can still enter: not started, with a free place, and
        // with the host connected (a room whose host left or started alone is not offered).
        const open=[...rooms.values()].filter(r=>!r.engine&&connected(r,0)&&r.seats.length+r.aiCount<getSpawnCapacity());
        json(res,200,{rooms:open.map(r=>{const host=r.seats[0].setup;return{code:r.code,host:host.name,leader:host.leader,...(host.flag?{flag:host.flag}:{}),humans:r.seats.length,online:onlineHumans(r),aiCount:r.aiCount,capacity:getSpawnCapacity()};})});return;
      }
      if(req.method==='POST'&&url.pathname==='/api/rooms'){
        if(rooms.size>=(options.maxRooms??16)){json(res,503,{error:'serverFull'});return;}
        const input=await body(req);if(!validateSetup(input?.setup)||input.setup.ai===true){json(res,400,{error:'invalidSetup'});return;}
        const aiCount=input.aiCount===undefined?0:input.aiCount;if(!Number.isSafeInteger(aiCount)||aiCount<0){json(res,400,{error:'invalidAI'});return;}
        if(aiCount+1>getSpawnCapacity()){json(res,409,{error:'mapCapacity'});return;}
        if(rooms.size>=(options.maxRooms??16)){json(res,503,{error:'serverFull'});return;}
        let code:string;do{code=randomBytes(3).toString('hex').toUpperCase();}while(rooms.has(code));
        const token=randomBytes(24).toString('hex'),room:Room={code,aiCount,seats:[{id:0,setup:{...input.setup,ai:false},token,requests:0,window:Date.now()}],engine:null,streams:new Map(),touched:Date.now(),kicked:{tokens:new Set(),peers:new Set()}};rooms.set(code,room);
        json(res,201,{code,token,actor:0});return;
      }
      const match=url.pathname.match(/^\/api\/rooms\/([A-F0-9]{6})\/(join|events|start|command|info|config|appearance|kick)$/);
      if(match){
        const room=rooms.get(match[1]);if(!room){json(res,404,{error:'roomMissing'});return;}
        const action=match[2];room.touched=Date.now();
        if(action==='join'&&req.method==='POST'){
          const peer=peerOf(req);if(peer&&room.kicked.peers.has(peer)){json(res,403,{error:'kicked'});return;}
          if(room.engine){json(res,409,{error:'roomClosed'});return;}
          if(room.seats.length+room.aiCount>=getSpawnCapacity()){json(res,409,{error:'mapCapacity'});return;}
          const input=await body(req);if(!validateSetup(input?.setup)||input.setup.ai===true){json(res,400,{error:'invalidSetup'});return;}
          // Body parsing yields to other joins/config/start: recheck at mutation time.
          if(room.engine){json(res,409,{error:'roomClosed'});return;}
          if(room.seats.length+room.aiCount>=getSpawnCapacity()){json(res,409,{error:'mapCapacity'});return;}
          const token=randomBytes(24).toString('hex'),id=room.seats.length;room.seats.push({id,setup:{...input.setup,ai:false},token,requests:0,window:Date.now(),...(peer?{peer}:{})});json(res,201,{code:room.code,token,actor:id});broadcast(room);return;
        }
        const token=req.headers.authorization?.replace(/^Bearer /,''),seat=room.seats.find(s=>s.token===token);
        if(!seat){const kicked=room.kicked.tokens.has(token??'');json(res,kicked?403:401,{error:kicked?'kicked':'unauthorized'});return;}
        if(Date.now()-seat.window>1000){seat.window=Date.now();seat.requests=0;}if(++seat.requests>30){json(res,429,{error:'rateLimited'});return;}
        if(action==='info'&&req.method==='GET'){json(res,200,info(room));return;}
        if(action==='events'&&req.method==='GET'){
          // One active stream per authenticated seat; reconnect replaces the stale stream.
          room.streams.get(seat.id)?.end();res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();
          // The seat comes first: a removed player earlier in the room may have moved this one up.
          res.write(serialize({type:'seat',actor:seat.id}));room.streams.set(seat.id,res);broadcast(room);snapshot(room,[[seat.id,res]]);
          req.on('close',()=>{if(room.streams.get(seat.id)===res){room.streams.delete(seat.id);broadcast(room);}});return;
        }
        if(action==='appearance'&&req.method==='POST'){
          const input=await body(req);
          if(!validAppearance(input?.appearance)){json(res,400,{error:'invalidSetup'});return;}
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          seat.setup.appearance=input.appearance;
          broadcast(room);json(res,200,info(room));return;
        }
        if(action==='config'&&req.method==='POST'){
          if(seat.id!==0){json(res,403,{error:'hostOnly'});return;}
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          const input=await body(req),aiCount=input?.aiCount;
          if(!Number.isSafeInteger(aiCount)||aiCount<0){json(res,400,{error:'invalidAI'});return;}
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          if(room.seats.length+aiCount>getSpawnCapacity()){json(res,409,{error:'mapCapacity'});return;}
          if(input.setup!==undefined){
            if(!validateSetup(input.setup)||input.setup.ai===true){json(res,400,{error:'invalidSetup'});return;}
            seat.setup={...input.setup,ai:false};
          }
          room.aiCount=aiCount;broadcast(room);json(res,200,info(room));return;
        }
        if(action==='kick'&&req.method==='POST'){
          if(seat.id!==0){json(res,403,{error:'hostOnly'});return;}
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          const input=await body(req),target=input?.seat;
          // Body parsing yields to joins, removals and starts: check again at mutation time.
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          if(!Number.isSafeInteger(target)||target<1||target>=room.seats.length){json(res,400,{error:'invalidSeat'});return;}
          const [gone]=room.seats.splice(target,1),streams=new Map<number,ServerResponse>();
          room.kicked.tokens.add(gone.token);if(gone.peer)room.kicked.peers.add(gone.peer);
          const removed=room.streams.get(gone.id);if(removed){emitEncoded(removed,serialize({type:'kicked'}));removed.end();}
          // Seats keep their order (a seat is its country once the match starts): those after the
          // removed one move up, and each is told its new seat.
          room.seats.forEach((s,index)=>{const stream=room.streams.get(s.id);s.id=index;if(stream){streams.set(index,stream);if(index>=target)emitEncoded(stream,serialize({type:'seat',actor:index}));}});
          room.streams=streams;broadcast(room);json(res,200,info(room));return;
        }
        if(action==='start'&&req.method==='POST'){
          if(seat.id!==0){json(res,403,{error:'hostOnly'});return;}
          if(room.engine){json(res,409,{error:'alreadyStarted'});return;}
          if(onlineHumans(room)<2){json(res,409,{error:'needPlayers'});return;}
          if(room.seats.length+room.aiCount>getSpawnCapacity()){json(res,409,{error:'mapCapacity'});return;}
          const setups=[...room.seats.map(s=>s.setup),...makeAISetups(room.aiCount)];
          room.engine=new Engine(createGame(setups,randomBytes(4).readUInt32LE(),`lan-${room.code}`));broadcast(room);snapshot(room);json(res,200,{ok:true});return;
        }
        if(action==='command'&&req.method==='POST'){
          if(!room.engine){json(res,409,{error:'notPlaying'});return;}
          const input=await body(req),result=room.engine.command(seat.id,input?.command);json(res,result.ok?200:400,result);if(result.ok)snapshot(room);return;
        }
        json(res,405,{error:'methodNotAllowed'});return;
      }
      if(url.pathname.startsWith('/api/')){json(res,404,{error:'notFound'});return;}
      if(req.method!=='GET'&&req.method!=='HEAD'){json(res,405,{error:'methodNotAllowed'});return;}
      const path=resolve(dist,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
      if(!path.startsWith(dist+sep)){json(res,403,{error:'forbidden'});return;}
      try{if(!(await stat(path)).isFile())throw new Error();const file=await readFile(path);res.writeHead(200,{'Content-Type':MIME[extname(path)]??'application/octet-stream','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(req.method==='HEAD'?undefined:file);}catch{json(res,404,{error:'buildMissing',message:'Run npm run build first; or use npm run dev with this LAN server.'});}
    }catch(e){if(!res.headersSent)json(res,400,{error:e instanceof Error?e.message:'invalidRequest'});else res.end();}
  });
  let ticks=0;
  const timer=setInterval(()=>{ticks++;for(const[code,room]of rooms){if(!room.streams.size&&Date.now()-room.touched>30*60*1000){rooms.delete(code);continue;}room.engine?.step();if(ticks%2===0&&room.engine)snapshot(room);else if(ticks%200===0)for(const response of room.streams.values())if(writable(response))response.write(': keepalive\n\n');}},50);
  server.on('close',()=>clearInterval(timer));
  return{server,rooms,close:async()=>{clearInterval(timer);for(const r of rooms.values())for(const s of r.streams.values())s.end();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT??8787),{server}=createLanServer();
  server.listen(port,'0.0.0.0',()=>console.log(`ROUGE LAN: http://localhost:${port} — trusted LAN only; serve dist after npm run build.`));
}
