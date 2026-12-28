# Photorealistic Human Character Pipeline for CreaseStrike

CreaseStrike's Three.js renderer already uses **ACES Filmic tone mapping**, **procedural HDRI `<Environment>` reflections**, **Broadcast Depth-of-Field Bokeh**, **athletic fabric-weave PBR normal/roughness maps**, and **`SkeletonUtils.clone` + `THREE.AnimationMixer`** rigged `.glb` loading.

Follow this pipeline to drop in photorealistic human cricket players (e.g. *Cricket 24* / broadcast realism) without changing any gameplay, physics, scoring, camera, or phone controller code.

---

## Step 1 — Create or Source the Base Human Athlete
- **Free (Best open workflow):** [Blender](https://www.blender.org/) + **MPFB2** (MakeHuman Plugin for Blender 2) — generate an athletic male or female base mesh with real face anatomy, eyes, hands, and proportions.
- **Commercial / Pro:** **Reallusion Character Creator 4** — ideal for photorealistic faces, skin shading, and athletic hair cards.
- **Licensed marketplace:** Sketchfab, CGTrader, or TurboSquid (verify commercial/web license before bundling).

> Always use **original** team colors, crests, and jersey graphics rather than trademarked league/sponsor logos.

## Step 2 — Model & Weight-Paint Cricket Gear
Fit directly onto the skeleton in Blender:
- Short-sleeve athletic jersey with collar, creases, piping, and back number/name.
- Trousers + sculpted spiked cricket boots.
- Hair using layered **alpha-cutout hair cards** (sharp and fast in WebGL).
- Helmet + visor + steel face grille (only on Batsman / Wicketkeeper), batting pads, and padded gloves.
- Ensure smooth **weight painting** around shoulders, elbows, hips, and knees so clothing deforms without clipping.

## Step 3 — Bake PBR Textures
Author **4 maps** per material in Substance Painter or Blender:
1. **Base Color (Albedo)** — skin tones, eyes, jersey graphics, numbers.
2. **Normal Map** — cloth wrinkles, knit weave, stitching, leather grain, skin pores.
3. **Roughness Map** — matte jersey (`0.80–0.92`), skin (`0.40–0.55`), glossy helmet/shoes (`0.20–0.32`).
4. **Ambient Occlusion (AO)** — soft shadows under collar, straps, waistband, and fingers.

> Note: When your `.glb` includes baked textures (`material.map`), [RiggedCricketer.tsx](client/src/game/entities/RiggedCricketer.tsx) **automatically preserves them** instead of applying procedural tint colors!

## Step 4 — Rig & Animations
Use a standard **Mixamo-compatible skeleton** (`Hips`, `Spine`, `Spine1`, `Head`, `LeftArm`, `RightArm`, `LeftHand`, `RightHand`, `LeftLeg`, `RightLeg`).

Recommended embedded animation clips (aliases mapped automatically in [characterConfig.ts](client/src/game/entities/characterConfig.ts)):
- `idle` (or `idle_ready`)
- `run` (or `bowler_runup`, `fielder_run`)
- `bowler_delivery` (or `delivery`)
- `sneak_pose` (or `crouch`, `keeper_ready`)
- `celebrate` (or `agree`)
- `umpire_out`

Capture real sports motion with **Move.ai** (phone video → mocap), **Rokoko**, **Adobe Mixamo**, or keyframe in **Cascadeur**.

## Step 5 — Optimize & Drop Into CreaseStrike
1. Target **20k–40k triangles** for the bowler/umpire, **2k–6k** for distant fielders, and **Draco** compression (`3–8 MB` total).
2. Place your exported files in:
   - `client/public/models/bowler.glb`
   - `client/public/models/fielder.glb`
   - `client/public/models/keeper.glb`
   - `client/public/models/umpire.glb`
3. Update the `url` fields inside [client/src/game/entities/characterConfig.ts](client/src/game/entities/characterConfig.ts).
4. Run `npm run typecheck && npm run build` and launch `http://localhost:5173/`.

Your photorealistic players will immediately inherit **ACES Filmic color grading, HDRI sky/turf bounce reflections, broadcast Bokeh Depth-of-Field, real-time soft shadows, and full cricket physics**.
