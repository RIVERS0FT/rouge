import {connectTicket} from './helpers/lan-streams.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_ID, RULES_ID, LAN_RULES_ID, VERSION } from '../src/game/content.ts';
import { createLanServer } from '../server/lan.ts';
import { applyFrame } from '../src/platform/replication.ts';
import { PLAYABLE_COUNT } from '../src/game/map.ts';
import { getSpawnCapacity } from '../src/game/spawns.ts';
import {countryActions} from '../src/game/countryActions.ts';
import {garrisonFixture} from './helpers/garrison-fixture.mjs';
const setup={name:'Human',leader:'warden',loadout:['infantry'],flag:{type:'custom',pattern:'vertical',colors:['#123456','#abcdef','#ffffff']}};
test('real HTTP LAN: two online seats, host-only start, token-bound commands and streamed snapshots',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${host.server.address().port}`;
 const request=async(path,body,token)=>{const r=await fetch(base+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();if(r.status===201&&data.token)await connectTicket(base+'/api',data);return{status:r.status,data};};
 try{
  assert.equal((await request('/rooms',{setup:{...setup,loadout:['infantry','cavalry']}})).status,400);
  const a=(await request('/rooms',{setup})).data,b=(await request(`/rooms/${a.code}/join`,{setup:{...setup,name:'Second',loadout:['engineer']}})).data;assert.equal(a.actor,0);assert.equal(b.actor,1);
  const info=(await request(`/rooms/${a.code}/info`,undefined,a.token)).data;assert.deepEqual(info.seats[0].flag,setup.flag);
  assert.equal((await request(`/rooms/${a.code}/start`,{},b.token)).status,403);
  assert.equal((await request(`/rooms/${a.code}/start`,{},a.token)).status,200);
  assert.equal((await request(`/rooms/${a.code}/command`,{actor:0,command:{type:'production',province:0,kind:'cavalry'}},b.token)).status,400);
  assert.equal((await request(`/rooms/${a.code}/command`,{command:{type:'upgrade',kind:'infantry',stat:'attack'}},a.token)).status,200);
  assert.equal((await request(`/rooms/${a.code}/info`,undefined,'forged')).status,401);
  const controller=new AbortController();const stream=await fetch(`${base}/api/rooms/${a.code}/events`,{headers:{Authorization:`Bearer ${b.token}`,'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID},signal:controller.signal});const reader=stream.body.getReader();let text='';for(let i=0;i<4&&!text.includes('"state"');i++){const{value}=await reader.read();text+=new TextDecoder().decode(value);}assert.ok(text.includes('"state"'));assert.ok(text.includes('"started":true'));controller.abort();
  const denied=await fetch(base+'/api/rooms',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json'},body:JSON.stringify({setup})});assert.equal(denied.status,403);
 }finally{await host.close();}
});

test('real HTTP LAN accepts percentage march orders and rejects forged ownership and unsupported ratios',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}/api`;
 const post=async(path,body,token)=>{
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  const data=await r.json();if(r.status===201&&data.token)await connectTicket(base,data);
  return {status:r.status,data};
 };
 try{
  const a=(await post('/rooms',{setup})).data,path=`/rooms/${a.code}`;
  const b=(await post(path+'/join',{setup})).data;
  assert.equal((await post(path+'/start',{},a.token)).status,200);
  // Use the same deterministic friendly route as the local worker test.
  const {e,from,to}=garrisonFixture(),action=countryActions.march(from,to,.5);
  host.rooms.get(a.code).engine=e;
  for(const command of [{...action,fraction:.6},{type:'march',from,to},{...action,fraction:'1'}]){
   assert.deepEqual(await post(path+'/command',{command},a.token),{status:400,data:{ok:false,error:'invalidCommand'}});
   assert.equal(e.state.provinces[from].march,undefined);
   assert.equal(e.state.units.filter(u=>u.origin===from&&u.target!==null).length,0);
  }
  assert.deepEqual(await post(path+'/command',{actor:0,command:action},b.token),{status:400,data:{ok:false,error:'notOwner'}});
  assert.deepEqual(await post(path+'/command',{command:action},a.token),{status:200,data:{ok:true}});
  assert.equal(e.state.provinces[from].march.pendingIds.length,6);
  e.step();
  assert.equal(e.state.units.filter(u=>u.origin===from&&u.target===to).length,1);
 }finally{await host.close();}
});

