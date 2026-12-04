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

## Round 2 assets (from Muse, Dec 2026)

- **Palm Tree** (2 variants) — Quaternius, via poly.pizza
  (https://poly.pizza/m/A6cKJYFsIb and https://poly.pizza/m/DsrrAYmucG),
  **CC0 1.0**. `assets/models/palm_a.glb`, `palm_b.glb` (3.1k / 3.2k tris,
  shared 1024² atlas `Atlas_Pirate.png`).
- **Tall Grass Tuft Cluster**, **Scrub Clump**, **Bleached Bone Set** —
  delivered by Muse from 3dassets.dev, each page stating
  "Licence: CC0 1.0 Universal". **Caveat: 3dassets.dev is an asset
  aggregator, not the original author**; the original author is not named on
  those pages. Treat as CC0 per the source page, but prefer a Quaternius or
  Kenney equivalent before any public release if provenance matters.
  `assets/models/grass_tuft.glb`, `scrub.glb`, `bones.glb`.
- **fx.js** — combat/skill VFX module written for this project (Muse),
  **MIT**, in `client-web/fx.js`. Not wired into the game yet.
- **Universal Base Characters (Standard)** — Quaternius, **CC0 1.0**.
  `assets/models/ubc_male.glb`, `ubc_female.glb` (meshopt + WebP compressed).
  Animations from the Universal Animation Library are retargeted at runtime
  (bone-name map in rimal3d.js). Decoder: meshoptimizer `meshopt_decoder.module.js`, **MIT**.
- **Hero outfit, sword and skill VFX** (rimal3d-anim.js): original, built in code
  (garment shells cut from the CC0 UBC body mesh, procedural scimitar, soft-particle
  and trail effects). No third-party assets beyond those listed above.
- **Hero roster page** (rimal3d-roster.js/html): original code. 8 hero outfits (garment shells cut from the CC0 UBC male/female bodies), procedural gear (shields, bows, staffs, drum) and skill VFX are built in code. Animations are retargeted CC0 Quaternius clips. Non-star skills are placeholders.
- **Swordsman page** (rimal3d-swordsman.js/html): outfit is `moc_Male_Ranger.glb` (recoloured indigo in a shader, head from the CC0 UBC male in `ubc_male.glb`) from Quaternius "Modular Character Outfits - Fantasy [Standard]", CC0 1.0 (https://quaternius.itch.io/modular-character-outfits-fantasy), textured PBR, same rig as UBC. Animations: Quaternius Universal Animation Library, CC0. The scimitar, scabbard, blade trail, runes and all skill effects are original code. Three.js is MIT.

## Swordsman page additions
- Universal Animation Library 1 and 2 (Quaternius, CC0): quaternius.itch.io/universal-animation-library, quaternius.itch.io/universal-animation-library-2 (ual1.glb, ual2.glb)
- Hair, beard and eyebrows from Universal Base Characters (Quaternius, CC0): hair_*.glb
- 3D Fantasy Weapons Pack by polyyai (CC0, AI-generated per its readme): polyyai.itch.io/3d-fantasy-weapons-pack (w_katana.glb, w_falchion.glb, w_cutlass.glb, w_longsword.glb unused)

## Hero model — MakeHuman (CC0)
`client-web/assets/models/hero_mh.glb` is built from **MakeHuman** (http://www.makehumancommunity.org),
which is **CC0 1.0** (its base mesh, targets and system assets are released to the public domain):
- MakeHuman 1.2.0 base mesh + body targets (age/height/muscle/proportions), CC0.
- `makehuman_system_assets` pack (skin, eyes, teeth, tongue, clothes library), CC0 1.0 —
  https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
- `suits02` clothing pack by **RehmanPolanski**, CC0 1.0 —
  https://static.makehumancommunity.org/assets/assetpacks/suits02.html
  (tunic, pants and boots used by the hero).
- Mesh assembled with the **MPFB (MakeHuman Plugin For Blender)** 2.0.x add-on,
  **CC0/GPL-compatible**, https://extensions.blender.org/add-ons/mpfb/ .
- Animations: Quaternius Universal Animation Library (CC0), as listed above. The
  browser rebinds the MakeHuman skin weights onto the UAL skeleton at runtime; that
  code (`setupUALHero`, `rebindSkeleton`, `cullStretched`) is original.
- Skin/eye textures come from the MakeHuman system assets (CC0) and are downscaled
  for the web build.
