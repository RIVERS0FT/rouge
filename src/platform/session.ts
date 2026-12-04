import type {CountryAction} from '../game/countryActions.ts';
import {createLocalSession} from './localSession.ts';
import workerUrl from './worker.ts?worker&url';
import { applyFrame } from './replication.ts';
import { MAP_ID, LAN_RULES_ID } from '../game/content.ts';
import type { GameState, Result, PlayerSetup } from '../game/types.ts';
export interface Seat extends Pick<PlayerSetup,'name'|'flag'|'leader'|'loadout'|'appearance'> {id:number;connected:boolean}
export interface RoomInfo {code:string;host:number;started:boolean;aiCount:number;capacity:number;minPlayers:number;onlineHumans:number;seats:Seat[]}
export interface Ticket {code:string;token:string;actor:number}
/** A room Join game can enter: its host, how many humans hold a place (online now) and its AI seats. */
export interface RoomSummary extends Pick<PlayerSetup,'leader'|'flag'> {code:string;host:string;humans:number;online:number;aiCount:number;capacity:number}
export interface Session {
  mode:'solo'|'lan'; actor:number;
  command(command:CountryAction):void;
  dispose():void;
  pause?(value:boolean):void;
  speed?(value:number):void;
}
/** Download the simulation code during menu idle time; starting a campaign uses
 * this same hashed URL and the same already-cached map assets. */
