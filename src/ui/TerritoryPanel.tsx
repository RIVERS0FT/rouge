import type {CountryAction} from '../game/countryActions.ts';
import {useLayoutEffect, useRef} from 'react';
import {regionGarrison, regionTroops} from '../game/capacity.ts';
import {regionCityGuns} from '../game/cityDefense.ts';
import {DT, UNITS} from '../game/content.ts';
import {constructionProductionMultiplier, fundsIncomeRate, recoveryMultiplier} from '../game/construction.ts';
import {factionColor} from '../game/factionColors.ts';
import {MAP} from '../game/map.ts';
import type {BattleStrength} from '../game/strength.ts';
import {capacityFor, regionProductionRate} from '../game/territoryEconomy.ts';
import {CITY_DEFENSE, MAX_DAMAGE_REDUCTION, STOUT_WALLS_DEFENSE, talentProfile, tradeBonus} from '../game/talentEffects.ts';
import type {GameState, Kind} from '../game/types.ts';
import {FactionSwatch} from './FactionSwatch.tsx';
import {DockPanel, Pips, SectionRibbon} from './hud/DockPanel.tsx';
import {CAPTURE_THRESHOLD} from './hud/hudModel.ts';
import {Icon} from './icons.tsx';
import {t, playerName, type Language} from './i18n.ts';
import {Tip, TipNote, TipRow, TipTitle} from './Tooltip.tsx';
import {UnitIcon} from './UnitSelection.tsx';
import {TerritoryConstruction} from './TerritoryConstruction.tsx';
import {TerritoryMerge} from './TerritoryMerge.tsx';
import {PowerBar, SideFlag, formatStrength, sideName, standing, strengthHint} from './strengthView.tsx';

type Props = {
 state: GameState; selected: number; actor: number; eliminated: boolean; language: Language; hidden?: boolean;
 /** The fight in this region, if two or more sides stand in it. */
 battle?: BattleStrength;
 onFocus: () => void; onManage: () => void; onClose: () => void; onCommand: (command: CountryAction) => void;
 /** Lights a region up on the map while a merge choice is pointed at (-1 clears it). */
 onPreview?: (region: number) => void;
 /** Opens a country's own window (its owner, or a side of the battle). */
 onCountry?: (id: number) => void;
};

/**
 * The selected region as a docked state window: name band, ownership and
 * garrison ledger, capture threat, the production queue and administration.
 * One reading order serves desktop docks and the compact bottom sheet.
 */
