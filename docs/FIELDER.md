# Fielders: model, clips and fielding system

![A fielder picking up, catching overhead, diving and throwing](images/fielder-actions.jpg)

| Item | Where |
|---|---|
| Model with clips and textures embedded | `client/public/models/fielders/fielder.glb` |
| `Fielder3D` component | `client/src/game/fielder/Fielder3D.tsx` |
| Playback engine, hand IK (no React) | `client/src/game/fielder/FielderController.ts` |
| Configuration, generated clip timing | `client/src/game/fielder/fielderConfig.ts`, `fielderMotion.json` |
| Match wiring | `client/src/game/fielder/GameFielders.tsx` |
| `FielderManager`, `FielderAI`, `FieldingZone` | `shared/src/sim/fielderManager.ts`, `fielderAI.ts`, `fieldingZone.ts` |
| `BallInterceptionSystem`, `CatchDetectionSystem` | `shared/src/sim/ballInterception.ts`, `catchDetection.ts` |
| Field positions, zones and abilities | `shared/src/sim/field.ts` |
| Preview scene | `/preview/fielder` on the dev server |
| Build scripts | `tools/fielder/` |

The systems have no graphics in them, so they live in `shared` and run in tests. `Fielder3D` is the only part that draws.

## Model

- 34k triangles, 9 meshes, 53 joints with finger bones, 4.6 MB. Metres, facing +Z in glTF, origin on the ground between the feet.
- Same bone names as the [bowler](BOWLER.md), plus `PalmLeft` and `PalmRight`, which mark the centre of each palm.
- The crest, "STRIKERS", the trim and the shoes are original. The team marks, board crest and sportswear brand on the reference sheet were left out. The face is not modelled on a real person.
- The sheet shows a red ball. The game uses white, as in the rest of the match.

## Clips

| Clip | Seconds | Loops | Use |
|---|---|---|---|
| `idle` | 4.00 | yes | between balls |
| `ready_position` | 2.00 | yes | as the ball is bowled |
| `run_forward` | 0.60 | yes | sprint, 5.6 m/s at normal rate |
| `run_backward` | 0.50 | yes | 3.0 m/s |
| `run_left`, `run_right` | 0.37 | yes | side-steps, 2.8 m/s |
| `collect_ground_ball` | 1.10 | no | ball on the ground |
| `catch_low`, `catch_chest`, `catch_high` | 1.10 | no | palms at about 0.3, 1.3 and 2.0 m |
| `dive_left`, `dive_right` | 1.67 | no | dive, land, get up |
| `pickup_and_throw` | 1.77 | no | straight from a pick-up; release at 1.13 s |
| `throw_overarm` | 1.20 | no | after a catch or a dive; release at 0.57 s |
| `celebrate` | 2.60 | no | a wicket |
| `return_to_position` | 1.00 | yes | walk back, 1.45 m/s |

Running clips are blended by the direction he is moving and played at the rate that matches his speed. The collecting and catching clips all meet the ball 0.4 s in, so two neighbours can be blended for a ball at any height between them.

## How a ball is fielded

1. **Predict.** When the ball is hit, thrown or deflected, its path is computed with the same physics that will move it.
2. **Plan.** For each fielder, `BallInterceptionSystem` finds the earliest point on that path he can reach, given his reaction time, speed, acceleration and braking. It chooses a pick-up, a catch or a dive.
3. **Assign.** `FielderManager` sends the best-placed man, favouring the owner of the zone. One other backs up about 6 m behind, the keeper and bowler go to the stumps, and the rest close in. The choice is checked every 0.2 s and handed on if someone else is now clearly better.
4. **Reach.** He aims his hands at where he judges the ball will be. The judgement has an error that grows with ball speed, stretch and diving, and shrinks with his catching ability.
5. **Touch.** `CatchDetectionSystem` tests the ball's path against the hands at every step (240 a second). Within 9.2 cm of the centre of the hands it is held; up to 12.1 cm it hits the fingers and spills; beyond that it goes past and stays in play.
6. **Throw.** He throws at the end he can beat the batters to, or the nearer one. The ball leaves his right palm at the release frame and flies with gravity and drag, with an error that depends on his throwing ability. A direct hit while a batter is short is a run out. A bad throw can go for overthrows.

Nothing sets a fielder's position directly: he moves by running, or by the ground a dive or a throwing stride covers.

**What you see is what is tested.** The palm positions used by the simulation are exported from the clips. The model plays the same clip at the same time, and arm IK removes what is left. In the automated test, 95% of palms are within 2 cm of the simulated ones when the ball arrives.

## Setting the field

Positions are in `FIELDER_SPOTS` (`shared/src/constants/game.ts`). Zones and abilities are in `FIELD_SETTINGS`:

```ts
'Point': { radius: 21, reaction: 0.28, catching: 0.92, throwing: 0.86 },
```

Any field of `FielderProfile` can be set: `speed`, `acceleration`, `reaction`, `reach`, `catching`, `throwing` and `throwSpeed`.

## Component

```tsx
const fielder = useRef<FielderController>(null);
<Suspense fallback={null}>
  <Fielder3D ref={fielder} position={[0, 0]} headingDeg={0} />
</Suspense>;

fielder.current?.play('dive_left');                      // any clip on its own
fielder.current?.follow(simFielder, side, delta, true);  // show a simulated fielder
```

## Tests

`shared/src/__tests__/fielding.test.ts` plays the twelve situations from the brief one by one, and checks that nobody outruns his legs, that a loose ball moves only by its own flight, and that nobody gets the ball without touching it. `client/src/game/fielder/__tests__/` checks the shipped GLB. To see how thousands of balls are fielded:

```bash
npx tsx shared/src/__tests__/fielding-stats.mts 3000
```

## Rebuilding

Set up Blender as described in the [bowler guide](BOWLER.md#rebuilding), with `BOWLER_WORK` pointing at a separate folder. Run `tools/fielder/01_model.py`, `tools/bowler/02_kit.py fielder`, `tools/fielder/03_animate.py` and `tools/fielder/04_export.py` through `tools/bowler/run.sh`, then:

```bash
node tools/bowler/check_glb.mjs client/public/models/fielders/fielder.glb
```

`04_export.py` also writes `fielderHands.ts`, so the simulation always matches the model.

## Sources and licences

- Body, face shapes, skeleton weights, base garment and shoe meshes, eyes, hair base and skin photographs: MakeHuman system assets, listed as CC0 by the MakeHuman community.
- Cap, kit design, textures, beard, crest and all animation were made for this project.

## Known limits

- The animation is hand-authored, not motion capture.
- All nine fielders share one face and one kit.
- In a dive, a knee can dip into the grass for a moment.
- The keeper and bowler are part of the fielding system but do not dive. The keeper is still a mannequin, and the bowler has no gathering clip.
- Fielders walk or jog back between balls. One who chased a long way may start the next ball short of his mark.
