import {leaderAppearances,type CommanderAppearance} from '../game/portrait.ts';
import {countryActions, type CountryAction} from '../game/countryActions.ts';
import {dispatchFraction} from '../platform/dispatchPreference.ts';
import {EMPTY_FORCE_SELECTION,type MapForceSelection} from '../render/mapInput.ts';
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {LEADERS} from '../game/content.ts';
import {createGame, isEliminated} from '../game/engine.ts';
import {factionColor} from '../game/factionColors.ts';
import type {Flag} from '../game/flags.ts';
import {MAP} from '../game/map.ts';
import {decodeSave, encodeSave, MAX_SAVE_BYTES, type SaveInfo} from '../game/save.ts';
import {browserSaves} from '../platform/browserSaves.ts';
import {getSpawnCapacity, makeAISetups} from '../game/spawns.ts';
import {formedBuilds} from '../game/talentBuilds.ts';
import type {GameState, Kind, Leader, PlayerSetup, Result} from '../game/types.ts';
import {api, configureRoom, createRoom, hasRoomServer, joinRoom, kickPlayer, localSession, preloadLocalSession, releaseRoom, remoteSession, steamInvites, type RoomInfo, type Seat, type Session, type Ticket} from '../platform/session.ts';
import type {WorldRenderer} from '../render/WorldRenderer.ts';
import {armyViews} from '../render/armyViews.ts';
import {CommanderPortrait} from './CommanderHud.tsx';
import {EliminationBody, VictoryOverlay} from './dialogs/ResultDialogs.tsx';
import {SavesView} from './dialogs/SavesView.tsx';
import {SettingsGeneral} from './dialogs/SettingsDialog.tsx';
import {SetupDialog, validCount, type SetupMode} from './dialogs/SetupDialog.tsx';
import {TalentsDialog} from './dialogs/TalentsDialog.tsx';
import {FlagEditor} from './Flag.tsx';
import {Clock} from './hud/Clock.tsx';
import {CommandRail, type Dock} from './hud/CommandRail.tsx';
import {factionFocusRegion, factionSummaries, ownedRegions} from './hud/hudModel.ts';
import {MapSearch, type MapSearchHandle} from './hud/MapSearch.tsx';
import {MilitaryPanel} from './hud/MilitaryPanel.tsx';
import {NationsPanel} from './hud/NationsPanel.tsx';
import {Outliner} from './hud/Outliner.tsx';
import {TopBar} from './hud/TopBar.tsx';
import {Icon} from './icons.tsx';
import {t, timeLabel, type Language} from './i18n.ts';
import {InputDeviceTracker, type PointerIntent} from './inputDevice.ts';
import {LeaderBust, preloadPortraits} from './LeaderBust.tsx';
import {LobbyStage} from './LobbyStage.tsx';
import {Lobby, type InviteNotice} from './Lobby.tsx';
import {ModalDialog} from './ModalDialog.tsx';
import {SessionLifetime} from './SessionLifetime.tsx';
import {loadSetupPreferences, saveSetupPreferences} from './setupPreferences.ts';
import {LanguageSwitch, StartMenu, storedLanguage, type StartAction} from './StartMenu.tsx';
import {talentSelectionStatus} from './talentSelection.ts';
import {loadCodex, saveCodex} from './talentText.tsx';
import {TerritoryManagement} from './TerritoryManagement.tsx';
import {TerritoryPanel} from './TerritoryPanel.tsx';
import {CountryPanel} from './CountryPanel.tsx';
import {battleStrengths, countryStrengths} from '../game/strength.ts';
import {World} from './World.tsx';

type Modal = SetupMode | 'playerLeader' | 'playerFlag' | 'saves' | 'talents' | 'settings' | 'territories';
const isSetup = (modal: Modal | null): modal is SetupMode => modal === 'setupSolo' || modal === 'setupLan' || modal === 'setupJoin';
const TICKET_KEY = 'rouge.ticket.ne-admin1-groups.v1';
// Fast Refresh replaces this set; resume a new worker from the current snapshot
// so changes to simulation dependencies also reach an already running match.
const developmentSessions = new WeakSet<Session>();
/** Compact layouts narrow the desktop HUD and open side panels on demand. Keep in sync with compact.css. */
export const COMPACT_QUERY = '(max-width: 800px), (max-width: 1000px) and (max-height: 500px), (pointer: coarse) and (max-height: 560px)';

function useCompactLayout(): boolean {
 const [compact, setCompact] = useState(() => typeof matchMedia === 'function' && matchMedia(COMPACT_QUERY).matches);
 useEffect(() => {
  if(typeof matchMedia !== 'function') return;
  const query = matchMedia(COMPACT_QUERY), update = () => setCompact(query.matches);
  query.addEventListener('change', update); update();
  return () => query.removeEventListener('change', update);
 }, []);
 return compact;
}
function initialRegion(state: GameState, actor: number): number {
 const occupied = new Set(state.units.filter(u => u.owner === actor && u.target === null && !u.transport?.embarked).map(u => u.province));
 return state.provinces.find(p => p.owner === actor && occupied.has(p.id))?.id ?? state.provinces.find(p => p.owner === actor)?.id ?? 0;
}
function storedTicket(): Ticket | null {
 try {const x = JSON.parse(sessionStorage.getItem(TICKET_KEY) ?? 'null'); return x && typeof x.code === 'string' && typeof x.token === 'string' && Number.isInteger(x.actor) ? x : null;}
 catch {return null;}
}

