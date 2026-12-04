/**
 * City defence (docs/GAME_DESIGN.md「城防」). Every playable region's town, neutral ones included,
 * fires once a day on the nearest hostile battalions within its range while its owner keeps a
 * garrison there; garrisons at home take less damage (talentEffects.ts combatLanes). A battalion
 * is hostile to a town when it stands in the town's region or is bound for it, or for any other
 * region of the town's owner: enemy garrisons resting in their own regions are never shelled.
 * Talents (balance.ts) raise damage and range, scale damage with the garrison, keep an empty
 * town firing and add shots to fortresses. Everything here is a pure read of the state: the
 * engine applies the volley, the renderer draws it.
 */
import {BALANCE} from './balance.ts';
import {isRegionGarrison} from './capacity.ts';
import {stats,type UnitStats} from './content.ts';
import {MAP} from './map.ts';
import {combatLanes,talentContext,type TalentContext,type TalentProfile} from './talentEffects.ts';
import type {GameState,Kind,Unit} from './types.ts';

const CITY=BALANCE.city,T=BALANCE.talents;

/** One town's daily fire: range from the town centre, damage of each shot and shots per day. */
export interface CityGuns {range:number;damage:number;shots:number}

/** The fire of `region`'s town for an owner with `profile` (undefined for neutrals) and `garrison`
 * battalions at home; undefined while it stays silent. */
export function cityGuns(state:Pick<GameState,'provinces'>,region:number,profile:TalentProfile|undefined,garrison:number):CityGuns|undefined{
 const province=state.provinces[region];
 if(!province||!MAP[region]?.playable||(garrison<=0&&!profile?.stoutWalls))return;
 let range=CITY.range,damage=CITY.damage,shots=1;
 if(profile?.cityGuns){range+=T.cityGuns.range;damage*=T.cityGuns.damage;}
 if(profile?.gunCrews)damage*=1+Math.min(T.gunCrews.max,T.gunCrews.perGarrison*garrison);
 const fortress=province.construction?.kind==='fortress'?province.construction.level:0;
 if(fortress&&profile?.fortressBatteries)shots+=T.fortressBatteries.shots[fortress-1];
 return {range,damage,shots};
}

/** Garrison battalions of each region's owner, by region. */
export function cityGarrisons(state:Pick<GameState,'provinces'|'units'>):Uint32Array{
 const counts=new Uint32Array(MAP.length);
 for(const u of state.units){const province=state.provinces[u.province];if(province&&u.hp>0&&isRegionGarrison(u,province.owner,u.province))counts[u.province]++;}
 return counts;
}

/** The town fire of one region as its current owner would have it today. */
export function regionCityGuns(state:GameState,region:number,context:TalentContext=talentContext(state),garrison=cityGarrisons(state)[region]):CityGuns|undefined{
 const owner=state.provinces[region]?.owner??-1;
 return cityGuns(state,region,owner>=0?context.profiles[owner]:undefined,garrison);
}

export interface CityShot {region:number;owner:number;unit:Unit;damage:number}

/** Today's volley before damage: every firing town takes its nearest hostile battalions within range,
 * one shot each on distinct targets (nearer first, lower id on ties). */
export function cityShots(state:GameState,context:TalentContext=talentContext(state)):CityShot[]{
 const picks=new Map<number,{unit:Unit;distance:number}[]>(),guns=scan(state,context,0,false,(region,gun,unit,distance)=>{
  let list=picks.get(region);if(!list)picks.set(region,list=[]);
  let at=list.length;while(at>0&&(list[at-1].distance>distance||list[at-1].distance===distance&&list[at-1].unit.id>unit.id))at--;
  if(at<gun.shots){list.splice(at,0,{unit,distance});if(list.length>gun.shots)list.pop();}
  return false;
 });
 const shots:CityShot[]=[];
 for(const [region,list] of [...picks].sort((a,b)=>a[0]-b[0]))for(const {unit} of list)shots.push({region,owner:state.provinces[region].owner,unit,damage:guns[region]!.damage});
 return shots;
}

