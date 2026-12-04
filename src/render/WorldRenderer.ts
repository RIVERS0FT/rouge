import {MARCH_FRACTIONS,marchDispatchCount,type MarchFraction} from '../game/countryActions.ts';
import {dispatchFraction,rememberDispatchFraction} from '../platform/dispatchPreference.ts';
import {acceptCountryLayouts} from './countryLayoutState.ts';
import {BattleBadges} from './battleBadges.ts';
import {ArmyPlaques} from './armyPlaques.ts';
import {armyViews,battleViews,type ArmyView,type BattleView} from './armyViews.ts';
import {battleStrengths} from '../game/strength.ts';
import {OCEAN_LABEL_WORLD_WIDTH} from './oceanLabels.ts';
import {DispatchPreview} from './dispatchPreview.ts';
import {RoutePaintLayer} from './routePaintLayer.ts';
import {groundArrowProjection} from './groundArrowProjection.ts';
import {dispatchSources,dispatchThreshold,type ScreenPoint} from './dispatchRibbon.ts';
import {mapRegionGeometry,plaqueGarrisons,plaqueTerritories,type PlaqueTerritory} from './provincePlaques.ts';
import {mergeOptions,regionOfAtom} from '../game/territoryEconomy.ts';
import {cityShots} from '../game/cityDefense.ts';
import {PULSE_TICKS} from '../game/talentEffects.ts';
import {CityFireLayer} from './cityFire.ts';
import {staticPlaqueFlag} from './provincePlaqueFlag.ts';
import {factionFlags} from '../game/factionFlags.ts';
import type {Flag} from '../game/flags.ts';
import {MapSurface} from './mapSurface.ts';
import {FlatMapCache} from './flatMapCache.ts';
import {mapGeometryTiles,nativeBorderTiles,wideBorderTiles} from './mapGeometryTiles.ts';
import type {BorderLineTile} from './borderLineTiles.ts';
import {CountryLabelText} from './countryLabelText.ts';
import {MAP_LAYERS,layerMapEntity} from './mapLayers.ts';
import {COUNTRY_FONT_WEIGHT,COUNTRY_INK_OPACITY,COUNTRY_OUTLINE,COUNTRY_OUTLINE_OPACITY,countryInk,countryOutlineWidth} from './countryTypography.ts';
import {CoastShadow,COAST_SHADOW_WIDTH} from './coastShadow.ts';
import {PoliticalTint} from './politicalTint.ts';
import {buildCountryPlacements,fitCountryCurve,projectCountryFont,countryCurveSegment,uprightCountryArc,type CountryPlacement,type CountryPlacementCache} from './countryLabelPaths.ts';
import {OCEAN_FALLBACK} from './mapSurfaceConfig.ts';
import {countryName} from '../game/countryNames.ts';
import {buildCountryLabels,countryLetterSpacing,COUNTRY_LABEL_FONT,overlaps,labelIntersectsViewport,provinceNamesVisible,type CountryLabel,type LabelRect} from './countryLabels.ts';
import {SELECTION_GLOW_WIDTH,SELECTION_GLOW_OPACITY,selectionOverlayLift} from './selectionGlow.ts';
import {unitRenderMode,unitPresentationChanged,mapUnitsWithShips} from './unitPresentation.ts';
import {FormationMotion,UnitMotion,unitMotionFrameInterval} from './unitMotion.ts';
import {unitMotionSegment} from './unitMotionSegment.ts';
import {UnitModelRoster} from './unitModelRoster.ts';
import {InfantryMotion,modelHeading} from './infantryMotion.ts';
import {UNIT_RADIUS} from '../game/collision.ts';
import {BALANCE} from '../game/balance.ts';
import {TOWNS} from '../game/buildings.ts';
import {TownBuildings} from './townBuildings.ts';
import {BUILDING_RENDER_LIMIT,constructionVisualChanged,townModelForSlot} from './buildingPresentation.ts';
import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {buildBorderEdges,classifyBorder,borderPositions,territoryOutline,internalBorderOpacity,COUNTRY_BORDER_WIDTH,SELECTION_BORDER_WIDTH,COUNTRY_BORDER_COLOR,type BorderEdge} from './territoryBorders.ts';
import {MapInputController,type MapInputContext,type MapForceSelection} from './mapInput.ts';
import {advanceCameraDistance} from './cameraMotion.ts';
import { MAP, BOUNDS, LAND_Y, pointInProvince, provinceAt, VISIBLE_COUNT } from '../game/map.ts';
import { project, PROJECTION_ID, worldCoverDistance, cameraGroundSpan, clampViewZ, CROP_ID, WORLD_WIDTH, WORLD_CENTER, NORTH_LATITUDE, SOUTH_LATITUDE, wrapX, nearestWorldX, viewPickX } from '../game/geo.ts';
import { clipTriangle, inRect } from '../game/crop.ts';
import type { ConstructionKind, GameState, Vec2 } from '../game/types.ts';
import { factionColor, NEUTRAL_LAND_COLOR } from '../game/factionColors.ts';
export { factionColor, FACTION_COLORS } from '../game/factionColors.ts';
interface Label {sprite:THREE.Sprite;canvas:HTMLCanvasElement;texture:THREE.CanvasTexture;key:string}
interface Plaque {element:HTMLSpanElement;flag:HTMLImageElement;name:HTMLSpanElement;count:HTMLSpanElement;merge?:HTMLSpanElement}
/** The link glyph of src/ui/icons.tsx, drawn on the merge badge of a plaque. */
const MERGE_BADGE='<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.4 13.6a3.6 3.6 0 0 0 5.1 0l3.2-3.2a3.6 3.6 0 0 0-5.1-5.1l-1.3 1.3"/><path d="M13.6 10.4a3.6 3.6 0 0 0-5.1 0l-3.2 3.2a3.6 3.6 0 0 0 5.1 5.1l1.3-1.3"/></svg>';
interface Range {start:number;count:number}
/** No country palette: ownership is the only political color on the map. */
function regionColor():THREE.Color { return new THREE.Color(NEUTRAL_LAND_COLOR); }

