import {BALANCE} from './balance.ts';
import {MAP,TERRITORY_TOPOLOGY,INITIAL_TERRITORY_GROUPING} from './map.ts';
import {territoryTotals,type TerritoryGroup} from './territoryGrouping.ts';
import {allocateAtomBudgets,atomCapacity,atomProductionRate,runtimeLedger,commandGrouping,reconcileRuntimeGrouping,validateRuntimeGrouping,type GroupedRuntimeState} from './territoryRuntime.ts';
import {talentProfile} from './talentEffects.ts';
import type {GameState} from './types.ts';

/** Each locked gameplay region owns one production queue with the balance.ts rate and slots.
 * Raw administrative members have no separate gameplay accounts. Dynamic
 * merge/split keeps these fixed budgets rather than minting new resources. */
export const ATOM_BUDGETS=allocateAtomBudgets(TERRITORY_TOPOLOGY,INITIAL_TERRITORY_GROUPING.groups.map(g=>g.atoms),BALANCE.regions.slots,BALANCE.regions.production);
export function regionCapacity(region:number):number{return Number.isInteger(region)&&MAP[region]?atomCapacity(ATOM_BUDGETS,MAP[region].code):0;}
/** Training slots for a region under its current owner, including Grand Garrison, Human Wave and Conscription. */
export function capacityFor(state:Pick<GameState,'players'|'provinces'>,region:number):number{
 const province=state.provinces[region],owner=state.players[province.owner],base=regionCapacity(region);
 if(!owner)return base;const profile=talentProfile(owner);
 const barracks=profile.barracksCapacity&&province.construction?.kind==='barracks'?BALANCE.talents.conscription.slots[province.construction.level-1]:0;
 return Math.floor(base*profile.capacityFactor)+profile.capacityBonus+barracks;
}
export function regionProductionRate(region:number):number{return Number.isInteger(region)&&MAP[region]?atomProductionRate(ATOM_BUDGETS,MAP[region].code):0;}
export function applyGroupingCommand(state:GroupedRuntimeState,actor:number,input:unknown){return commandGrouping(TERRITORY_TOPOLOGY,ATOM_BUDGETS,state,actor,input);}
export function reconcileGrouping(state:GroupedRuntimeState){return reconcileRuntimeGrouping(TERRITORY_TOPOLOGY,ATOM_BUDGETS,state);}
export function validGroupingState(state:Pick<GroupedRuntimeState,'grouping'|'provinces'>):boolean{return validateRuntimeGrouping(TERRITORY_TOPOLOGY,state);}
const REGION_OF_ATOM=new Map(MAP.map(p=>[p.code,p.id]));
/** The map region (province index) behind a grouping atom. */
export function regionOfAtom(atom:string):number|undefined{return REGION_OF_ATOM.get(atom);}
type GroupView=Pick<GameState,'grouping'|'provinces'>;
/** The group of `region` when `actor` holds every one of its regions, all playable: one they can merge or split. */
export function heldGroup(state:GroupView,region:number,actor:number){
 const group=MAP[region]?state.grouping.groups.find(g=>g.id===state.grouping.atomToGroup[MAP[region].code]):undefined;
 return group&&actor>=0&&group.atoms.every(atom=>{const id=REGION_OF_ATOM.get(atom);return id!==undefined&&MAP[id].playable&&state.provinces[id]?.owner===actor;})?group:undefined;
}
/** Groups bordering the held group of `region` that `actor` also holds whole, by id: each can merge with it. */
export function mergeOptions(state:GroupView,region:number,actor:number){
 const group=heldGroup(state,region,actor);if(!group)return [];
 const seen=new Set([group.id]),options:TerritoryGroup[]=[];
 for(const atom of group.atoms)for(const neighbor of MAP[REGION_OF_ATOM.get(atom)!].neighbors){
  const id=state.grouping.atomToGroup[MAP[neighbor].code];if(!id||seen.has(id))continue;
  seen.add(id);const other=heldGroup(state,neighbor,actor);if(other)options.push(other);
 }
 return options.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
export function groupTotals(state:GroupedRuntimeState,groupId:string){
 const group=state.grouping.groups.find(g=>g.id===groupId);if(!group)return null;
 return territoryTotals(TERRITORY_TOPOLOGY,runtimeLedger(TERRITORY_TOPOLOGY,ATOM_BUDGETS,state),group.atoms);
}
