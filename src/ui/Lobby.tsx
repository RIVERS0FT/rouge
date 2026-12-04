import {useEffect, useState} from 'react';
import {LobbyStage} from './LobbyStage.tsx';
import type {Workshop} from './CommanderAppearance.tsx';
import {inviteSteamFriends, STEAM_ROOMS, type RoomInfo, type Seat, type Ticket} from '../platform/session.ts';
import {FlagImage} from './Flag.tsx';
import {Icon} from './icons.tsx';
import {t, type Language} from './i18n.ts';
import {ModalDialog} from './ModalDialog.tsx';
import {NumberStepper, validCount} from './NumberStepper.tsx';
import {SeatRow} from './Room.tsx';
import {LanguageSwitch} from './StartMenu.tsx';
import './lobby.css';

/** Plain HTTP on a LAN may only support the selection-based clipboard API. */
async function copyText(value: string): Promise<boolean> {
 try {await navigator.clipboard.writeText(value); return true;}
 catch {
  const previous = document.activeElement;
  const area = document.createElement('textarea');
  area.value = value; area.readOnly = true; area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.append(area); area.select();
  try {return document.execCommand('copy');} catch {return false;} finally {
   area.remove();
   if(previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll: true});
  }
 }
}

/** Why an invitation from the lobby on this device has no room code yet: the room is being opened,
 * no room server answers (no LAN server, or Steam is not running in the Windows client), or the server
 * refused (an error key). */
export type InviteNotice = 'checking' | 'offline' | `error.${string}`;

/** The one lobby every campaign starts from. Create game opens it on this device with you as host
 * and AI seats only; inviting someone turns it into a LAN room on the game's server, if there is one.
 * Alone (nobody joined) the campaign runs on this device; with other players it is a LAN match. */
