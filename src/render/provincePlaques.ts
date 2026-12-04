import {isRegionGarrison} from '../game/capacity.ts';
import {MAP} from '../game/map.ts';
import type {GameState, Vec2} from '../game/types.ts';
import {regionMoments, type RegionMoments} from './countryLabels.ts';

type PlaqueRegion = {id:number;code:string;visible:boolean;playable:boolean;name:readonly [string,string];center:Vec2};
export type PlaqueTerritory = {id:number;members:number[];anchor:Vec2;name:readonly [string,string]};

let geometry:{moments:RegionMoments;areas:readonly number[]}|undefined;
/** Land moments and areas of every map region, worked out once for the map and the panels. */
export function mapRegionGeometry(){
 if(!geometry){const moments=regionMoments(MAP);geometry={moments,areas:moments.map(parts=>parts.reduce((area,part)=>area+part.area,0))};}
 return geometry;
}
/** Whether `id` rather than `lead` names a plaque: the larger area, the lower id on ties. */
const leads=(id:number,lead:number,areas:readonly number[])=>areas[id]>areas[lead]||(areas[id]===areas[lead]&&id<lead);
/** The member whose name and anchor stand for a group on the map: its largest visible, playable region. */
export function plaqueLead(members:Iterable<number>,areas:readonly number[]=mapRegionGeometry().areas):number|undefined{
 let lead:number|undefined;
 for(const id of members)if(MAP[id]?.visible&&MAP[id].playable&&(lead===undefined||leads(id,lead,areas)))lead=id;
 return lead;
}

/** Keep the anchor on the largest playable member; its map anchor is already
 * inside the region, even when the merged outline is concave or has islands. */
export function plaqueTerritories(regions:readonly PlaqueRegion[],grouping:GameState['grouping'],areas:readonly number[]):PlaqueTerritory[] {
 const byGroup=new Map<string,PlaqueTerritory>();
 for(const region of regions){
  if(!region.visible||!region.playable)continue;
  const {id,code,center:anchor,name}=region,group=grouping.atomToGroup[code]??`region:${id}`,territory=byGroup.get(group);
  if(!territory){byGroup.set(group,{id,members:[id],anchor,name});continue;}
  territory.members.push(id);
  if(leads(id,territory.id,areas)){
   territory.id=id;territory.anchor=anchor;territory.name=name;
  }
 }
 return [...byGroup.values()];
}

/** Same garrison predicate as the details panel. Count all regions in one pass. */
export function plaqueGarrisons(state:Pick<GameState,'provinces'|'units'>):Uint32Array {
 const counts=new Uint32Array(state.provinces.length);
 for(const unit of state.units){
  const province=state.provinces[unit.province];
  if(province&&isRegionGarrison(unit,province.owner,province.id))counts[province.id]++;
 }
 return counts;
}
