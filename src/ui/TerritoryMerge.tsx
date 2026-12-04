import type {CountryAction} from '../game/countryActions.ts';
import {useEffect, useMemo, useRef} from 'react';
import {MAP} from '../game/map.ts';
import {heldGroup, mergeOptions, regionOfAtom} from '../game/territoryEconomy.ts';
import type {GameState} from '../game/types.ts';
import {plaqueLead} from '../render/provincePlaques.ts';
import {SectionRibbon} from './hud/DockPanel.tsx';
import {Icon} from './icons.tsx';
import {t, type Language} from './i18n.ts';

type Props = {
 state: GameState; selected: number; actor: number; eliminated: boolean; language: Language;
 onCommand: (command: CountryAction) => void;
 /** Opens the territory window, where members are split off. */
 onSplit: () => void;
 /** Lights a region up on the map while its merge button is pointed at (-1 clears it). */
 onPreview?: (region: number) => void;
};

/**
 * The strategic region of the selected region, in the region window: its members and one button
 * per neighbouring group you hold, each merging that group in with a single click. Other
 * countries' strategic regions list their members, so a plaque's summed garrison reads clearly.
 */
export function TerritoryMerge({state, selected, actor, eliminated, language, onCommand, onSplit, onPreview}: Props) {
 const text = (key: string) => t(language, key), grouping = state.grouping;
 const group = grouping.groups.find(candidate => candidate.id === grouping.atomToGroup[MAP[selected].code]);
 const editable = !eliminated && state.winner === null && heldGroup(state, selected, actor) !== undefined;
 const options = useMemo(() => editable ? mergeOptions(state, selected, actor) : [], [editable, state.grouping, state.provinces, selected, actor]);
 // Leaving the window, or the choices changing under the pointer, never leaves a region lit by this list.
 const previewing = useRef(false);
 const preview = (region: number) => {previewing.current = region >= 0; onPreview?.(region);};
 const choices = options.map(option => option.id).join(' ');
 useEffect(() => () => {if(previewing.current) {previewing.current = false; onPreview?.(-1);}}, [choices, onPreview]);
 if(!group || (group.atoms.length < 2 && !options.length)) return null;
 const regions = (atoms: readonly string[]) => atoms.flatMap(atom => {const id = regionOfAtom(atom); return id === undefined ? [] : [id];});
 const name = (id: number) => MAP[id].name[language === 'zh' ? 0 : 1];
 // A group is called what its map plaque says: the name of its largest region.
 const lead = (atoms: readonly string[]) => {const ids = regions(atoms); return plaqueLead(ids) ?? ids[0];};
 const merge = (ids: string[]) => {preview(-1); onCommand({type: 'mergeGroups', groups: [group.id, ...ids].sort(), expectedRevision: grouping.revision});};
 const members = regions(group.atoms), first = lead(group.atoms);
 const merged = members.length > 1;
 return <section className="province-merge" data-testid="province-merge" data-members={members.length} aria-label={text(merged ? 'strategicRegion' : 'mergeRegions')}>
  <SectionRibbon aside={merged ? text('strategicRegionSize').replace('{count}', String(members.length)) : undefined}>{text(merged ? 'strategicRegion' : 'mergeRegions')}</SectionRibbon>
  {merged && <div className="merge-members">
   <p data-testid="strategic-members">{[first, ...members.filter(id => id !== first)].map(name).join(language === 'zh' ? '、' : ', ')}</p>
   {editable && <button type="button" className="secondary merge-split" data-testid="split-strategic-region" aria-haspopup="dialog" onClick={onSplit}>{text('splitRegion')}</button>}
  </div>}
  {options.length > 0 && <div className="merge-options" role="group" aria-label={text('territoryNeighborGroups')}>
   {options.map(option => {
    const head = lead(option.atoms), label = name(head), hint = text('mergeWith').replace('{name}', label);
    return <button key={option.id} type="button" className="secondary merge-option" data-testid="merge-region" data-group={option.id} title={hint} aria-label={hint}
     onClick={() => merge([option.id])} onPointerEnter={() => preview(head)} onPointerLeave={() => preview(-1)} onFocus={() => preview(head)} onBlur={() => preview(-1)}>
     <Icon name="link" size={15}/><bdi>{label}</bdi>{option.atoms.length > 1 && <small>{option.atoms.length}</small>}
    </button>;
   })}
   {options.length > 1 && <button type="button" className="primary merge-all" data-testid="merge-all-regions" onClick={() => merge(options.map(option => option.id))}>
    <Icon name="link" size={15}/>{text('mergeAll')} ({options.reduce((total, option) => total + option.atoms.length, group.atoms.length)})
   </button>}
  </div>}
 </section>;
}
