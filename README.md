# CreaseStrike

A first-person 3D cricket batting game that runs in the browser. Bat with the keyboard or mouse, or pair a phone by QR code and use it as the bat.

Built with React, TypeScript, Three.js (React Three Fiber), Node.js, Express and Socket.IO.

![The fast bowler gathering, striding and releasing the ball](docs/images/bowler-action.jpg)

**Status: in development.** It is playable, but the match is not yet a full simulation. See [Known limitations](#known-limitations).

## What works

- **Batting:** first-person view, eight shots, and early, good, perfect and late timing.
- **Bowling:** 12 delivery types that vary in speed, length, line, swing and seam movement.
- **Fast bowler:** a rigged, textured 3D character with eight animation clips. The ball starts from his hand at the release frame. See the [bowler guide](docs/BOWLER.md).
- **Ball flight:** gravity, bounce, swing and seam before the bat; gravity, air drag, bounce and friction after it.
- **Modes:**

  | Mode | Balls | Wickets |
  |---|---|---|
  | Quick Play | 6 | 3 |
  | Practice Nets | Unlimited, with speed and delivery controls | No practical limit |
  | Six Ball Challenge | 6 | 1 |
  | Tournament | 12 per match | 3 |

  The tournament is a three-match knockout. Progress is saved in the browser.
- **Phone controller:** QR pairing, calibration, swing detection and a swipe pad. See [Play with a phone](#play-with-a-phone).
- **Match display:** scoreboard, shot analysis, ball speed, results screen and a leaderboard stored on the server.
- **Sound:** generated in the browser; no recordings.

## Run it

You need Node.js 18 or later and npm. Development has used Node 26.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The game server runs on port 3001.

To inspect the bowler, open `http://localhost:5173/preview/bowler`. You can view him from each side, play each clip and change the speed.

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
3. Follow the steps on the phone.

**Phones allow motion sensors only over HTTPS.** `npm run dev` uses HTTP, so the phone falls back to the swipe pad. To try motion control, serve the game over HTTPS, for example through a tunnel, and set `VITE_CONTROLLER_BASE_URL` to that address.

Pairing and swing messages have been tested with a scripted phone. **Motion control has not been tested on a physical phone.**

## Settings

All settings are optional.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Server port |
| `HOST` | `0.0.0.0` | Network interface to listen on |
| `PUBLIC_URL` | none | Public address reported by the server for QR codes |
| `SESSION_TTL_MS` | `1800000` | Phone session lifetime (30 minutes) |
| `CLIENT_DEV_PORT` | `5173` | Client port reported for QR codes during development |
| `VITE_SERVER_URL` | same address as the page | Socket.IO server |
| `VITE_CONTROLLER_BASE_URL` | detected | Address used in the QR code |

Set the server variables in your shell; the server does not read a `.env` file. Put the `VITE_` variables in `client/.env.local`, or set them in your shell before starting or building the client. The Supabase entries in `.env.example` are not used.

## Test and build

```bash
npm run typecheck   # shared, server and client
npm test            # 23 unit tests
npm run build       # production build
npm start           # serve the built game on port 3001
```

The tests cover ball flight, shots, scoring, swing detection and the bowler's timing. The server and full matches have no automated tests.

To host the game, run `npm run build` and `npm start` behind an HTTPS proxy that supports WebSockets.

## Known limitations

- **Fielders do not stop the ball or affect runs.** Runs come from how far the ball travels. A badly timed high shot is out caught if it lands near a fielder, but nobody actually catches it.
- **Contact depends on timing only.** Where the bat is does not matter yet, so well-timed attacking shots almost always reach the boundary.
- **Wides and no-balls are random.** They are not judged from the ball or the bowler's foot.
- **Some dismissals never happen:** LBW and run out. There are also no byes.
- **Pausing after the last ball** can let an extra ball be bowled.
- **If the desktop page reconnects,** a paired phone must be paired again.
- **Other players are placeholders.** The umpire, keeper and fielders are still mannequins, and the first-person bat has no hands. The umpire signals only "out".
- **Stumps break with a scripted animation.** The Rapier physics library is loaded but does not drive them.

The [audit and plan](docs/AUDIT_AND_PLAN.md) has the measurements and the planned fixes. It was written before the new bowler was added.

## Project layout

| Folder | Contents |
|---|---|
| `shared/` | Types, ball flight, shot rules and scoring |
| `server/` | Phone sessions, leaderboard and static hosting |
| `client/` | The 3D game, menus and phone controller |
| `tools/bowler/` | Blender scripts that build the bowler |
| `docs/` | Audit, plan and bowler guide |

## Credits

| Asset | Source | Licence |
|---|---|---|
| Bowler's body, base clothing and shoe meshes, eyes, base hair and skin photographs | [MakeHuman](https://static.makehumancommunity.org/makehuman.html) system assets, modified for this project | Listed as CC0 |
| Bowler's kit design, textures, collar, beard, ball and animations | Made for this project | See below |
| `Xbot.glb`, used for the umpire, keeper and fielders | Mixamo mannequin, already in the project | **Not confirmed.** To be checked or replaced |
| Inter, Barlow Condensed and JetBrains Mono | Google Fonts, loaded from Google | SIL Open Font License |

The bowler was built with [Blender](https://www.blender.org/) and the [MPFB](https://static.makehumancommunity.org/mpfb.html) add-on. MPFB is GPL software, and none of its code is included here.

Team names, crests and kits are fictional.

## Licence

No licence has been chosen for this project. You may view the code, but no permission to reuse it is given.
