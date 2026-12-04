import {useEffect,useRef,useState,type MutableRefObject} from 'react';
import {WorldRenderer} from '../render/WorldRenderer.ts';
import type {MapForceSelection} from '../render/mapInput.ts';
import type {MarchFraction} from '../game/countryActions.ts';
import type {GameState} from '../game/types.ts';
import {t,type Language} from './i18n.ts';
export function World({state,selected,actor,language,onPick,onMode,onDispatch,onArmy,onBoxSelect,onMerge,selectedForces,worldRef}:{state:GameState;selected:number;actor:number;language:Language;onPick:(id:number,attack:boolean)=>void;onMode:(near:boolean)=>void;onDispatch:(sources:number[],target:number,fraction:MarchFraction)=>void;onArmy:(id:number)=>void;onBoxSelect:(selection:MapForceSelection)=>void;onMerge:(groups:string[],revision:number)=>void;selectedForces:MapForceSelection;worldRef:MutableRefObject<WorldRenderer|null>}){
 const host=useRef<HTMLDivElement>(null),callbacks=useRef({onPick,onMode,onDispatch,onArmy,onBoxSelect,onMerge}),[error,setError]=useState(false);callbacks.current={onPick,onMode,onDispatch,onArmy,onBoxSelect,onMerge};
 useEffect(()=>{let world:WorldRenderer|undefined;try{world=new WorldRenderer(host.current!,(id,attack)=>callbacks.current.onPick(id,attack),near=>callbacks.current.onMode(near),(sources,target,fraction)=>callbacks.current.onDispatch(sources,target,fraction),id=>callbacks.current.onArmy(id),selection=>callbacks.current.onBoxSelect(selection),(groups,revision)=>callbacks.current.onMerge(groups,revision));worldRef.current=world;}catch(e){console.error(e);setError(true);}return()=>{world?.dispose();worldRef.current=null;};},[worldRef]);
 useEffect(()=>{worldRef.current?.update(state,selected,language,actor);},[state,selected,language,actor,worldRef]);
 useEffect(()=>{worldRef.current?.setSelectedForces(selectedForces);},[selectedForces,worldRef]);
 return <div className="world" ref={host} data-testid="world">{error&&<div className="render-error" role="alert">{t(language,'error.webgl')}</div>}</div>;
}