export function Lobby({room, ticket, local = false, network, busy, language, aiDraft, minAI = 0, maxAI, invite = null, covered = false, onLanguage, onAIDraft, onApplyAI, onLeave, onStart, onDeployment, onCustomize, onInvite, onArchives, onKick, editor}: {
 editor?:Workshop;
 /** A dialog of the app (deployment, archives, appearance) covers the lobby: its stage pauses. */
 covered?: boolean;
 /** The lobby on this device, before an invitation opened a LAN room: you hold seat 0. */
 local?: boolean;
 room: RoomInfo | null; ticket: Ticket | null; network: 'connected' | 'reconnecting'; busy: boolean; language: Language;
 aiDraft: string; minAI?: number; maxAI: number; invite?: InviteNotice | null; onLanguage: (language: Language) => void; onAIDraft: (value: string) => void;
 onApplyAI: (count: number) => void; onLeave: () => void; onStart: () => void; onDeployment: () => void; onCustomize: () => void;
 /** Opens a LAN room for the invitation (the lobby on this device only). */
 onInvite: () => void;
 /** Campaign archives: continue a saved campaign instead (only while nobody else is in the lobby). */
 onArchives?: () => void;
 /** The host removes a player before the match starts. */
 onKick?: (seat: Seat) => void;
}) {
 const text = (key: string) => t(language, key);
 const seats = room?.seats ?? [], ai = room?.aiCount ?? 0, total = seats.length + ai, online = room?.onlineHumans ?? 0;
 const actor = local ? 0 : ticket?.actor, hostId = room?.host ?? 0, host = actor === hostId;
 // Nobody joined: the campaign starts on this device against AI. With guests the room needs its online humans.
 const alone = local || seats.length <= 1, ready = alone ? ai >= 1 : online >= (room?.minPlayers ?? 2);
 const locked = busy || !host || !room || room.started || network !== 'connected';
 const [panel, setPanel] = useState<'invite' | 'settings' | null>(null);
 const [copied, setCopied] = useState(false);
 const [page, setPage] = useState(0);
 const [portrait, setPortrait] = useState(() => matchMedia('(max-aspect-ratio: 4/5)').matches);
 useEffect(() => {
  if(!panel) return;
  const close = (event: KeyboardEvent) => {
   if(event.key === 'Escape') {event.preventDefault(); setPanel(null);}
  };
  document.addEventListener('keydown', close);
  return () => document.removeEventListener('keydown', close);
 }, [panel]);
 useEffect(() => {
  const mq = matchMedia('(max-aspect-ratio: 4/5)'), resize = () => setPortrait(mq.matches);
  mq.addEventListener('change', resize);
  return () => mq.removeEventListener('change', resize);
 }, []);
 useEffect(() => {
  if(!copied) return;
  const timer = setTimeout(() => setCopied(false), 2000);
  return () => clearTimeout(timer);
 }, [copied]);
 const size = portrait ? 1 : 3, pages = Math.max(1, Math.ceil(seats.length / size)), current = Math.min(page, pages - 1);
 const group = seats.slice(current * size, (current + 1) * size);
 // Place the host in the foremost, middle position of the first three-person tableau.
 const positions = group.length === 1 ? ['solo'] : ['center', 'left', 'right'];
 const canInvite = room && !room.started && total < room.capacity;
 // An open place in the tableau becomes the invitation; with none on screen it sits by the room code.
 const openPlace = canInvite && !portrait && current === pages - 1 && group.length < 3 ? (group.length === 1 ? 'left' : 'right') : null;
 const openInvite = () => {setPanel('invite'); if(local) onInvite();};
 async function copyCode() {
  if(!ticket) return;
  if(await copyText(ticket.code)) setCopied(true);
  else setPanel('invite');
 }

 const me=seats.find(seat=>seat.id===actor);
 const kick = (seat: Seat) => host && onKick && room && !room.started && seat.id !== hostId ? () => onKick(seat) : undefined;
 const kickLabel = (seat: Seat) => text('kickPlayer').replace('{name}', seat.name);
 return <section className="lobby party-room" data-editing={Boolean(editor)} data-local={local} data-testid="lobby" aria-labelledby="lobby-title">
  <LobbyStage seats={editor&&me?[{...me,appearance:editor.draft}]:group} language={language} editor={editor} paused={covered || panel !== null}/>
  <header className="party-header">
   <div className="party-brand">ROUGE{language === 'zh' && <span> · 诸省之争</span>}</div>
   <h2 id="lobby-title">{text('partyLobby')}</h2>
   {!local && <div className="party-network" data-state={network} role="status"><i/>{text(network === 'connected' ? (STEAM_ROOMS ? 'steamNetwork' : 'lanNetwork') : 'reconnecting')}</div>}
   {!local && <button type="button" className="party-code" data-testid="copy-room-code" onClick={copyCode} disabled={!ticket}
    aria-label={text('copy')} title={text('copy')}>
    <span>{text('roomCode')}</span><strong className="room-code">{ticket?.code}</strong><Icon name="copy" size={17}/>
   </button>}
   {canInvite && !openPlace && <button type="button" className="party-invite-link" data-testid="lobby-invite" onClick={openInvite} aria-haspopup="dialog">
    <Icon name="plus" size={16}/>{text('invitePlayer')}
   </button>}
  </header>
  <div className="party-stage" aria-label={text('players')}>
   {group.map((seat,i) => <article key={seat.id} className="party-member" data-seat={seat.id} data-position={positions[i]} data-online={seat.connected}
     data-leader={seat.leader} data-custom={Boolean(seat.appearance)}>
     <div className="party-nameplate">
      <div className="party-name">{seat.flag && <FlagImage flag={seat.flag} language={language}/>}<strong title={seat.name}>{seat.name}</strong></div>
      <div className="party-role">{seat.id === hostId && <><Icon name="crown" size={16}/>{text('host')}</>}
       {seat.id !== hostId && seat.connected && text('joinedRoom')}
       {!seat.connected && <span className="party-offline">{text('offline')}</span>}
       {seat.id === actor && <small>· {text('sideYou')}</small>}
       {kick(seat) && <button type="button" className="party-kick" data-testid={`kick-seat-${seat.id}`} disabled={busy} onClick={kick(seat)}
        aria-label={kickLabel(seat)} title={kickLabel(seat)}><Icon name="close" size={13}/>{text('kick')}</button>}
      </div>
     </div>
    </article>)}
   {openPlace && <button type="button" className="party-invite" data-testid="lobby-invite" data-position={openPlace} onClick={openInvite} aria-haspopup="dialog">
    <span className="party-name"><Icon name="plus" size={18}/>{text('invitePlayer')}</span>
    <span className="party-role">{text('openSeat')}</span>
   </button>}
   {pages > 1 && <nav className="party-pages" aria-label={text('players')}>
    <button type="button" aria-label={text('partyPrevious')} disabled={current===0} onClick={() => setPage(current-1)}><Icon name="back" size={18}/></button>
    <span>{current+1} / {pages}</span>
    <button type="button" aria-label={text('partyNext')} disabled={current+1===pages} onClick={() => setPage(current+1)}><Icon name="forward" size={18}/></button>
   </nav>}
  </div>
  <footer className="party-footer">
   <div className="party-actions">
    <button type="button" className="party-leave" data-testid="lobby-leave" onClick={onLeave}><Icon name="exit" size={18}/>{text('leave')}</button>
    <button type="button" className="party-settings" data-testid="lobby-customize" disabled={busy || !room || room.started || network!=='connected'} onClick={onCustomize}>
     <Icon name="military" size={18}/>{text('customCommander')}
    </button>
    {onArchives && <button type="button" className="party-settings" data-testid="open-saves" disabled={busy} onClick={onArchives} aria-haspopup="dialog">
     <Icon name="archive" size={18}/>{text('saves')}
    </button>}
    <button type="button" className="party-settings" data-testid="room-settings" onClick={() => setPanel('settings')} aria-haspopup="dialog">
     <Icon name="gear" size={18}/>{text('campaignSettings')}{ai > 0 && <small>{text('aiTag')} × {ai}</small>}
    </button>
   </div>
   {!alone && <small className="party-ready" data-testid="lobby-human-count" data-ready={ready}>{text('humanMinimum').replace('{count}',String(online))}</small>}
   {host ? <button type="button" className="party-launch" data-testid="lobby-start" onClick={onStart}
    disabled={busy || !room || room.started || !ready || !alone && network !== 'connected'}>
    {text('startMatch')}<Icon name="forward" size={20}/>
   </button> : <span className="party-wait"><Icon name="hourglass" size={16}/>{text('waitingHost')}</span>}
  </footer>
  <span role="status" className={copied ? 'party-feedback' : 'visually-hidden'}>{copied && text('copied')}</span>
  {panel && <ModalDialog label={text(panel === 'invite' ? 'invitePlayer' : 'campaignSettings')}
   title={text(panel === 'invite' ? 'invitePlayer' : 'campaignSettings')} className="party-dialog"
   closeLabel={text('close')} pageKey={panel} onClose={() => setPanel(null)}>
   {panel === 'invite' ? (local ? <>
    <p className="party-invite-note" role="status" data-testid="invite-notice" data-state={invite ?? 'checking'}>
     {text(invite === 'offline' ? (STEAM_ROOMS ? 'inviteSteamOffline' : 'inviteOffline') : invite?.startsWith('error.') ? invite : 'inviteChecking')}</p>
    {(invite === 'offline' || invite?.startsWith('error.')) && <button type="button" className="secondary" data-testid="invite-retry" disabled={busy} onClick={onInvite}>{text('retry')}</button>}
   </> : <>
    <p>{text(STEAM_ROOMS ? 'inviteSteamHint' : 'inviteHint')}</p>
    {STEAM_ROOMS && host && <button type="button" className="secondary party-steam-invite" data-testid="invite-steam-friends" onClick={inviteSteamFriends}>
     <Icon name="plus" size={16}/>{text('inviteSteamFriends')}</button>}
    <label className="party-share">{text('roomCode')}<input readOnly data-testid="invite-room-code" value={ticket?.code ?? ''} onFocus={event => event.currentTarget.select()}/></label>
    <button type="button" className="secondary" disabled={!ticket} onClick={copyCode}><Icon name="copy" size={16}/>{text(copied ? 'copied' : 'copy')}</button>
   </>) : <>
    <h3>{text('players')} · {total}</h3>
    <div className="seats">{seats.map(seat => <SeatRow key={seat.id} language={language} index={seat.id} name={seat.name} flag={seat.flag}
     detail={text(seat.appearance?'customCommander':seat.leader)} you={actor === seat.id} host={!local && seat.id === hostId} connected={seat.connected}
     onRemove={kick(seat)} removeLabel={kickLabel(seat)}/>)}
     {Array.from({length: ai}, (_,i) => <SeatRow key={`ai-${i}`} language={language} index={seats.length+i} name={`${text('aiPlayer')} ${i+1}`} detail={text('aiTag')} ai/>)}</div>
    <div className="setup-ai party-ai">
     <label htmlFor="lobby-ai-count">{text('aiCount')}</label>
     <NumberStepper id="lobby-ai-count" testId="lobby-ai-count" value={aiDraft} min={minAI} max={maxAI} disabled={locked} describedBy="lobby-ai-range"
      fewerLabel={text('aiFewer')} moreLabel={text('aiMore')} onChange={onAIDraft}/>
     <button type="button" className="secondary" data-testid="apply-lobby-ai" disabled={locked || !validCount(aiDraft,minAI,maxAI) || Number(aiDraft) === ai} onClick={() => onApplyAI(Number(aiDraft))}>{text('apply')}</button>
     <small id="lobby-ai-range">{text('aiRange').replace('{min}', String(minAI)).replace('{max}', String(maxAI))} · {text('aiLoadWarning')}</small>
    </div>
    {host && <button type="button" className="secondary" data-testid="room-deployment" disabled={locked}
     onClick={() => {setPanel(null); onDeployment();}}>{text('setup')}<Icon name="forward" size={16}/></button>}
    <div className="party-language">{text('language')}<LanguageSwitch language={language} onLanguage={onLanguage}/></div>
   </>}
  </ModalDialog>}
 </section>;
}
