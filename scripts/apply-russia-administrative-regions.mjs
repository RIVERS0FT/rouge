/** Replace every Russian gameplay group with the Natural Earth federal subjects of
 * data/russia-administrative-regions.json: one region per subject, the federal cities
 * inside the subject around them and the unnamed islet attached to Yamal-Nenets.
 * Earlier groups that mixed Russian and foreign atoms (Kaliningrad with Warmia-Masuria)
 * keep their foreign members as a group of their own. The base atlas still supplies all
 * geometry and original land adjacency. */
export function repartitionRussianRegions(base, groups, plan) {
  if (plan.schema !== 1 || !Array.isArray(plan.regions) || plan.regions.length !== 82) {
    throw new Error('Expected 82 Russian administrative regions');
  }
  const russian = new Map(base.provinces.filter(p => p.country === 'RUS' || p.id.startsWith('RUS')).map(p => [p.id, p]));
  if (russian.size !== 86) throw new Error('Russian administrative membership requires the pinned 86 Natural Earth atoms');
  const index = new Map(base.provinces.map(p => [p.id, p]));

  const kept = [];
  for (const group of groups) {
    const removed = group.sourceIds.filter(id => russian.has(id));
    if (!removed.length) {kept.push(group); continue;}
    const rest = group.sourceIds.filter(id => !russian.has(id)).sort();
    if (!rest.length) continue;
    // A foreign remainder keeps its own name, anchor and links, without the Russian members.
    const gone = new Set(removed.flatMap(id => [id, `group:${id}`, ...(index.get(id).name ?? [])]));
    const links = (group.islandAttachments ?? []).filter(link => link.every(id => !russian.has(id)));
    const aliases = (group.searchAliases ?? []).filter(alias => !gone.has(alias));
    kept.push({id: 'group:' + rest[0], sourceIds: rest, legacyHint: group.legacyHint, reason: 'foreign-remainder-of-russian-repartition',
      ...(group.displayName ? {displayName: group.displayName} : {}), ...(links.length ? {islandAttachments: links} : {}),
      ...(group.anchorAtomId && !russian.has(group.anchorAtomId) ? {anchorAtomId: group.anchorAtomId} : {}),
      ...(aliases.length ? {searchAliases: aliases} : {})});
  }

  const codes = new Set(), assigned = new Set();
  const created = plan.regions.map(({code, displayName, atomIds, islandAttachments = []}) => {
    if (!russian.has(code) || codes.has(code) || !Array.isArray(atomIds) || !atomIds.includes(code)
      || !Array.isArray(displayName) || displayName.length !== 2 || !displayName.every(name => typeof name === 'string' && name.trim())) {
      throw new Error(`Invalid Russian administrative region: ${code}`);
    }
    codes.add(code);
    for (const id of atomIds) {
      if (!russian.has(id) || assigned.has(id)) throw new Error(`Duplicate or non-Russian atom in ${code}: ${id}`);
      assigned.add(id);
    }
    const members = new Set(atomIds), links = new Map();
    for (const link of islandAttachments) {
      const [island, hub] = link;
      if (!Array.isArray(link) || link.length !== 2 || !members.has(island) || !members.has(hub) || index.get(island).neighbors.length) {
        throw new Error(`Invalid island attachment in ${code}`);
      }
      links.set(island, hub).set(hub, island);
    }
    // Members must be one piece over real land borders, plus the declared island links.
    const sourceIds = [...atomIds].sort(), connected = new Set([sourceIds[0]]);
    for (const id of connected) {
      for (const n of index.get(id).neighbors) {const next = base.provinces[n]?.id; if (members.has(next)) connected.add(next);}
      if (links.has(id)) connected.add(links.get(id));
    }
    if (connected.size !== sourceIds.length) throw new Error(`Disconnected Russian administrative region: ${code}`);
    return {id: 'group:' + sourceIds[0], sourceIds, legacyHint: null, reason: 'natural-earth-russian-federal-subject', displayName,
      ...(islandAttachments.length ? {islandAttachments: islandAttachments.map(link => [...link])} : {})};
  });
  if (assigned.size !== russian.size) throw new Error('Missing Russian administrative atoms');
  return [...kept, ...created].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}