function countryTextCurve(placement:CountryPlacement,advanceEm:number){
 const fit=fitCountryCurve(placement,advanceEm);if(!fit)return null;const {curve}=fit;
 const worldFont=fit.fontWorld*.95,section=countryCurveSegment(curve,advanceEm*worldFont/0.86),pathPoints=section.points;
      const arc=uprightCountryArc({x:pathPoints[0].x,y:pathPoints[0].z},{x:section.control.x,y:section.control.z},{x:pathPoints[pathPoints.length-1].x,y:pathPoints[pathPoints.length-1].z});
      const fontWorld=Math.min(worldFont,arc.length*.86/Math.max(1,advanceEm)),units=100/fontWorld,padding=fontWorld*1.4;
      const left=Math.min(arc.start.x,arc.control.x,arc.end.x)-padding,top=Math.min(arc.start.y,arc.control.y,arc.end.y)-padding;
      const w=(Math.max(arc.start.x,arc.control.x,arc.end.x)+padding-left)*units,h=(Math.max(arc.start.y,arc.control.y,arc.end.y)+padding-top)*units;
      const pathData=`M${((arc.start.x-left)*units).toFixed(3)},${((arc.start.y-top)*units).toFixed(3)} Q${((arc.control.x-left)*units).toFixed(3)},${((arc.control.y-top)*units).toFixed(3)} ${((arc.end.x-left)*units).toFixed(3)},${((arc.end.y-top)*units).toFixed(3)}`;
 return {fit,curve,pathPoints,fontWorld,units,left,top,w,h,pathData};
}
/** One merged land mesh, batched boundaries and a bounded label pool for the global atlas. */
export class WorldRenderer {
  readonly renderer:THREE.WebGLRenderer;
  readonly scene=new THREE.Scene();
  readonly camera=new THREE.PerspectiveCamera(40,1,0.05,20000);
  private atlas=new THREE.Group();
  private selectionOverlay=new THREE.Group();private selectionRepeats:THREE.Group[]=[];
  private viewportWidth=1;private viewportHeight=1;
  private mapSurface:MapSurface;
  private flatMapCache=new FlatMapCache();private mapRevision=0;private borderOpacity=-1;
  private countryText=new CountryLabelText(()=>{this.invalidated=true;this.backgroundFrame=true;});
  private coastShadow:CoastShadow;
  private politicalTint:PoliticalTint;
  private repeats:THREE.Group[]=[];
  private land:THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
  private admin:THREE.LineSegments;
  private countries:LineSegments2;
  private selection:LineSegments2;
  private selectionGlow:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  private selectionGlowWorker:Worker|null=null;
  private emptyGlow:THREE.BufferGeometry;private hoverGlows=new Map<number,THREE.BufferGeometry>();
  private hoverPointer:{clientX:number;clientY:number}|null=null;private hoverPickFrame=0;
  private ranges:Range[]=[];
  private colors:THREE.Float32BufferAttribute;
  /** Captor colour + quantized progress per land vertex; never the owner colour attribute. */
  private captureTint:THREE.BufferAttribute;private captureKeys=new Map<number,number>();private captureDirty=new Set<number>();private captureColor=new THREE.Color();
  private labels:Label[]=[];
  private countryComponents:CountryLabel[]=[];
  private countryGeometry=mapRegionGeometry().moments;
  private countryCampaign='';
  private countryAnchorRevision=0;
  private countryLayer:HTMLDivElement;
  private countryLabels=new Map<number,HTMLSpanElement>();
  private countryNodes=new WeakMap<HTMLSpanElement,{svg:SVGSVGElement;path:SVGPathElement;text:SVGTextElement;textPath:SVGTextPathElement}>();
  private countryPlacements=new Map<number,CountryPlacement>();
  private countryCurves=new Map<number,{placement:CountryPlacement;name:string;curve:ReturnType<typeof countryTextCurve>}>();
  private countryPlacementCache:CountryPlacementCache=new Map();
  private countryLayoutWorker:Worker|null=null;
  private countryLayoutBusy=false;
  private countryLayoutReady=false;
  private countryLayoutPending:{campaign:string;owners:number[];labels:CountryLabel[]}|null=null;
  private borderWorker:Worker|null=null;private borderWorkerReady=false;private borderWorkerBusy=false;private borderRequest=0;
  private borderPending:{campaign:string;revision:number;owners:number[];groups:string[]}|null=null;
  private countryMembers=new Map<number,string>();
  private provinceLayer:HTMLDivElement;
  private dispatchPreview:DispatchPreview;
  private routeLayer:RoutePaintLayer;
  private battleBadges:BattleBadges;private cityFire:CityFireLayer;
  private battles:BattleView[]=[];private battlePower:Map<number,Map<number,number>>|undefined;private armies:ArmyView[]=[];private armyPlaques:ArmyPlaques;
  private selectedArmies=new Set<number>();private selectedGarrisons=new Set<number>();
  private readonly selectionBox=document.createElement('div');
  private battleTimer:number|null=null;private battleLast=0;
  private actor=-1;
  private dispatchDrag:{id:number;type:string;source:number;members:number[];start:ScreenPoint;cursor:ScreenPoint;dragging:boolean;fraction:MarchFraction}|null=null;
  private dispatchTarget:{id:number;camera:string;path:string;outline:string}|null=null;
  private dispatchBoundaries=new Map<number,{members:number[];edges:BorderEdge[]}>();
  private provinceLabels=new Map<number,Plaque>();
  private provincePlaquePositions=new Map<number,{x:number;y:number}>();
  private visiblePlaques=new Set<number>();
  /** Plaque id → the group behind it that can merge with the selected region's group. */
  private mergeTargets=new Map<number,string>();private mergeKey='';
  private plaqueTerritories:PlaqueTerritory[]=[];
  private plaqueByRegion=new Map<number,PlaqueTerritory>();
  private formationHeadings=new Map<number,number>();
  private provinceAreas=mapRegionGeometry().areas;
  private provinceGarrisons=new Uint32Array(0);
  private provinceFlags=new WeakMap<Flag,string>();
  private labelMeasure=document.createElement('canvas').getContext('2d')!;
  private labelWidths=new Map<string,number>();
  private countryStamp='';
  private countryLabelRevision=0;
  private labelTimer:ReturnType<typeof setTimeout>|null=null;
  private bodies:THREE.InstancedMesh;
  private heads:THREE.InstancedMesh;
  private unitInstanceCapacity=512;
  private unitColors=new Map<number,THREE.Color>();
  private unitPoint=new THREE.Vector3();
  private towns:TownBuildings;
  private townKinds:(ConstructionKind|undefined)[]=MAP.map(()=>undefined);
  private townRevision=0;
  private townStamp='';
  private blendUniform={value:0};
  private overlayLiftUniform={value:1};
  private state:GameState|null=null;
  private renderedUnits:GameState['units']=[];
  private mapUnits:GameState['units']=[];
  private boundaryEdges:BorderEdge[]=[];private groupingStamp='';
  private selected=-1;private hover=-1;private lang:'zh'|'en'='zh';
  private ownerIds=MAP.map(()=>-1);
  private dirty=new Set<number>();
  private ray=new THREE.Raycaster();private pointer=new THREE.Vector2();private dummy=new THREE.Object3D();
  private observer:ResizeObserver;private animation=0;private last=0;
  private distance=4400;private desiredDistance=4400;private lastCameraTarget=4400;private focus=new THREE.Vector3(WORLD_CENTER.x,0,WORLD_CENTER.z);
  private desiredFocusZ=WORLD_CENTER.z;
  private globalView=true;private resized=false;
  private invalidated=true;private lastRender=0;
  private cameraPanning=false;private selectionFrame=false;
  private backgroundFrame=true;private renderRevision=0;
  private blend=0;private lastMode='';private lastLabels=0;
  private down:{x:number;y:number;fx:number;fz:number;button:number;moved:boolean;army?:number}|null=null;
  private unitMotion=new UnitMotion(unitMotionSegment);private unitsWereMoving=false;
  private visibleUnitIds=new Set<number>();
  private formationMotion=new FormationMotion();
  private visibleArmyIds=new Set<number>();private plaquesWereMoving=false;
  private unitModels=new UnitModelRoster(this.scene,()=>{this.invalidated=true;});
  private infantryMotion=new InfantryMotion(this.unitModels.attackYawOffsets);
  constructor(private host:HTMLElement,private onPick:(id:number,attack:boolean)=>void,private onMode:(near:boolean)=>void,private onDispatch:(sources:number[],target:number,fraction:MarchFraction)=>void,private onArmy:(id:number)=>void=()=>{},private onBoxSelect:(forces:MapForceSelection)=>void=()=>{},private onMerge:(groups:string[],revision:number)=>void=()=>{}) {
    this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));this.renderer.setClearColor(0x2c4147);
    this.camera.up.set(0,0,-1);
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.1;
    this.renderer.domElement.setAttribute('aria-label','世界战场');host.append(this.renderer.domElement);
    this.provinceLayer=document.createElement('div');this.provinceLayer.className='province-label-layer';this.provinceLayer.setAttribute('aria-hidden','true');
    this.countryLayer=document.createElement('div');this.countryLayer.className='country-label-layer';this.countryLayer.setAttribute('aria-hidden','true');host.append(this.countryLayer);
    this.cityFire=new CityFireLayer(host);
    this.routeLayer=new RoutePaintLayer(this.scene,this.camera,LAND_Y,()=>{this.invalidated=true;});
    this.battleBadges=new BattleBadges(host);
    this.dispatchPreview=new DispatchPreview(host,this.routeLayer);host.append(this.provinceLayer);
    this.armyPlaques=new ArmyPlaques(host,id=>this.onArmy(id));
    this.selectionBox.className='map-selection-box';this.selectionBox.hidden=true;host.append(this.selectionBox);
    this.scene.add(new THREE.HemisphereLight(0xf5eedb,0x34484b,2.3));
    const sun=new THREE.DirectionalLight(0xfff2dc,1.7);sun.position.set(-100,250,-120);this.scene.add(sun);
    this.selectionOverlay.name='selection-overlay';
    this.scene.add(this.atlas,this.flatMapCache.surface,this.selectionOverlay,this.countryText.group);
    const sea=new THREE.Mesh(new THREE.PlaneGeometry(WORLD_WIDTH,BOUNDS.bottom-BOUNDS.top),new THREE.MeshBasicMaterial({color:OCEAN_FALLBACK,toneMapped:false}));
    // Opaque land writes depth first so its pixels can reject the expensive
    // ocean shader. The sea still precedes every transparent map overlay.
    sea.renderOrder=1;
    sea.rotation.x=-Math.PI/2;sea.position.set(0,-0.25,WORLD_CENTER.z);this.atlas.add(sea);
    const graticule:number[]=[];
    for(let lon=-180;lon<=180;lon+=30){const a=project(lon,SOUTH_LATITUDE),b=project(lon,NORTH_LATITUDE);graticule.push(a.x,-0.15,a.z,b.x,-0.15,b.z);}
    for(let lat=Math.ceil(SOUTH_LATITUDE/20)*20;lat<=NORTH_LATITUDE;lat+=20){const a=project(-180,lat),b=project(180,lat);graticule.push(a.x,-0.15,a.z,b.x,-0.15,b.z);}
    this.atlas.add(this.lines(graticule,0x90afb0,0.10));
    // No decorative atlas frame: the map continues behind the edge HUD.
    const positions:number[]=[],colors:number[]=[];
    for(const province of MAP) {
      const start=positions.length/3,base=regionColor();
      for(const part of province.visible?province.parts:[]) {
        const rings=part.map(r=>r.map(p=>new THREE.Vector2(p.x,p.z)));
        const contour=rings[0],holes=rings.slice(1);
        // Earcut via Three.js supports concave outlines and holes. Each island is separate.
        const points=rings.flat(),triangles=THREE.ShapeUtils.triangulateShape(contour,holes);
        for(const tri of triangles) {
          const clipped=clipTriangle([tri[0],tri[2],tri[1]].map(i=>({x:points[i].x,z:points[i].y})),BOUNDS);
          for(let j=1;j+1<clipped.length;j++)for(const p of [clipped[0],clipped[j],clipped[j+1]]) {
            positions.push(p.x,LAND_Y,p.z);colors.push(base.r,base.g,base.b);
          }
        }

      }
      this.ranges.push({start,count:positions.length/3-start});
    }
    const edges=buildBorderEdges(MAP,BOUNDS),coasts=borderPositions(edges.filter(e=>e.atoms.length===1),0.27);
    this.coastShadow=new CoastShadow(edges,BOUNDS);this.atlas.add(this.coastShadow.surface);
    this.renderer.domElement.dataset.coastShadow='offshore';this.renderer.domElement.dataset.coastShadowWidth=String(COAST_SHADOW_WIDTH);
    // Keep coasts for selection too; political updates classify and skip them.
    this.boundaryEdges=edges;
    let minLandZ=Infinity,maxLandZ=-Infinity;for(let i=2;i<positions.length;i+=3){minLandZ=Math.min(minLandZ,positions[i]);maxLandZ=Math.max(maxLandZ,positions[i]);}
    this.renderer.domElement.dataset.landMinZ=String(minLandZ);this.renderer.domElement.dataset.landMaxZ=String(maxLandZ);
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    this.colors=new THREE.Float32BufferAttribute(colors,3);this.colors.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('color',this.colors);
    this.captureTint=new THREE.BufferAttribute(new Uint8Array(positions.length/3*4),4,true);this.captureTint.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('captureTint',this.captureTint);
    const normals=new Float32Array(positions.length);for(let i=1;i<normals.length;i+=3)normals[i]=1;geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
    const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,side:THREE.DoubleSide});
    this.flatSurface(material);this.mapSurface=new MapSurface(material,sea.material,this.renderer,()=>{this.invalidated=true;this.backgroundFrame=true;this.mapRevision++;},this.blendUniform);
    // Owned countries deepen toward their borders and coasts (GPU-only; vertex colours stay exact).
    const tintWidth=this.renderer.domElement.dataset.surfaceResolution==='compact'?2048:Math.min(4096,this.renderer.capabilities.maxTextureSize);
    this.politicalTint=new PoliticalTint(BOUNDS,{width:tintWidth,height:Math.round(tintWidth*(BOUNDS.bottom-BOUNDS.top)/(BOUNDS.right-BOUNDS.left))});
    this.politicalTint.attach(material);this.politicalTint.stripePeriod.value=11*this.renderer.getPixelRatio();this.renderer.domElement.dataset.politicalTint='painted-edges';
    this.land=new THREE.Mesh(geometry,material);this.atlas.add(mapGeometryTiles(this.land,3));
    this.admin=this.lines([],0x4c514a,internalBorderOpacity(this.distance));this.flatSurface(this.admin.material as THREE.Material);this.admin.name='region-boundaries';this.admin.renderOrder=MAP_LAYERS.regionBorder;this.atlas.add(this.admin);
    const outlines=this.lines(coasts,0x35433f,0.7);this.flatSurface(outlines.material as THREE.Material);outlines.name='coastlines';outlines.renderOrder=MAP_LAYERS.regionBorder;this.atlas.add(mapGeometryTiles(outlines,2));
    this.countries=this.wideLines([],COUNTRY_BORDER_COLOR,COUNTRY_BORDER_WIDTH);this.countries.name='country-boundaries';this.countries.renderOrder=MAP_LAYERS.countryBorder;this.atlas.add(this.countries);
    this.renderer.domElement.dataset.boundaryMode='ownership-and-management';
    this.renderer.domElement.dataset.neutralBorders='independent-territories';
    this.renderer.domElement.dataset.countryBorderWidth=String(COUNTRY_BORDER_WIDTH);
    this.renderer.domElement.dataset.selectionBorderWidth=String(SELECTION_BORDER_WIDTH);
    this.renderer.domElement.dataset.coastBorderSegments=String(coasts.length/6);
    this.renderer.domElement.dataset.regionCount=String(MAP.length);
    this.selection=this.wideLines([],0xead5a2,SELECTION_BORDER_WIDTH);this.selection.name='selected-border';this.selection.renderOrder=MAP_LAYERS.selectedBorder;this.selectionOverlay.add(this.selection);
    const glowMaterial=new THREE.MeshBasicMaterial({color:0xead5a2,transparent:true,opacity:SELECTION_GLOW_OPACITY,depthWrite:false,side:THREE.DoubleSide});
    glowMaterial.onBeforeCompile=shader=>{
      // The glow shares the flat land datum, with only a subpixel depth lift.
      shader.uniforms.uOverlayLift=this.overlayLiftUniform;
      shader.uniforms.uGlowWidth={value:SELECTION_GLOW_WIDTH};
      shader.vertexShader='uniform float uOverlayLift; attribute float edgeDistance; varying float vEdgeDistance;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvEdgeDistance = edgeDistance; transformed.y = 0.16 + (transformed.y - 0.16) * uOverlayLift;');
      shader.fragmentShader='uniform float uGlowWidth; varying float vEdgeDistance;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat fade = 1.0 - smoothstep(0.0, uGlowWidth, vEdgeDistance);\ndiffuseColor.a *= fade * fade;');
    };
    glowMaterial.customProgramCacheKey=()=> 'earth-selection-inner-glow-v5-flat';
    const initialGlow=new THREE.BufferGeometry();initialGlow.setAttribute('position',new THREE.Float32BufferAttribute([],3));initialGlow.setAttribute('edgeDistance',new THREE.Float32BufferAttribute([],1));
    this.emptyGlow=initialGlow;
    this.selectionGlow=new THREE.Mesh(initialGlow,glowMaterial);this.selectionGlow.name='selected-inner-glow';this.selectionGlow.renderOrder=MAP_LAYERS.hoverGlow;this.selectionOverlay.add(this.selectionGlow);
    // Reuse the same GPU geometry/materials. Only the camera view and picking wrap;
    // canonical entity positions and province IDs never duplicate.
    for(const offset of [-WORLD_WIDTH,WORLD_WIDTH]){const copy=this.atlas.clone(true);copy.position.x=offset;copy.visible=false;this.repeats.push(copy);this.scene.add(copy);}
    for(const offset of [-WORLD_WIDTH,WORLD_WIDTH]){const copy=this.selectionOverlay.clone(true);copy.position.x=offset;copy.visible=false;this.selectionRepeats.push(copy);this.scene.add(copy);}
    this.drawHover();
    for(let i=0;i<48;i++) {
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false,transparent:true}));sprite.renderOrder=MAP_LAYERS.countryName;sprite.visible=false;
      this.labels.push({sprite,canvas,texture,key:''});this.scene.add(sprite);
    }
    this.bodies=new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.13,0.34,3,5),new THREE.MeshStandardMaterial({roughness:1}),512);
    this.heads=new THREE.InstancedMesh(new THREE.SphereGeometry(0.14,5,4),new THREE.MeshStandardMaterial({color:0xd2c8ad,roughness:1}),512);
    this.towns=new TownBuildings(this.scene,()=>{this.invalidated=true;this.backgroundFrame=true;});
    for(const mesh of [this.bodies,this.heads]){layerMapEntity(mesh,mesh.material as THREE.Material);mesh.frustumCulled=false;mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.count=0;this.scene.add(mesh);}
    host.addEventListener('pointerdown',this.plaquePointerDown,true);host.addEventListener('click',this.plaqueClick);host.addEventListener('wheel',this.plaqueWheel,{passive:false});host.addEventListener('contextmenu',this.contextMenu);
    window.addEventListener('keydown',this.dispatchKey,true);window.addEventListener('pointerdown',this.dispatchOutsidePointer,true);window.addEventListener('blur',this.cancelDispatch);
    document.addEventListener('visibilitychange',this.dispatchVisibility);
    const c=this.renderer.domElement;c.tabIndex=0;c.addEventListener('keydown',this.keyDown);c.addEventListener('pointerdown',this.pointerDown);c.addEventListener('pointermove',this.pointerMove);c.addEventListener('pointerup',this.pointerUp);c.addEventListener('pointercancel',this.pointerCancel);c.addEventListener('lostpointercapture',this.pointerCancel);c.addEventListener('wheel',this.wheel,{passive:false});
    c.addEventListener('pointerleave',this.clearHover);
    this.flatMapCache.attach(this.atlas,this.renderer);
    // Geography and world-wrap transforms never move. Updating thousands of
    // unchanged matrices for every cache tile consumes the gesture's CPU budget.
    this.scene.matrixAutoUpdate=false;
    for(const root of [this.atlas,...this.repeats,this.selectionOverlay,...this.selectionRepeats]){root.traverse(object=>{object.updateMatrix();object.matrixAutoUpdate=false;});root.updateMatrixWorld(true);}
    this.observer=new ResizeObserver(this.resize);this.observer.observe(host);this.resize();this.animation=requestAnimationFrame(this.frame);
  }
  /** Grow GPU buffers; render allocation must never act as a simulation cap. */
  private ensureUnitCapacity(required:number) {
    if(required<=this.unitInstanceCapacity)return;
    let capacity=this.unitInstanceCapacity;while(capacity<required)capacity*=2;
    const grow=(old:THREE.InstancedMesh)=>{
      const next=new THREE.InstancedMesh(old.geometry,old.material,capacity);layerMapEntity(next,next.material as THREE.Material);
      next.frustumCulled=false;next.instanceMatrix.setUsage(THREE.DynamicDrawUsage);next.count=0;
      this.scene.remove(old);old.dispose();this.scene.add(next);return next;
    };
    this.bodies=grow(this.bodies);this.heads=grow(this.heads);
    this.unitInstanceCapacity=capacity;
  }
  private lines(points:number[],color:number,opacity:number) {
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
    return new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color,transparent:true,opacity,depthWrite:false}));
  }
  /** Mesh-backed screen-space lines: WebGL native linewidth is often fixed at
   * one device pixel, so it cannot express a border hierarchy on phones. */
  private wideLines(points:number[],color:number,width:number) {
    const geometry=new LineSegmentsGeometry().setPositions(points);
    const material=new LineMaterial({color,linewidth:width,worldUnits:false,transparent:true,depthWrite:false,alphaToCoverage:true});
    material.onBeforeCompile=shader=>{
      shader.uniforms.uOverlayLift=this.overlayLiftUniform;shader.vertexShader='uniform float uOverlayLift;\n'+shader.vertexShader;
      for(const endpoint of ['instanceStart','instanceEnd'])shader.vertexShader=shader.vertexShader.replace(`vec4( ${endpoint}, 1.0 )`,`vec4( vec3(${endpoint}.x, 0.16 + (${endpoint}.y - 0.16) * uOverlayLift, ${endpoint}.z), 1.0 )`);
    };
    material.customProgramCacheKey=()=> 'earth-wide-border-v3-flat';
    const lines=new LineSegments2(geometry,material);lines.visible=points.length>0;return lines;
  }
  private replaceWideGeometry(lines:LineSegments2,points:number[]|Float32Array,tiles?:readonly BorderLineTile[]) {
    const geometry=new LineSegmentsGeometry().setPositions(points);lines.geometry.dispose();lines.geometry=geometry;lines.visible=points.length>0;
    for(const copy of lines===this.selection?this.selectionRepeats:this.repeats){const repeat=copy.getObjectByName(lines.name) as LineSegments2;repeat.geometry=geometry;repeat.visible=lines.visible;}
    if(lines===this.countries){geometry.setDrawRange(0,0);this.replaceBorderTiles(lines,wideBorderTiles(lines,128,tiles));}
  }
  private replaceBorderTiles(source:THREE.Mesh|THREE.LineSegments,tiles:THREE.Group){
    tiles.traverse(object=>{object.updateMatrix();object.matrixAutoUpdate=false;});
    source.traverse(object=>{if(object!==source&&(object as THREE.Mesh).geometry)(object as THREE.Mesh).geometry.dispose();});source.clear();source.add(tiles);
    for(const copy of this.repeats){const repeat=copy.getObjectByName(source.name)!;repeat.clear();repeat.add(tiles.clone(true));}
    for(const root of [this.atlas,...this.repeats])root.updateMatrixWorld(true);
  }
  private flatSurface(material:THREE.Material) {
    // uRelief remains the political tint's near-view color strength, not elevation.
    material.onBeforeCompile=shader=>{shader.uniforms.uRelief=this.blendUniform;shader.uniforms.uOverlayLift=this.overlayLiftUniform;shader.vertexShader='uniform float uOverlayLift;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.y = 0.16 + (transformed.y - 0.16) * uOverlayLift;');};
    material.customProgramCacheKey=()=> 'earth-flat-surface-v3-subpixel-lift';
  }
  update(state:GameState,selected:number,lang:'zh'|'en',actor:number) {
    // Do not redraw the global atlas for HP/cooldown/tick-only snapshots. Tiny
    // movements accumulate from the last rendered state, never the previous tick.
    const battleChange=this.state?.units!==state.units||this.state?.armies!==state.armies||this.state?.players!==state.players||this.actor!==actor;
    if(this.state!==state){
      this.mapUnits=mapUnitsWithShips(state.units);
      this.formationHeadings.clear();
      for(const army of state.armies)if(army.formation)this.formationHeadings.set(army.id,Math.PI/2-army.formation.heading);
      const garrisons=plaqueGarrisons(state);
      if((provinceNamesVisible(this.distance)||this.selectedGarrisons.size)&&garrisons.some((count,id)=>count!==this.provinceGarrisons[id]))this.invalidated=true;
      this.provinceGarrisons=garrisons;
      const now=performance.now();
      this.formationMotion.update(state,now);
      if(unitRenderMode(this.blend)==='3d'){
        if(unitPresentationChanged(this.renderedUnits,this.mapUnits,this.distance,this.viewportHeight))this.invalidated=true;
        this.unitMotion.update({campaign:state.campaign,tick:state.tick,units:this.mapUnits},now);
        if(this.infantryMotion.update({campaign:state.campaign,tick:state.tick,units:this.mapUnits},now,this.visibleUnitIds,this.formationHeadings))this.invalidated=true;
      }
      // The count is authoritative, even when changes to hidden garrisons need no draw.
      if(this.state?.units.length!==state.units.length)this.renderer.domElement.dataset.totalUnits=String(state.units.length);
    }
    // Each new day the garrisoned towns fire (cityDefense.ts); the volley is drawn from the state as it arrives.
    const volley=this.state?.campaign===state.campaign&&Math.floor(state.tick/PULSE_TICKS)>Math.floor(this.state.tick/PULSE_TICKS);
    if(this.state&&this.state.campaign!==state.campaign)this.cityFire.clear();
    if(this.actor!==actor||this.state?.campaign!==state.campaign){this.cancelDispatch();this.invalidated=true;}
    else if(this.state?.grouping.revision!==state.grouping.revision)this.invalidated=true;
    this.actor=actor;
    this.state=state;
    if(volley&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      const shots=cityShots(state);
      if(shots.length){this.cityFire.spawn(shots.map(shot=>({from:MAP[shot.region].center,to:{x:shot.unit.x,z:shot.unit.z}})),performance.now());this.invalidated=true;}
    }
    if(battleChange)this.scheduleBattleContacts();
    if(this.dispatchDrag&&state.provinces[this.dispatchDrag.source].owner!==actor)this.cancelDispatch();
    const grouping=state.grouping,stamp=`${state.campaign}:${grouping.revision}`;
    let ownershipChanged=false;
    for(const p of state.provinces){
      if(constructionVisualChanged(this.townKinds[p.id],p.construction)){
        this.townKinds[p.id]=p.construction?.kind;this.townRevision++;this.invalidated=true;
      }
      if(this.ownerIds[p.id]!==p.owner){this.ownerIds[p.id]=p.owner;this.dirty.add(p.id);ownershipChanged=true;}
      // Quantized (captor, progress) key: hatching updates only when it visibly changes.
      const capture=p.captor>=0&&p.capture>0?p.captor*64+Math.max(1,Math.min(63,Math.round(p.capture/BALANCE.capture.days*63))):0;
      if((this.captureKeys.get(p.id)??0)!==capture){if(capture)this.captureKeys.set(p.id,capture);else this.captureKeys.delete(p.id);this.captureDirty.add(p.id);this.invalidated=true;}
    }
    const countryStamp=JSON.stringify([state.campaign,state.players.map(p=>[p.name,p.ai,p.country,p.flag])]);
    if(ownershipChanged||state.campaign!==this.countryCampaign){
      if(state.campaign!==this.countryCampaign){
        this.countryPlacements.clear();this.countryPlacementCache.clear();this.countryCurves.clear();
        for(const label of this.countryLabels.values()){this.countryText.remove(label);label.remove();}this.countryLabels.clear();
      }
      this.countryCampaign=state.campaign;this.countryComponents=buildCountryLabels(MAP,this.ownerIds,this.countryGeometry);this.lastLabels=0;this.invalidated=true;
      this.requestCountryLayout();
      this.renderer.domElement.dataset.countryAnchorRevision=String(++this.countryAnchorRevision);
      this.renderer.domElement.dataset.countryComponents=String(this.countryComponents.length);
    }
    if(countryStamp!==this.countryStamp){this.countryStamp=countryStamp;this.lastLabels=0;this.invalidated=true;}
    if(stamp!==this.groupingStamp||ownershipChanged){
      this.mapRevision++;
      if(stamp!==this.groupingStamp){
        this.plaqueTerritories=plaqueTerritories(MAP,grouping,this.provinceAreas);
        this.plaqueByRegion.clear();for(const territory of this.plaqueTerritories)for(const id of territory.members)this.plaqueByRegion.set(id,territory);
        this.dispatchBoundaries.clear();this.dispatchTarget=null;
        // Regrouping elsewhere (another country's merge, say) leaves a drag alone; a changed source territory ends it.
        const drag=this.dispatchDrag,source=drag&&this.plaqueByRegion.get(drag.source);
        if(drag&&(source?.id!==drag.source||source.members.length!==drag.members.length||source.members.some(id=>!drag.members.includes(id))))this.cancelDispatch();
      }
      this.groupingStamp=stamp;
      this.requestBorders(MAP.map(p=>grouping.atomToGroup[p.code]??`atom:${p.id}`));
      this.renderer.domElement.dataset.managementRevision=String(grouping.revision);this.invalidated=true;
    }
    if(this.lang!==lang){this.invalidated=true;this.backgroundFrame=true;this.lastLabels=0;}this.lang=lang;this.renderer.domElement.setAttribute('aria-label',lang==='zh'?'世界战场':'World theatre');
    if(selected!==this.selected){this.selected=selected;this.drawSelection();this.lastLabels=0;this.selectionFrame=true;this.invalidated=true;}
    const mergeKey=`${this.groupingStamp}:${this.countryAnchorRevision}:${this.selected}:${actor}:${state.winner}`;
    if(mergeKey!==this.mergeKey){this.mergeKey=mergeKey;this.refreshMergeTargets();}
  }
  /** Plaques of the groups that can join the selected region's group: you hold both whole and they touch. */
  private refreshMergeTargets(){
    const state=this.state!,targets=new Map<number,string>();
    if(this.selected>=0&&state.winner===null)for(const group of mergeOptions(state,this.selected,this.actor)){
      const territory=this.plaqueByRegion.get(regionOfAtom(group.atoms[0])!);
      if(territory)targets.set(territory.id,group.id);
    }
    if(targets.size!==this.mergeTargets.size||[...targets].some(([id,group])=>this.mergeTargets.get(id)!==group)){this.mergeTargets=targets;this.lastLabels=0;this.invalidated=true;}
    this.renderer.domElement.dataset.mergeTargets=String(targets.size);
  }
  /** Light up a region from outside the map (a merge choice in the region window); -1 clears it. */
  previewRegion(id:number){if(this.mapInput.active)this.setHover(id);}
  private requestBorders(groups:string[]){
    this.borderPending={campaign:this.state!.campaign,revision:++this.borderRequest,owners:[...this.ownerIds],groups};this.renderer.domElement.dataset.borderLayoutState='pending';
    if(!this.borderWorker){
      const worker=new Worker(new URL('./mapBorders.worker.ts',import.meta.url),{type:'module'});this.borderWorker=worker;
      worker.onmessage=({data}:{data:{type?:'ready';campaign:string;revision:number;admin:Float32Array;country:Float32Array;adminTiles:BorderLineTile[];countryTiles:BorderLineTile[];attributes:Record<string,Float32Array>;segments:number}})=>{
        if(this.borderWorker!==worker)return;
        if(data.type==='ready'){this.borderWorkerReady=true;this.flushBorders();return;}
        this.borderWorkerBusy=false;
        if(data.campaign===this.state?.campaign){
          const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data.admin,3));this.admin.geometry.dispose();this.admin.geometry=geometry;
          for(const copy of this.repeats)(copy.getObjectByName('region-boundaries') as THREE.LineSegments).geometry=geometry;
          geometry.setDrawRange(0,0);this.replaceBorderTiles(this.admin,nativeBorderTiles(this.admin,data.adminTiles));
          this.replaceWideGeometry(this.countries,data.country,data.countryTiles);this.politicalTint.setRibbon(data.attributes,data.segments);
          const d=this.renderer.domElement.dataset;d.managementBorderSegments=String(data.admin.length/6);d.countryBorderSegments=String(data.country.length/6);d.politicalTintSegments=String(data.segments);d.borderLayoutState=this.borderPending?'pending':'ready';
          this.mapRevision++;this.invalidated=true;this.backgroundFrame=true;
        }
        this.flushBorders();
      };
      worker.onerror=()=>{if(this.borderWorker===worker){worker.terminate();this.borderWorker=null;this.borderWorkerReady=false;this.borderWorkerBusy=false;this.renderer.domElement.dataset.borderLayoutState='failed';}};
    }
    this.flushBorders();
  }
  private flushBorders(){if(!this.borderWorkerReady||this.borderWorkerBusy||!this.borderPending)return;this.borderWorkerBusy=true;this.borderWorker!.postMessage(this.borderPending);this.borderPending=null;}
  private requestCountryLayout(){
    const members=new Map<number,number[]>();
    for(let id=0;id<this.ownerIds.length;id++){const owner=this.ownerIds[id];if(owner<0||!MAP[id].visible)continue;const ids=members.get(owner)??[];ids.push(id);members.set(owner,ids);}
    this.countryMembers=new Map([...members].map(([owner,ids])=>[owner,ids.join(',')]));
    for(const owner of this.countryPlacementCache.keys())if(!this.countryMembers.has(owner)){
      this.countryPlacements.delete(owner);this.countryPlacementCache.delete(owner);this.countryCurves.delete(owner);
    }
    // Never blank an existing title while waiting for a worker. Gains keep the
    // exact old path; losses refit only if invalid. Material growth stays visible
    // here while the worker prepares a larger title against its last-fit baseline.
    // This synchronous safety pass is bounded to changed, already-visible owners,
    // never the initial full-country layout and never a camera/render frame.
    const changed=this.countryComponents.filter(label=>{const old=this.countryPlacementCache.get(label.owner);return old&&old.members!==this.countryMembers.get(label.owner);});
    if(changed.length){
      const cache:CountryPlacementCache=new Map(changed.map(label=>[label.owner,this.countryPlacementCache.get(label.owner)!]));
      const ready=buildCountryPlacements(MAP,this.ownerIds,changed,this.boundaryEdges,cache,BOUNDS,{deferGrowth:true});
      for(const [owner,placement] of ready){this.countryPlacementCache.set(owner,cache.get(owner)!);this.countryPlacements.set(owner,placement);}
    }
    this.countryLayoutPending={campaign:this.countryCampaign,owners:[...this.ownerIds],labels:this.countryComponents};
    if(!this.countryLayoutWorker){
      try{
        this.countryLayoutReady=false;
        const worker=new Worker(new URL('./countryLabelLayout.worker.ts',import.meta.url),{type:'module'});this.countryLayoutWorker=worker;
        worker.onmessage=({data}:{data:{type:'ready'}|{type:'layout';campaign:string;entries:[number,{members:string;placement:CountryPlacement}][]}})=>{
          if(this.countryLayoutWorker!==worker)return;
          if(data.type==='ready'){this.countryLayoutReady=true;this.flushCountryLayout();return;}
          this.countryLayoutBusy=false;
          acceptCountryLayouts(this.countryCampaign,this.countryMembers,this.countryPlacementCache,this.countryPlacements,data);
          this.invalidated=true;this.backgroundFrame=true;this.flushCountryLayout();
        };
        worker.onerror=()=>{if(this.countryLayoutWorker===worker){worker.terminate();this.countryLayoutWorker=null;this.countryLayoutReady=false;this.countryLayoutBusy=false;this.renderer.domElement.dataset.countryLayoutState='failed';}};
      }catch{
        this.countryPlacements=buildCountryPlacements(MAP,this.ownerIds,this.countryComponents,this.boundaryEdges,this.countryPlacementCache);
        this.countryLayoutPending=null;this.renderer.domElement.dataset.countryLayoutState='fallback';return;
      }
    }
    this.flushCountryLayout();
  }
  private flushCountryLayout(){
    if(this.countryLayoutBusy)return;
    if(!this.countryLayoutReady){this.renderer.domElement.dataset.countryLayoutState='pending';return;}
    if(!this.countryLayoutPending){this.renderer.domElement.dataset.countryLayoutState='ready';return;}
    this.countryLayoutBusy=true;this.renderer.domElement.dataset.countryLayoutState='pending';
    this.countryLayoutWorker!.postMessage(this.countryLayoutPending);this.countryLayoutPending=null;
  }
  private drawSelection() {
    const points:number[]=[];
    // Reuse dissolved region boundaries for both outline and glow. Source parts
    // retain administrative geometry, but their shared sides are not game borders.
    if(this.selected>=0&&MAP[this.selected].visible)for(const edge of this.boundaryEdges)if(edge.atoms.includes(this.selected)){
      const {a,b}=edge;points.push(a.x,0.32,a.z,b.x,0.32,b.z);
    }
    this.replaceWideGeometry(this.selection,points);
    this.renderer.domElement.dataset.selectionStyle='outline-hover-glow';
    this.renderer.domElement.dataset.selectionLayer='live';
    this.renderer.domElement.dataset.selectedRegion=String(this.selected);
  }
  private setHover(id:number){
    if(id>=0&&!MAP[id]?.visible)id=-1;
    if(id===this.hover)return;this.hover=id;this.drawHover();this.selectionFrame=true;this.invalidated=true;
  }
  private replaceGlow(geometry:THREE.BufferGeometry){
    this.selectionGlow.geometry=geometry;for(const copy of this.selectionRepeats)(copy.getObjectByName('selected-inner-glow') as THREE.Mesh).geometry=geometry;
    this.renderer.domElement.dataset.selectionGlowVertices=String(geometry.getAttribute('position').count);
  }
  private drawHover(){
    this.selectionGlowWorker?.terminate();this.selectionGlowWorker=null;
    this.replaceGlow(this.emptyGlow);
    this.renderer.domElement.dataset.selectionGlowCoverage='single-nearest-boundary';
    this.renderer.domElement.dataset.selectionGlowOpacity=String(SELECTION_GLOW_OPACITY);
    this.renderer.domElement.dataset.selectionGlowVertices='0';this.renderer.domElement.dataset.selectionGlowPending='false';delete this.renderer.domElement.dataset.selectionGlowError;
    this.renderer.domElement.dataset.selectionGlowWidth=String(SELECTION_GLOW_WIDTH);
    this.renderer.domElement.dataset.hoveredRegion=String(this.hover);
    const range=this.ranges[this.hover];if(!range?.count)return;
    const cached=this.hoverGlows.get(this.hover);if(cached){this.hoverGlows.delete(this.hover);this.hoverGlows.set(this.hover,cached);this.replaceGlow(cached);return;}
    const segments:[Vec2,Vec2][]=[];for(const edge of this.boundaryEdges)if(edge.atoms.includes(this.hover))segments.push([edge.a,edge.b]);if(!segments.length)return;
    // Large coastlines are rebuilt off-thread; only tiny bounded buffers are copied
    // on hover. A newer hover cancels stale work instead of queuing it.
    const land=(this.land.geometry.getAttribute('position').array as Float32Array).slice(range.start*3,(range.start+range.count)*3);
    const edges=Float64Array.from(segments.flatMap(([a,b])=>[a.x,a.z,b.x,b.z]));
    try{
      const worker=new Worker(new URL('./selectionGlow.worker.ts',import.meta.url),{type:'module'});this.selectionGlowWorker=worker;
      this.renderer.domElement.dataset.selectionGlowPending='true';
      worker.onmessage=({data}:{data:{positions:Float32Array;distance:Float32Array;elapsed:number}})=>{
        if(this.selectionGlowWorker!==worker)return;
        const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(data.positions,3));geometry.setAttribute('edgeDistance',new THREE.BufferAttribute(data.distance,1));
        this.hoverGlows.set(this.hover,geometry);let vertices=0;for(const entry of this.hoverGlows.values())vertices+=entry.getAttribute('position').count;
        while(this.hoverGlows.size>1&&(this.hoverGlows.size>8||vertices>1_000_000)){const id=this.hoverGlows.keys().next().value!,old=this.hoverGlows.get(id)!;vertices-=old.getAttribute('position').count;this.hoverGlows.delete(id);old.dispose();}
        this.replaceGlow(geometry);
        this.renderer.domElement.dataset.selectionGlowVertices=String(data.distance.length);this.renderer.domElement.dataset.selectionGlowBuildMs=data.elapsed.toFixed(1);this.renderer.domElement.dataset.selectionGlowPending='false';this.selectionFrame=true;this.invalidated=true;
        worker.terminate();this.selectionGlowWorker=null;
      };
      worker.onerror=()=>{if(this.selectionGlowWorker===worker){this.renderer.domElement.dataset.selectionGlowPending='false';this.renderer.domElement.dataset.selectionGlowError='workerFailed';worker.terminate();this.selectionGlowWorker=null;}};
      worker.postMessage({land,edges,width:SELECTION_GLOW_WIDTH},[land.buffer,edges.buffer]);
    }catch{this.selectionGlowWorker?.terminate();this.selectionGlowWorker=null;this.renderer.domElement.dataset.selectionGlowPending='false';this.renderer.domElement.dataset.selectionGlowError='workerUnavailable';}

  }
  zoom(delta:number){this.mapInput.dispatch({type:'zoom',distance:this.desiredDistance*Math.exp(delta*0.008)});}
  view(mode:'strategic'|'terrain') {
    this.clearHover();
    this.renderer.domElement.dataset.settled='false';this.invalidated=true;
    if(mode==='strategic'){this.globalView=true;this.focus.set(WORLD_CENTER.x,0,WORLD_CENTER.z);this.desiredFocusZ=WORLD_CENTER.z;this.desiredDistance=worldCoverDistance(this.camera.aspect);}
    else if(this.selected>=0)this.focusProvince(this.selected);
  }
  focusProvince(id:number) {
    this.clearHover();
    const p=MAP[id];if(!p?.visible)return;this.renderer.domElement.dataset.settled='false';this.globalView=false;this.invalidated=true;this.focus.set(p.center.x,0,p.center.z);this.desiredFocusZ=p.center.z;
    this.desiredDistance=THREE.MathUtils.clamp(Math.max(p.bounds.right-p.bounds.left,p.bounds.bottom-p.bounds.top)*2.4,16,240);
  }
  private resize=()=>{this.cancelDispatch();this.backgroundFrame=true;this.down=null;this.touches.clear();this.touchBase=null;this.touchMoved=true;this.invalidated=true;this.renderer.domElement.dataset.settled='false';const w=this.host.clientWidth,h=this.host.clientHeight;if(w<1||h<1)return;this.viewportWidth=w;this.viewportHeight=h;this.renderer.setSize(w,h);this.routeLayer.resize(w,h,this.renderer.getPixelRatio());this.camera.aspect=w/h;this.camera.updateProjectionMatrix();if(this.globalView){this.desiredDistance=worldCoverDistance(w/h);if(!this.resized)this.distance=this.desiredDistance;}this.desiredDistance=Math.min(this.desiredDistance,worldCoverDistance(w/h));this.distance=Math.min(this.distance,worldCoverDistance(w/h));this.resized=true;};
  private pick(e:Pick<PointerEvent,'clientX'|'clientY'>):number {
    const r=this.renderer.domElement.getBoundingClientRect();this.pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);this.ray.setFromCamera(this.pointer,this.camera);
    const point=new THREE.Vector3(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),-LAND_Y);
    if(!this.ray.ray.intersectPlane(plane,point))return -1;
    return provinceAt(viewPickX(point.x,this.globalView),point.z);
  }
  private mapInput=new MapInputController(action=>{
    this.invalidated=true;this.renderer.domElement.dataset.settled='false';
    if(action.type==='select'){this.onPick(action.region,action.attack);return;}
    if(action.type==='deselect'){this.onPick(-1,false);return;}
    this.clearHover();
    this.globalView=false;
    if(action.type==='zoom')this.desiredDistance=THREE.MathUtils.clamp(action.distance,5,worldCoverDistance(this.camera.aspect));
    else {this.cameraPanning=true;this.focus.x=wrapX(action.x);this.desiredFocusZ=THREE.MathUtils.clamp(action.z,BOUNDS.top,BOUNDS.bottom);}
  });
  setInputContext(context:MapInputContext){
    this.clearHover();
    if(this.labelTimer!==null){clearTimeout(this.labelTimer);this.labelTimer=null;}
    this.backgroundFrame=true;this.invalidated=true;this.lastLabels=0;
    this.cancelDispatch();this.mapInput.setContext(context);this.down=null;this.touches.clear();this.touchBase=null;this.touchMoved=true;
    this.renderer.domElement.dataset.inputContext=context;
  }
  private touches=new Map<number,{x:number;y:number}>();
  private touchBase:{x:number;y:number;span:number;distance:number;fx:number;fz:number}|null=null;
  private touchMoved=false;
  private touchStartedAt=0;
  private clearHover=()=>{if(this.hoverPickFrame)cancelAnimationFrame(this.hoverPickFrame);this.hoverPickFrame=0;this.hoverPointer=null;this.setHover(-1);};
  private queueHover(e:PointerEvent){
    this.hoverPointer={clientX:e.clientX,clientY:e.clientY};if(this.hoverPickFrame)return;
    this.hoverPickFrame=requestAnimationFrame(()=>{this.hoverPickFrame=0;const point=this.hoverPointer;if(!point||!this.mapInput.active||this.down)return;
      this.setHover(document.elementFromPoint(point.clientX,point.clientY)===this.renderer.domElement?this.pick(point):-1);
    });
  }
  private resetTouchBase(){
    const points=[...this.touches.values()];if(!points.length){this.touchBase=null;return;}
    const a=points[0],b=points[1]??a;
    this.touchBase={x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.hypot(b.x-a.x,b.y-a.y),distance:this.desiredDistance,fx:this.focus.x,fz:this.desiredFocusZ};
  }
  private plaqueAt(element:Element|null){
    const plaque=element?.closest<HTMLElement>('.province-label');
    return plaque&&!plaque.hidden&&this.provinceLayer.contains(plaque)?plaque:null;
  }
  private mapElementAt(x:number,y:number){
    const element=document.elementFromPoint(x,y);
    if(element?.closest('.army-plaque'))return this.renderer.domElement;
    return element===this.renderer.domElement?this.renderer.domElement:this.plaqueAt(element);
  }
  private pickedRegion(element:HTMLElement,e:Pick<PointerEvent,'clientX'|'clientY'>){
    return element===this.renderer.domElement?this.pick(e):Number(element.dataset.region??-1);
  }
  private cancelDispatch=()=>{
    this.down=null;this.selectionBox.hidden=true;
    const gesture=this.dispatchDrag;this.dispatchDrag=null;
    if(gesture)this.provinceLabels.get(gesture.source)?.element.removeAttribute('data-dispatching');
    this.dispatchPreview.clear();this.dispatchTarget=null;
  };
  private dispatchVisibility=()=>{if(document.hidden)this.cancelDispatch();};
  private dispatchOutsidePointer=(event:PointerEvent)=>{
    if(this.dispatchDrag&&event.pointerId!==this.dispatchDrag.id&&(event.pointerType==='touch'||event.pointerType==='pen')&&!this.host.contains(event.target as Node))this.cancelDispatch();
  };
  private cycleDispatchFraction(){
    const gesture=this.dispatchDrag;if(!gesture?.dragging)return;
    gesture.fraction=MARCH_FRACTIONS[(MARCH_FRACTIONS.indexOf(gesture.fraction)+1)%MARCH_FRACTIONS.length];
    rememberDispatchFraction(gesture.fraction);
    this.drawDispatch();
  }
  private dispatchKey=(event:KeyboardEvent)=>{
    if(event.key==='Escape'&&this.down?.button===0&&this.down.moved){
      this.cancelDispatch();event.preventDefault();event.stopImmediatePropagation();return;
    }
    if(!this.dispatchDrag||!this.mapInput.active)return;
    if(event.key==='Escape')this.cancelDispatch();
    else if(event.key==='Tab'&&this.dispatchDrag.dragging&&!event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
      if(!event.repeat)this.cycleDispatchFraction();
    }else return;
    event.preventDefault();event.stopImmediatePropagation();
  };
  private plaqueClick=(event:MouseEvent)=>{
    const badge=(event.target as Element).closest?.('.province-plaque-merge');if(!badge)return;
    event.preventDefault();event.stopPropagation();
    const plaque=badge.closest<HTMLElement>('.province-label'),group=plaque&&this.mergeTargets.get(Number(plaque.dataset.region)),state=this.state;
    if(!group||!state||!this.mapInput.active||!MAP[this.selected])return;
    this.onMerge([state.grouping.atomToGroup[MAP[this.selected].code],group].sort(),state.grouping.revision);
  };
  private plaqueWheel=(event:WheelEvent)=>{if(this.plaqueAt(event.target as Element))this.wheel(event);};
  private plaquePointerDown=(e:PointerEvent)=>{
    if(!this.mapInput.active)return;
    // A merge badge is a button: it neither selects, pans nor starts a dispatch.
    if((e.target as Element).closest?.('.province-plaque-merge')){e.preventDefault();e.stopPropagation();return;}
    if(e.pointerType==='mouse'&&e.button===1&&e.target!==this.renderer.domElement){
      this.pointerDown(e);e.stopPropagation();return;
    }
    const army=(e.target as Element).closest<HTMLElement>('.army-plaque[data-own="true"]');
    if(army&&e.pointerType==='mouse'){
      this.pointerDown(e);if(this.down&&e.button===0&&!e.shiftKey)this.down.army=Number(army.dataset.army);
      e.stopPropagation();return;
    }
    const touch=e.pointerType==='touch'||e.pointerType==='pen',gesture=this.dispatchDrag,plaque=this.plaqueAt(e.target as Element);
    if(gesture){
      if(e.pointerId===gesture.id||!touch)return;
      if(gesture.dragging&&gesture.type!=='mouse'&&this.dispatchPreview.isTierControl(e.target)){
        this.cycleDispatchFraction();e.preventDefault();e.stopImmediatePropagation();return;
      }
      this.cancelDispatch();
      // Promote the first contact to the ordinary pinch recognizer. It was
      // captured by the canvas from the start, so neither touch is lost.
      if(gesture.type==='touch'||gesture.type==='pen')this.touches.set(gesture.id,gesture.cursor);
      this.pointerDown(e);e.stopPropagation();return;
    }
    if(!plaque)return;
    if(plaque.dataset.dispatchSource!=='true'||e.button!==0||e.shiftKey||this.touches.size>0||this.down){
      this.pointerDown(e);e.stopPropagation();return;
    }
    const source=Number(plaque.dataset.region),territory=this.plaqueTerritories.find(group=>group.id===source);
    if(!territory||this.ownerIds[source]!==this.actor)return;
    const point={x:e.clientX,y:e.clientY};
    this.dispatchDrag={id:e.pointerId,type:e.pointerType,source,members:territory.members,start:point,cursor:point,dragging:false,fraction:dispatchFraction()};
    // Hover can pick across overlays via elementFromPoint, but releases must
    // reach this renderer even outside the canvas.
    try{this.renderer.domElement.setPointerCapture(e.pointerId);}catch{/* Synthetic pointer events. */}
    this.renderer.domElement.focus({preventScroll:true});e.preventDefault();
  };
  private dispatchRegion(x:number,y:number){
    const element=this.mapElementAt(x,y);if(!element)return -1;
    const id=this.pickedRegion(element,{clientX:x,clientY:y});
    return MAP[id]?.playable&&this.dispatchDrag&&dispatchSources(this.dispatchDrag.members,id,this.actor,this.ownerIds,this.provinceGarrisons).length?id:-1;
  }
  private dispatchTargetPath(id:number){
    if(id<0)return {path:'',outline:''};
    const w=this.host.clientWidth/2,h=this.host.clientHeight/2;
    const camera=[this.focus.x,this.focus.z,this.distance,w,h,this.groupingStamp].join(':');
    if(this.dispatchTarget?.id===id&&this.dispatchTarget.camera===camera)return this.dispatchTarget;
    let geometry=this.dispatchBoundaries.get(id);
    if(!geometry){
      // March destinations remain administrative regions even when their
      // plaque and management account belong to a larger strategic area.
      const members=[id];
      geometry={members,edges:territoryOutline(this.boundaryEdges,new Set(members))};
      if(this.dispatchBoundaries.size>=8)this.dispatchBoundaries.delete(this.dispatchBoundaries.keys().next().value!);
      this.dispatchBoundaries.set(id,geometry);
    }
    const projected=new THREE.Vector3();
    const path=geometry.members.flatMap(member=>MAP[member].parts).flatMap(polygon=>{
      const anchor=polygon[0][0].x,shift=nearestWorldX(anchor,this.focus.x)-anchor;
      return polygon.map(ring=>`M${ring.map(v=>{
        projected.set(v.x+shift,LAND_Y,v.z).project(this.camera);
        return `${((projected.x+1)*w).toFixed(1)},${((1-projected.y)*h).toFixed(1)}`;
      }).join('L')}Z`);
    }).join('');
    const outline=geometry.edges.map(({a,b})=>{
      const ax=nearestWorldX(a.x,this.focus.x),bx=nearestWorldX(b.x,ax);
      const p=projected.set(ax,LAND_Y,a.z).project(this.camera),start=`${((p.x+1)*w).toFixed(1)},${((1-p.y)*h).toFixed(1)}`;
      projected.set(bx,LAND_Y,b.z).project(this.camera);
      return `M${start}L${((projected.x+1)*w).toFixed(1)},${((1-projected.y)*h).toFixed(1)}`;
    }).join('');
    this.dispatchTarget={id,camera,path,outline};return this.dispatchTarget;
  }
  private drawDispatch(){
    const gesture=this.dispatchDrag;if(!gesture?.dragging)return;
    const {x:clientX,y:clientY}=gesture.cursor,host=this.host.getBoundingClientRect(),plaque=this.provinceLabels.get(gesture.source);
    if(!plaque||plaque.element.hidden){this.cancelDispatch();return;}
    const id=this.dispatchRegion(clientX,clientY);
    const anchor=(region:number,nearX:number):ScreenPoint=>{const point=MAP[region].center;return{x:nearestWorldX(point.x,nearX),y:point.z};};
    const source=anchor(gesture.source,this.focus.x),cursor={x:clientX-host.x,y:clientY-host.y};
    const projection=groundArrowProjection(this.camera,this.viewportWidth,this.viewportHeight,LAND_Y);
    const hit=new THREE.Vector3();let ground:ScreenPoint|null=null;
    if(id>=0){ground=anchor(id,source.x);}
    else {
      this.pointer.set(cursor.x/this.viewportWidth*2-1,1-cursor.y/this.viewportHeight*2);this.ray.setFromCamera(this.pointer,this.camera);
      if(this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,1,0),-LAND_Y),hit))ground={x:hit.x,y:hit.z};
    }
    const target=this.dispatchTargetPath(id);
    this.dispatchPreview.draw(source,ground,projection,ground&&id>=0?projection.point(ground)??cursor:cursor,id,target.path,target.outline);
    const sources=id>=0?dispatchSources(gesture.members,id,this.actor,this.ownerIds,this.provinceGarrisons):gesture.members.filter(member=>this.ownerIds[member]===this.actor);
    const count=sources.reduce((sum,member)=>{
      const queued=this.state?.provinces[member]?.march;
      if(queued&&queued.owner===this.actor&&queued.to===id&&(queued.fraction??1)===gesture.fraction)return sum+queued.pendingIds.length;
      return sum+marchDispatchCount(this.provinceGarrisons[member]??0,gesture.fraction);
    },0);
    this.dispatchPreview.showTier(gesture.fraction,count,this.lang,gesture.type!=='mouse');
  }
  private pointerDown=(e:PointerEvent)=>{
    if(!this.mapInput.active)return;
    if(e.pointerType==='touch'||e.pointerType==='pen'){
      this.clearHover();
      if(!this.touches.size){this.touchMoved=false;this.touchStartedAt=performance.now();}
      this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(this.touches.size>1)this.touchMoved=true;
      this.resetTouchBase();
    }else{
      if(e.button!==0&&e.button!==1&&e.button!==2)return;
      if(e.button===1){e.preventDefault();this.renderer.domElement.focus({preventScroll:true});}
      this.down={x:e.clientX,y:e.clientY,fx:this.focus.x,fz:this.focus.z,button:e.button,moved:false};
    }
    try{this.renderer.domElement.setPointerCapture(e.pointerId);}catch{/* Synthetic/accessibility events may not hold capture. */}
  };
  private pointerMove=(e:PointerEvent)=>{
    if(!this.mapInput.active)return;
    const gesture=this.dispatchDrag;
    if(gesture&&gesture.id!==e.pointerId)return;
    if(gesture){
      gesture.cursor={x:e.clientX,y:e.clientY};
      if(!gesture.dragging&&Math.hypot(e.clientX-gesture.start.x,e.clientY-gesture.start.y)>=dispatchThreshold(gesture.type)){
        gesture.dragging=true;const plaque=this.provinceLabels.get(gesture.source);if(plaque)plaque.element.dataset.dispatching='true';
        this.dispatchPreview.show(gesture.source);
      }
      this.drawDispatch();return;
    }
    if(e.pointerType==='touch'||e.pointerType==='pen'){
      if(!this.touches.has(e.pointerId)||!this.touchBase)return;
      this.touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const points=[...this.touches.values()],a=points[0],b=points[1]??a,base=this.touchBase;
      const x=(a.x+b.x)/2,y=(a.y+b.y)/2,span=Math.hypot(b.x-a.x,b.y-a.y);
      if(points.length>1||Math.hypot(x-base.x,y-base.y)>=5)this.touchMoved=true;
      if(!this.touchMoved)return;
      if(points.length>1&&base.span>0&&span>0)this.mapInput.dispatch({type:'zoom',distance:base.distance*base.span/span});
      const scale=2*base.distance*Math.tan(20*Math.PI/180)/this.viewportHeight;
      this.mapInput.dispatch({type:'pan',x:base.fx-(x-base.x)*scale,z:base.fz-(y-base.y)*scale});
      return;
    }
    if(this.down){
      if(Math.hypot(e.clientX-this.down.x,e.clientY-this.down.y)>=5)this.down.moved=true;
      if(this.down.moved&&this.down.button===0){
        const rect=this.host.getBoundingClientRect(),style=this.selectionBox.style;
        style.left=Math.min(this.down.x,e.clientX)-rect.left+'px';style.top=Math.min(this.down.y,e.clientY)-rect.top+'px';
        style.width=Math.abs(e.clientX-this.down.x)+'px';style.height=Math.abs(e.clientY-this.down.y)+'px';
        this.selectionBox.hidden=false;this.clearHover();
      }
      if(this.down.moved&&this.down.button===1){this.clearHover();this.globalView=false;this.cameraPanning=true;this.invalidated=true;const scale=2*this.distance*Math.tan(20*Math.PI/180)/this.viewportHeight;
        this.mapInput.dispatch({type:'pan',x:this.down.fx-(e.clientX-this.down.x)*scale,z:this.down.fz-(e.clientY-this.down.y)*scale});}
    }else this.queueHover(e);
  };
  private selectAt(e:PointerEvent,attack:boolean){
    // Pointer capture can deliver a release above HUD controls or outside the map.
    const element=this.mapElementAt(e.clientX,e.clientY);if(!element)return;
    const id=this.pickedRegion(element,e);
    if(id>=0)this.mapInput.dispatch({type:'select',region:id,attack});
    else if(!attack)this.mapInput.dispatch({type:'deselect'});
  }
  private selectBox(start:ScreenPoint,end:ScreenPoint){
    if(!this.state||this.actor<0)return;
    const left=Math.min(start.x,end.x),right=Math.max(start.x,end.x),top=Math.min(start.y,end.y),bottom=Math.max(start.y,end.y);
    if(right-left<3||bottom-top<3)return;
    const host=this.host.getBoundingClientRect(),point=new THREE.Vector3();
    const contains=(x:number,y:number)=>x>=left&&x<=right&&y>=top&&y<=bottom;
    const encloses=(position:{x:number;z:number})=>{
      point.set(nearestWorldX(position.x,this.focus.x),LAND_Y+.8,position.z).project(this.camera);
      return point.z>=-1&&point.z<=1&&contains(host.left+(point.x+1)*host.width/2,host.top+(1-point.y)*host.height/2);
    };
    const regions=new Set<number>(),armies=new Set<number>();
    const ownGarrison=(id:number)=>this.ownerIds[id]===this.actor&&this.provinceGarrisons[id]>0;
    for(const p of this.state.provinces)if(ownGarrison(p.id)&&encloses(MAP[p.id].center))regions.add(p.id);
    for(const view of armyViews(this.state))if(view.owner===this.actor&&encloses(view.position))armies.add(view.id);
    for(const u of this.state.units)if(u.owner===this.actor&&u.army!==undefined&&u.armyStatus!=='queued'&&encloses(u))armies.add(u.army);
    // Nameplates can sit above a formation or represent several grouped garrisons.
    for(const node of this.host.querySelectorAll<HTMLElement>('.army-plaque[data-own="true"],.province-label[data-dispatch-source="true"]:not([hidden])')){
      const rect=node.getBoundingClientRect();
      if(!contains(rect.left+rect.width/2,rect.top+rect.height/2))continue;
      if(node.dataset.army!==undefined)armies.add(Number(node.dataset.army));
      else for(const id of this.plaqueByRegion.get(Number(node.dataset.region))?.members??[])if(ownGarrison(id))regions.add(id);
    }
    this.onBoxSelect({regions:[...regions],armies:[...armies]});
  }
  private pointerUp=(e:PointerEvent)=>{
    if(!this.mapInput.active)return;
    const gesture=this.dispatchDrag;
    if(gesture&&gesture.id!==e.pointerId)return;
    if(gesture){
      if(!gesture.dragging){
        const samePlaque=this.plaqueAt(document.elementFromPoint(e.clientX,e.clientY))?.dataset.region===String(gesture.source);
        const tap=Math.hypot(e.clientX-gesture.start.x,e.clientY-gesture.start.y)<dispatchThreshold(gesture.type);
        this.cancelDispatch();
        if(tap&&samePlaque)this.mapInput.dispatch({type:'select',region:gesture.source,attack:false});
        return;
      }
      gesture.cursor={x:e.clientX,y:e.clientY};this.drawDispatch();
      if(!this.dispatchDrag)return;
      const target=this.dispatchRegion(e.clientX,e.clientY),sources=dispatchSources(gesture.members,target,this.actor,this.ownerIds,this.provinceGarrisons);
      if(!sources.length){this.cancelDispatch();return;}
      this.cancelDispatch();this.onDispatch(sources,target,gesture.fraction);return;
    }
    if(e.pointerType==='touch'||e.pointerType==='pen'){
      if(!this.touches.has(e.pointerId))return;
      if(this.touchBase&&Math.hypot(e.clientX-this.touchBase.x,e.clientY-this.touchBase.y)>=5)this.touchMoved=true;
      // A stationary long press orders on release. Drag, pinch, cancellation and
      // a context change invalidate the gesture before it can issue a command.
      if(this.touches.size===1&&!this.touchMoved)this.selectAt(e,performance.now()-this.touchStartedAt>=550);
      this.touches.delete(e.pointerId);this.resetTouchBase();return;
    }
    const down=this.down;this.down=null;this.selectionBox.hidden=true;
    if(!down||down.button!==e.button||e.button===1)return;
    if(e.button===0&&(down.moved||Math.hypot(e.clientX-down.x,e.clientY-down.y)>=5))this.selectBox(down,{x:e.clientX,y:e.clientY});
    else if(!down.moved&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5){
      if(down.army!==undefined)this.onArmy(down.army);else this.selectAt(e,e.button===2||e.shiftKey);
    }
  };
  private pointerCancel=(e:PointerEvent)=>{
    if(this.dispatchDrag?.id===e.pointerId)this.cancelDispatch();
    if(e.pointerType==='touch'||e.pointerType==='pen'){
      if(this.touches.delete(e.pointerId)){this.touchMoved=true;this.resetTouchBase();}
    }else {this.down=null;this.selectionBox.hidden=true;}
  };
  private wheel=(e:WheelEvent)=>{if(!this.mapInput.active)return;e.preventDefault();this.mapInput.dispatch({type:'zoom',distance:this.desiredDistance*Math.exp(e.deltaY*0.12*0.008)});};
  private keyDown=(e:KeyboardEvent)=>{
    if(!this.mapInput.active||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Home'||e.key==='End'){e.preventDefault();this.view(e.key==='Home'?'strategic':'terrain');return;}
    const step=this.desiredDistance*0.08;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();this.mapInput.dispatch({type:'pan',x:this.focus.x+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0),z:this.desiredFocusZ+(e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0)});
    }else if(['+','=','-','_'].includes(e.key)){
      e.preventDefault();this.mapInput.dispatch({type:'zoom',distance:this.desiredDistance*(e.key==='-'||e.key==='_'?1.15:1/1.15)});
    }
  };
  private contextMenu=(e:Event)=>e.preventDefault();
  private drawLabels(time:number) {
    if(time-this.lastLabels<180){
      // A final camera/state change must not leave labels at the previous view.
      if(this.labelTimer===null)this.labelTimer=setTimeout(()=>{this.labelTimer=null;this.invalidated=true;this.backgroundFrame=true;},180-(time-this.lastLabels));
      return;
    }
    this.lastLabels=time;const near=this.distance<500;
    const occupied:LabelRect[]=[];let n=0;
    const paint=(name:string,x:number,z:number,ocean=false)=>{
      if(!inRect({x,z},BOUNDS))return;x=nearestWorldX(x,this.focus.x);
      const screen=new THREE.Vector3(x,0.6,z).project(this.camera),sx=(screen.x+1)*this.viewportWidth/2,sy=(1-screen.y)*this.viewportHeight/2;
      if(Math.abs(screen.x)>0.95||Math.abs(screen.y)>0.88||occupied.some(p=>overlaps(p,{left:sx-65,right:sx+65,top:sy-13.5,bottom:sy+13.5}))||n>=48)return;
      occupied.push({left:sx-65,right:sx+65,top:sy-13.5,bottom:sy+13.5});const label=this.labels[n++],key=`${name}:${ocean}`;
      if(label.key!==key){const ctx=label.canvas.getContext('2d')!;ctx.clearRect(0,0,512,96);ctx.textAlign='center';ctx.font=`${ocean?'italic 400':'600'} 30px "Noto Serif CJK SC", Georgia, serif`;
        ctx.strokeStyle=ocean?'#14333e':'#d0cdb5';ctx.lineWidth=ocean?0:4;if(!ocean)ctx.strokeText(name,256,58,490);ctx.fillStyle=ocean?'#bfd1d2':'#1e332e';ctx.fillText(name,256,58,490);label.texture.needsUpdate=true;label.key=key;}
      label.sprite.visible=true;label.sprite.position.set(x,0.9+LAND_Y,z);const w=ocean?OCEAN_LABEL_WORLD_WIDTH:this.distance*0.15;label.sprite.scale.set(w,w*96/512,1);
    };
    if(!near){for(const [zh,en,lon,lat] of [['北太平洋','NORTH PACIFIC',-145,22],['南太平洋','SOUTH PACIFIC',-122,-34],['大西洋','ATLANTIC',-37,20],['印度洋','INDIAN OCEAN',77,-27],['北冰洋','ARCTIC OCEAN',5,72]] as const){const p=project(lon,lat);paint(this.lang==='zh'?zh:en,p.x,p.z,true);}}
    for(let i=n;i<this.labels.length;i++)this.labels[i].sprite.visible=false;
  }
  private drawBuildings(near:boolean){
    const modelState=this.towns.assetState,modelIssue=this.towns.assetIssue;
    const stamp=near?`${this.focus.x}:${this.focus.z}:${this.distance}:${this.camera.aspect}:${this.selected}:${this.townRevision}:${modelState}:${modelIssue}`:'far';
    if(stamp===this.townStamp)return;
    this.townStamp=stamp;this.towns.begin(near);
    const view=this.renderer.domElement.dataset;
    let count=0;
    if(near){
      // Use the original near-view window and all original obstacle locations.
      const distance=(p:typeof MAP[number])=>(nearestWorldX(p.center.x,this.focus.x)-this.focus.x)**2+(p.center.z-this.focus.z)**2;
      const candidates=MAP.filter(p=>p.visible&&TOWNS[p.id].length&&
        Math.abs(nearestWorldX(p.center.x,this.focus.x)-this.focus.x)<this.distance*this.camera.aspect*.45&&
        Math.abs(p.center.z-this.focus.z)<this.distance*.5)
        .sort((a,b)=>a.id===this.selected?-1:b.id===this.selected?1:distance(a)-distance(b)||a.id-b.id);
      towns:for(const p of candidates)for(const [slot,{x,z,rotation}] of TOWNS[p.id].entries()){
        if(count>=BUILDING_RENDER_LIMIT)break towns;
        const kind=townModelForSlot(slot,this.state?.provinces[p.id]?.construction);
        this.towns.add(kind,nearestWorldX(x,this.focus.x),LAND_Y,z,rotation);count++;
      }
    }
    this.towns.end();
    view.buildingModelAsset=count?modelState:'none';
    view.buildingModelIssue=count?modelIssue:'';
    view.renderedBuildingHouses=String(this.towns.count('house'));
    view.renderedBuildingMarkets=String(this.towns.count('market'));
    view.renderedBuildingBarracks=String(this.towns.count('barracks'));
    view.renderedBuildingFortresses=String(this.towns.count('fortress'));
    view.renderedBuildingFallback=String(this.towns.fallbackCount);
  }
  private drawProvincePlaques(width:number,height:number):number {
    const next=new Set<number>();
    this.provincePlaquePositions.clear();
    const showAll=provinceNamesVisible(this.distance);
    if(this.state&&(showAll||this.selectedGarrisons.size)){
      const state=this.state,flags=factionFlags(state.players),point=new THREE.Vector3();
      const candidates:{territory:PlaqueTerritory;x:number;y:number;rect:LabelRect;pixelWidth:number;count:string;name:string;copy:number;selected:boolean}[]=[];
      const nameFont='600 12px Georgia,"Noto Serif CJK SC","Songti SC",serif';
      for(const territory of this.plaqueTerritories){
        const boxSelected=territory.members.some(id=>this.selectedGarrisons.has(id));
        if(!showAll&&!boxSelected)continue;
        const {anchor,id,members}=territory,baseX=nearestWorldX(anchor.x,this.focus.x);
        // Province range is narrow; avoid measuring/layout for offscreen anchors.
        const p=point.set(baseX,LAND_Y+.8,anchor.z).project(this.camera);
        if(p.z<-1||p.z>1||Math.abs(p.x)>1+190/width||Math.abs(p.y)>1+24/height)continue;
        const name=territory.name[this.lang==='zh'?0:1],key=`plaque:${name}`;
        let nameWidth=this.labelWidths.get(key);
        if(nameWidth===undefined){this.labelMeasure.font=nameFont;nameWidth=Math.min(124,Math.ceil(this.labelMeasure.measureText(name).width+2));this.labelWidths.set(key,nameWidth);}
        const count=String(members.reduce((sum,member)=>sum+(this.provinceGarrisons[member]??0),0));
        const pixelWidth=nameWidth+62+Math.max(12,count.length*9);
        const x=(p.x+1)*width/2,y=(1-p.y)*height/2,rect={left:x-pixelWidth/2,right:x+pixelWidth/2,top:y-13,bottom:y+13};
        if(!labelIntersectsViewport(rect,width,height))continue;
        candidates.push({territory,x,y,rect,pixelWidth,count,name,copy:Math.round((baseX-anchor.x)/WORLD_WIDTH),selected:boxSelected||members.includes(this.selected)});
      }
      candidates.sort((a,b)=>Number(b.selected)-Number(a.selected)||a.territory.id-b.territory.id);
      const accepted:LabelRect[]=[];
      for(const {territory:{id,anchor,members},x,y,rect,pixelWidth,count,name,copy,selected} of candidates){
        if(accepted.some(other=>overlaps(other,rect,3)))continue;
        accepted.push(rect);next.add(id);
        this.provincePlaquePositions.set(id,{x,y});
        const owner=state.provinces[id].owner,flag=flags[owner];
        let plaque=this.provinceLabels.get(id);
        if(!plaque){
          const element=document.createElement('span'),flagBox=document.createElement('span'),flag=document.createElement('img'),name=document.createElement('span'),count=document.createElement('span');
          element.className='province-label';flagBox.className='province-plaque-flag';flag.alt='';flag.draggable=false;
          name.className='province-plaque-name';count.className='province-plaque-count';
          flagBox.append(flag);element.append(flagBox,name,count);plaque={element,flag,name,count};
          this.provinceLabels.set(id,plaque);this.provinceLayer.append(element);
        }
        if(flag){
          let source=this.provinceFlags.get(flag);
          if(!source){source=staticPlaqueFlag(flag);this.provinceFlags.set(flag,source);}
          if(plaque.flag.getAttribute('src')!==source)plaque.flag.src=source;
        }
        plaque.flag.hidden=!flag;
        if(plaque.name.textContent!==name)plaque.name.textContent=name;
        if(plaque.count.textContent!==count)plaque.count.textContent=count;
        const element=plaque.element;element.hidden=false;
        element.dataset.dispatchSource=String(this.mapInput.active&&owner===this.actor&&this.actor>=0&&Number(count)>0);
        element.style.transform=`translate(${x}px,${y}px) translate(-50%,-50%)`;element.style.width=`${pixelWidth}px`;
        element.dataset.region=String(id);element.dataset.owner=String(owner);element.dataset.selected=String(selected);
        element.dataset.anchorX=String(anchor.x);element.dataset.anchorZ=String(anchor.z);element.dataset.copy=String(copy);element.dataset.primary='true';
        // A strategic region reads as a stack of plaques; a group that can join the selection carries a merge badge.
        element.dataset.merged=String(members.length>1);
        const mergeGroup=this.mapInput.active?this.mergeTargets.get(id):undefined;element.dataset.mergeTarget=String(Boolean(mergeGroup));
        if(mergeGroup&&!plaque.merge){plaque.merge=document.createElement('span');plaque.merge.className='province-plaque-merge';plaque.merge.innerHTML=MERGE_BADGE;element.prepend(plaque.merge);}
        if(plaque.merge){
          plaque.merge.hidden=!mergeGroup;
          const title=this.lang==='zh'?'与所选地块合并':'Merge with the selected region';if(plaque.merge.title!==title)plaque.merge.title=title;
        }
      }
    }
    for(const id of this.visiblePlaques)if(!next.has(id))this.provinceLabels.get(id)!.element.hidden=true;
    this.visiblePlaques=next;
    return next.size;
  }
  private drawMapNames() {
    this.countryText.begin();
    const drawingSize=this.renderer.getSize(new THREE.Vector2()),width=drawingSize.x,height=drawingSize.y;
    let countryCount=0;const provinceCount=this.drawProvincePlaques(width,height),activeOwners=new Set<number>(),point=new THREE.Vector3();
    if(!this.countryText.ready)return;
    // Lay out SVG text on the map once, then project the entire plane with the
    // same camera as the terrain. Re-centering text on a projected screen arc
    // changes glyph positions whenever perspective changes during a zoom.
    const screenProjection=new THREE.Matrix4().set(width/2,0,0,width/2,0,-height/2,0,height/2,0,0,1,0,0,0,0,1)
      .multiply(this.camera.projectionMatrix).multiply(this.camera.matrixWorldInverse);
    const frustum=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse)),sphere=new THREE.Sphere();
    const visibleLabels=new Set<HTMLSpanElement>();
    const attribute=(element:Element,key:string,value:string)=>{if(element.getAttribute(key)!==value)element.setAttribute(key,value);};
    for(const component of this.countryComponents){
      const player=this.state?.players[component.owner];if(!player)continue;activeOwners.add(component.owner);
      const placement=this.countryPlacements.get(component.owner);if(!placement)continue;
      const name=countryName(this.lang,player),spacing=countryLetterSpacing(name),count=Array.from(name).length;
      const measureKey=`curve:${name}:${spacing}`;let advanceEm=this.labelWidths.get(measureKey);
      if(advanceEm===undefined){this.labelMeasure.font=`${COUNTRY_FONT_WEIGHT} 100px ${COUNTRY_LABEL_FONT}`;advanceEm=this.labelMeasure.measureText(name).width/100+Math.max(0,count-1)*spacing;this.labelWidths.set(measureKey,advanceEm);}
      let cached=this.countryCurves.get(component.owner);
      if(!cached||cached.placement!==placement||cached.name!==name){cached={placement,name,curve:countryTextCurve(placement,advanceEm)};this.countryCurves.set(component.owner,cached);}
      if(!cached.curve)continue;const {fit,curve,pathPoints,fontWorld,units,left,top,w,h,pathData}=cached.curve;
      const referenceX=nearestWorldX(curve.anchor.x,this.focus.x),copy=Math.round((referenceX-curve.anchor.x)/WORLD_WIDTH);
      const elevation=LAND_Y+.02;
      const center=new THREE.Vector3(referenceX,elevation,curve.anchor.z).project(this.camera);
      const probe=new THREE.Vector3(referenceX+1,elevation,curve.anchor.z).project(this.camera);
      const northProbe=new THREE.Vector3(referenceX,elevation,curve.anchor.z+1).project(this.camera);
      const ax=(probe.x-center.x)*width/2,ay=(probe.y-center.y)*height/2,bx=(northProbe.x-center.x)*width/2,by=(northProbe.y-center.y)*height/2,trace=ax*ax+ay*ay+bx*bx+by*by;
      const localScale=Math.sqrt(Math.max(0,(trace-Math.sqrt(Math.max(0,trace*trace-4*(ax*by-ay*bx)**2)))/2)),size=projectCountryFont(fit.fontWorld,localScale);
      const textKey=this.countryText.preload(pathData,w,h,name,COUNTRY_LABEL_FONT,`${spacing}em`,cached);if(!size)continue;
      for(const offset of [-1,0,1]){
        sphere.center.set(left+(copy+offset)*WORLD_WIDTH+w/(2*units),elevation,top+h/(2*units));sphere.radius=Math.hypot(w,h)/(2*units)+fontWorld*2;
        if(!frustum.intersectsSphere(sphere))continue;
        let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,outsideDepth=true;
        for(const p of pathPoints){point.set(p.x+(copy+offset)*WORLD_WIDTH,elevation,p.z).project(this.camera);const px=(point.x+1)*width/2,py=(1-point.y)*height/2;minX=Math.min(minX,px);maxX=Math.max(maxX,px);minY=Math.min(minY,py);maxY=Math.max(maxY,py);if(point.z>=-1&&point.z<=1)outsideDepth=false;}
        const screenPadding=size.screen*1.4+2,bounds={left:minX-screenPadding,right:maxX+screenPadding,top:minY-screenPadding,bottom:maxY+screenPadding};
        const poolId=component.owner*3+offset+1;
        if(outsideDepth||!labelIntersectsViewport(bounds,width,height))continue;
        let label=this.countryLabels.get(poolId);
        if(!label){label=document.createElement('span');label.className='country-label';this.countryLabels.set(poolId,label);this.countryLayer.append(label);}
        if(!this.countryNodes.has(label)){
          const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),defs=document.createElementNS(ns,'defs'),path=document.createElementNS(ns,'path'),text=document.createElementNS(ns,'text'),textPath=document.createElementNS(ns,'textPath');
          const id=`country-curve-${poolId}`;path.id=id;defs.append(path);textPath.setAttribute('href',`#${id}`);textPath.setAttribute('startOffset','50%');text.setAttribute('text-anchor','middle');text.append(textPath);svg.append(defs,text);label.replaceChildren(svg);
          this.countryNodes.set(label,{svg,path,text,textPath});
        }
        const {svg,path,text,textPath}=this.countryNodes.get(label)!;
        attribute(svg,'viewBox',`0 0 ${w} ${h}`);attribute(svg,'width',String(w));attribute(svg,'height',String(h));
        attribute(path,'d',pathData);
        if(textPath.textContent!==name)textPath.textContent=name;
        attribute(text,'font-family',COUNTRY_LABEL_FONT);attribute(text,'font-size','100');attribute(text,'letter-spacing',`${spacing}em`);attribute(text,'vector-effect','non-scaling-stroke');
        const fontPixels=fontWorld*localScale,ink=countryInk(component.owner);
        attribute(text,'fill',ink);attribute(text,'fill-opacity',String(COUNTRY_INK_OPACITY));attribute(text,'stroke',COUNTRY_OUTLINE);attribute(text,'stroke-opacity',String(COUNTRY_OUTLINE_OPACITY));attribute(text,'stroke-width',String(countryOutlineWidth(fontPixels)));
        this.countryText.update(label,svg,w,h,units,left+(copy+offset)*WORLD_WIDTH,top,elevation,fontPixels,this.renderer.getPixelRatio(),ink,textKey);
        const transform=screenProjection.clone().multiply(new THREE.Matrix4().set(1/units,0,0,left+(copy+offset)*WORLD_WIDTH,0,0,-1/units,elevation,0,1/units,0,top,0,0,0,1));
        // Equivalent homogeneous matrices must use a unit constant w: otherwise
        // SVG font metric scaling sees camera distance as a huge font transform.
        const divisor=transform.elements[15];if(divisor<=0)continue;
        for(let i=0;i<16;i++)transform.elements[i]/=divisor;
        label.style.transform=`matrix3d(${transform.elements.join(',')})`;label.style.transformOrigin='0 0';label.style.width=`${w}px`;label.style.height=`${h}px`;label.style.fontSize='100px';label.style.fontFamily=COUNTRY_LABEL_FONT;
        label.dataset.owner=String(component.owner);label.dataset.copy=String(copy+offset);label.dataset.primary=String(offset===0);label.dataset.anchorX=String(curve.anchor.x);label.dataset.anchorZ=String(curve.anchor.z);label.dataset.anchorKind='interior-curve';
        label.dataset.clearance=String(curve.clearance);label.dataset.fontWorld=String(fontWorld);label.dataset.elevation=String(elevation);if(label.hidden)label.hidden=false;visibleLabels.add(label);countryCount++;
      }
    }
    for(const [poolId,label] of this.countryLabels){if(!visibleLabels.has(label)&&!label.hidden)label.hidden=true;if(!activeOwners.has(Math.floor(poolId/3))){this.countryText.remove(label);label.remove();this.countryLabels.delete(poolId);}}
    this.renderer.domElement.dataset.countryLabelRevision=String(++this.countryLabelRevision);
    this.renderer.domElement.dataset.countryLabels=String(countryCount);this.renderer.domElement.dataset.provinceLabels=String(provinceCount);
    this.renderer.domElement.dataset.countryLabelOwners=[...new Set([...this.countryLabels.values()].filter(label=>!label.hidden).map(label=>label.dataset.owner))].join(',');
    this.countryText.end();this.renderer.domElement.dataset.countryTextPending=String(this.countryText.pending);
  }
  private frame=(time:number)=>{
    this.animation=requestAnimationFrame(this.frame);
    if(document.hidden)return;
    const moving=Math.abs(this.distance-this.desiredDistance)>0.01;
    // Menus/dialogs already block map interaction. Keep their backdrop still
    // instead of competing with loading, controls or another LAN client. State
    // updates and the network simulation continue; reopening the map redraws the
    // newest state. Finish camera easing and allow resize/artwork refresh frames.
    if(!this.mapInput.active&&!moving&&!this.backgroundFrame&&!this.selectionFrame){this.renderer.domElement.dataset.renderPaused='true';return;}
    const motion=unitRenderMode(this.blend)==='3d'?this.unitMotion.activity(time,moving?undefined:this.visibleUnitIds):{active:false,speed:0};
    const infantryActive=this.blend>0.5&&this.unitModels.count>0&&this.infantryMotion.active(time,this.visibleUnitIds);
    // Continue between snapshots and draw the exact endpoint before sleeping.
    // Camera gestures follow the display refresh rate, including 120/144 Hz.
    // Army interpolation and stationary views retain their independent budgets.
    const redrawWorld=moving||motion.active||infantryActive||this.unitsWereMoving||this.invalidated||this.dirty.size>0;
    // Selection feedback renders on the next display frame, including at rest.
    const interval=moving||this.cameraPanning||this.selectionFrame||this.flatMapCache.pending?0:motion.active?unitMotionFrameInterval(motion.speed,this.distance,this.viewportHeight):1000/30;
    if(!redrawWorld||time-this.lastRender<interval-0.5){
      // A marching DOM plaque can move between WebGL frames in either zoom mode.
      if(this.plaquesWereMoving||this.formationMotion.activity(time,this.visibleArmyIds).active)this.drawArmyPlaques(time);
      return;
    }
    this.unitsWereMoving=motion.active||infantryActive;
    this.lastRender=interval?time-(time-this.lastRender)%interval:time;this.cameraPanning=false;this.selectionFrame=false;this.invalidated=false;for(const copy of this.repeats)copy.visible=!this.globalView;for(const copy of this.selectionRepeats)copy.visible=!this.globalView;
    const elapsed=Math.max(0,(time-this.last)/1000||0.016);this.last=time;
    this.distance=advanceCameraDistance(this.distance,this.desiredDistance,elapsed,this.lastCameraTarget!==this.desiredDistance);this.lastCameraTarget=this.desiredDistance;
    this.blend=1-THREE.MathUtils.smoothstep(this.distance,90,320);this.blendUniform.value=this.blend;
    this.overlayLiftUniform.value=selectionOverlayLift(this.distance,this.viewportHeight);
    this.renderer.domElement.dataset.overlayLiftScale=this.overlayLiftUniform.value.toFixed(5);
    // Scale the near plane with zoom: a 0.05 near plane loses sea/land depth precision at global distances.
    this.camera.far=Math.max(20000,this.distance*4);this.camera.near=Math.max(0.05,this.distance*0.01);this.camera.updateProjectionMatrix();
    const angle=this.blend*0.6;this.focus.z=clampViewZ(this.desiredFocusZ,this.distance,angle);this.camera.position.set(this.focus.x,this.distance*Math.cos(angle),this.focus.z+this.distance*Math.sin(angle));this.camera.lookAt(this.focus);this.camera.updateMatrixWorld();
    const presentation=unitRenderMode(this.blend),mode=presentation==='3d'?'near':'far';if(mode!==this.lastMode){
      // Hidden 2D armies need no motion history. Re-enter 3D at the latest
      // authoritative positions, including when the simulation is paused.
      this.unitMotion=new UnitMotion(unitMotionSegment);
      this.infantryMotion=new InfantryMotion(this.unitModels.attackYawOffsets);
      if(mode==='near'&&this.state){
        const snapshot={campaign:this.state.campaign,tick:this.state.tick,units:this.mapUnits};
        this.unitMotion.update(snapshot,time);
        this.infantryMotion.update(snapshot,time,this.visibleUnitIds,this.formationHeadings);
      }
      this.onMode(mode==='near');this.lastMode=mode;
    }
    const opacity=internalBorderOpacity(this.distance);if(opacity!==this.borderOpacity){this.borderOpacity=opacity;this.mapRevision++;}
    (this.admin.material as THREE.LineBasicMaterial).opacity=opacity;
    this.renderer.domElement.dataset.internalBorderOpacity=String(internalBorderOpacity(this.distance));
    if(this.dirty.size){this.mapRevision++;this.colors.clearUpdateRanges();for(const id of this.dirty){const r=this.ranges[id],owner=this.ownerIds[id],color=owner<0?regionColor():new THREE.Color(factionColor(owner));for(let v=r.start;v<r.start+r.count;v++)this.colors.setXYZ(v,color.r,color.g,color.b);if(r.count)this.colors.addUpdateRange(r.start*3,r.count*3);}this.colors.needsUpdate=true;this.dirty.clear();}
    if(this.captureDirty.size){this.mapRevision++;this.captureTint.clearUpdateRanges();for(const id of this.captureDirty){const r=this.ranges[id],key=this.captureKeys.get(id)??0;if(!r)continue;
      if(key)this.captureColor.set(factionColor(Math.floor(key/64)));const level=key?(key%64)/63:0;
      for(let v=r.start;v<r.start+r.count;v++)this.captureTint.setXYZW(v,key?this.captureColor.r:0,key?this.captureColor.g:0,key?this.captureColor.b:0,level);
      if(r.count)this.captureTint.addUpdateRange(r.start*4,r.count*4);}this.captureTint.needsUpdate=true;this.captureDirty.clear();}
    const selectedRange=this.ranges[this.selected];
    if(selectedRange?.count){const i=selectedRange.start,actual=new THREE.Color().setRGB(this.colors.getX(i),this.colors.getY(i),this.colors.getZ(i));this.renderer.domElement.dataset.selectedFillColor=actual.getHexString();this.renderer.domElement.dataset.selectedOwnerColor=(this.ownerIds[this.selected]<0?regionColor():new THREE.Color(factionColor(this.ownerIds[this.selected]))).getHexString();}
    const models=presentation==='3d';
    if(models)this.ensureUnitCapacity(this.mapUnits.length);
    this.unitModels.begin(models,this.mapUnits);
    this.bodies.visible=this.heads.visible=models;
    let n=0,fallback=0;this.visibleUnitIds.clear();
    if(models)for(const u of this.mapUnits) {
      const pos=this.unitMotion.position(u,time);
      if(!inRect(pos,BOUNDS))continue;
      // A mode switch only changes rendering; simulation units retain their
      // canonical position, ownership and orders.
      const x=nearestWorldX(pos.x,this.focus.x),z=pos.z,y=LAND_Y;
      const screen=this.unitPoint.set(x,y+0.55,z).project(this.camera);
      const marginX=16/Math.max(1,this.viewportWidth),marginY=16/Math.max(1,this.viewportHeight);
      if(screen.z<-1||screen.z>1||Math.abs(screen.x)>1+marginX||Math.abs(screen.y)>1+marginY)continue;
      this.visibleUnitIds.add(u.id);
      let unitColor=this.unitColors.get(u.owner);if(!unitColor){unitColor=new THREE.Color(u.owner<0?0x595f50:factionColor(u.owner));this.unitColors.set(u.owner,unitColor);}
      const batch=this.unitModels.forUnit(u);
      if(batch){
        const t=this.infantryMotion.track(u.id);
        const shipHeading=u.transport?.embarked&&u.army!==undefined?this.formationHeadings.get(u.army):undefined;
        this.dummy.position.set(x,y+.015,z);
        this.dummy.rotation.set(0,shipHeading??(t?modelHeading(t,time):(u.id%64)*.618),0);
        this.dummy.scale.setScalar(.39);this.dummy.updateMatrix();
        const walk=u.transport?.embarked?(this.unitMotion.moving(u.id,time)?time:0):
          t&&time<=t.walkUntil?Math.max(1,time-t.walkStart):0;
        batch.add(this.dummy.matrix,unitColor,walk,t?time-t.shotAt:Infinity,u.id);
      }else{
        // Embarked troops keep the vessel marker, which also serves as land fallback during loading.
        const scale=u.transport?.embarked?1:UNIT_RADIUS[u.kind]/UNIT_RADIUS.infantry;
        const shipHeading=u.transport?.embarked&&u.army!==undefined?this.formationHeadings.get(u.army):undefined;
        this.dummy.position.set(x,y+0.36,z);this.dummy.rotation.set(0,shipHeading===undefined?u.id:shipHeading-Math.PI/2,0);if(u.transport?.embarked)this.dummy.scale.set(2.3,0.5,1.2);else this.dummy.scale.set(scale,1,scale);this.dummy.updateMatrix();this.bodies.setMatrixAt(fallback,this.dummy.matrix);this.bodies.setColorAt(fallback,unitColor);
        this.dummy.position.y=y+0.68;if(u.transport?.embarked)this.dummy.scale.set(1.2,0.6,1);this.dummy.updateMatrix();this.heads.setMatrixAt(fallback++,this.dummy.matrix);
      }
      n++;
    }
    this.bodies.count=this.heads.count=fallback;this.unitModels.end();
    if(fallback){
      for(const attribute of [this.bodies.instanceMatrix,this.heads.instanceMatrix,this.bodies.instanceColor]){
        if(!attribute)continue;
        attribute.clearUpdateRanges();attribute.addUpdateRange(0,fallback*attribute.itemSize);attribute.needsUpdate=true;
      }
    }
    this.drawBuildings(models);this.drawLabels(time);
    // DOM titles need the same camera projection on every rendered frame, not
    // the slower text-texture cadence, otherwise they lag and jump during pans.
    this.mapSurface.update(this.camera);this.politicalTint.render(this.renderer);this.drawMapNames();this.drawDispatch();this.drawWorld();this.renderedUnits=this.mapUnits;
    this.backgroundFrame=this.blend===0&&this.flatMapCache.pending;if(this.backgroundFrame)this.invalidated=true;
    this.renderer.domElement.dataset.renderRevision=String(++this.renderRevision);this.renderer.domElement.dataset.renderPaused=String(!this.mapInput.active&&!moving);
    this.renderer.domElement.dataset.viewportWidth=String(this.viewportWidth);this.renderer.domElement.dataset.viewportHeight=String(this.viewportHeight);
    const span=cameraGroundSpan(this.distance,angle);this.renderer.domElement.dataset.framing='cover';this.renderer.domElement.dataset.distance=String(this.distance);this.renderer.domElement.dataset.groundTop=String(this.focus.z-span.north);this.renderer.domElement.dataset.groundBottom=String(this.focus.z+span.south);
    this.renderer.domElement.dataset.crop=CROP_ID;this.renderer.domElement.dataset.visibleProvinces=String(VISIBLE_COUNT);this.renderer.domElement.dataset.focusX=String(this.focus.x);this.renderer.domElement.dataset.focusZ=String(this.focus.z);this.renderer.domElement.dataset.wrapX='true';
    this.renderer.domElement.dataset.unitRenderMode=presentation;this.renderer.domElement.dataset.renderedSprites='0';this.renderer.domElement.dataset.renderedModels=String(this.bodies.count+this.unitModels.count);this.renderer.domElement.dataset.unitSpritePixels='0';
    this.renderer.domElement.dataset.unitModelAsset=!models?'none':this.unitModels.count?this.unitModels.source:fallback?'fallback':'none';
    this.renderer.domElement.dataset.unitModelKinds=this.unitModels.renderedKinds();
    this.drawBattleBadges();this.drawArmyPlaques(time);this.drawCityFire(time);
    this.renderer.domElement.dataset.renderedIdleModels=String(this.unitModels.idling);
    this.renderer.domElement.dataset.renderedWalkingModels=String(this.unitModels.walking);
    this.renderer.domElement.dataset.renderedShootingModels=String(this.unitModels.shooting);
    this.renderer.domElement.dataset.unitCapacity=String(this.unitInstanceCapacity);this.renderer.domElement.dataset.totalUnits=String(this.state?.units.length??0);this.renderer.domElement.dataset.renderedInstances=String(n);
    this.renderer.domElement.dataset.countryBorders='true';this.renderer.domElement.dataset.ready='true';this.renderer.domElement.dataset.projection=PROJECTION_ID;this.renderer.domElement.dataset.provinces=String(MAP.length);this.renderer.domElement.dataset.view=mode;this.renderer.domElement.dataset.settled=String(Math.abs(this.distance-this.desiredDistance)<0.1);
  };
  private scheduleBattleContacts(){
    if(this.actor<0){
      if(this.battleTimer!==null)window.clearTimeout(this.battleTimer);this.battleTimer=null;
      if(this.battles.length||this.armies.length){this.battles=[];this.armies=[];this.invalidated=true;}return;
    }
    if(this.battleTimer!==null)return;
    const update=()=>{
      this.battleTimer=null;this.battleLast=performance.now();if(!this.state||this.actor<0)return;
      // Regional battles and army nameplates both come from the authoritative ledgers.
      const battles=battleViews(this.state),armies=armyViews(this.state);
      // Each side's strength share for the badge bars, measured like the region window does.
      const shown=new Set(battles.map(battle=>battle.id));
      this.battlePower=shown.size?new Map(battleStrengths(this.state,battle=>shown.has(battle.id)).map(battle=>[battle.id,new Map(battle.sides.map(side=>[side.owner,side.power]))])):undefined;
      if(battles.length||this.battles.length||armies.length||this.armies.length)this.invalidated=true;
      const fighting=new Set(battles.map(battle=>battle.region));
      this.battles=battles;this.armies=armies.filter(view=>view.phase==='enter'||this.selectedArmies.has(view.id)||!fighting.has(view.region));
      this.renderer.domElement.dataset.armyPlaques=String(armies.length);
    };
    // Coalesce accelerated/remote simulation frames (and still consume a last,
    // paused snapshot), but project existing badges on every camera frame.
    const delay=100-(performance.now()-this.battleLast);
    if(delay>0)this.battleTimer=window.setTimeout(update,delay);else update();
  }
  private drawCityFire(time:number){
    if(!this.cityFire.active)return;
    const live=this.cityFire.draw(point=>{
      const p=this.unitPoint.set(nearestWorldX(point.x,this.focus.x),LAND_Y+.6,point.z).project(this.camera);
      return p.z<-1||p.z>1?null:{x:(p.x+1)*this.viewportWidth/2,y:(1-p.y)*this.viewportHeight/2};
    },time);
    if(live)this.invalidated=true;
  }
  private drawBattleBadges(){
    if(!this.state)return;
    this.battleBadges.draw(this.actor>=0?this.battles:[],this.state.players,this.actor,battle=>{
      const p=this.unitPoint.set(nearestWorldX(battle.x,this.focus.x),LAND_Y+1.3,battle.z).project(this.camera);
      if(p.z<-1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1)return null;
      return {x:(p.x+1)*this.viewportWidth/2,y:(1-p.y)*this.viewportHeight/2};
    },owner=>owner<0?NEUTRAL_LAND_COLOR:factionColor(owner),this.battlePower);
  }
  /** Project the formation, or attach a besieging army to its destination plaque. */
  private drawArmyPlaques(time=performance.now()){
    if(!this.state)return;
    const state=this.state,near=unitRenderMode(this.blend)==='3d';
    // An army fighting in a region with a battle badge is shown by that badge (its flag and troops).
    const armies=this.actor<0?[]:this.armies;
    const stacked=new Map<number,number>();
    this.visibleArmyIds=this.armyPlaques.draw(armies,state.players,this.actor,this.selectedArmies,view=>{
      const province=view.phase==='enter'?this.plaqueByRegion.get(view.to):undefined;
      const plaque=province&&this.provincePlaquePositions.get(province.id);
      if(plaque){
        const row=stacked.get(province.id)??0;stacked.set(province.id,row+1);
        return {x:plaque.x,y:plaque.y-4-row*24};
      }
      const anchor=view.phase==='enter'?(province?.anchor??MAP[view.to].center):undefined;
      let at=anchor??view.position;
      if(view.phase==='march')at=this.formationMotion.sample(view.id,view.position,time);
      else if(near&&view.lead&&(!view.phase||view.phase==='sea'))at=this.unitMotion.position(view.lead,time);
      const p=this.unitPoint.set(nearestWorldX(at.x,this.focus.x),LAND_Y+(near?1.5:1.1),at.z).project(this.camera);
      if(p.z<-1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1)return null;
      return {x:(p.x+1)*this.viewportWidth/2,y:(1-p.y)*this.viewportHeight/2};
    },owner=>owner<0?NEUTRAL_LAND_COLOR:factionColor(owner),view=>`${countryName(this.lang,state.players[view.owner])} · ${view.count}`);
    this.plaquesWereMoving=this.formationMotion.activity(time,this.visibleArmyIds).active;
    if(this.actor<0)this.renderer.domElement.dataset.armyPlaques='0';
  }
  setSelectedForces(selection:MapForceSelection):void{
    this.selectedArmies=new Set(selection.armies);this.selectedGarrisons=new Set(selection.regions);this.invalidated=true;
    if(this.battles.length)this.scheduleBattleContacts();
  }
  private drawWorld(){
    this.routeLayer.flush();this.renderer.domElement.dataset.routeOverlayVisible=String(this.routeLayer.mesh.visible);
    if(this.blend>0){this.coastShadow.renderMask(this.renderer,this.camera,!this.globalView);this.renderer.render(this.scene,this.camera);return;}
    // Selection is a live world-space overlay, never part of a background tile.
    const live=[this.bodies,this.heads,this.towns.group,this.countryText.group,this.routeLayer.mesh,this.selectionOverlay,...this.selectionRepeats,...this.labels.map(label=>label.sprite)],visibility=live.map(object=>object.visible);
    this.flatMapCache.prepare(this.renderer,this.camera,this.mapRevision,!this.globalView,(camera,width,height,pixelRatio,viewport)=>{
      for(const object of live)object.visible=false;
      const lines=[this.countries.material] as LineMaterial[],resolutions=lines.map(material=>material.resolution.clone());
      const widths=lines.map(material=>material.linewidth);for(const material of lines)material.linewidth*=pixelRatio/this.renderer.getPixelRatio();
      // LineSegments2 normally reads the main canvas viewport. Use the cropped
      // viewport so 2.2 CSS-pixel borders keep their width, without an extra
      // multiplier from the cache's overscan. Wrapped copies share this material.
      const lineHooks=lines.map(material=>material.onBeforeRender);
      for(const material of lines)material.onBeforeRender=()=>{material.resolution.set(width/this.renderer.getPixelRatio(),height/this.renderer.getPixelRatio());};
      const stripe=this.politicalTint.stripePeriod.value,detail=pixelRatio/this.renderer.getPixelRatio();
      this.politicalTint.stripePeriod.value*=detail;
      this.politicalTint.stripeOffset.value=viewport.offsetX+viewport.offsetY-(viewport.width+viewport.height-(this.renderer.domElement.width+this.renderer.domElement.height)*detail)/2;
      try{this.coastShadow.renderMask(this.renderer,camera,!this.globalView,{width,height,pixelRatio,offsetX:viewport.maskOffsetX,offsetY:viewport.maskOffsetY});this.renderer.render(this.scene,camera);}
      finally{this.politicalTint.stripePeriod.value=stripe;this.politicalTint.stripeOffset.value=0;for(let i=0;i<live.length;i++)live[i].visible=visibility[i];for(let i=0;i<lines.length;i++){lines[i].resolution.copy(resolutions[i]);lines[i].linewidth=widths[i];lines[i].onBeforeRender=lineHooks[i];}}
    });
    // Newly revealed geography uses the normal full-resolution renderer until
    // an entire replacement is ready. Never enlarge a coarse temporary image.
    if(!this.flatMapCache.usable){this.coastShadow.renderMask(this.renderer,this.camera,!this.globalView);this.renderer.render(this.scene,this.camera);return;}
    const backgrounds=[this.atlas,...this.repeats],visible=backgrounds.map(object=>object.visible);
    for(const object of backgrounds)object.visible=false;this.flatMapCache.surface.visible=true;
    try{this.renderer.render(this.scene,this.camera);}
    finally{this.flatMapCache.surface.visible=false;for(let i=0;i<backgrounds.length;i++)backgrounds[i].visible=visible[i];}
  }
  dispose(){
    this.selectionBox.remove();
    if(this.battleTimer!==null)window.clearTimeout(this.battleTimer);this.battleBadges.dispose();this.cityFire.dispose();this.armyPlaques.dispose();
    this.unitModels.dispose();this.towns.dispose();this.cancelDispatch();this.dispatchPreview.dispose();this.routeLayer.dispose();this.host.removeEventListener('pointerdown',this.plaquePointerDown,true);this.host.removeEventListener('click',this.plaqueClick);this.host.removeEventListener('wheel',this.plaqueWheel);this.host.removeEventListener('contextmenu',this.contextMenu);window.removeEventListener('keydown',this.dispatchKey,true);window.removeEventListener('pointerdown',this.dispatchOutsidePointer,true);window.removeEventListener('blur',this.cancelDispatch);document.removeEventListener('visibilitychange',this.dispatchVisibility);this.borderWorker?.terminate();this.borderWorker=null;this.countryText.dispose();this.flatMapCache.dispose();this.countryLayoutWorker?.terminate();this.countryLayoutWorker=null;this.mapSurface.dispose();this.coastShadow.dispose();this.politicalTint.dispose();this.selectionGlowWorker?.terminate();this.selectionGlowWorker=null;cancelAnimationFrame(this.animation);this.observer.disconnect();const c=this.renderer.domElement;c.removeEventListener('keydown',this.keyDown);c.removeEventListener('pointerdown',this.pointerDown);c.removeEventListener('pointermove',this.pointerMove);c.removeEventListener('pointerup',this.pointerUp);c.removeEventListener('pointercancel',this.pointerCancel);c.removeEventListener('lostpointercapture',this.pointerCancel);c.removeEventListener('wheel',this.wheel);
    cancelAnimationFrame(this.hoverPickFrame);c.removeEventListener('pointerleave',this.clearHover);
    for(const geometry of this.hoverGlows.values())if(geometry!==this.selectionGlow.geometry)geometry.dispose();if(this.emptyGlow!==this.selectionGlow.geometry)this.emptyGlow.dispose();this.hoverGlows.clear();
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>();this.scene.traverse(o=>{if(o instanceof THREE.InstancedMesh)o.dispose();const m=o as THREE.Mesh;if(m.geometry)geometries.add(m.geometry);if(m.material)for(const material of Array.isArray(m.material)?m.material:[m.material])materials.add(material);});for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const l of this.labels)l.texture.dispose();if(this.labelTimer!==null)clearTimeout(this.labelTimer);this.countryLayer.remove();this.provinceLayer.remove();this.renderer.dispose();c.remove();}
}