export function TerritoryPanel({state, selected, actor, eliminated, language, hidden = false, battle, onFocus, onManage, onClose, onCommand, onCountry, onPreview}: Props) {
 const body = useRef<HTMLDivElement>(null);
 // Either the body (wide docks) or the whole sheet (compact layouts) scrolls; start both at
 // the top for a new region and whenever the window is shown again.
 useLayoutEffect(() => {
  if(!body.current || hidden) return;
  body.current.scrollTop = 0;
  const panel = body.current.closest<HTMLElement>('.dock-panel');
  if(panel) panel.scrollTop = 0;
 }, [selected, hidden]);
 const text = (key: string) => t(language, key);
 const province = state.provinces[selected], player = state.players[actor];
 const status = province.capture > 0 ? 'contested' : battle ? 'fighting' : province.recovery > 0 ? 'recovering' : 'stable';
 const productionTime = UNITS[province.kind].train, capacity = capacityFor(state, selected);
 const garrison = regionTroops(state, province.owner, selected), rate = regionProductionRate(selected);
 const country = state.players[province.owner];
 // Mirrors the engine's steady training rate and income, including the owner's talents (Levy only while funds last).
 const profile = country ? talentProfile(country) : undefined, levy = profile?.levy && country!.funds >= 5 ? 1.5 : 1;
 const recovery = recoveryMultiplier(province.recovery, country), production = rate * constructionProductionMultiplier(province) * recovery * (profile?.trainingFactor ?? 1) * levy;
 const income = province.owner < 0 ? 0 : fundsIncomeRate(province, rate, country, tradeBonus(state, selected, country));
 const owner = province.owner < 0 ? text('neutralOwner') : playerName(language, state.players[province.owner]);
 const captor = province.captor >= 0 ? state.players[province.captor] : undefined;
 return <DockPanel id="province-panel" className="province-panel" bandClassName="province-heading" bodyRef={body} hidden={hidden}
  kicker={province.owner >= 0 && onCountry
   ? <button type="button" className="province-country province-country-link" data-testid="province-country" onClick={() => onCountry(province.owner)} title={text('openCountry')}>
    <FactionSwatch state={state} id={province.owner} language={language} className="province-country-flag"/>
    <bdi data-testid="province-owner-name">{owner}</bdi><span className="province-country-go" aria-hidden="true">›</span>
   </button>
   : <span className="province-country" data-testid="province-country">
   {province.owner < 0 ? <span className="faction-dot" style={{background: factionColor(province.owner)}} aria-hidden="true"/>
    : <FactionSwatch state={state} id={province.owner} language={language} className="province-country-flag"/>}
   <bdi data-testid="province-owner-name">{owner}</bdi>
  </span>} title={MAP[selected].name[language === 'zh' ? 0 : 1]} titleId="province-title"
  leading={<button type="button" className="icon-button" onClick={onFocus} title={text('focus')} aria-label={text('focus')}><Icon name="focus" size={18}/></button>}
  status={<div className="province-meta" data-state={status}><span className="status-dot" aria-hidden="true"/>{text(status === 'fighting' ? 'regionFighting' : status)}</div>}
  closeLabel={text('closePanel')} onClose={onClose}
  footer={<footer className="province-actions">
   <button type="button" className="secondary full territory-manage-trigger" data-testid="open-territory-management" aria-haspopup="dialog" onClick={onManage}>
    <span><Icon name="archive" size={16}/>{text('territories')}</span><span aria-hidden="true">›</span>
   </button>
  </footer>}>
  <dl className="province-summary">
   <div className="province-garrison">
    <dt><Icon name="shield" size={16}/>{text('garrison')}</dt>
    <dd data-testid="region-capacity" title={text('garrisonCapacityHint')}>{garrison}<span> / {capacity}</span></dd>
    {capacity <= 24 && <Pips value={garrison} total={capacity} className="garrison-pips"/>}
   </div>
  </dl>
  {MAP[selected].playable && <CityDefense state={state} region={selected} language={language}/>}
  {province.capture > 0 && <section className="province-capture">
   <SectionRibbon aside={captor ? <bdi>{playerName(language, captor)}</bdi> : undefined}>{text('capture')}</SectionRibbon>
   <div className="progress progress-danger" role="progressbar" aria-label={text('capture')} aria-valuemin={0} aria-valuemax={CAPTURE_THRESHOLD} aria-valuenow={Math.min(CAPTURE_THRESHOLD, province.capture)}>
    <i style={{width: `${Math.min(100, province.capture / CAPTURE_THRESHOLD * 100)}%`}}/>
   </div>
  </section>}
  {battle && <BattleSection state={state} battle={battle} actor={actor} language={language} onCountry={onCountry}/>}
  <TerritoryMerge state={state} selected={selected} actor={actor} eliminated={eliminated} language={language} onCommand={onCommand} onSplit={onManage} onPreview={onPreview}/>
  {province.owner === actor && <section className="province-production">
   <SectionRibbon aside={player.funds <= 0 ? text('trainingPausedFunds') : undefined}>{text('production')}</SectionRibbon>
   <div className="production-row">
    <span className="production-icon"><UnitIcon kind={province.kind}/></span>
    <div className="production-control">
     <label htmlFor="province-production-kind" className="visually-hidden">{text('production')}</label>
     <select id="province-production-kind" disabled={eliminated} value={province.kind} onChange={event => onCommand({type: 'production', province: selected, kind: event.target.value as Kind})}>
      {player.loadout.map(kind => <option key={kind} value={kind}>{text(kind)}</option>)}
     </select>
     <div className="production-line">
      <div className="progress" role="progressbar" aria-label={text('production')} aria-valuemin={0} aria-valuemax={productionTime} aria-valuenow={Math.min(productionTime, province.production)}>
       <i style={{width: `${Math.min(100, province.production / productionTime * 100)}%`}}/>
      </div>
      <span>{Math.floor(province.production)} / {productionTime}{text('days')}</span>
     </div>
    </div>
   </div>
  </section>}
  {province.owner >= 0 && <dl className="province-ledger">
   <Tip as="div" focusable tapToggle content={<><TipTitle aside={`+${income.toFixed(1)}${text('perDay')}`}>{text('regionIncome')}</TipTitle><TipNote>{text('incomePerDay')}</TipNote></>}>
    <dt><Icon name="coin" size={15}/>{text('regionIncome')}</dt><dd data-tone="good">+{income.toFixed(1)}{text('perDay')}</dd>
   </Tip>
   <Tip as="div" focusable tapToggle content={<><TipTitle aside={`×${production.toFixed(2)}`}>{text('productionRate')}</TipTitle>{province.recovery > 0 && <TipRow label={text('recovering')} value={`×${recovery.toFixed(2)}`} tone="bad"/>}</>}>
    <dt><Icon name="hammer" size={15}/>{text('productionRate')}</dt><dd>×{production.toFixed(2)}</dd>
   </Tip>
  </dl>}
  <TerritoryConstruction state={state} selected={selected} actor={actor} eliminated={eliminated} language={language} onCommand={onCommand}/>
 </DockPanel>;
}
/** The town's own fire and walls (cityDefense.ts): what it shoots with a garrison, and whether it is firing now. */
function CityDefense({state, region, language}: {state: GameState; region: number; language: Language}) {
 const text = (key: string) => t(language, key);
 const owner = state.provinces[region].owner, player = state.players[owner], garrison = regionGarrison(state, owner, region);
 // Silent towns still show what one battalion at home would let them fire.
 const gun = regionCityGuns(state, region, undefined, Math.max(1, garrison)), firing = garrison > 0 || Boolean(player && talentProfile(player).stoutWalls);
 const walls = Math.round(Math.min(MAX_DAMAGE_REDUCTION, CITY_DEFENSE + (player && talentProfile(player).stoutWalls ? STOUT_WALLS_DEFENSE : 0)) * 100);
 if(!gun) return null;
 const fire = text('cityFire').replace('{shots}', String(gun.shots)).replace('{damage}', String(Math.round(gun.damage)));
 return <Tip as="div" className={`province-city${firing ? ' is-firing' : ''}`} testId="province-city" focusable tapToggle
  content={<><TipTitle aside={text('cityRange').replace('{range}', String(gun.range))}>{text('cityDefense')}</TipTitle><TipNote>{text('cityDefenseTip')}</TipNote></>}>
  <span className="province-city-label"><Icon name="tower" size={15}/>{text('cityDefense')}</span>
  <span className="province-city-value">
   <span>{text('cityRange').replace('{range}', String(gun.range))}</span>
   <span data-tone={firing ? undefined : 'muted'}>{firing ? fire : text('citySilent')}</span>
   <span>{text('cityWalls').replace('{walls}', String(walls))}</span>
  </span>
 </Tip>;
}
/** The fight in this region: every side's strength share, who leads, troops and losses. */
function BattleSection({state, battle, actor, language, onCountry}: {state: GameState; battle: BattleStrength; actor: number; language: Language; onCountry?: (id: number) => void}) {
 const text = (key: string) => t(language, key);
 const day = Math.max(1, Math.floor((state.tick - battle.start) * DT) + 1);
 const own = battle.sides.find(side => side.owner === actor);
 const rival = Math.max(0, ...battle.sides.filter(side => side.owner !== actor).map(side => side.power));
 const reading = own ? standing(own.power, rival, language, 'you') : undefined;
 return <section className="province-battle" data-testid="province-battle" data-verdict={reading?.verdict}>
  <SectionRibbon aside={text('battleDays').replace('{count}', String(day))}>{text('battleSection')}</SectionRibbon>
  <Tip as="div" className="province-battle-bar" focusable tapToggle content={<><TipTitle>{text('strength')}</TipTitle><TipNote>{strengthHint(language)}</TipNote><TipNote>{text('battleStrengthHint')}</TipNote></>}>
   <PowerBar sides={battle.sides} state={state} language={language}/>
  </Tip>
  {reading && <p className="province-battle-verdict" data-testid="province-battle-verdict" data-verdict={reading.verdict}>{reading.label}</p>}
  <ol className="battle-side-list">{battle.sides.map(side => {
   const content = <>
    <SideFlag state={state} owner={side.owner} language={language} className="battle-side-flag"/>
    <bdi className="battle-side-name">{sideName(state, side.owner, language)}</bdi>
    <span className="battle-side-figures"><b>{formatStrength(side.power)}</b><small>{text('battleSideFigures').replace('{units}', String(side.units)).replace('{losses}', String(side.losses))}</small></span>
   </>;
   return <li key={side.owner} data-owner={side.owner} data-self={side.owner === actor}>
    {side.owner >= 0 && onCountry ? <button type="button" className="battle-side-row" onClick={() => onCountry(side.owner)} title={text('openCountry')}>{content}</button>
     : <div className="battle-side-row">{content}</div>}
   </li>;
  })}</ol>
 </section>;
}
