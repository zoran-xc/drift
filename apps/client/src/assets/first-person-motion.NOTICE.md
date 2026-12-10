# First-person motion source

`first-person-motion.json` contains sampled wrist animation derived from
[Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html)
via [KinemIQ Free Game Animations v1.0](https://github.com/Kinemiq/free-game-animations/releases/tag/v1.0).
The upstream archive `KinemIQ_Free_Animations_CC0_GLB.zip` and its README specify
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) for these clips.
Archive SHA-256: `64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc`.

The file has six clips: **Idle_relaxed**, **Walk_forwards**,
**Walk_carrying**, **Run_sprint**, **Action_pick_up_from_a_table**, and **Action_interact**.
Drift keeps only the relative wrist trajectories, limits their amplitude for
first-person framing, and mirrors the authored left-leading interactions for
Drift's right-hand view. No external model, textures, project scripts or root
movement are bundled. Rebuild from the six official GLBs with
`node apps/client/dev/extract-viewmodel-motion.mjs /path/to/GLB`.

The separate [Innerscene right-hand asset notice](first-person-right-hand.NOTICE.md)
still applies to the mesh.
