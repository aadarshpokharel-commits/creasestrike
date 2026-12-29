# CreaseStrike

A first-person 3D cricket batting game that runs in the browser. Bat with the keyboard or mouse, or pair a phone by QR code and use it as the bat.

Built with React, TypeScript, Three.js (React Three Fiber), Node.js, Express and Socket.IO.

![The fast bowler gathering, striding and releasing the ball](docs/images/bowler-action.jpg)

**Status: in development.** Full matches can be played, with contact, fielding and scoring decided by one simulation. The wicketkeeper and the running batters are still placeholders. See [Known limitations](#known-limitations).

## What works

- **Stadium:** a two-tier covered ground with about 36,000 animated spectators at the default setting, live big screens, floodlights, and day, evening and night light. See the [bat and stadium guide](docs/BAT_AND_STADIUM.md).
- **Batting:** first-person view with a modelled bat, gloves and arms, and eight shots. The ball is hit only if the bat you see meets it, and where on the bat and when decide its speed and direction. Edges carry to the keeper.
- **Fielding:** nine rigged, textured 3D fielders with sixteen animation clips. The best-placed one goes for the ball while the others back up. He runs, dives, picks up, catches or drops it, and throws it in. He has the ball only if it touches his hands. See the [fielder guide](docs/FIELDER.md).
- **Rules:** bowled, caught, LBW and run out; wides, no-balls, free hits, byes, leg byes and overthrows; strike rotation, overs and innings. Every run comes from something that happened on the field. No-balls are judged from the bowler's front foot.
- **Bowling:** 12 delivery types that vary in speed, length, line, swing and seam movement.
- **Fast bowler:** a rigged, textured 3D character with eight animation clips. The ball starts from his hand at the release frame. See the [bowler guide](docs/BOWLER.md).
- **Umpire:** a rigged, textured 3D character who signals four, six, out, no-ball, wide and the end of the over, from the real result of each ball. See the [umpire guide](docs/UMPIRE.md).
- **Ball flight:** gravity, bounce, swing and seam before the bat; gravity, air drag, bounce and friction after it.
- **Modes:**

  | Mode | Balls | Wickets |
  |---|---|---|
  | Quick Play | 6 | 3 |
  | Practice Nets | Unlimited, with speed and delivery controls | No practical limit |
  | Six Ball Challenge | 6 | 1 |
  | Tournament | 12 per match | 3 |

  The tournament is a three-match knockout. Progress is saved in the browser.
- **Phone controller:** follows the bat's direction, speed and face, recognises 11 shots, and has a swipe pad as a fallback. See [Play with a phone](#play-with-a-phone).
- **Match display:** scoreboard, shot analysis, ball speed, results screen and a leaderboard stored on the server.
- **Sound:** generated in the browser; no recordings.

## Run it

You need Node.js 18 or later and npm. Development has used Node 26.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The game server runs on port 3001.

To inspect the characters, open `/preview/bowler`, `/preview/umpire` or `/preview/fielder` on `http://localhost:5173`. You can view them from each side, play each clip and change the speed.

## Controls

| Key | Shot |
|---|---|
| `Space` or `Enter` | Straight drive |
| `W` or `↑` | Lofted drive |
| `A` or `←` | On drive (leg side) |
| `D` or `→` | Cover drive (off side) |
| `Q` | Pull or hook |
| `E` | Cut |
| `C` | Late cut |
| `S` or `↓` | Defensive block |
| `P` or `Esc` | Pause |

The on-screen buttons at the bottom right play shots with a mouse.

## Play with a phone

1. Connect the phone and computer to the same Wi-Fi.
2. Choose **Play with Phone** and scan the QR code.
3. Continue past the certificate warning. It appears because this computer makes its own certificate.
4. Tap **Use as a bat**, allow motion and follow the calibration steps.

Phones allow motion sensors only over HTTPS, so the server also opens a secure address on port 3443. If the page does not load, allow Node.js through Windows Firewall for the type of network you are on (private or public). The swipe pad works without motion sensors.

Press `F8` for the motion dashboard. The [phone bat guide](docs/MOTION_CONTROLLER.md) covers settings, recording, measured results and a test checklist.

**Motion control has been tested only with a simulated phone, not a physical one.**

## Settings

All settings are optional.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Server port |
| `HOST` | `0.0.0.0` | Network interface to listen on |
| `PUBLIC_URL` | none | Public address reported by the server for QR codes |
| `HTTPS_PORT` | `3443` | Secure address for phones; `0` turns it off |
| `REDIS_URL` | none | Lets several copies of the server share sessions and the leaderboard |
| `MAX_CONNECTION_MS` | none | How long the host lets a connection live, so devices renew it in time |
| `SESSION_TTL_MS` | `1800000` | Phone session lifetime (30 minutes) |
| `CLIENT_DEV_PORT` | `5173` | Client port reported for QR codes during development |
| `VITE_SERVER_URL` | same address as the page | Socket.IO server |
| `VITE_CONTROLLER_BASE_URL` | detected | Address used in the QR code |

Set the server variables in your shell; the server does not read a `.env` file. Put the `VITE_` variables in `client/.env.local`, or set them in your shell before starting or building the client. The Supabase entries in `.env.example` are not used.

## Test and build

```bash
npm run typecheck   # shared, server and client
npm test            # 130 tests
npm run build       # production build
npm start           # serve the built game on port 3001
```

The tests cover ball flight, bat contact, fielding, the laws, 300 complete simulated innings, pausing, swing recognition, phone connections, the bowler's timing, the umpire's signals, twelve fielding situations, and how closely the fielder model's hands match the simulated ones, and that the bat model has the outline the simulation uses. The server has no automated tests. To print the balance of each shot and timing, run `npx tsx shared/src/__tests__/balance.mts`.

## Put it online

**Everything on one host.** Use a host that keeps a Node.js server running. Build with `npm ci --include=dev && npm run build`, start with `npm start`, and set `HTTPS_PORT=0` because the host supplies HTTPS. This runs the game, phone pairing and the leaderboard.

**On Vercel.** This takes two projects from this repository, because the page and the server deploy separately.

1. **Server project:** set Root Directory to `server`. Under **Storage**, add **Upstash for Redis** in Mumbai (`ap-south-1`) and connect it to this project, which sets `REDIS_URL` or `KV_URL`. Redeploy, then open `/api/health` on its address: it should say `"shared":true`.
2. **Page project:** set Root Directory to `client`, and set `VITE_SERVER_URL` to the server project's address, such as `https://your-server.vercel.app`. Redeploy.

Vercel cuts every connection after five minutes and may put the phone and the computer on different copies of the server. The copies therefore share sessions through Redis, and both devices renew their connections between balls. When both are on the same network, strokes travel directly between them. Otherwise they go through the server, which adds delay, so blocks in particular may arrive too late. To play far from India, change `regions` in [server/vercel.json](server/vercel.json) and keep Redis in the same place.

Without Redis, the leaderboard is kept in a file on the server, so hosts that clear their disk will reset it.

## Known limitations

- **Running is automatic.** The batters decide when to run; you cannot call or refuse a run.
- **No stumpings.** The keeper stands back, as for fast bowling.
- **You choose the shot, not the exact line.** The batter aims at the line seen just before the swing, so late movement can still beat the bat.
- **The ball travels at about two thirds of the speed shown,** and is drawn a little larger than life, to give time to react.
- **All nine fielders share one face and one kit.**
- **The bowler and keeper have no gathering or catching animations.** The simulation tests their hands too, but their figures only run to the ball.
- **Motion control is unproven on real phones.** The phone cannot measure its position, so the game lines the bat up with the ball within each stroke's reach.
- **Other players are placeholders.** The keeper and running batters are still mannequins.
- **One umpire.** He stands at the bowler's end. He does not signal byes or leg byes, and the dead-ball signal exists but nothing in a match calls for it.
- **Broken stumps use a scripted animation,** aimed by where and how fast the ball hit. The Rapier physics library is loaded but does not drive them.

The [audit and plan](docs/AUDIT_AND_PLAN.md) has the measurements and the planned fixes. It describes the game as it was before the bowler, the match simulation, the umpire and the fielders were added.

## Project layout

| Folder | Contents |
|---|---|
| `shared/` | Match simulation (`src/sim/`), delivery types, rules and scoring |
| `server/` | Phone sessions, leaderboard and static hosting |
| `client/` | The 3D game, menus and phone controller |
| `tools/bowler/`, `tools/umpire/`, `tools/fielder/` | Blender scripts that build the characters |
| `tools/bat/`, `tools/stadium/` | Scripts that build the bat, the stands, the spectators and the ground textures |
| `docs/` | Audit, plan and character guides |

## Credits

| Asset | Source | Licence |
|---|---|---|
| Bowler's, umpire's, fielder's and spectators' bodies, base clothing and shoe meshes, eyes, base hair and skin photographs | [MakeHuman](https://static.makehumancommunity.org/makehuman.html) system assets, modified for this project | Listed as CC0 |
| Bowler's kit design, textures, collar, beard, ball and animations | Made for this project | See below |
| Umpire's hat, sunglasses, belt, radio, uniform design, textures and animations | Made for this project | See below |
| Fielder's cap, kit design, textures, beard and animations | Made for this project | See below |
| Bat, gloves, stadium, and grass, pitch and sky textures | Made for this project | See below |
| `Xbot.glb`, used for the keeper and running batters | Mixamo mannequin, already in the project | **Not confirmed.** To be checked or replaced |
| Inter, Barlow Condensed and JetBrains Mono | Google Fonts, loaded from Google | SIL Open Font License |

The bowler, umpire and fielder were built with [Blender](https://www.blender.org/) and the [MPFB](https://static.makehumancommunity.org/mpfb.html) add-on. MPFB is GPL software, and none of its code is included here.

Team names, crests and kits are fictional.

## Licence

No licence has been chosen for this project. You may view the code, but no permission to reuse it is given.
