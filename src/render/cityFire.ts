import type {Vec2} from '../game/types.ts';

const NS='http://www.w3.org/2000/svg',LIFE=900;
type Tracer={from:Vec2;to:Vec2;at:number;line:SVGLineElement;flash:SVGCircleElement;impact:SVGCircleElement};
export type Project=(point:Vec2)=>{x:number;y:number}|null;

/** Town volleys on the map (game/cityDefense.ts): each shot is a brief tracer from the town to its
 * target, with a muzzle flash at the town and a puff at the target. The layer sits above the terrain
 * and below every badge and plaque, like the order arrows. */
export class CityFireLayer {
 private readonly svg=document.createElementNS(NS,'svg');
 private tracers:Tracer[]=[];
 constructor(host:HTMLElement){
  this.svg.classList.add('city-fire-layer');this.svg.setAttribute('aria-hidden','true');host.append(this.svg);
 }
 get active():boolean{return this.tracers.length>0;}
 spawn(shots:readonly {from:Vec2;to:Vec2}[],now:number):void{
  for(const {from,to} of shots){
   const line=document.createElementNS(NS,'line'),flash=document.createElementNS(NS,'circle'),impact=document.createElementNS(NS,'circle');
   flash.classList.add('city-fire-flash');impact.classList.add('city-fire-impact');
   this.svg.append(line,flash,impact);this.tracers.push({from,to,at:now,line,flash,impact});
  }
  this.svg.dataset.shots=String(this.tracers.length);
 }
 /** Reproject live tracers; returns whether any is still showing. */
 draw(project:Project,now:number):boolean{
  this.tracers=this.tracers.filter(tracer=>{
   const age=(now-tracer.at)/LIFE;
   if(age>=1){tracer.line.remove();tracer.flash.remove();tracer.impact.remove();return false;}
   const a=project(tracer.from),b=project(tracer.to);
   for(const node of [tracer.line,tracer.flash,tracer.impact])node.style.display=a&&b?'':'none';
   if(!a||!b)return true;
   // The round flies in the first third, then everything fades. The town's ring grows past its plaque.
   const flight=Math.min(1,age*3),fade=1-Math.max(0,age-.2)/.8;
   const head={x:a.x+(b.x-a.x)*flight,y:a.y+(b.y-a.y)*flight},tail={x:a.x+(b.x-a.x)*Math.max(0,flight-.45),y:a.y+(b.y-a.y)*Math.max(0,flight-.45)};
   set(tracer.line,{x1:tail.x,y1:tail.y,x2:head.x,y2:head.y,opacity:fade});
   set(tracer.flash,{cx:a.x,cy:a.y,r:8+age*48,opacity:Math.max(0,1-age*1.6)});
   set(tracer.impact,{cx:b.x,cy:b.y,r:flight<1?0:3+(age-1/3)*24,opacity:flight<1?0:fade});
   return true;
  });
  this.svg.dataset.shots=String(this.tracers.length);
  return this.tracers.length>0;
 }
 clear():void{for(const tracer of this.tracers){tracer.line.remove();tracer.flash.remove();tracer.impact.remove();}this.tracers=[];this.svg.dataset.shots='0';}
 dispose():void{this.clear();this.svg.remove();}
}
function set(node:SVGElement,values:Record<string,number>){for(const key in values)node.setAttribute(key,values[key].toFixed(key==='opacity'?3:1));}
