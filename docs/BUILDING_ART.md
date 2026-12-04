# Modern architecture in tactical view

**职责**　维护建筑模型、材质、设施与模型槽位的对应、按需加载和资源回退。建筑收益见 [战役规则](GAME_DESIGN.md)，碰撞约束见 [兵团碰撞](UNIT_COLLISION.md)。

The four original Rouge modern building meshes are packed unchanged into
`src/render/assets/modern-buildings.glb` with the one common embedded 512×512 atlas.
To regenerate it from the four editable v3 exports (names listed below):
```sh
node scripts/pack-building-models.mjs /path/to/rouge-building-art-v3/assets
```

| Original GLB | Render kind | Triangles |
|---|---|---:|
| town_house.glb | house | 146 |
| market.glb | market | 260 |
| barracks.glb | barracks | 248 |
| fortress.glb | fortress | 180 |

Only the near 3D mode requests the bundle. All meshes share one material and
the available instances are bounded by the pre-existing tactical limit.
Fallback boxes retain the original graphics only while geometry downloads or
when the mesh package cannot be acquired or read. If the JPEG is delayed or
unavailable, the modern silhouettes appear with solid fallback colors; a
successful decode upgrades them to the shared atlas. The canvas reports
`building-model-asset` and `building-model-issue` for troubleshooting.
The original town/obstacle center and yaw, ground level, and 0.50×0.65 footprint
are unchanged. The meshes have no decorative ground slabs and render at a common
0.5 scale within those original footprints. A facility replaces a base
province's first valid town slot; its other slots stay homes. A region with no
valid slot creates no new building. Construction levels, costs, save format,
collision data, and strategic 2D rendering are unchanged.
