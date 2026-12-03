# Credits / الاعتمادات

## Code
All game code (C# server, web client) is original work written for this project.

## Art, music and sound effects
`client-web/assets/na/` contains files from the **Ninja Adventure Asset Pack**
by **Pixel-boy** (https://pixel-boy.itch.io/ and https://twitter.com/2pblog1),
distributed by Sparklin Labs at
https://github.com/sparklinlabs/superpowers-asset-packs

The pack is released under **CC0 1.0 Universal (public domain dedication)** —
see `client-web/assets/na/LICENSE.txt`. No attribution is required; this file
exists to give credit and record provenance.

Used from the pack:
- Map tiles, trees, rocks, water (`tileset.png`)
- Player characters (`char-blade.png`, `char-hunter.png`, `char-mystic.png`)
- Monster sprite (`mob-sandpup.png`, the pack's dog)
- Item icons (`item-pelt.png`, `item-herb.png`, `coin.png`), HUD heart (`heart.png`)
- Music (`music.ogg` = pack track theme-1) and sound effects
  (`sword.ogg`, `kill.ogg`, `pickup.ogg`, `game-over.ogg`, `power-up.ogg`)

All file names were renamed for clarity; the art itself is unmodified.

## 3D version assets (`client-web/assets/models/`, `client-web/assets/ground/`)

The standalone 3D prototype (`rimal3d.html`) uses these third-party CC0 assets:

- **Kenney Nature Kit** — palm tree (`palm.glb`) and rock (`rock.glb`).
  Kenney (https://kenney.nl), released under **CC0 1.0**. Low-poly, untextured
  models with flat material colours; we recolour them at runtime to fit the
  desert palette.
- **Quaternius Universal Animation Library** (Standard, glTF) —
  `AnimationLibrary_Godot_Standard.gltf` + `.bin`. Quaternius
  (https://quaternius.com/packs/universalanimationlibrary.html), **CC0 1.0**.
  Provides the skinned mannequin rig and the `Idle_Loop` / `Walk_Loop`
  animations. The `.gltf` and `.bin` must stay side by side with these names.
- **Poly Haven — sand_01** — `assets/ground/sand_diff.webp`, `sand_nor.webp`,
  `sand_rough.webp` (diffuse, normal, roughness). Rob Tuytel / Poly Haven
  (https://polyhaven.com/textures), **CC0 1.0** (https://polyhaven.com/license).
  Downscaled to 1K and re-encoded as WebP for the web build.

Three.js r160 (`client-web/vendor/three.module.js`, `GLTFLoader.js`,
`BufferGeometryUtils.js`) is **MIT** licensed, © three.js authors.
