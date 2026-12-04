import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,Engine} from '../src/game/engine.ts';
import {MAP,provinceByCode} from '../src/game/map.ts';
import {BALANCE} from '../src/game/balance.ts';
import {stats} from '../src/game/content.ts';
import {countryActions} from '../src/game/countryActions.ts';
import {cityGuns,cityShots,cityVolley} from '../src/game/cityDefense.ts';
import {combatLanes,talentProfile} from '../src/game/talentEffects.ts';
import {reconcileGrouping} from '../src/game/territoryEconomy.ts';
import {battleStrengths} from '../src/game/strength.ts';

const CITY=BALANCE.city,T=BALANCE.talents;
const close=(value,want)=>assert.ok(Math.abs(value-want)<1e-9,`${value} != ${want}`);
const base=createGame([{name:'A',leader:'warden',loadout:['infantry']},{name:'B',leader:'warden',loadout:['artillery']}],5,'city-defense');
const town=provinceByCode('DEU-1574'),c=MAP[town].center;
const [next,other]=MAP[town].neighbors.filter(id=>MAP[id].playable);
/** Owners by region (everything else neutral and empty) and battalions as [owner, kind, region, dx, dz, target]. */
function world(owners,troops){
 const s=structuredClone(base);s.units=[];s.armies=[];s.battles=[];
 for(const p of s.provinces){p.owner=-1;p.production=0;p.capture=0;p.captor=-1;delete p.march;delete p.construction;}
 for(const [id,owner] of Object.entries(owners))s.provinces[id].owner=owner;
 for(const [owner,kind,region,dx,dz,target=null] of troops)s.units.push({id:s.nextId++,owner,kind,x:c.x+dx,z:c.z+dz,hp:stats(owner>=0?s.players[owner]:undefined,kind).hp,province:region,origin:region,target,destination:target,route:[],cooldown:0});
 s.grouping=reconcileGrouping(s);return s;
}
const shotAt=s=>cityShots(s).map(shot=>[shot.region,s.units.indexOf(shot.unit)]);

test('a garrisoned town fires once a day on the nearest battalion coming at it within range, and stays silent without a garrison',()=>{
 const guard=[0,'infantry',town,0,0];
 const s=world({[town]:0,[next]:1},[guard,[1,'artillery',next,10,0,town],[1,'artillery',next,5,0,town],[1,'artillery',next,CITY.range-.1,0,town],[1,'artillery',next,CITY.range+.1,0,town]]);
 assert.deepEqual(shotAt(s),[[town,2]]);
 const [shot]=cityShots(s);assert.equal(shot.owner,0);assert.equal(shot.damage,CITY.damage);
 s.units.splice(2,1);assert.deepEqual(shotAt(s),[[town,1]]);
 s.units.splice(1,2);assert.deepEqual(shotAt(s),[],'only a battalion beyond range is left');
 assert.deepEqual(shotAt(world({[town]:0,[next]:1},[[1,'artillery',next,5,0,town]])),[],'no garrison, no fire');
});

test('only troops coming at the town are shot: resting enemy garrisons and passers-by are left alone',()=>{
 const guard=[0,'infantry',town,0,0];
 // A resting garrison next door, a march on a neutral region and a march on another of the owner's regions.
 let s=world({[town]:0,[next]:1,[other]:0},[guard,[1,'artillery',next,3,0],[1,'artillery',next,4,0,MAP.find(m=>m.playable&&m.id!==town&&m.id!==next&&m.id!==other).id],[1,'artillery',next,7,0,other]]);
 assert.deepEqual(shotAt(s),[[town,3]],'a march on another region of the owner is hostile');
 // A battalion standing inside the town's region is hostile without an order.
 s=world({[town]:0,[next]:1},[guard,[1,'artillery',town,8,0]]);
 assert.deepEqual(shotAt(s),[[town,1]]);
 // A neutral town fires on troops bound for it, not on those bound for another neutral region.
 s=world({[next]:1},[[-1,'infantry',town,0,0],[1,'artillery',next,6,0,other],[1,'artillery',next,9,0,town]]);
 assert.deepEqual(shotAt(s),[[town,2]]);
 assert.equal(cityShots(s)[0].owner,-1);
});