export function preloadLocalSession():void{
  void fetch(workerUrl,{cache:'force-cache'}).then(response=>response.ok?response.arrayBuffer():undefined).catch(()=>{});
}
export function localSession(state:GameState,onState:(state:GameState)=>void,onResult:(result:Result)=>void):Session{
  const worker=new Worker(workerUrl,{type:'module'});
  return createLocalSession(worker,state,onState,onResult);
}
export async function api(path:string,body?:unknown,token?:string):Promise<any>{
  const response=await fetch(`/api${path}`,{method:body===undefined?'GET':'POST',headers:{'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID,...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  let data;try{data=await response.json();}catch{throw new Error('serverOffline');}
  if(!response.ok)throw new Error(data.error??'networkError');return data;
}
export async function createRoom(setup:PlayerSetup,aiCount=0):Promise<Ticket>{return api('/rooms',{setup,aiCount});}
/** Static deployments serve a 404 or the index document at the health URL. */
export async function hasRoomServer():Promise<boolean>{
  try{
    const res=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(6000)});
    if(res.status===404 || res.status===405 || res.ok && res.headers.get('content-type')?.includes('text/html'))return false;
    // The development web server can also run on its own, without the LAN proxy target.
    if(import.meta.env.DEV && res.status>=500)return false;
    if(res.ok && (await res.json()).ok===true)return true;
  }catch{/* Surface connection failures in the current language. */}
  throw new Error('serverOffline');
}
export async function configureRoom(ticket:Ticket,aiCount:number,setup?:PlayerSetup):Promise<RoomInfo>{return api(`/rooms/${ticket.code}/config`,{aiCount,setup},ticket.token);}
/** The host removes a player from the room before the match; that player cannot rejoin it. */
export async function kickPlayer(ticket:Ticket,seat:number):Promise<RoomInfo>{return api(`/rooms/${ticket.code}/kick`,{seat},ticket.token);}
/** What a room's stream says about this player's own seat: its number (seats after a removed player
 * move up, and a match gives each seat its country), or that the host removed the player. */
export interface SeatEvents{onSeat?:(actor:number)=>void;onKicked?:()=>void}
export async function joinRoom(code:string,setup:PlayerSetup):Promise<Ticket>{return api(`/rooms/${code.toUpperCase()}/join`,{setup});}
export async function listRooms():Promise<RoomSummary[]>{return (await api('/rooms')).rooms;}
/** The Windows client reaches rooms through Steam: its main process answers /api (desktop/steam.cjs). */
export const STEAM_ROOMS=import.meta.env.MODE==='desktop';
/** Leaving a room also leaves its Steam lobby; LAN rooms need nothing. */
export function releaseRoom():void{if(STEAM_ROOMS)void fetch('/api/steam/leave',{method:'POST'}).catch(()=>{});}
/** Reopens the Steam invite window for the room this client hosts. */
export function inviteSteamFriends():void{if(STEAM_ROOMS)void fetch('/api/steam/invite',{method:'POST'}).catch(()=>{});}
/** Invitations accepted in Steam name the room to join; returns the unsubscribe. */
export function steamInvites(onJoin:(code:string)=>void):()=>void{
  if(!STEAM_ROOMS)return()=>{};
  const controller=new AbortController();
  void(async()=>{
    while(!controller.signal.aborted){
      try{
        const response=await fetch('/api/steam/events',{signal:controller.signal});
        if(!response.body)throw new Error('steamEvents');
        const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
        for(;;){const{done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let end:number;
          while((end=buffer.indexOf('\n\n'))>=0){const line=buffer.slice(0,end).split('\n').find(l=>l.startsWith('data: '));buffer=buffer.slice(end+2);
            if(line){try{const event=JSON.parse(line.slice(6));if(event.type==='join'&&/^[A-F0-9]{6}$/.test(event.code))onJoin(event.code);}catch{/* Not an invitation. */}}}}
      }catch{/* Reconnect below unless unsubscribed. */}
      if(!controller.signal.aborted)await new Promise(resolve=>setTimeout(resolve,2000));
    }
  })();
  return()=>controller.abort();
}
export function remoteSession(ticket:Ticket,onState:(s:GameState)=>void,onRoom:(r:RoomInfo)=>void,onStatus:(s:'connected'|'reconnecting')=>void,onResult:(r:Result)=>void,seat:SeatEvents={}):Session{
  let closed=false,current:GameState|null=null;const controller=new AbortController();let retry:ReturnType<typeof setTimeout>|undefined;
  const kicked=()=>{closed=true;controller.abort();seat.onKicked?.();};
  async function connect(){
    try{
      const response=await fetch(`/api/rooms/${ticket.code}/events`,{headers:{Authorization:`Bearer ${ticket.token}`,'X-Rouge-Map':MAP_ID,'X-Rouge-Rules':LAN_RULES_ID},signal:controller.signal});
      if(!response.ok){
        const error=await response.json().catch(()=>({error:'connectionLost'}));
        if(error.error==='incompatibleRules'||error.error==='incompatibleMap'){
          closed=true;onResult({ok:false,error:error.error});return;
        }
        if(error.error==='kicked'){kicked();return;}
        throw new Error('connectionLost');
      }
      if(!response.body)throw new Error('connectionLost');
      const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';onStatus('connected');
      while(!closed){const{done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let end:number;
        while((end=buffer.indexOf('\n\n'))>=0){const chunk=buffer.slice(0,end);buffer=buffer.slice(end+2);const line=chunk.split('\n').find(l=>l.startsWith('data: '));if(line){const event=JSON.parse(line.slice(6));if(event.type==='state'||event.type==='delta'){current=applyFrame(current,event);onState(current);}else if(event.type==='room')onRoom(event.room);
          else if(event.type==='seat'&&Number.isSafeInteger(event.actor)){session.actor=event.actor;seat.onSeat?.(event.actor);}
          else if(event.type==='kicked'){kicked();return;}}}
      }
    }catch{ /* Retry only while this session still owns the connection. */ }
    if(!closed){onStatus('reconnecting');retry=setTimeout(connect,2000);}
  }
  const session:Session={mode:'lan',actor:ticket.actor,command:command=>{api(`/rooms/${ticket.code}/command`,{command},ticket.token).then(onResult).catch(e=>onResult({ok:false,error:e.message}));},dispose:()=>{closed=true;controller.abort();if(retry)clearTimeout(retry);}};
  void connect();
  return session;
}
export const PLATFORM_CAPABILITIES={solo:true,lan:true,steam:STEAM_ROOMS,epic:false} as const;
