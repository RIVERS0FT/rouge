# 天赋与碰撞版本记录

## 天赋版本记录

天赋重做时的兼容说明

- 联机规则标识 `RULES_ID` 升到 `admin1-locked-game-regions-v42`；存档版本 `STATE_VERSION` 不变（28），现有存档照常读取。
- 旧存档中「战地医疗」「步兵防线」原先提高的最大生命，读档时截到新上限。
- 原 24 个天赋 ID 全部保留；旧存档里的家族天赋按新效果生效。

## 兵团碰撞版本记录

Local v5 saves retain their schema and namespace. The spatial index, cached
clearance and diagnostics are not serialized. The LAN rules identifier changes
to `admin1-groups-terrain-collision-v3`, so clients with different movement rules
cannot join one another silently.

Regression coverage is in `tests/collision.test.mjs` and
`tests/collision-integration.test.mjs`, alongside routing/capacity, transport,
save, replication and real LAN tests. Publication follows the repository's
main deployment followed by same-commit test/HTTPS verification workflow.
