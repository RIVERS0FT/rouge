import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {MAP,MAP_METADATA,SOURCE_MAP,PLAYABLE_COUNT,provinceByCode,provinceAt,searchProvinces} from '../src/game/map.ts';
import {MAP_ID} from '../src/game/content.ts';
import {repartitionRussianRegions} from '../scripts/apply-russia-administrative-regions.mjs';
import plan from '../data/russia-administrative-regions.json' with {type:'json'};
import {finalRegionCount,finalPlayableCount} from './reviewed-ocean-fixtures.mjs';

const base=JSON.parse(gunzipSync(readFileSync(new URL('../data/natural-earth-admin1-base.json.gz',import.meta.url))));
const russian=base.provinces.filter(p=>p.country==='RUS'||p.id.startsWith('RUS')).map(p=>p.id);
const sourceByCode=new Map(SOURCE_MAP.map(p=>[p.code,p]));
const regionOf=code=>MAP[provinceByCode(code)];

test('Russia has one locked region per Natural Earth federal subject, the federal cities inside the subject around them',()=>{
 assert.equal(plan.regions.length,82);assert.equal(russian.length,86);
 assert.deepEqual(plan.regions.flatMap(row=>row.atomIds).sort(),[...russian].sort());
 const seen=new Set();
 for(const row of plan.regions){
  const region=regionOf(row.code);
  assert.deepEqual(region.sourceAtoms,[...row.atomIds].sort(),row.code);
  assert.deepEqual(region.name,row.displayName,row.code);
  assert.equal(region.playable,true);assert.equal(region.locked,true);
  assert.ok(!seen.has(region.id));seen.add(region.id);
  // Every member's own label point falls inside the region it belongs to.
  for(const id of row.atomIds)if(sourceByCode.get(id).visible&&id!=='RUS+99?'){const {x,z}=sourceByCode.get(id).center;assert.equal(provinceAt(x,z),region.id,id);}
 }
 assert.equal(MAP.filter(region=>region.sourceAtoms.some(id=>russian.includes(id))).length,82,'no region mixes Russia with other land');
 for(const [city,subject] of [['RUS-2365','RUS-2364'],['RUS-2337','RUS-2336'],['RUS-5482','RUS-283'],['RUS+99?','RUS-2382']])assert.equal(regionOf(city).id,regionOf(subject).id,city);
});

test('earlier merges are undone: Kaliningrad leaves Warmia-Masuria, the Caucasus and Volga republics stand alone',()=>{
 const kaliningrad=regionOf('RUS-2324'),warmia=regionOf('POL-3139');
 assert.deepEqual(kaliningrad.sourceAtoms,['RUS-2324']);assert.deepEqual(warmia.sourceAtoms,['POL-3139']);
 assert.deepEqual(warmia.name,['瓦尔米亚-马祖里省','Warmian-Masurian']);
 for(const id of ['RUS-2280','RUS-2303','RUS-2304','RUS-2305','RUS-2416','RUS-2363','RUS-2372','RUS-2373','RUS-2375','RUS-2389','RUS-2385'])assert.deepEqual(regionOf(id).sourceAtoms,[id],id);
 // Altai Krai and the Altai Republic are two subjects with two names.
 assert.deepEqual(regionOf('RUS-2399').name,['阿尔泰边疆区','Altai Krai']);assert.deepEqual(regionOf('RUS-2400').name,['阿尔泰共和国','Altai Republic']);
 assert.deepEqual(regionOf('RUS-2615').name,['马加丹州','Magadan']);
 // The Natural Earth spellings still find their regions.
 assert.equal(searchProvinces('Maga Buryatdan')[0]?.id,regionOf('RUS-2615').id);
 assert.equal(searchProvinces('Moskva')[0]?.id,regionOf('RUS-2364').id);
});

test('the map counts and identity follow the repartition',()=>{
 assert.equal(MAP_ID,'earth-natural-earth-admin1-511-regions-v29');assert.equal(MAP_METADATA.mapId,MAP_ID);
 assert.equal(MAP.length,finalRegionCount);assert.equal(PLAYABLE_COUNT,finalPlayableCount);
 assert.equal(MAP.length,719);assert.equal(PLAYABLE_COUNT,715);
});

test('the repartition rejects plans that miss, repeat or disconnect subjects',()=>{
 const groups=russian.map(id=>({id:'group:'+id,sourceIds:[id],legacyHint:null,reason:'test'}));
 const clone=()=>structuredClone(plan);
 assert.equal(repartitionRussianRegions(base,groups,plan).length,82);
 let bad=clone();bad.regions.pop();assert.throws(()=>repartitionRussianRegions(base,groups,bad),/82/);
 // Omsk borders Tomsk, so the first region stays connected and the second finds its atom taken.
 bad=clone();bad.regions.find(r=>r.code==='RUS-2167').atomIds.push('RUS-2397');assert.throws(()=>repartitionRussianRegions(base,groups,bad),/Duplicate/);
 bad=clone();bad.regions[0].atomIds.push('POL-3139');assert.throws(()=>repartitionRussianRegions(base,groups,bad),/non-Russian/);
 // Without its declared island link the islet is not part of Yamal-Nenets.
 bad=clone();delete bad.regions.find(r=>r.islandAttachments).islandAttachments;assert.throws(()=>repartitionRussianRegions(base,groups,bad),/Disconnected/);
 // A foreign remainder keeps its own members and name.
 const mixed=[{id:'group:POL-3139',sourceIds:['POL-3139','RUS-2324'],legacyHint:158,reason:'test',displayName:['瓦尔米亚-马祖里省','Warmian-Masurian'],anchorAtomId:'POL-3139',searchAliases:['Kaliningrad','加里宁格勒州','group:RUS-2324']},...groups.filter(g=>g.id!=='group:RUS-2324')];
 const result=repartitionRussianRegions(base,mixed,plan),poland=result.find(g=>g.id==='group:POL-3139');
 assert.deepEqual(poland.sourceIds,['POL-3139']);assert.equal(poland.anchorAtomId,'POL-3139');assert.equal(poland.searchAliases,undefined);
});
