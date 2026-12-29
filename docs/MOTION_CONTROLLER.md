# Phone bat

The phone works as a virtual bat: the game follows which way the blade points, how fast it moves and where its face looks, and hits the simulated ball with it.

> **No physical phone has been tested yet.** Every accuracy figure here comes from a simulated phone written for this project. The [phone checklist](#test-it-on-your-phone) is the real test.

## Start

1. Run `npm run dev`. The server also opens an HTTPS address on port 3443, because phones share motion sensors only with HTTPS pages.
2. Choose **Play with Phone** and scan the code. Phone and computer must be on the same Wi-Fi.
3. The phone warns that the connection is not private, because the certificate was made on this computer. Choose **Advanced** or **Show Details**, then continue. This is needed once per phone and network address.
4. Tap **Use as a bat**, allow motion, and calibrate: point at the screen, stand ready, play three straight drives.

If the page does not load, allow Node.js through Windows Firewall for the type of network you are on (private or public). If the computer has several addresses, pick another one under the code.

The certificate and its private key are in `server/.cert/`, which Git ignores. Do not share that folder.

## How it works

| Part | File in `client/src/controller/` | Job |
| --- | --- | --- |
| MobileSensorManager | `sensors/` | Permission, support checks, raw readings with real timestamps |
| SensorFusionEngine | `fusion/` | Combines gyroscope, gravity and orientation; corrects drift; falls back when a sensor is missing |
| MotionCalibrationEngine | `calibration/` | Learns grip, bowler direction, stance, noise, normal swing and how the browser reports its sensors |
| BatOrientationCalculator | `bat/` | Turns the phone's rotation into blade and face directions |
| SwingDetectionEngine | `swing/` | `IDLE`, `READY`, `BACKSWING`, `SWING_START`, `SWING_ACCELERATION`, `CONTACT_WINDOW`, `FOLLOW_THROUGH`, `RECOVERY` |
| ShotRecognitionEngine | `swing/` | Names the shot from path, rise, blade height, reach and power. Shapes are in `SHOT_SHAPES`; close calls go to the safer shot |
| SwingPowerCalculator | `swing/` | Power from 0 to 1, against the player's own normal swing |
| MotionPipeline | `MotionPipeline.ts` | Joins these. Phone, replays and tests all run this same code |
| MobileControllerSocket | `net/` | Pairing, clock sync, reconnection, sending strokes |
| ControllerSettings | `ui/` | Presets and sliders, on both phone and computer |
| MotionDebugDashboard | `debug/` | Graphs, recording and replay |

**Timing.** The phone first sends a forecast while the bat is still speeding up, then the final reading. Both carry the time of impact on a clock shared through the server. The ball waits at the bat for up to 0.12 seconds for the final reading. Strokes more than 0.45 seconds old are ignored, and nothing is queued while offline.

**Route.** After pairing, the phone and the game page try to link directly with WebRTC. If they can, strokes skip the server and the two compare clocks directly. No outside address service is used, so this normally needs both on the same network. Otherwise the server carries everything. The dashboard shows which under **Phone link**.

**Contact.** The shot name chooses the type of stroke. Direction comes from the measured swing path and bat face, and the ball then meets the simulated bat. The name alone never decides the direction or the result.

**What a phone cannot measure.** It knows its rotation well, but not its position. The game therefore moves the bat to the line of the ball, within the reach of the stroke being played. A cut still cannot reach a ball on leg stump.

## Settings

Presets are Beginner, Normal, Pro and Custom. Custom opens swing, rotation and power sensitivity, movement threshold, smoothing and timing help. **Swing response** (45 ms by default) allows for screen delay; raise it if good swings keep being called late. After five timed swings, the dashboard can suggest a value.

## Motion dashboard

Press `F8` during a game, or open `/debug/motion` to study recordings without a phone. To help improve recognition, choose the shot you are about to play, press **Record**, play it, press **Stop** and **Save**. Opening the file replays it through the current code.

## Measured with the simulated phone

80 simulated players that were not used for tuning, 11 strokes each:

| Case | Detected | Right shot |
| --- | --- | --- |
| Ordinary phone, 60 readings a second | 99% | 97–99% |
| Left-handed | 99% | 97% |
| Upside-down gravity or different axis order | 99% | 94–97% |
| 30 noisy readings a second, 4% lost | 95% | 90–93% |
| No gyroscope | 98–99% | 94–95% |
| Very loose strokes | 97–98% | 78% |

- **Impact time:** within about 10 ms in 90% of ordinary strokes.
- **False strokes:** 0 of 80 each for standing, small shakes, hard shakes, twisting the phone and tapping the bat.
- **Lowering a raised bat** reads as a very soft block in 60 of 80 tries. It is never an attacking shot.
- **Delay:** on one computer, the final reading reached the game about 30–50 ms after impact. Wi-Fi will add to this.

The simulated strokes were written by the same author as the recogniser, so real accuracy will probably be lower. Repeat with `npx tsx client/src/controller/__tests__/accuracy.mts 40 50001`.

## Test it on your phone

Use Practice Nets at 80 km/h with straight balls. Clear the space around you and grip the phone tightly.

| # | Do this | It should |
| --- | --- | --- |
| 1 | Scan the code | Say **Connected** |
| 2–3 | Calibrate in a natural grip | Finish and say **Ready** |
| 4–5 | Slow forward swing | Show a block or a gentle drive |
| 6–7 | Full forward swing | Show a drive with more power |
| 8–9 | Flat swing across your body, then one to the off side | Show a pull, then a cut |
| 10–11 | Swing up through the ball | Show **Lofted Drive** |
| 12–13 | Shake the phone | Show no shot |
| 14–16 | Swing as a ball arrives | Hit it |
| 17 | Try drives, pulls and cuts | Send the ball to different areas |

Record anything that goes wrong and keep the file: it shows exactly what the phone felt. Please try an iPhone and an Android phone if you can. iPhones may refuse live connections with a home-made certificate, so the game starts with ordinary requests and upgrades when allowed ([Cockpit](https://cockpit-project.org/running/safari) and [Kurento](https://doc-kurento.readthedocs.io/en/latest/knowledge/selfsigned_certs.html) describe the problem). This has not been tried on an iPhone.
