import type {CountryAction} from '../game/countryActions.ts';
import {useEffect,useMemo,useState} from 'react';
import {MAP} from '../game/map.ts';
import {heldGroup,mergeOptions,regionOfAtom} from '../game/territoryEconomy.ts';
import type {TerritoryGrouping} from '../game/territoryGrouping.ts';
import type {GameState} from '../game/types.ts';
import {plaqueLead} from '../render/provincePlaques.ts';
import {t,type Language} from './i18n.ts';
export function TerritoryManagement({state,grouping,selected,actor,eliminated,language,onCommand}:{state:GameState;grouping:TerritoryGrouping;selected:number;actor:number;eliminated:boolean;language:Language;onCommand:(command:CountryAction)=>void}){
 const text=(key:string)=>t(language,key),code=MAP[selected]?.code,groupId=grouping.atomToGroup[code];
 const group=useMemo(()=>grouping.groups.find(g=>g.id===groupId),[grouping,groupId]),[merge,setMerge]=useState<string[]>([]),[split,setSplit]=useState<string[]>([]);
 // Choices reset when this group's members change, not when another country regroups elsewhere.
 const membership=group?.atoms.join(' ')??'';
 useEffect(()=>{setMerge([]);setSplit([]);},[groupId,membership]);
 const editable=Boolean(group&&heldGroup(state,selected,actor)&&!eliminated&&state.winner===null);
 const eligible=useMemo(()=>group?mergeOptions(state,selected,actor):[],[group,grouping,state.provinces,selected,actor]),eligibleIds=new Set(eligible.map(g=>g.id));
 const chosen=merge.filter(id=>eligibleIds.has(id));
 const canMerge=editable&&chosen.length>0;
 const splittable=(group?.atoms.length??0)>1;
 const canSplit=editable&&splittable&&split.length>0&&split.length<(group?.atoms.length??0)&&split.every(id=>group?.atoms.includes(id));
 const name=(id:string)=>{const i=regionOfAtom(id);return i===undefined?id:MAP[i].name[language==='zh'?0:1];};
 // A group is called what its map plaque says: the name of its largest region.
 const lead=(atoms:readonly string[])=>{const ids=atoms.flatMap(atom=>{const i=regionOfAtom(atom);return i===undefined?[]:[i];}),i=plaqueLead(ids);return i===undefined?name(atoms[0]):MAP[i].name[language==='zh'?0:1];};
 const toggle=(ids:string[],id:string)=>ids.includes(id)?ids.filter(x=>x!==id):[...ids,id];
 return <section className="territory-management" data-testid="territory-management" data-revision={grouping.revision}>
  {!group?<p role="status">{text('territoryUnavailable')}</p>:<>
   <h3>{text('territoryCurrentGroup')} · {lead(group.atoms)}</h3>
   {!editable&&<p role="status">{text(eliminated?'error.eliminated':'territoryReadOnly')}</p>}
   <fieldset disabled={!editable||!splittable}><legend>{text('territoryAtoms')} ({group.atoms.length})</legend>
    {!splittable&&<p data-testid="territory-split-explanation">{text('territoryPreprocessingLocked')}</p>}
    <div className="territory-atom-list" data-testid="territory-atom-list">{group.atoms.map(id=><label key={id}><input type="checkbox" data-testid="territory-split-atom" value={id} checked={split.includes(id)} onChange={()=>setSplit(toggle(split,id))}/><span>{name(id)}</span></label>)}</div>
    <button className="secondary" data-testid="split-territory-group" disabled={!canSplit} onClick={()=>{if(canSplit)onCommand({type:'splitGroup',group:group.id,atoms:[...split].sort(),expectedRevision:grouping.revision});}}>{text('territorySplit')} ({split.length}/{group.atoms.length})</button>
   </fieldset>
   <fieldset disabled={!editable}><legend>{text('territoryNeighborGroups')}</legend>
    {!eligible.length&&<p>{text('territoryNoNeighbors')}</p>}
    <div className="territory-neighbor-list">{eligible.map(g=><div className="territory-neighbor" key={g.id}><label><input type="checkbox" data-testid="territory-merge-neighbor" value={g.id} checked={chosen.includes(g.id)} onChange={()=>setMerge(toggle(chosen,g.id))}/><span>{lead(g.atoms)} · {g.atoms.length} {text('territoryAtomCount')}</span></label><details><summary>{text('territoryAllNames')}</summary><ul>{g.atoms.map(id=><li key={id}>{name(id)} </li>)}</ul></details></div>)}</div>
    <button className="primary" data-testid="merge-territory-groups" disabled={!canMerge} onClick={()=>{if(canMerge)onCommand({type:'mergeGroups',groups:[group.id,...chosen].sort(),expectedRevision:grouping.revision});}}>{text('territoryMerge')} ({chosen.length+1})</button>
   </fieldset>
  </>}
 </section>;
}