/** Whether a volley at the end of this tick could hit anyone. Within one tick a garrison may arrive and
 * troops may walk into a region, so every town counts as manned and every foreign battalion away from
 * home within `margin` (what troops can move in a tick) of its range as hostile. False means the volley
 * is empty whatever moves. */
export function cityFireLikely(state:GameState,margin:number,context:TalentContext=talentContext(state)):boolean{
 let found=false;scan(state,context,margin,true,()=>found=true);return found;
}

/** Visit every (firing town, hostile battalion within its range + `margin`) pair until `visit` returns true.
 * `anyTown` treats every town as manned and every battalion away from home as hostile to it. */
function scan(state:GameState,context:TalentContext,margin:number,anyTown:boolean,visit:(region:number,gun:CityGuns,unit:Unit,distance:number)=>boolean):(CityGuns|undefined)[]{
 const garrison=cityGarrisons(state),guns:(CityGuns|undefined)[]=new Array(MAP.length);let reach=0;
 for(const region of MAP){
  const gun=regionCityGuns(state,region.id,context,anyTown?Math.max(1,garrison[region.id]):garrison[region.id]);
  if(gun){guns[region.id]=gun;reach=Math.max(reach,gun.range+margin);}
 }
 if(!reach)return guns;
 // Towns bucketed by their centre; a battalion only meets towns in the 3×3 buckets around it.
 const cells=new Map<number,number[]>(),cell=(x:number,z:number)=>Math.floor(x/reach)*4096+Math.floor(z/reach);
 for(const region of MAP)if(guns[region.id]){const key=cell(region.center.x,region.center.z),list=cells.get(key);if(list)list.push(region.id);else cells.set(key,[region.id]);}
 const destinations=new Map(state.armies.map(army=>[army.id,army.to]));
 for(const u of state.units){
  if(u.hp<=0||u.transport?.embarked)continue;
  const destination=(u.army!==undefined?destinations.get(u.army):undefined)??u.target,here=state.provinces[u.province];
  // A battalion resting in its own region threatens no town.
  if(destination===null&&here?.owner===u.owner)continue;
  const bound=destination!==null?state.provinces[destination]?.owner:undefined,cx=Math.floor(u.x/reach),cz=Math.floor(u.z/reach);
  for(let x=cx-1;x<=cx+1;x++)for(let z=cz-1;z<=cz+1;z++)for(const region of cells.get(x*4096+z)??[]){
   const owner=state.provinces[region].owner;if(owner===u.owner)continue;
   if(!anyTown&&u.province!==region&&destination!==region&&(owner<0||bound!==owner))continue;
   const gun=guns[region]!,center=MAP[region].center,distance=(u.x-center.x)**2+(u.z-center.z)**2;
   if(distance>(gun.range+margin)**2)continue;
   if(visit(region,gun,u,distance))return guns;
  }
 }
 return guns;
}

/** Damage each battalion takes from today's volley, credited to the firing towns' owners. A shot
 * counts like a battalion's: against the target's defence and its damage reduction this tick. */
export function cityVolley(state:GameState,context:TalentContext=talentContext(state)):Map<number,{amount:number;attacker:number}>{
 const volley=new Map<number,{amount:number;attacker:number}>(),shots=cityShots(state,context);
 if(!shots.length)return volley;
 const cache=new Map<string,UnitStats>(),statsFor=(owner:number,kind:Kind)=>{const key=`${owner}:${kind}`;let value=cache.get(key);if(!value){value=stats(owner>=0?state.players[owner]:undefined,kind);cache.set(key,value);}return value;};
 const targets=[...new Set(shots.map(shot=>shot.unit))],index=new Map(targets.map((unit,i)=>[unit,i]));
 // The lanes are reused buffers: read them before anything else calls combatLanes. Massed Ranks counts every battalion.
 const lanes=combatLanes(targets,state,statsFor,context,state.units);
 for(const shot of shots){
  const i=index.get(shot.unit)!,unit=shot.unit,amount=shot.damage*100/(100+statsFor(unit.owner,unit.kind).defense)*(1-lanes.taken[i]);
  const entry=volley.get(unit.id);if(entry)entry.amount+=amount;else volley.set(unit.id,{amount,attacker:shot.owner});
 }
 return volley;
}
