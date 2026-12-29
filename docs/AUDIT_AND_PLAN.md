# CreaseStrike: audit and implementation plan

Audited 2026-12-28 against the baseline commit `4858001`. No game code had been changed then.

**Update, 2026-12-29:** milestones 4, 5 and 6 are complete, in `shared/src/sim/` and `client/src/game/match/`. Sections 1 to 3 describe the game before that work.

**Verdict: keep the architecture and rebuild the ball-resolution core.** The workspace layout, rendering stack, session server and UI are sound. The central gameplay is not yet a simulation: the result is decided when a key is pressed, then an animation is played to match it.

## 1. What exists

| Area | Current state |
|---|---|
| Structure | npm workspaces: `shared` (types, physics, rules), `server`, `client`. Strict TypeScript |
| Client | React 18, Vite 6, Zustand, Tailwind |
| 3D | Three.js 0.169 through React Three Fiber 8, drei, postprocessing (depth of field, vignette) |
| Server | Express 4 + Socket.IO 4. In-memory sessions, leaderboard in a JSON file |
| Characters | One model, `Xbot.glb` (Mixamo robot mannequin, 49k triangles, no textures), cloned 13 times |
| Animation | Clips in the file: `agree, headShake, idle, run, sad_pose, sneak_pose, walk`. **No cricket clips.** Bowling and umpire arms are bone rotations written in code |
| Ball physics | Closed-form path before the bat; fixed-step gravity, drag, bounce and friction after it |
| Rapier | Loaded (2 MB, 762 kB gzipped) but **never used**. Stumps follow a scripted burst |
| Phone | QR pairing, permissions, calibration, swing detection, swipe fallback, reconnect token |
| Modes | Quick Play, Practice Nets, Six Ball Challenge, three-match Tournament (progress is saved) |
| Audio | Synthesised with Web Audio; no recordings |

## 2. Checks run

| Check | Result |
|---|---|
| Typecheck, 3 workspaces | Pass |
| Unit tests | 13 of 13 pass (README says 11). None cover the server, store or a full match |
| Production build | Pass |
| Keyboard play in a browser | Works |
| Frame rate | About 138 fps at 1280x720 on an RTX 4060 laptop. Not measured on weaker hardware |
| Phone pairing and swing relay | Works with a scripted client. **No physical phone has been tested** |

## 3. Problems found

"Measured" means reproduced by running it. "Code" means established by reading the source.

### Gameplay is not simulated
1. **Fielders do not affect runs or stop the ball.** Runs come from distance bands. *(Code: `shotEngine.ts`)*
2. **Good timing is almost always a boundary.** With timing 100 ms off, attacking shots reach the boundary 89-94% of the time; with perfect timing, 94-100%. *(Measured, 3,000 balls per shot)*
3. **Contact depends only on timing.** Bat position and ball line are ignored; the bat-to-ball distance is calculated, then only sent to a debug readout. *(Code: `CricketBall.tsx`)*
4. **Score and result appear at the moment of contact**, before the ball travels. *(Measured)*
5. **An early miss is given out bowled at once**, while the ball is still near the bowler. The ball then vanishes. *(Measured)*
6. **The "hits stumps" flag disagrees with the ball's actual path** on 7-9% of deliveries. *(Measured)*
7. **Wides and no-balls are dice rolls**, not judged from the ball or the bowler's foot. *(Code)*
8. LBW, run out, byes and leg byes exist as types but can never happen. No strike rotation, partner or second innings. *(Code)*

### Rules and state bugs
9. **Pausing after the last ball lets the innings continue**: a seventh ball was bowled in a six-ball match. *(Measured)*
10. The fielding side has 12 players: bowler, keeper and 10 fielders. *(Code)*
11. Left-handed mode mirrors the bat only, not the field, delivery lines or shot directions. *(Code)*

### Phone controller

*Update, December 2026: findings 12–15 have been addressed in code and tested with a simulated phone. See [the phone bat guide](MOTION_CONTROLLER.md). A physical phone has still not been tested.*

