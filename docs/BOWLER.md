# Fast bowler: model, clips and component

| Item | Where |
|---|---|
| Model with clips and textures embedded | `client/public/models/bowler/bowler.glb` |
| Component | `client/src/game/bowler/Bowler3D.tsx` |
| Playback engine (no React) | `client/src/game/bowler/BowlerController.ts` |
| Character configuration | `client/src/game/bowler/bowlerConfig.ts` |
| Generated travel and timing data | `client/src/game/bowler/bowlerMotion.json` |
| Match wiring | `client/src/game/bowler/GameBowler.tsx` |
| Preview scene | `/preview/bowler` on the dev server |
| Build scripts | `tools/bowler/` |

## Model

- 60.6k triangles, 10 meshes, 53 joints, 4 weights per vertex, about 5 MB. Metres, facing +Z in glTF, origin on the ground between the feet, soles at y = 0.
- Textures are WebP inside the GLB: kit and skin 2048 px, shoes, hair and beard 1024 px. There are no external texture files.
- Bones: `Root > pelvis > spine_01..03 > neck_01 > head`, and per side `clavicle, upperarm, lowerarm, hand, {thumb,index,middle,ring,pinky}_01..03, thigh, calf, foot, ball` with `_l` / `_r`. `ball_*` is the toe joint.
- `BallSocket` is a node on `hand_r`; its child `BowlerBall` is the held ball. Hide it at release.
- The crest, STRIKERS, VOLT 27 and the shoe design are original. The face is not modelled on a real person.

## Clips

| Clip | Seconds | Loops | Notes |
|---|---|---|---|
| `idle` | 4.000 | yes | breathing, weight shift, glances |
| `run_up` | 0.600 | yes | 3.36 m per cycle, 5.6 m/s |
| `gather` | 0.467 | no | jump off the left foot, turn side-on |
| `delivery_stride` | 0.200 | no | starts at back-foot contact, ends at front-foot contact |
| `ball_release` | 0.200 | no | **ball leaves the hand at 0.1167 s** (frame 7 at 60 fps) |
| `follow_through` | 1.733 | no | ends in the idle pose |
| `return` | 2.933 | walk part | turns left through 180 degrees; repeats from 0.933 s |
| `celebrate` | 2.600 | no | jump, punch, two fist pumps; ends in the idle pose |

The four action clips are cuts from one continuous movement, so they join without a cross-fade.

**Travel is not in the GLB.** Every clip plays on the spot; `bowlerMotion.json` holds the distance and heading, and the controller applies them. This keeps feet planted at any playback speed. In another viewer the bowler will run on the spot.

At release the hand is 2.03 m up, the arm 15 degrees from vertical, the elbow 5 degrees from straight and the front knee 32 degrees bent. The hand itself moves at about 90 km/h; the delivery's speed comes from the match simulation.

## Component

```tsx
const bowler = useRef<BowlerController>(null);
<Suspense fallback={null}>
  <Bowler3D ref={bowler} animation="idle" speed={1} onBallRelease={(e) => launch(e.position, e.lateBy)} />
</Suspense>;

bowler.current?.play('celebrate', { fade: 0.2, speed: 1, loop: false });
bowler.current?.bowl({ x: 0.34, z: -8.99 }); // stands him so the ball leaves the hand over this point
```

`e.position` is where the ball was at the exact release time, whatever the frame rate. `e.lateBy` is how long ago that was; start the ball's clock that much earlier.

In a match, `MatchDirector` waits for this event and builds the delivery from the hand's real position. If the model fails to load, a timer releases the ball from a nominal point so play can continue.

## Rebuilding

Needs Blender 4.5 with the MPFB 2.0.18 extension and the MakeHuman system assets installed in the Blender profile you use. Set `BLENDER`, `BOWLER_WORK` (scratch folder) and `BOWLER_ASSETS` (extracted asset pack), then run `tools/bowler/run.sh` with each step in turn:

1. `01_model.py`: body, face, skeleton, base garments
2. `02_kit.py`: fit, collar, beard, hair, ball, textures (`draft` for half-size textures)
3. `03_animate.py`: clips, plus foot-slip, reach and join measurements
4. `04_export.py`: GLB and `bowlerMotion.json`

Then run `node tools/bowler/check_glb.mjs`. `sheet.py` and `preview.py` render inspection images. Poses are tables of readable values (angles, metres, frames) in `03_animate.py`; `solver.py` turns them into bone rotations.

## Sources and licences

- Body, face shapes, skeleton weights, base garment and shoe meshes, eyes, hair base and skin photographs: MakeHuman system assets, listed as CC0 by the MakeHuman community.
- MPFB is GPL and is used only as a build tool. None of its code ships with the game.
- Donor logos and shoe branding were painted over. Kit, shoe and ball textures, collar, beard, hair strands, socket and all animation were made for this project.

## Known limits

- The animation is hand-authored, not motion capture.
- The sleeve bunches slightly at the shoulder when the arm is fully overhead.
- Between balls the bowler walks back for as long as the match allows, then is placed at his mark.
- On a no-ball he really does land over the line: the call is made from his front heel at release. The overstep is only a few centimetres, so it is hard to see from the batting end.