test('talents: city guns, gun crews, stout walls and fortress batteries',()=>{
 const s=world({[town]:0},[]),profile=talents=>talentProfile({talents});
 assert.deepEqual(cityGuns(s,town,undefined,1),{range:CITY.range,damage:CITY.damage,shots:1});
 assert.deepEqual(cityGuns(s,town,profile(['cityGuns']),1),{range:CITY.range+T.cityGuns.range,damage:CITY.damage*T.cityGuns.damage,shots:1});
 close(cityGuns(s,town,profile(['gunCrews']),4).damage,CITY.damage*(1+4*T.gunCrews.perGarrison));
 close(cityGuns(s,town,profile(['gunCrews']),100).damage,CITY.damage*(1+T.gunCrews.max));
 assert.equal(cityGuns(s,town,profile([]),0),undefined);
 assert.deepEqual(cityGuns(s,town,profile(['stoutWalls']),0),{range:CITY.range,damage:CITY.damage,shots:1});
 s.provinces[town].construction={kind:'fortress',level:2};
 assert.equal(cityGuns(s,town,profile(['fortressBatteries']),1).shots,1+T.fortressBatteries.shots[1]);
 assert.equal(cityGuns(s,town,profile([]),1).shots,1);
 // Extra shots go to different battalions, nearest first.
 const volley=world({[town]:0,[next]:1},[[0,'infantry',town,0,0],...[9,4,6,12].map(d=>[1,'artillery',next,d,0,town])]);
 volley.players[0].talents=['fortressBatteries'];volley.provinces[town].construction={kind:'fortress',level:2};
 assert.deepEqual(shotAt(volley),[[town,2],[town,3],[town,1]]);
});

test('the volley lands on the daily pulse against defence and reduction, credited to the town owner',()=>{
 const s=world({[town]:0,[next]:1},[[0,'infantry',town,0,0],[1,'artillery',town,10,0]]);
 const e=new Engine(s),enemy=()=>e.state.units.find(u=>u.owner===1),full=stats(e.state.players[1],'artillery').hp;
 const expected=CITY.damage*100/(100+stats(e.state.players[1],'artillery').defense);
 close(cityVolley(e.state).get(enemy().id).amount,expected);
 e.step(19);assert.equal(enemy().hp,full,'no fire before the day turns');
 e.step(1);close(enemy().hp,full-expected);
 const battle=e.state.battles.find(b=>b.region===town);
 assert.ok(battle&&battle.sides.some(side=>side.owner===0)&&battle.sides.some(side=>side.owner===1));
 const strength=battleStrengths(e.state)[0];
 // The town backs its owner's side in the strength figures.
 assert.ok(strength.sides.find(side=>side.owner===0).damage>=CITY.damage);
 enemy().hp=1;const xp=e.state.players[0].xp;e.step(20);
 assert.equal(enemy(),undefined);assert.ok(e.state.players[0].xp>xp,'the kill counts for the town owner');
});

test('a garrison at home takes the town walls; marching and foreign troops do not',()=>{
 const s=world({[town]:0,[next]:1},[[0,'infantry',town,0,0],[0,'infantry',town,1,0,next],[1,'artillery',town,2,0],[-1,'infantry',other,0,0]]);
 s.provinces[other].owner=-1;
 const statsFor=(owner,kind)=>stats(owner>=0?s.players[owner]:undefined,kind);
 let lanes=combatLanes(s.units,s,statsFor);
 close(lanes.taken[0],CITY.defense);close(lanes.taken[1],0);close(lanes.taken[2],0);close(lanes.taken[3],CITY.defense);
 s.players[0].talents=['stoutWalls'];lanes=combatLanes(s.units,s,statsFor);
 close(lanes.taken[0],CITY.defense+T.stoutWalls.defense);
});

test('besieging artillery no longer shells a garrison for free',()=>{
 const S=next,s=world({[S]:1,[town]:0},[]);
 for(let i=0;i<6;i++){
  s.units.push({id:s.nextId++,owner:1,kind:'artillery',...MAP[S].center,hp:stats(s.players[1],'artillery').hp,province:S,origin:S,target:null,destination:null,route:[],cooldown:0});
  s.units.push({id:s.nextId++,owner:0,kind:'infantry',...MAP[town].center,hp:stats(s.players[0],'infantry').hp,province:town,origin:town,target:null,destination:null,route:[],cooldown:0});
 }
 const start=new Set(s.units.map(u=>u.id)),e=new Engine(s);assert.equal(e.command(1,countryActions.march(S,town,1)).ok,true);
 const left=owner=>e.state.units.filter(u=>u.owner===owner&&start.has(u.id)).length;
 for(let day=0;day<90&&left(0)&&left(1);day++)e.step(20);
 assert.ok(left(1)<6,'the town answers the guns');
 assert.ok(left(0)>0,'six guns cannot take a town held by six');
});
