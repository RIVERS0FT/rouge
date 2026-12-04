# Shared merge/split kernel

**职责**　维护分组标识、锁定成员、连通性、修订校验和合并拆分时的资源守恒。基础地块的来源见 [行政地块与地图来源](GAMEPLAY_REGIONS.md)，玩家可选目标见 [地图术语与命令目标](MAP_TERMINOLOGY.md)。

`createTerritoryGrouping(topology, parts, {locked:true})` uses the same deterministic group/partition representation as in-game merges, but records immutable member sets in `lockedParts`. Every group carries a derived `locked` flag. Additional merges preserve those floors; split rejects a selection that contains only part of a locked member set. Ownership reconciliation may separate editable groups but cannot split locked members with conflicting owner accounts.

Runtime topology atoms are the materialized **base gameplay regions**, not the original Natural Earth source features. `sourceMap.ts`, `PREPROCESSED_GROUPING` and each map region's `sourceAtoms` retain the original topology and lineage for future intentional unlock/migration. There is no command that addresses an original administrative member independently in the current ruleset.

Group IDs are `group:<smallest member ID>`, stable across clients. Members cover the topology exactly once, groups are land-connected, and neighbors are symmetric original shared-border links. There are no center-distance, corner-only or sea-bridge adjacency guesses.

`applyTerritoryGrouping` accepts an authenticated actor and authoritative resource ledger. Commands carry the exact map ID and the revision their sender saw. Every group records `formed`, the revision that gave it its current members (absent while a group still has its revision-0 members); a command is stale when a group it names is gone or was formed after that revision, or when the revision is ahead of the authority's. Merges, splits and capture reconciliation elsewhere on the map — another country's, an AI's included — therefore never void a player's command. It rejects malformed input, stale commands, unowned/unplayable members, disconnected merges and partial lock splits before changing anything. Resource ledgers retain per-base-region queues, troops, production and capacity. Successful commands change only the grouping/revision; they neither redistribute progress nor mint resources.

Group display totals sum the base-region accounts. Repartitioning preserves those accounts, including partially trained units.

Saves and LAN carry versioned grouping/lock metadata, including each group's optional `formed` revision (an integer from 1 to the grouping revision), and validate complete membership with homogeneous owners. Saves written before `formed` existed load with every group treated as formed at revision 0. A changed map identity rejects incompatible old records; old save namespaces remain intact. Future unlock needs an explicit migration policy, not merely flipping an untrusted saved flag.