export function App({initialAction = null, initialFocus = null, initialLanguage}: {initialAction?: StartAction | null; initialFocus?: string | null; initialLanguage?: Language} = {}) {
 const compact = useCompactLayout();
 const [inputDevice, setInputDevice] = useState<'touch' | 'mouse'>('mouse');
 const [language, setLanguage] = useState<Language>(initialLanguage ?? storedLanguage);
 const [screen, setScreen] = useState<'menu' | 'game' | 'lobby'>('menu');
 const [modal, setModal] = useState<Modal | null>(initialAction === 'resumeLan' || initialAction === 'createGame' ? null : initialAction);
 const [settingsPage, setSettingsPage] = useState<'general' | 'saves'>('general');
 const [dock, setDock] = useState<Dock | null>(null);
 const [outlinerOpen, setOutlinerOpen] = useState(() => !(typeof matchMedia === 'function' && matchMedia(COMPACT_QUERY).matches));
 const [spectating, setSpectating] = useState(false);
 const [localStarting, setLocalStarting] = useState(false);
 const [pendingTalent, setPendingTalent] = useState<string | null>(null);
 const seenTalentRound = useRef<string | null>(null);
 const [codex, setCodex] = useState<string[]>(loadCodex);
 const [forces, setForces] = useState<MapForceSelection>(EMPTY_FORCE_SELECTION);
 // The country shown in the country window (yours unless another one was opened).
 const [country, setCountry] = useState(0);
 const [game, setGame] = useState<GameState | null>(null), [actor, setActor] = useState(0), [selected, setSelected] = useState(0);
 const [preferences] = useState(() => loadSetupPreferences());
 const [soloAICount, setSoloAICount] = useState('2'), [roomAICount, setRoomAICount] = useState('0'), [lobbyAI, setLobbyAI] = useState('0');
 const [leader, setLeader] = useState<Leader>(preferences.leader), [loadout, setLoadout] = useState<Kind[]>(['infantry']), [name, setName] = useState<string | null>(null);
 const [flag, setFlag] = useState<Flag>(preferences.flag);
 const [appearance,setAppearance]=useState<CommanderAppearance|undefined>(preferences.appearance);
 const [customTab,setCustomTab]=useState(Boolean(preferences.appearance));
 const [draft,setDraft]=useState<CommanderAppearance>(appearance??leaderAppearances[leader]);
 const directAppearance=useRef(false);
 const [paused, setPaused] = useState(false), [speed, setSpeed] = useState(1), [toast, setToast] = useState('');
 const [saves, setSaves] = useState<SaveInfo[]>([]), [saveName, setSaveName] = useState(''), [code, setCode] = useState('');
 const [room, setRoom] = useState<RoomInfo | null>(null), [ticket, setTicket] = useState<Ticket | null>(storedTicket);
 // Create game opens the lobby on this device: your seat and the AI count, started locally. Inviting
 // someone turns it into a LAN room on the game's server; inviteNotice says why that has not happened.
 const [localLobby, setLocalLobby] = useState(false), [inviteNotice, setInviteNotice] = useState<InviteNotice | null>(null);
 // Each lobby, campaign or room entered: an invitation still opening a room is dropped once the player moved on.
 const lobbyEpoch = useRef(0);
 // A Steam invitation accepted outside the game (Windows client) names a room to join.
 const [steamInvite, setSteamInvite] = useState<string | null>(null);
 const [network, setNetwork] = useState<'connected' | 'reconnecting'>('connected'), [busy, setBusy] = useState(false);
 const creating = useRef(false);
 const session = useRef<Session | null>(null), world = useRef<WorldRenderer | null>(null), latest = useRef<GameState | null>(null), autoTick = useRef(0), leaving = useRef(false);
 const mapSearch = useRef<MapSearchHandle>(null);
 const compactRef = useRef(compact), selectedRef = useRef(selected);
 latest.current = game; compactRef.current = compact; selectedRef.current = selected;
 const factionCapacity = useMemo(() => getSpawnCapacity(), []);
 const preview = useMemo(() => createGame([
  {name: 'North', leader: 'warden', loadout: ['infantry']}, {name: 'East', leader: 'vanguard', loadout: ['infantry']},
  {name: 'South', leader: 'steward', loadout: ['infantry']}, {name: 'West', leader: 'warden', loadout: ['infantry']},
 ]), []);
 const text = (key: string) => t(language, key), state = game ?? preview, player = game?.players[actor], province = game?.provinces[selected];
 const setupMaxAI = factionCapacity - 1;
 const eliminated = Boolean(game && isEliminated(game, actor)), showDefeat = eliminated && !spectating && game?.winner === null;
 const commanderName = name ?? text('yourName');
 // The local lobby's room is derived from your own setup, so the deployment and commander editors show at once.
 const lobbyRoom = useMemo<RoomInfo | null>(() => localLobby ? {code: '', host: 0, started: false, aiCount: Number(soloAICount) || 0, capacity: factionCapacity, minPlayers: 1, onlineHumans: 1,
  seats: [{id: 0, connected: true, name: commanderName, flag, leader, loadout, ...(appearance ? {appearance} : {})}]} : room,
  [localLobby, soloAICount, factionCapacity, commanderName, flag, leader, loadout, appearance, room]);
 const lobbyMaxAI = Math.max(0, (lobbyRoom?.capacity ?? factionCapacity) - (lobbyRoom?.seats.length ?? 1));
 // Nobody else joined: the campaign runs on this device and needs at least one AI opponent.
 const lobbyAlone = localLobby || Boolean(room && room.seats.length <= 1), lobbyMinAI = lobbyAlone ? 1 : 0;
 const solo = session.current?.mode === 'solo';
 const factions = useMemo(() => game ? factionSummaries(game) : [], [game]);
 const regions = useMemo(() => game ? ownedRegions(game, actor) : [], [game, actor]);
 const armyList = useMemo(() => game ? armyViews(game) : [], [game]);
 const owned = factions.find(faction => faction.id === actor)?.territory ?? 0;
 // Strength figures are only worked out while a window shows them.
 const strengths = useMemo(() => game && dock === 'country' ? countryStrengths(game) : [], [game, dock]);
 const countryBattles = useMemo(() => game && dock === 'country'
  ? battleStrengths(game, battle => battle.sides.some(side => side.owner === country)).filter(battle => battle.sides.some(side => side.owner === country)) : [], [game, dock, country]);
 const regionBattle = useMemo(() => game && dock === 'region' && MAP[selected] ? battleStrengths(game, battle => battle.region === selected)[0] : undefined, [game, dock, selected]);

 const notifyResult = (result: Result) => {if(!result.ok) {setPendingTalent(null); pendingMerge.current = null; setToast(text(`error.${result.error}`));}};
 // A merge the player ordered is confirmed once its regions share one group; a failure reports its own error.
 const pendingMerge = useRef<{atoms: string[]; revision: number; at: number} | null>(null);
 useEffect(() => {
  const pending = pendingMerge.current, grouping = game?.grouping;
  if(!pending || !grouping || grouping.revision <= pending.revision) return;
  const group = grouping.atomToGroup[pending.atoms[0]];
  if(pending.atoms.every(atom => grouping.atomToGroup[atom] === group)) {
   pendingMerge.current = null;
   setToast(text('mergeDone').replace('{count}', String(grouping.groups.find(candidate => candidate.id === group)?.atoms.length ?? pending.atoms.length)));
  } else if(performance.now() - pending.at > 5000) pendingMerge.current = null;
 }, [game?.grouping]);
 const previewRegion = useCallback((region: number) => world.current?.previewRegion(region), []);
 const report = (error: unknown) => setToast(text(`error.${error instanceof Error ? error.message : 'generic'}`));
 // Before paint: the lobby enables the AI stepper in the same commit, so a count typed
 // as soon as it unlocks is never overwritten by this sync.
 useLayoutEffect(() => setLobbyAI(String(lobbyRoom?.aiCount ?? 0)), [lobbyRoom?.aiCount]);
 useEffect(() => steamInvites(setSteamInvite), []);
 // Join game opens on the invitation's room; a running campaign is not interrupted.
 useEffect(() => {
  if(!steamInvite) return;
  setSteamInvite(null);
  if(screen === 'game') {setToast(text('steamInviteBusy')); return;}
  setCode(steamInvite); initialFocusRef.current = 'join-game'; setModal('setupJoin');
 }, [steamInvite]);
 useEffect(() => {if(eliminated) {setModal(null); setPendingTalent(null);}}, [eliminated]);
 useEffect(() => {
  if(!game||(!forces.armies.length&&!forces.regions.length))return;
  const ownArmies=new Set(game.armies.filter(a=>a.owner===actor).map(a=>a.id));
  const armies=forces.armies.filter(id=>ownArmies.has(id)),regions=forces.regions.filter(id=>game.provinces[id]?.owner===actor);
  if(armies.length!==forces.armies.length||regions.length!==forces.regions.length)setForces({armies,regions});
 }, [game,forces,actor]);
 // A sample build counts as discovered once this country's talents form it in any campaign.
 useEffect(() => {
  if(!player) return;
  const found = formedBuilds(player.talents).filter(id => !codex.includes(id));
  if(!found.length) return;
  const next = [...codex, ...found];
  setCodex(next); saveCodex(next);
  setToast(text('codexDiscovered').replace('{name}', found.map(id => text(`build.${id}`)).join(language === 'zh' ? '、' : ', ')));
 }, [player?.talents]);
 useEffect(() => {
  const tracker = new InputDeviceTracker();
  const pointer = (event: PointerEvent) => setInputDevice(tracker.pointer(event as PointerEvent & PointerIntent, performance.now()));
  const keyboard = (event: KeyboardEvent) => {
   const target = event.target, editing = target instanceof HTMLElement && (target.isContentEditable || Boolean(target.closest('input,textarea,select,[contenteditable]')));
   setInputDevice(tracker.key(event.key, editing));
  };
  document.addEventListener('pointerdown', pointer, true); document.addEventListener('keydown', keyboard, true);
  return () => {document.removeEventListener('pointerdown', pointer, true); document.removeEventListener('keydown', keyboard, true);};
 }, []);
 // Docks are not modal: the map stays live beside them. Only dialogs block map input.
 useEffect(() => {world.current?.setInputContext(screen === 'game' && !localStarting && !modal && !showDefeat && game?.winner === null ? 'game' : 'blocked');}, [screen, localStarting, modal, showDefeat, game?.winner]);
 useEffect(() => {document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'; document.title = text('title'); try {localStorage.setItem('rouge.language', language);} catch {/* Language still works without storage. */}}, [language]);
 useEffect(() => {if(!toast) return; const id = setTimeout(() => setToast(''), 4500); return () => clearTimeout(id);}, [toast]);
 // Entering a compact layout closes the side panels; widening restores the region dock and outliner.
 const previousCompact = useRef(compact);
 useEffect(() => {
  if(previousCompact.current === compact) return;
  previousCompact.current = compact;
  setDock(compact ? null : selectedRef.current >= 0 ? 'region' : null);
  setOutlinerOpen(!compact);
 }, [compact]);

 async function refreshSaves() {try {setSaves(await browserSaves.list());} catch {setToast(text('saveFailed'));}}
 function showSaves() {refreshSaves(); setModal('saves');}
 function openSettings() {setSettingsPage('general'); setModal('settings');}
 function openSettingsSaves() {refreshSaves(); setSettingsPage('saves');}
 useEffect(() => {
  const status = talentSelectionStatus(player, pendingTalent);
  if(status !== 'waiting') {setPendingTalent(null); if(status === 'done') setModal(current => current === 'talents' ? null : current);}
 }, [pendingTalent, player?.talents, player?.drafts, player?.choices]);
 const appearanceOrigin = useRef<SetupMode>('setupSolo');
 const initialFocusRef = useRef(initialFocus);
 function restoreFocus(testId: string | null) {
  if(!testId) return;
  // After the closing window's own focus handling: normally the next frame, but a busy GPU (a 3D
  // lobby loading behind the dialog, software rendering) can hold frames back for seconds.
  let done = false;
  const restore = () => {
   if(done) return;
   done = true; cancelAnimationFrame(frame); clearTimeout(timer);
   const active = document.activeElement, target = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
   // Never steal focus from a field the player has already started typing into, nor from a window
   // opened in the meantime: focus is never pulled behind it.
   if(!target || active?.matches('input,select,textarea,[contenteditable="true"]')) return;
   const opened = active?.closest('[role="dialog"]');
   if(opened && !opened.contains(target)) return;
   target.focus({preventScroll: true});
  };
  const frame = requestAnimationFrame(restore), timer = setTimeout(restore, 100);
 }
 function openAppearance(next: 'playerLeader' | 'playerFlag') {directAppearance.current=false; if(isSetup(modal)) appearanceOrigin.current = modal; if(next==='playerLeader'){setDraft(appearance??leaderAppearances[leader]);setCustomTab(Boolean(appearance));} setModal(next);}
 function closeModal() {
  if(modal==='playerLeader' && directAppearance.current){directAppearance.current=false;setModal(null);restoreFocus('lobby-customize');return;}
  if(modal === 'playerLeader' || modal === 'playerFlag') {setModal(appearanceOrigin.current); restoreFocus(modal === 'playerLeader' ? 'edit-player-leader' : 'edit-player-flag');}
  else {setModal(null); restoreFocus(initialFocusRef.current); initialFocusRef.current = null;}
 }
 const initialized = useRef(false);
 useEffect(() => {
  if(initialized.current) return;
  initialized.current = true;
  preloadLocalSession(); preloadPortraits();
  if(initialAction === 'resumeLan' && ticket) connect(ticket);
  if(initialAction === 'createGame') void createFromMenu();
  if(!initialAction) {restoreFocus(initialFocusRef.current); initialFocusRef.current = null;}
 }, []);
 // The settings menu pauses only the local simulation, without changing the user's pause intent.
 useEffect(() => {
  if(screen !== 'game' || session.current?.mode !== 'solo') return;
  if(import.meta.env.DEV && !developmentSessions.has(session.current) && latest.current) {
   session.current.dispose();
   session.current = localSession(latest.current, setGame, notifyResult);
   developmentSessions.add(session.current); session.current.speed?.(speed);
  }
  session.current.pause?.(paused || modal === 'settings');
 }, [paused, modal, screen]);
 async function saveCurrent(id: string | null, displayName: string): Promise<boolean> {
  const snapshot = latest.current;
  if(!snapshot || session.current?.mode !== 'solo') return false;
  try {
   if(id===null) await browserSaves.auto(snapshot, displayName);
   else {await browserSaves.write(id, snapshot, displayName); setToast(text('saveSuccess')); void refreshSaves();}
   return true;
  }
  catch(error) {setToast(text(error instanceof Error && error.message === 'invalidSave' ? 'saveInvalidState' : 'saveFailed')); return false;}
 }
 useEffect(() => {if(game && session.current?.mode === 'solo' && game.tick - autoTick.current >= 1200) {autoTick.current = game.tick; saveCurrent(null, text('autosave'));}}, [game?.tick]);
 useEffect(() => {if(screen === 'game' || screen === 'menu') world.current?.view('strategic');}, [screen, actor]);
 function resetHud(region: number) {setForces(EMPTY_FORCE_SELECTION);setDock(!compactRef.current && region >= 0 ? 'region' : null); setOutlinerOpen(!compactRef.current);}
 function cancelLocalStart() {session.current?.dispose(); session.current = null; setLocalStarting(false); setGame(null); setScreen(localLobby ? 'lobby' : 'menu'); setModal(null);}
 function launchLocal(value: GameState) {
  lobbyEpoch.current++;
  const region = initialRegion(value, 0);
  setSpectating(false); setPendingTalent(null); session.current?.dispose(); setActor(0); setGame(value); setSelected(region); resetHud(region);
  setScreen('game'); setModal(null); setPaused(false); setSpeed(1); setLocalStarting(true); autoTick.current = value.tick;
  let initialized = false;
  try {
   session.current = localSession(value, next => {if(!initialized) setLocalLobby(false); initialized = true; setGame(next); setLocalStarting(false);}, result => {if(!result.ok && !initialized) cancelLocalStart(); notifyResult(result);});
   developmentSessions.add(session.current);
  } catch(error) {cancelLocalStart(); report(error);}
 }
 useEffect(() => {saveSetupPreferences({leader, flag, appearance});}, [leader, flag, appearance]);
 function setup(): PlayerSetup {return {name: commanderName.trim(), leader, flag, loadout, ...(appearance?{appearance}:{})};}
 function startSolo(aiCount = soloAICount) {
  if(!validCount(aiCount, 1, setupMaxAI)) return;
  try {const seed = crypto.getRandomValues(new Uint32Array(1))[0]; const campaign = createGame([setup(), ...makeAISetups(Number(aiCount), seed)], seed, crypto.randomUUID());
   leaveRoomForLocal();
   launchLocal(campaign);}
  catch(error) {report(error);}
 }
 /** A campaign started (or loaded) from a LAN room nobody joined runs here; the room is left behind. */
 function leaveRoomForLocal() {if(screen === 'lobby' && !localLobby) {forgetTicket(); setRoom(null); releaseRoom();}}
 function startFromLobby() {
  if(localLobby) startSolo();
  else if(lobbyAlone && room) startSolo(String(room.aiCount));
  else void beginMatch();
 }
 function connect(next: Ticket) {
  lobbyEpoch.current++;
  setSpectating(false); setPendingTalent(null); session.current?.dispose(); setTicket(next); setLocalLobby(false); setInviteNotice(null);
  try {sessionStorage.setItem(TICKET_KEY, JSON.stringify(next));} catch {/* Reconnection still works in this tab. */}
  setGame(null); setActor(next.actor); setRoom(null); setScreen('lobby'); setModal(null); setNetwork('reconnecting');
  let initialized = false, seat = next.actor, own: Session | null = null;
  own = session.current = remoteSession(next, value => {
   setGame(value); setScreen('game');
   if(!initialized) {const region = initialRegion(value, seat); setModal(null); setSelected(region); resetHud(region); initialized = true;}
  }, setRoom, setNetwork, notifyResult, {
   // Seats after a removed player move up: this player's seat, and later country, follow.
   onSeat: actor => {
    seat = actor; setActor(actor);
    setTicket(current => {
     if(!current || current.code !== next.code) return current;
     const moved = {...current, actor};
     try {sessionStorage.setItem(TICKET_KEY, JSON.stringify(moved));} catch {/* The session keeps the new seat. */}
     return moved;
    });
   },
   onKicked: () => {if(session.current === own) removedFromRoom();},
  });
 }
 /** The host removed this player: back to the menu, leaving the room's Steam lobby as well. */
 function removedFromRoom() {
  lobbyEpoch.current++;
  session.current?.dispose(); session.current = null; releaseRoom(); forgetTicket();
  setGame(null); setRoom(null); setScreen('menu'); setModal(null); setToast(text('kickedFromRoom'));
 }
 async function kickFromRoom(seat: Seat) {
  if(!ticket || busy || !window.confirm(text('kickConfirm').replace('{name}', seat.name))) return;
  setBusy(true);
  try {setRoom(await kickPlayer(ticket, seat.id));} catch(error) {report(error);} finally {setBusy(false);}
 }
 /** Create game: the lobby on this device, with no room code or server until someone is invited. */
 function createFromMenu() {
  if(!validCount(soloAICount, 1, setupMaxAI)) setSoloAICount('2');
  lobbyEpoch.current++;
  setLocalLobby(true); setInviteNotice(null); setRoom(null); setScreen('lobby'); setModal(null);
 }
 /** Inviting opens a LAN room with the lobby's settings on the game's server, or says why it cannot. */
 async function inviteFromLobby() {
  if(!localLobby || creating.current) return;
  creating.current = true; setBusy(true); setInviteNotice('checking');
  const epoch = lobbyEpoch.current, current = () => epoch === lobbyEpoch.current;
  try {
   if(!await hasRoomServer().catch(() => false)) {if(current()) setInviteNotice('offline'); return;}
   const player = setup(), seats = lobbyRoom;
   const ticket = await createRoom({...player, name: player.name || text('yourName')}, Number(soloAICount));
   // Left the lobby meanwhile: the unclaimed room is never listed (its host is not connected) and expires.
   if(!current()) return;
   connect(ticket);
   // Keep the lobby's seats on stage until the room's own stream reports them.
   if(seats) setRoom({...seats, minPlayers: 2});
  } catch(error) {if(current()) setInviteNotice(`error.${error instanceof Error && error.message !== 'serverOffline' ? error.message : 'serverOffline'}`);}
  finally {creating.current = false; setBusy(false);}
 }
 function openLobbyArchives() {initialFocusRef.current = 'open-saves'; showSaves();}
 async function applyRoomDeployment() {
  if(!ticket || localLobby || !validCount(roomAICount, lobbyMinAI, lobbyMaxAI)) return;
  setBusy(true);
  try {setRoom(await configureRoom(ticket, Number(roomAICount), setup())); setModal(null);}
  catch(error) {report(error);} finally {setBusy(false);}
 }
 async function joinListedRoom() {
  setBusy(true);
  try {connect(await joinRoom(code, setup()));}
  catch(error) {report(error); if(error instanceof Error && (error.message === 'roomMissing' || error.message === 'roomClosed')) setCode('');}
  finally {setBusy(false);}
 }
 async function applyCommander(draft:CommanderAppearance) {
  if(directAppearance.current&&!localLobby){
   if(!ticket||busy)return;
   setBusy(true);
   try{setRoom(await api('/rooms/'+ticket.code+'/appearance',{appearance:draft},ticket.token));}
   catch(error){report(error);return;}finally{setBusy(false);}
  }
  setAppearance(draft);closeModal();
 }
 async function changeRoomAI(aiCount: number) {if(!ticket) return; setBusy(true); try {setRoom(await configureRoom(ticket, aiCount));} catch(error) {report(error);} finally {setBusy(false);}}
 async function beginMatch() {if(!ticket) return; setBusy(true); try {await api(`/rooms/${ticket.code}/start`, {}, ticket.token);} catch(error) {report(error);} finally {setBusy(false);}}
 function issue(command: CountryAction) {
  if(localStarting) return; if(eliminated) {notifyResult({ok: false, error: 'eliminated'}); return;}
  if(command.type === 'mergeGroups' && game) {
   const chosen = new Set(command.groups);
   pendingMerge.current = {atoms: game.grouping.groups.filter(group => chosen.has(group.id)).flatMap(group => group.atoms), revision: game.grouping.revision, at: performance.now()};
  }
  session.current?.command(command);
 }
 function selectProvince(id: number, attack: boolean) {
  if(screen !== 'game' || localStarting) return;
  if(attack) {
   if(eliminated || !MAP[id]) return;
   if(forces.armies.length||forces.regions.length){
    const sources=forces.regions.filter(region=>region!==id&&game?.provinces[region].owner===actor);
    if(forces.armies.length||sources.length)issue(countryActions.moveForces(forces.armies,sources,id,dispatchFraction()));
    return;
   }
   if(!MAP[selected]) return; issue(countryActions.march(selected,id,dispatchFraction()));
  }
  else if(id === -1) {setForces(EMPTY_FORCE_SELECTION); setSelected(-1); setDock(current => current === 'region' ? null : current);}
  else if(MAP[id]) {setForces(EMPTY_FORCE_SELECTION); setSelected(id); if(!compactRef.current) setDock('region');}
 }
 function selectForces(selection:MapForceSelection){
  setForces(selection);setSelected(-1);setDock(current=>current==='region'?null:current);
 }
 /** Outliner, search, nations and dispatch shortcuts: select, frame and (on wide screens) dock the region. */
 const jumpToRegion = useCallback((id: number) => {
  if(!MAP[id]) return;
  setForces(EMPTY_FORCE_SELECTION);setSelected(id); world.current?.focusProvince(id);
  if(compactRef.current) setOutlinerOpen(false); else setDock('region');
 }, []);
 /** A country's own window: from the rail, your flag, a region's owner, a battle side, the outliner or the rankings. */
 const openCountry = useCallback((id: number) => {
  if(!latest.current?.players[id]) return;
  setCountry(id); setDock('country');
  if(compactRef.current) setOutlinerOpen(false);
 }, []);
 const openOwnCountry = useCallback(() => openCountry(actor), [openCountry, actor]);
 /** Frames a country's largest garrison and keeps its window open (compact sheets step aside for the map). */
 function locateCountry(id: number) {
  if(!game) return;
  const region = factionFocusRegion(game, id); if(region < 0) return;
  setForces(EMPTY_FORCE_SELECTION);setSelected(region); world.current?.focusProvince(region);
  if(compactRef.current) setDock(null);
 }
 function toggleDock(next: Dock) {
  if(next === 'region' && selected < 0) return;
  // The rail's country button shows your own country; on your own country it closes the window.
  if(next === 'country' && !(dock === 'country' && country === actor)) {openCountry(actor); return;}
  setDock(current => current === next ? null : next);
  if(compact) setOutlinerOpen(false);
 }
 function toggleOutliner() {const next = !outlinerOpen; setOutlinerOpen(next); if(compact && next) setDock(null);}
 function closeDock() {
  const current = dock, panel = document.querySelector('.dock-panel:not([hidden])');
  setDock(null);
  if(current && panel?.contains(document.activeElement)) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-rail="${current}"]`)?.focus({preventScroll: true}));
 }
 function togglePause() {if(session.current?.mode !== 'solo') return; setPaused(!paused);}
 function changeSpeed(value: number) {session.current?.speed?.(value); setSpeed(value);}
 function forgetTicket() {
  try {sessionStorage.removeItem(TICKET_KEY);} catch {/* Nothing to forget. */}
  setTicket(null);
 }
 async function leave() {
  if(leaving.current || screen === 'game' && !window.confirm(text('exitConfirm'))) return;
  const fromRoom = screen === 'lobby' && !localLobby && ticket && ticket.actor !== 0 ? 'setupJoin' : null;
  leaving.current=true; lobbyEpoch.current++;
  try {
   if(session.current?.mode === 'solo' && latest.current && !await saveCurrent(null, text('autosave')) && !window.confirm(text('saveFailed'))) return;
   // A room (lobby or match) also leaves its Steam lobby in the Windows client.
   if(session.current?.mode === 'lan' || screen === 'lobby' && !localLobby) releaseRoom();
   session.current?.dispose(); session.current = null; setGame(null); setScreen('menu'); setRoom(null); setModal(fromRoom); setPaused(false); setDock(null);
   // A local lobby or game leaves any stored LAN ticket for the menu's resume entry.
   if(!localLobby) forgetTicket();
   setLocalLobby(false);
   if(screen === 'lobby' && !fromRoom) restoreFocus('single-player');
  } finally {leaving.current=false;}
 }
 async function load(id: string) {try {const {state: loaded, recovered} = await browserSaves.read(id); leaveRoomForLocal(); launchLocal(loaded); if(recovered) setToast(text('recovered'));} catch(error) {report(error);}}
 function exportCurrent() {
  if(!latest.current) return;
  try {
   const raw = encodeSave(latest.current, saveName || text('theatre'));
   const url = URL.createObjectURL(new Blob([raw], {type: 'application/json'})), anchor = document.createElement('a');
   anchor.href = url; anchor.download = `rouge-${latest.current.campaign}.json`; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 0);
  } catch(error) {report(error);}
 }
 async function removeSave(id:string) {
  if(!confirm(text('deleteConfirm')))return;
  try{await browserSaves.delete(id);void refreshSaves();}catch{setToast(text('saveFailed'));}
 }
 async function importSave(file: File | undefined) {
  if(!file) return;
  try {
   if(file.size > MAX_SAVE_BYTES) throw new Error('invalidSave');
   const decoded = decodeSave(await file.text());
   await browserSaves.write(`import-${crypto.randomUUID()}`, decoded.state, decoded.name); void refreshSaves(); setToast(text('saveSuccess'));
  } catch(error) {report(error);}
 }
 useEffect(() => {
  const key = (event: KeyboardEvent) => {
   if(localStarting) {if(event.key === 'Escape') {event.preventDefault(); cancelLocalStart();} return;}
   if(showDefeat) return;
   if(event.key === 'Escape') {
    event.preventDefault();
    if(modal === 'settings' && settingsPage === 'saves') setSettingsPage('general');
    else if(modal) closeModal();
    // Like a grand-strategy HUD, Escape closes deliberately opened windows before opening the menu.
    else if(screen === 'game' && compact && (dock || outlinerOpen)) {setDock(null); setOutlinerOpen(false);}
    else if(screen === 'game' && dock && dock !== 'region') closeDock();
    else if(screen === 'game' && game?.winner === null) openSettings();
    return;
   }
   if((event.target as HTMLElement).closest('input,select,textarea,button') || screen !== 'game') return;
   if(event.code === 'Space' && !modal) {event.preventDefault(); togglePause();}
  };
  window.addEventListener('keydown', key);
  return () => window.removeEventListener('keydown', key);
 }, [paused, modal, screen, settingsPage, localStarting, showDefeat, game?.winner, dock, outlinerOpen, compact]);

 const workshop=modal==='playerLeader'&&customTab?{draft,onChange:setDraft,onApply:applyCommander,onClose:closeModal,busy,message:toast,onPresets:directAppearance.current?undefined:()=>setCustomTab(false)}:undefined;
 const modalClass = modal ? [modal.startsWith('setup') ? 'setup-modal' : '', modal === 'playerLeader' || modal === 'playerFlag' ? 'identity-modal' : '',
  modal === 'talents' ? 'talent-modal' : '', modal === 'settings' ? 'settings-modal' : '', modal === 'saves' ? 'saves-modal' : '', modal === 'territories' ? 'territory-modal' : ''].join(' ') : '';
 const modalTitle = isSetup(modal) ? text('setup') : modal === 'settings' ? text(settingsPage === 'saves' ? 'saves' : 'settings')
  : modal === 'playerLeader' ? text(directAppearance.current?'customCommander':'playerLeader') : modal === 'playerFlag' ? text('playerFlag') : modal === 'saves' ? text('saves')
  : modal === 'talents' ? text('talents') : modal === 'territories' ? text('territories') : '';
 const modalKicker = modal === 'setupJoin' ? text('joinGame') : isSetup(modal) ? text('createGame') : modal === 'playerLeader' || modal === 'playerFlag' ? text('playerAppearance')
  : modal === 'talents' && player ? text(player.leader) : modal === 'territories' && game && MAP[selected] ? MAP[selected].name[language === 'zh' ? 0 : 1] : undefined;
 const savesView = <SavesView saves={saves} language={language} canSave={solo && Boolean(game)} canExport={solo && Boolean(game)} saveName={saveName} onSaveName={setSaveName}
  onCreate={() => game && saveCurrent(`manual-${crypto.randomUUID()}`, saveName || `${text('theatre')} ${timeLabel(game.tick,language)}`)} onLoad={load}
  onOverwrite={save => {if(confirm(text('overwriteConfirm'))) saveCurrent(save.id, save.name);}}
  onDelete={removeSave} onExport={exportCurrent} onImport={importSave}/>;

 return <div className={`app ${screen === 'menu' ? 'is-menu' : screen === 'game' ? 'is-game' : 'is-lobby'}`} data-layout={compact ? 'compact' : 'wide'} data-dock={dock ?? 'none'}
  data-input-device={inputDevice} data-resource-state="ready" data-local-ready={String(!localStarting)} aria-busy={localStarting} data-eliminated={eliminated}>
  <SessionLifetime session={session}/>
  <World state={state} selected={screen === 'game' ? selected : -1} actor={screen === 'game' ? actor : -1} language={language} onPick={selectProvince} onMode={() => {}} onDispatch={(sources,target,fraction) => issue(countryActions.muster(sources,target,fraction))}
   onArmy={id=>setForces(current=>current.armies.length===1&&current.armies[0]===id&&!current.regions.length?EMPTY_FORCE_SELECTION:{regions:[],armies:[id]})}
   onBoxSelect={selectForces} onMerge={(groups, revision) => issue({type: 'mergeGroups', groups, expectedRevision: revision})} selectedForces={screen==='game'?forces:EMPTY_FORCE_SELECTION} worldRef={world}/>
  <div className="map-vignette"/>
  {screen === 'menu' && <LanguageSwitch language={language} onLanguage={setLanguage}/>}
  {screen === 'menu' && <StartMenu language={language} resumeCode={ticket?.code} creating={busy} onAction={action => {
   if(action === 'createGame') createFromMenu();
   else if(action === 'settings') openSettings(); else if(action === 'resumeLan' && ticket) connect(ticket); else if(action === 'setupJoin') setModal(action);
  }}/>}
  {screen === 'lobby' && <Lobby room={lobbyRoom} ticket={localLobby ? null : ticket} local={localLobby} network={localLobby ? 'connected' : network} busy={busy} language={language}
   aiDraft={lobbyAI} minAI={lobbyMinAI} maxAI={lobbyMaxAI} editor={workshop} covered={Boolean(modal) && !workshop} invite={inviteNotice} onInvite={() => void inviteFromLobby()}
   onArchives={localLobby || lobbyAlone && ticket?.actor === 0 ? openLobbyArchives : undefined}
   onLanguage={setLanguage} onAIDraft={setLobbyAI} onApplyAI={count => localLobby ? setSoloAICount(String(count)) : void changeRoomAI(count)} onLeave={leave}
   onStart={startFromLobby} onKick={localLobby ? undefined : seat => void kickFromRoom(seat)}
   onCustomize={() => {
    const me=lobbyRoom?.seats.find(seat=>seat.id===(localLobby ? 0 : ticket?.actor));if(!me)return;
    setDraft(me.appearance??leaderAppearances[me.leader]);directAppearance.current=true;setCustomTab(true);setModal('playerLeader');
   }}
   onDeployment={() => {
    // On this device the lobby's seat is your setup itself, so the deployment edits it directly.
    if(localLobby) {initialFocusRef.current = 'room-settings'; setModal('setupSolo'); return;}
    const me = room?.seats.find(seat => seat.id === ticket?.actor);
    if(me) {
     setName(me.name); setLeader(me.leader);setAppearance(me.appearance);setCustomTab(Boolean(me.appearance));
     if(me.flag) setFlag(me.flag);
     setLoadout(me.loadout);
    }
    initialFocusRef.current = 'room-settings'; setRoomAICount(String(room?.aiCount ?? 0)); setModal('setupLan');
   }}/>}
  {screen === 'game' && game && player && <>
   <TopBar state={game} actor={actor} owned={owned} language={language} onTalents={() => setModal('talents')} onCountry={openOwnCountry}
    clock={<Clock tick={game.tick} solo={solo} paused={paused} speed={speed} network={network} language={language} onPause={togglePause} onSpeed={changeSpeed}
     actions={<><button type="button" className="clock-action all-regions-trigger" data-testid="open-all-regions" onClick={() => mapSearch.current?.open()} disabled={localStarting || showDefeat || game.winner !== null}
      aria-label={text('allRegions')} title={`${text('allRegions')} · F`} aria-keyshortcuts="F"><Icon name="territory" size={21}/></button>
      <button type="button" className="clock-action settings-trigger" data-testid="open-settings" onClick={openSettings} aria-label={text('settings')} title={`${text('settings')} · Esc`} aria-haspopup="dialog">
       <Icon name="gear" size={21}/>
      </button></>}/>}/>
   <MapSearch ref={mapSearch} state={game} language={language} onPick={jumpToRegion} enabled={!localStarting && !modal && !showDefeat && game.winner === null}/>
   <CommandRail language={language} dock={dock} outlinerOpen={outlinerOpen} hasRegion={Boolean(province)} pendingTalents={player.choices.length ? player.drafts + 1 : 0}
    onDock={toggleDock} onTalents={() => setModal('talents')} onOutliner={toggleOutliner}/>
   <div className={`hud-dock${dock ? ' mobile-panel-open' : ''}`} data-dock={dock ?? 'none'}>
    {/* The selected region stays mounted (hidden when another window is docked), so its figures remain readable. */}
    {province && <TerritoryPanel state={game} selected={selected} actor={actor} eliminated={eliminated} language={language} hidden={dock !== 'region'} battle={regionBattle}
     onFocus={() => world.current?.focusProvince(selected)} onManage={() => setModal('territories')} onClose={closeDock} onCommand={issue} onCountry={openCountry} onPreview={previewRegion}/>}
    {dock === 'country' && <CountryPanel state={game} country={country} actor={actor} factions={factions} strengths={strengths} battles={countryBattles} language={language}
     onLocate={() => locateCountry(country)} onSelectRegion={jumpToRegion} onSelectCountry={openCountry} onShowRankings={() => setDock('nations')} onClose={closeDock}/>}
    {dock === 'military' && <MilitaryPanel player={player} eliminated={eliminated} language={language} onCommand={issue} onClose={closeDock}/>}
    {dock === 'nations' && <NationsPanel state={game} actor={actor} factions={factions} language={language} onOpenCountry={openCountry} onClose={closeDock}/>}
   </div>
   <Outliner state={game} actor={actor} owned={owned} factions={factions} regions={regions} armies={armyList} selectedArmies={forces.armies} language={language} open={outlinerOpen}
    onSelectArmy={army => {setForces({regions:[],armies:[army.id]}); world.current?.focusProvince(army.region);}}
    onFocusNation={openCountry} onSelectRegion={jumpToRegion} onShowNations={() => {setDock('nations'); if(compact) setOutlinerOpen(false);}}/>
   <CommanderPortrait player={player} language={language} color={factionColor(actor)} onTalents={() => setModal('talents')}/>
   {paused && solo && <div className="pause-banner" role="status"><span aria-hidden="true">Ⅱ</span>{text('paused')}</div>}
   {eliminated && spectating && game.winner === null && <div className="elimination-status" role="status" data-testid="spectating-status">{text('eliminatedSpectating')}</div>}
   {game.winner !== null && <VictoryOverlay state={game} actor={actor} owned={owned} language={language} onLeave={leave}/>}
  </>}
  {showDefeat && <ModalDialog className="result-modal elimination-modal" label={text('eliminatedTitle')} onClose={() => setSpectating(true)} closeLabel={text('spectate')} pageKey="eliminated">
   <EliminationBody language={language} onSpectate={() => setSpectating(true)} onLeave={leave}/>
  </ModalDialog>}
  {workshop&&screen!=='lobby'&&<section className="lobby party-room" data-editing="true">
   <LobbyStage language={language} editor={workshop} seats={[{id:0,name:commanderName,connected:true,flag,leader,loadout,appearance:draft}]}/><div className="party-stage"/>
  </section>}
  {modal && !workshop && <ModalDialog className={modalClass} label={isSetup(modal) ? text('setup') : text(modal)} onClose={closeModal} closeLabel={text('close')}
   pageKey={modal === 'settings' ? settingsPage : modal === 'setupSolo' || modal === 'setupLan' ? 'setup' : modal} title={modalTitle} kicker={modalKicker}>
   {modal === 'settings' && settingsPage === 'general' && <SettingsGeneral language={language} inGame={screen === 'game'} solo={solo} onLanguage={setLanguage}
    onSaves={openSettingsSaves} onResume={closeModal} onLeave={leave}/>}
   {modal === 'settings' && settingsPage === 'saves' && <><button type="button" className="settings-back" data-testid="settings-back" onClick={() => setSettingsPage('general')}>
    <Icon name="back" size={16}/>{text('backSettings')}</button>{savesView}</>}
   {modal === 'saves' && savesView}
   {modal === 'playerLeader' && <>{!directAppearance.current&&<div className="portrait-tabs" role="group" aria-label={text('playerLeader')}>
    <button type="button" aria-pressed={!customTab} onClick={()=>setCustomTab(false)}>{text('appearancePresets')}</button>
    <button type="button" data-testid="customize-commander" aria-pressed={customTab} onClick={()=>{setDraft(appearance??leaderAppearances[leader]);setCustomTab(true);}}>{text('customCommander')}</button></div>}
    <div className="leader-grid">{LEADERS.map((option, index) => <button type="button" data-testid={`choose-leader-${option}`} aria-pressed={!appearance && leader === option} key={option}
    className={`leader-card ${!appearance && leader === option ? 'chosen' : ''}`} onClick={() => {setAppearance(undefined);setLeader(option);}}>
    <div className={`leader-art art-${index}`}><LeaderBust leader={option} label={text(option)}/><span>0{index + 1}</span></div>
    <div className="leader-copy"><b>{text(option)}</b><span className="selected-dot">{!appearance && leader === option ? '●' : '○'}</span></div>
   </button>)}</div></>}
   {modal === 'playerFlag' && <FlagEditor value={flag} onChange={setFlag} language={language}/>}
   {isSetup(modal) && <SetupDialog appearance={appearance} mode={modal} language={language} flag={flag} leader={leader} loadout={loadout}
    aiCount={modal === 'setupSolo' ? soloAICount : roomAICount} minAI={modal === 'setupLan' ? lobbyMinAI : undefined} maxAI={modal === 'setupLan' ? lobbyMaxAI : setupMaxAI} name={commanderName} code={code} busy={busy} roomSeats={room?.seats}
    onAppearance={openAppearance} onLoadout={kind => setLoadout([kind])} onAICount={value => modal === 'setupSolo' ? setSoloAICount(value) : setRoomAICount(value)}
    onName={setName} onCode={setCode} onStart={() => startSolo()} onApplyRoom={() => void applyRoomDeployment()} onJoinRoom={() => void joinListedRoom()}/>}
   {modal === 'territories' && game && <TerritoryManagement state={game} grouping={game.grouping} selected={selected} actor={actor} eliminated={eliminated} language={language} onCommand={issue}/>}
   {modal === 'talents' && player && game && <TalentsDialog player={player} campaign={game.campaign} seenRound={seenTalentRound} eliminated={eliminated} pending={pendingTalent !== null} language={language}
    codex={codex} onChoose={id => {setPendingTalent(id); issue(countryActions.talent(id));}}
    onReroll={(expectedCost, keep) => issue(keep === undefined ? {type: 'reroll', expectedCost} : {type: 'reroll', expectedCost, keep})}/>}
  </ModalDialog>}
  {localStarting && <ModalDialog label={text('starting')} closeLabel={text('close')} onClose={cancelLocalStart} pageKey="local-starting" className="starting-modal">
   <p role="status" data-testid="local-starting"><Icon name="hourglass" size={18}/>{text('starting')}</p>
  </ModalDialog>}
  {toast && !workshop && <div className="toast" role="status"><span>{toast}</span><button type="button" onClick={() => setToast('')} aria-label={text('close')}><Icon name="close" size={14}/></button></div>}
 </div>;
}