test('LAN rejects missing or mismatched map identity before creating or accessing a room',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}`;
 try{
  const health=await(await fetch(base+'/api/health')).json();assert.equal(health.map,MAP_ID);assert.equal(health.version,VERSION);assert.equal(health.rules,LAN_RULES_ID);
  for(const map of [undefined,'earth-admin1-mercator-v1']){
   const headers={'Content-Type':'application/json','X-Rouge-Rules':LAN_RULES_ID,...(map?{'X-Rouge-Map':map}:{})};
   const r=await fetch(base+'/api/rooms',{method:'POST',headers,body:JSON.stringify({setup})});
   assert.equal(r.status,409);assert.equal((await r.json()).error,'incompatibleMap');
   const stream=await fetch(base+'/api/rooms/ABCDEF/events',{headers});assert.equal(stream.status,409);
  }
 }finally{await host.close();}
});


test('LAN rejects missing and obsolete rules for every room endpoint without mutation',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}`;
 try{
  const headers={'Content-Type':'application/json','X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID};
  const created=await fetch(base+'/api/rooms',{method:'POST',headers,body:JSON.stringify({setup})});
  assert.equal(created.status,201);const ticket=await created.json(),room=host.rooms.get(ticket.code);
  for(const rules of [undefined,'legacy-land-only-v1','admin1-groups-terrain-collision-v2','admin1-locked-game-regions-neutral-garrisons-v11','admin1-locked-game-regions-v17',RULES_ID,`${RULES_ID}+balance-stale`]){
   const incompatible={'Content-Type':'application/json','X-Rouge-Map':MAP_ID,Authorization:`Bearer ${ticket.token}`,...(rules?{'X-Rouge-Rules':rules}:{})};
   for(const [suffix,method,body]of [['','POST',{setup}],[`/${ticket.code}/join`,'POST',{setup}],[`/${ticket.code}/start`,'POST',{}],[`/${ticket.code}/command`,'POST',{command:{type:'upgrade',kind:'infantry',stat:'attack'}}],[`/${ticket.code}/info`,'GET'],[`/${ticket.code}/events`,'GET']]){
    const r=await fetch(base+'/api/rooms'+suffix,{method,headers:incompatible,body:body===undefined?undefined:JSON.stringify(body)});
    assert.equal(r.status,409,suffix);assert.equal((await r.json()).error,'incompatibleRules');
   }
  }
  assert.equal(host.rooms.size,1);assert.equal(room.seats.length,1);assert.equal(room.engine,null);assert.equal(room.streams.size,0);
  const info=await fetch(`${base}/api/rooms/${ticket.code}/info`,{headers:{...headers,Authorization:`Bearer ${ticket.token}`}});
  assert.equal(info.status,200);
 }finally{await host.close();}
});

test('LAN admits all four new kinds, starts and accepts only their own upgrades',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+host.server.address().port+'/api';
 const req=async(path,body,token)=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});const data=await r.json();if(r.status===201&&data.token)await connectTicket(base,data);return {status:r.status,data};};
 try{
  const kinds=['skirmisher','grenadier','heavyCavalry','horseArtillery'];
  const a=await req('/rooms',{setup:{...setup,loadout:[kinds[0]]}});assert.equal(a.status,201);
  const tickets=[a.data];
  for(const kind of kinds.slice(1)){const r=await req('/rooms/'+a.data.code+'/join',{setup:{...setup,name:kind,loadout:[kind]}});assert.equal(r.status,201);tickets.push(r.data);}
  assert.equal((await req('/rooms/'+a.data.code+'/start',{},a.data.token)).status,200);
  for(let i=0;i<4;i++){
   const path='/rooms/'+a.data.code+'/command';
   assert.equal((await req(path,{command:{type:'upgrade',kind:kinds[i],stat:'attack'}},tickets[i].token)).status,200);
   assert.equal((await req(path,{command:{type:'upgrade',kind:'infantry',stat:'attack'}},tickets[i].token)).status,400);
  }
 }finally{await host.close();}
});

