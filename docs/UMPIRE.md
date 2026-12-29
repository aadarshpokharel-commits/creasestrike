# Umpire: model, signals and component

![The umpire signalling four, six, out and wide](images/umpire-signals.jpg)

| Item | Where |
|---|---|
| Model with clips and textures embedded | `client/public/models/umpire/umpire.glb` |
| Component | `client/src/game/umpire/Umpire3D.tsx` |
| Playback engine (no React) | `client/src/game/umpire/UmpireController.ts` |
| Configuration, and which result gets which signal | `client/src/game/umpire/umpireConfig.ts` |
| Generated clip timing | `client/src/game/umpire/umpireMotion.json` |
| Match wiring | `client/src/game/umpire/GameUmpire.tsx` |
| Preview scene | `/preview/umpire` on the dev server |
| Build scripts | `tools/umpire/` |

## Model

- 50.5k triangles, 12 meshes, 53 joints, 4 weights per vertex, 4.4 MB. Metres, facing +Z in glTF, origin on the ground between the feet, soles at y = 0. About 1.87 m tall with the hat.
- `Hat`, `Sunglasses`, `Belt`, `Radio` and `Earpiece` are separate meshes, so any of them can be hidden. The hat and glasses follow `head`; the radio follows `pelvis`.
- Textures are WebP inside the GLB: skin, uniform and hat up to 2048 px, shoes and hair 1024 px. There are no external files.
- The skeleton has the same bone names as the [bowler](BOWLER.md).
- The ball-and-stumps emblem, "CREASE STRIKE", the "CS UMPIRE" shield and the shoe design are original. The face is not modelled on a real person.

## Clips

| Clip | Seconds | Loops | Gesture | Used in matches |
|---|---|---|---|---|
| `idle` | 5.000 | yes | stands, breathes, glances round | yes |
| `four_signal` | 2.500 | no | right arm swept to and fro across the chest | boundary four |
| `six_signal` | 1.833 | no | both arms above the head, index fingers up | six |
| `out_signal` | 1.833 | no | right index finger raised above the head | any wicket |
| `no_ball_signal` | 1.833 | no | right arm straight out | no-ball |
| `wide_signal` | 1.833 | no | both arms straight out | wide |
| `dead_ball` | 2.000 | no | wrists crossed and re-crossed above the head | not triggered |
| `over_signal` | 1.833 | no | hands brought together above the head | sixth legal ball |
| `walk` | 1.067 | yes | 1.33 m/s | walks to his place before the first ball |
| `return_to_idle` | 0.900 | no | arms settle to the sides | after every signal |

Every signal starts from the idle pose and holds its gesture at the end. `return_to_idle` is cross-faded in over 0.6 s from whatever pose he is in.

**Differences from the reference sheet.** The sheet drew Four as two raised palms, Out as both arms spread, and No Ball with one arm up and one out. These clips use the gestures from the written brief, which match real umpiring. `dead_ball` and `over_signal` follow the brief and the sheet. In real cricket, dead ball is signalled by crossing the wrists below the waist, and there is no arm signal for the end of an over.

`dead_ball` is not triggered because the simulation has no event that needs an umpire to call dead ball. Trigger it with `signalDeadBall()` when there is one.

## In a match

`planSignals(outcome, balls)` turns a finished ball into signals in the order he gives them, for example no-ball, then four, then over. It also sets two times that the umpire, the camera and the match share:

- `delay`: how long the batter watches the ball or the broken stumps before looking at the umpire.
- `hold`: when the next ball can get ready. It is never earlier than the last signal finishing.

While he signals, the view narrows on him and the bat is out of sight. Balls with nothing to signal keep their old pace.

## Component

```tsx
const umpire = useRef<UmpireController>(null);
<Suspense fallback={null}>
  <Umpire3D ref={umpire} position={[1.4, -11.36]} />
</Suspense>;

umpire.current?.signalSix();                              // one function per signal
umpire.current?.signal('no_ball_signal', 'four_signal');  // several in turn
umpire.current?.walkTo(1.4, -11.36);
umpire.current?.returnToIdle();
umpire.current?.play('walk', { fade: 0.2, speed: 1, loop: true });
```

The functions are `signalFour`, `signalSix`, `signalOut`, `signalNoBall`, `signalWide`, `signalDeadBall` and `signalOver`. Blend weights always add up to one, so a signal can interrupt another at any moment.

## Rebuilding

Set up Blender as described in the [bowler guide](BOWLER.md#rebuilding), with `BOWLER_WORK` pointing at a separate folder. These scripts share the bowler's helpers and runner:

```bash
for s in 01_model 02_kit 03_animate 04_export; do bash tools/bowler/run.sh ../umpire/$s.py; done
node tools/bowler/check_glb.mjs client/public/models/umpire/umpire.glb
```

## Sources and licences

- Body, face shapes, skeleton weights, base garment and shoe meshes, eyes, hair base and skin photographs: MakeHuman system assets, listed as CC0 by the MakeHuman community.
- Hat, sunglasses, belt, radio, earpiece, uniform and shoe textures, emblems and all animation were made for this project.

## Known limits

- The animation is hand-authored, not motion capture.
- The shirt has a collar, a placket and two buttons, but sits more open at the neck than on the reference sheet.
- The shirt bunches at the shoulders when both arms are overhead.
- He stays at the bowler's end. There is no square-leg umpire, and he does not signal byes or leg byes.
