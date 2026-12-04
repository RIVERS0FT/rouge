import pacific from '../data/pacific-gameplay-regions.json' with {type:'json'};
import indian from '../data/indian-ocean-gameplay-regions.json' with {type:'json'};
import atlantic from '../data/atlantic-gameplay-regions.json' with {type:'json'};
import africa from '../data/africa-gameplay-regions.json' with {type:'json'};
import southAmerica from '../data/south-america-gameplay-regions.json' with {type:'json'};
import northAmerica from '../data/north-america-gameplay-regions.json' with {type:'json'};
import adjacent from '../data/approved-adjacent-gameplay-regions.json' with {type:'json'};
import classA from '../data/reviewed-class-a-gameplay-regions.json' with {type:'json'};
import russia from '../data/russia-administrative-regions.json' with {type:'json'};
import {readFileSync} from 'node:fs';
// Read, not imported: an import would share the module the historical map fixture replaces.
const anchorCorrections=JSON.parse(readFileSync(new URL('../data/gameplay-anchor-corrections.json',import.meta.url),'utf8'));
const normalizeUserPlan=plan=>({regions:plan.regions.map(r=>({stateCode:r.target,anchorAtomId:r.anchorAtomId,displayName:r.displayName,
 members:Object.fromEntries([[r.target,r.targetSourceIds],...r.sources.map(s=>[s.group,s.sourceIds])])}))});
const approved=normalizeUserPlan(adjacent);
const reviewedClassA=normalizeUserPlan(classA);
const plans=[pacific,indian,atlantic,africa,southAmerica,northAmerica,approved,reviewedClassA];

const entries=plan=>plan.regions.flatMap(row=>Object.values(row.members).flat().map(id=>[id,row]));
const bySource=new Map(plans.flatMap(entries));
const indianIds=new Set(entries(indian).map(([id])=>id));
const atlanticIds=new Set(entries(atlantic).map(([id])=>id));
export const isIndianOceanBatch=id=>indianIds.has(id);
const africaIds=new Set(entries(africa).map(([id])=>id));
export const isAtlanticBatch=id=>atlanticIds.has(id);
const southAmericaIds=new Set(entries(southAmerica).map(([id])=>id));
export const isAfricaBatch=id=>africaIds.has(id);
const northAmericaIds=new Set(entries(northAmerica).map(([id])=>id));
export const isSouthAmericaBatch=id=>southAmericaIds.has(id);
const approvedIds=new Set(entries(approved).map(([id])=>id));
export const isNorthAmericaBatch=id=>northAmericaIds.has(id);
const classABySource=new Map(entries(reviewedClassA));
export const classAScopeOf=id=>classABySource.get(id);
export const isClassABatch=id=>classABySource.has(id);
export const isApprovedAdjacentBatch=id=>approvedIds.has(id);
export const oceanScopeOf=id=>bySource.get(id);
export const isReviewedOceanBatch=id=>bySource.has(id);
/** The current atlas reads the reviewed anchor through the final edge-anchor corrections. */
const correctedAnchors=new Map(anchorCorrections.anchors.filter(row=>row.from).map(row=>[row.from,row.to]));
export const correctedAnchor=anchorAtomId=>correctedAnchors.get(anchorAtomId)??anchorAtomId;
/** The last layer, data/russia-administrative-regions.json, replaces the 51 groups holding Russian atoms
 * (one shared Kaliningrad with Warmia-Masuria, which stays as a region of its own) with one region per federal subject. */
export const RUSSIAN_GROUPS_BEFORE=51;
const russianIds=new Set([...russia.regions.flatMap(row=>row.atomIds),'POL-3139']);
/** Atoms the Russian repartition regroups: every Russian atom, and Warmia-Masuria, which shared Kaliningrad's group. */
export const isRussianRepartition=id=>russianIds.has(id);
export const russianRegionDelta=russia.regions.length+1-RUSSIAN_GROUPS_BEFORE;
export const finalRegionCount=884-plans.flatMap(plan=>plan.regions).reduce((n,row)=>n+Object.keys(row.members).length-1,0)+russianRegionDelta;
export const finalPlayableCount=finalRegionCount-4;
const beforeClassAEntries=plans.slice(0,-1).flatMap(entries);
const beforeClassABySource=new Map(beforeClassAEntries);
export const preClassAOceanScopeOf=id=>beforeClassABySource.get(id);
export const isPreClassAReviewedBatch=id=>beforeClassABySource.has(id);
export const preClassARegionCount=771-adjacent.regions.reduce((n,r)=>n+r.sources.length,0);
export const preClassAPlayableCount=preClassARegionCount-4;