test('a full neutral-garrison reconnect survives the next ordered LAN delta',async()=>{
 const host=createLanServer();
 await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}/api`,controller=new AbortController();
 const headers={'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,'Content-Type':'application/json'};
 const post=async(path,body,token)=>{
  const r=await fetch(base+path,{method:'POST',headers:{...headers,...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  assert.ok(r.ok,await r.clone().text());return r.json();
 };
 try{
  const a=await post('/rooms',{setup}),path=`/rooms/${a.code}`,b=await post(path+'/join',{setup});
  await connectTicket(base,a);await connectTicket(base,b);
  await post(path+'/start',{},a.token);
  const response=await fetch(base+path+'/events',{headers:{...headers,Authorization:`Bearer ${b.token}`},signal:controller.signal});
  assert.equal(response.status,200);
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let buffer='';
  async function frame(type){
   for(;;){
    const end=buffer.indexOf('\n\n');
    if(end>=0){
     const event=JSON.parse(buffer.slice(6,end));
     buffer=buffer.slice(end+2);
     if(event.type===type)return event;
     continue;
    }
    const chunk=await reader.read();assert.ok(!chunk.done,`stream ended before ${type}`);
    buffer+=decoder.decode(chunk.value,{stream:true});
   }
  }
  const first=applyFrame(null,await frame('state'));
  assert.equal(first.units.filter(u=>u.owner===-1).length,(PLAYABLE_COUNT-2)*5);
  const delta=await frame('delta');
  assert.ok(delta.neutral);
  assert.equal(delta.state.units.length,10);
  assert.equal(applyFrame(first,delta).units.length,first.units.length);
 }finally{controller.abort();await host.close();}
});

test('Join game lists the open rooms whose host is connected, and none that started, filled or were left',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}/api`,headers={'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,'Content-Type':'application/json'};
 const streams=[];
 const post=async(path,body,token,connect=true)=>{
  const r=await fetch(base+path,{method:'POST',headers:{...headers,...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
  const data=await r.json();if(r.status===201&&data.token&&connect)streams.push(await connectTicket(base,data));
  return data;
 };
 const list=async()=>(await(await fetch(base+'/rooms',{headers})).json()).rooms;
 try{
  assert.deepEqual(await list(),[]);
  const a=await post('/rooms',{setup,aiCount:3});
  assert.deepEqual(await list(),[{code:a.code,host:'Human',leader:'warden',flag:setup.flag,humans:1,online:1,aiCount:3,capacity:getSpawnCapacity()}]);
  await post(`/rooms/${a.code}/join`,{setup:{...setup,name:'Guest'}});
  assert.deepEqual((await list()).map(room=>[room.humans,room.online]),[[2,2]]);
  // A host that never connected (or left to play alone) and a room without a free place are not offered.
  await post('/rooms',{setup:{...setup,name:'Away'}},undefined,false);
  await post('/rooms',{setup:{...setup,name:'Full'},aiCount:getSpawnCapacity()-1});
  assert.deepEqual((await list()).map(room=>room.code),[a.code]);
  assert.equal((await fetch(`${base}/rooms/${a.code}/start`,{method:'POST',headers:{...headers,Authorization:`Bearer ${a.token}`},body:'{}'})).status,200);
  assert.deepEqual(await list(),[]);
  // Listing checks the same map and rules identity as every room call.
  assert.equal((await fetch(base+'/rooms')).status,409);
 }finally{for(const stream of streams)stream.abort();await host.close();}
});

/** An event stream of a seat, with the events read so far. */
async function follow(base,ticket){
 const controller=new AbortController(),response=await fetch(`${base}/rooms/${ticket.code}/events`,{headers:{Authorization:`Bearer ${ticket.token}`,'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID},signal:controller.signal});
 assert.equal(response.status,200);
 const events=[],reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',ended=false;
 void(async()=>{try{for(;;){const{done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let end;
  while((end=buffer.indexOf('\n\n'))>=0){const line=buffer.slice(0,end).split('\n').find(l=>l.startsWith('data: '));buffer=buffer.slice(end+2);if(line){const event=JSON.parse(line.slice(6));if(event.type!=='state'&&event.type!=='delta')events.push(event);}}}}catch{/* Aborted. */}ended=true;})();
 const until=async check=>{for(const stop=Date.now()+5000;Date.now()<stop;await new Promise(r=>setTimeout(r,20)))if(check())return;assert.fail(`events: ${JSON.stringify(events)}`);};
 return {events,until,get ended(){return ended;},close:()=>controller.abort()};
}

test('the host removes a player before the match: seats move up, the player is told and cannot come back',async()=>{
 const host=createLanServer();await new Promise(resolve=>host.server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${host.server.address().port}/api`,streams=[];
 const call=async(path,body,token,peer)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...(peer?{'X-Rouge-Peer':peer}:{})},body:body===undefined?undefined:JSON.stringify(body)});return{status:r.status,data:await r.json()};};
 try{
  const owner=(await call('/rooms',{setup,aiCount:1})).data,code=owner.code;
  const a=(await call(`/rooms/${code}/join`,{setup:{...setup,name:'A'}},undefined,'76561198000000001')).data;
  const b=(await call(`/rooms/${code}/join`,{setup:{...setup,name:'B'}},undefined,'76561198000000002')).data;
  assert.deepEqual([a.actor,b.actor],[1,2]);
  const hostStream=await follow(base,owner),aStream=await follow(base,a),bStream=await follow(base,b);streams.push(hostStream,aStream,bStream);
  // Each stream starts with its own seat.
  await bStream.until(()=>bStream.events.some(e=>e.type==='seat'&&e.actor===2));
  // Only the host removes, only other players, only seats that exist.
  assert.deepEqual(await call(`/rooms/${code}/kick`,{seat:2},a.token),{status:403,data:{error:'hostOnly'}});
  for(const seat of [0,3,'1',-1])assert.deepEqual(await call(`/rooms/${code}/kick`,{seat},owner.token),{status:400,data:{error:'invalidSeat'}},String(seat));
  const removed=await call(`/rooms/${code}/kick`,{seat:1},owner.token);
  assert.equal(removed.status,200);
  assert.deepEqual(removed.data.seats.map(seat=>[seat.id,seat.name]),[[0,'Human'],[1,'B']]);
  // The removed player is told and their stream ends; the player behind moves up a seat.
  await aStream.until(()=>aStream.events.some(e=>e.type==='kicked')&&aStream.ended);
  await bStream.until(()=>bStream.events.some(e=>e.type==='seat'&&e.actor===1));
  await hostStream.until(()=>hostStream.events.some(e=>e.type==='room'&&e.room.seats.length===2));
  // Their token is refused everywhere, and they cannot rejoin; other players still can.
  for(const path of ['info','events'])assert.deepEqual(await call(`/rooms/${code}/${path}`,undefined,a.token),{status:403,data:{error:'kicked'}},path);
  assert.deepEqual(await call(`/rooms/${code}/join`,{setup:{...setup,name:'A again'}},undefined,'76561198000000001'),{status:403,data:{error:'kicked'}});
  const c=(await call(`/rooms/${code}/join`,{setup:{...setup,name:'C'}},undefined,'76561198000000003')).data;
  assert.equal(c.actor,2);
  // B, now seat 1, reconnects to seat 1, plays country 1 and commands it.
  bStream.close();
  const bAgain=await follow(base,b);streams.push(bAgain);
  await bAgain.until(()=>bAgain.events[0]?.type==='seat'&&bAgain.events[0].actor===1);
  streams.push(await follow(base,c));
  assert.equal((await call(`/rooms/${code}/start`,{},owner.token)).status,200);
  const players=host.rooms.get(code).engine.state.players;
  assert.deepEqual(players.slice(0,3).map(p=>p.name),['Human','B','C']);
  assert.deepEqual(await call(`/rooms/${code}/command`,{command:{type:'upgrade',kind:'infantry',stat:'attack'}},b.token),{status:200,data:{ok:true}});
  assert.deepEqual(await call(`/rooms/${code}/kick`,{seat:1},owner.token),{status:409,data:{error:'alreadyStarted'}});
 }finally{for(const stream of streams)stream.close();await host.close();}
});