12. **Motion control cannot work on a phone as shipped.** Browsers require HTTPS for motion sensors and local play is HTTP, so phones fall back to swiping. *(Code)*
13. **If the desktop drops and reconnects, the phone is orphaned.** The server issues a new session ID and swings stop arriving. *(Measured)*
14. **Swings register late.** Detection reports 85-320 ms after a swing starts, with no correction, while the "perfect" window is 62 ms either side. *(Code)*
15. Shot direction depends on how the phone is held; there is no conversion to a bat orientation. *(Code)*

### Presentation
16. Characters are visibly robots. The first-person bat has **no hands or arms**.
17. The umpire only signals "out". Four, six, wide, no-ball, over and dead ball are missing.
18. The crowd is boxes and spheres; the stands are plain cylinders with no seats, stairs or roof detail.
19. `CricketCharacters.tsx` (28 kB) is unused, as is the rigged batsman in `RiggedCricketer.tsx`.
20. The README overstates some features, including Rapier stump physics.

## 4. Technical approach

**One simulation decides everything.** A new fixed-step match simulation in `shared` owns the ball, bat, fielders, runners and stumps, and emits events:

`released -> bounced -> hitBat | passedBat | hitPad | hitStumps -> fielded | caught | crossedRope -> runCompleted -> ballDead`

- Scoring, umpire signals, HUD, audio, crowd and animation only react to those events. Nothing predicts the result.
- It has no rendering code and uses seeded randomness, so whole matches can be tested quickly and replayed exactly.
- Existing delivery presets, drag and bounce code, HUD, session layer and modes are kept.
- Rapier is used for stumps and bails only, or removed if it does not earn its 2 MB.

## 5. Milestones

Each ends with a Git checkpoint, the tests, and an inspected run of the game.

| # | Work | Done when |
|---|---|---|
| 1 | Audit and baseline | **Complete** |
| 2 | First-person camera, hands on the bat, pitch and field layout | Framing agreed against your screenshot |
| 3 | Real character models, clips and state machines; all seven umpire signals | No mannequins; each signal can be triggered on demand |
| 4 (done) | Simulation core: release, swing, seam, bounce, stumps, wides and no-balls judged from position | Stump hits always match the ball's path |
| 5 (done) | Swept bat-ball collision, edges, shot types | Contact comes from bat and ball positions |
| 6 (done) | Fielding, catching, throwing, running, all dismissals, innings and overs | Every run traces to an event; bugs 9-11 fixed |
| 7 | Local HTTPS, session recovery, latency correction, orientation-based swing (built; waiting for a phone test) | Confirmed on **your** phone |
| 8 (audio remains) | Stadium, crowd, turf, lighting, audio | Reviewed against the screenshot |
| 9 | Full-match tests, performance, README correction | Suite passes; frame rate recorded |

**Recommended order: 4, 5, 6, then 2, 3, 7, 8, 9.** Animations and umpire signals should be driven by simulation events, so building them first means wiring them twice.

## 6. What is needed from the project owner

| Need | Why | If unavailable |
|---|---|---|
| Gameplay screenshot | Not in the repository or the handover message | Work from the written description |
| Bowler, umpire and character references | Same | Original generic kits |
| Rigged human models and cricket clips | None exist in the project, and code cannot produce realistic humans | See below |
| A phone on the same Wi-Fi | Sensor behaviour cannot be proven without one | Motion stays marked untested |

**Characters.** Blender 4.5 is already installed on this computer, so models can be built and exported here. Practical routes:
1. **MakeHuman/MPFB in Blender (recommended):** needs the free MPFB add-on; gives realistic human bodies, dressed in original kit. Animation still needs sourcing or keyframing.
2. **Mixamo:** free characters and clips, but needs your Adobe sign-in. Cricket-specific clips will probably need editing.
3. **A paid cricket pack:** fastest route to realism. Check that its licence allows use in a web game.

Licences must be confirmed before anything is added, including `Xbot.glb`, which has no licence file in the repository.
