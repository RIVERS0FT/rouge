import {useCallback, useEffect, useRef, useState} from 'react';
import {hasRoomServer, listRooms, STEAM_ROOMS, type RoomSummary} from '../platform/session.ts';
import {FlagImage} from './Flag.tsx';
import {SectionRibbon} from './hud/DockPanel.tsx';
import {t, type Language} from './i18n.ts';

type Status = 'loading' | 'offline' | 'ready';
// The list follows rooms opening, filling and starting while the dialog is open.
const POLL_MS = 4000;

/** Join game's rooms: the open rooms on this game's LAN server, or the compatible Steam lobbies in
 * the Windows client, each with its host, flag and seats. Choosing one selects it for the dialog's
 * Join button. Without a server (a static host such as Pages, or Steam not running) it says so. */
export function RoomList({language, selected, onSelect}: {language: Language; selected: string; onSelect: (code: string) => void}) {
 const text = (key: string) => t(language, key);
 const [status, setStatus] = useState<Status>('loading'), [rooms, setRooms] = useState<RoomSummary[]>([]);
 const live = useRef(true), pending = useRef(false), server = useRef(false);
 const refresh = useCallback(async () => {
  if(pending.current) return;
  pending.current = true;
  try {
   // Ask whether a room server answers here once; afterwards only the list is polled.
   if(!server.current && !await hasRoomServer().catch(() => false)) {if(live.current) {setRooms([]); setStatus('offline');} return;}
   server.current = true;
   const next = await listRooms();
   if(live.current) {setRooms(next); setStatus('ready');}
  } catch {
   server.current = false;
   if(live.current) {setRooms([]); setStatus('offline');}
  } finally {pending.current = false;}
 }, []);
 useEffect(() => {
  live.current = true; void refresh();
  const timer = setInterval(() => void refresh(), POLL_MS);
  return () => {live.current = false; clearInterval(timer);};
 }, [refresh]);
 // A room that started, filled or closed leaves the list and the selection (an invitation's room
 // stays chosen while the first list loads).
 useEffect(() => {if(selected && status !== 'loading' && !rooms.some(room => room.code === selected)) onSelect('');}, [rooms, selected, status]);
 return <section className="room-list" data-testid="room-list" data-status={status} aria-busy={status === 'loading'}>
  <SectionRibbon aside={status === 'ready' ? rooms.length : undefined}>{text('roomList')}</SectionRibbon>
  {status === 'ready' && rooms.length > 0
   ? <div className="room-rows" role="group" aria-label={text('roomList')}>{rooms.map(room =>
    <button type="button" key={room.code} className="room-row" data-testid={`join-room-${room.code}`} aria-pressed={selected === room.code} onClick={() => onSelect(room.code)}>
     <span className="seat-emblem">{room.flag && <FlagImage flag={room.flag} language={language}/>}</span>
     <span className="room-row-host"><strong>{room.host}</strong><small>{text(room.leader)}</small></span>
     <span className="room-row-seats">{text('roomSeats').replace('{humans}', String(room.humans)).replace('{ai}', String(room.aiCount))}</span>
     <code className="room-row-code" aria-label={`${text('roomCode')} ${room.code}`}>{room.code}</code>
    </button>)}</div>
   : <p className="room-list-note" role="status">{text(status === 'loading' ? 'roomsLoading' : status === 'offline' ? (STEAM_ROOMS ? 'joinSteamOffline' : 'joinOffline') : 'noRooms')}</p>}
  <button type="button" className="quiet room-list-refresh" data-testid="refresh-rooms" disabled={status === 'loading'} onClick={() => void refresh()}>{text('refreshRooms')}</button>
 </section>;
}
