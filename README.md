# CreaseStrike — 3D Motion-Controlled Cricket Game

CreaseStrike is a browser-based 3D cricket batting game built with **React**, **TypeScript**, **Three.js / React Three Fiber**, **Node.js**, **Express**, and **Socket.IO**. Open the stadium on your desktop, scan the QR code with your smartphone, hold your phone like a cricket bat, and physically swing to hit 3D cricket deliveries!

---

## Features Implemented

### Desktop 3D Cricket Game
- **Floodlit International Cricket Stadium** (`StadiumScene.tsx`): procedural mowed striped grass outfield, sandy clay pitch with creases, 30-yard inner circle, boundary rope, LED perimeter advertising boards (original fictional brands), 6 floodlight towers, live canvas-rendered **Jumbotron scoreboard**, animated **InstancedMesh crowd** (reacts to 4s, 6s, and wickets), and **Six Fireworks** burst.
- **Articulated 3D Characters** (`CricketCharacters.tsx`): animated batsman (right/left-handed stance, backlift, shot swings, celebration/dismissal), bowler run-up & windmill bowling action, crouched wicketkeeper, and 9 outfielders.
- **Deterministic Cricket Physics & Shot Engine** (`shared/src/physics/`):
  - Deliveries: Straight, Medium Pace, Fast, Slower Ball, Bouncer, Yorker, Outswinger, Inswinger — each with configurable speed, pitch bounce location, restitution, swing acceleration, and seam deviation.
  - Bat-ball timing engine: `early`, `perfect`, `good`, `late`, and `miss` windows with real flight trajectory simulation (gravity, air drag, bounce restitution, rolling friction).
  - Shot variety: Straight Drive, Cover Drive, Off Drive, On Drive, Pull Shot, Hook Shot, Cut Shot, Defensive Block, Lofted Shot.
  - Stump & bail knock physics (`rapierStumps.ts` with `@dimforge/rapier3d-compat` integration and deterministic rigid-body fallback).
- **Cinematic Camera Controller** (`CameraController.tsx`): smooth orbit on menu, locked batting POV during delivery, dynamic follow-cam on boundaries & sixes, dramatic low angle on bowled wickets.
- **Audio Engine** (`audioEngine.ts`): Howler master-gain + synthesized Web Audio willow bat crack, pitch bounce, swing whoosh, wooden stump rattle, stadium crowd roar, six celebration horn, and ambience.
- **Game Modes**: Quick Play (6-ball over), Practice Nets (unlimited balls + live speed slider), Six Ball Challenge (6 balls, 1 wicket), and Tournament bracket (architecture ready with playable opening fixture).
- **Scoring & UI**: Live TV-style scorebug, overs/balls/runs/wickets/SR/RR, over ball tracker, timing feedback banners, Pause overlay, Settings (sound, volume, stance, difficulty, bounce guide), How to Play, Results screen with ball-by-ball recap, and server-persisted **Leaderboard**.

### Smartphone Motion Controller (`/controller?session=<ID>`)
- **QR Code Pairing**: Desktop generates a unique 6-character session ID and encodes the LAN/public URL into a scannable QR code.
- **Real-Time Socket.IO Sync**: Implements `create-session`, `join-session`, `session-connected`, `controller-ready`, `calibration-start`, `calibration-complete`, `swing-detected`, `ball-delivered`, `shot-result`, `score-update`, `game-over`, `heartbeat`, automatic reconnection (with `reconnectToken`), rate-limiting, and input sanitization.
- **True Sensor Pipeline**: Uses `DeviceMotionEvent` and `DeviceOrientationEvent` with explicit iOS 13+ permission prompts, secure-context checks (`HTTPS` detection), adaptive 2-step calibration (neutral stance + test swing), and low-pass filtered peak swing detection (`swingDetector.ts`). Never fakes sensor readings.
- **Touch / Swipe Bat Fallback**: When motion sensors are denied, unavailable, or accessed over plain HTTP on local Wi-Fi, players can immediately use the physical **Swipe Pad** to swing toward leg/straight/off/loft/defend.

---

## Project Structure

```
cricket-game/
├── shared/          # Shared TypeScript types, constants, socket contracts, physics & shot engine
├── server/          # Node.js + Express + Socket.IO backend (sessions, rate-limit, leaderboard, LAN IP)
├── client/          # React + Vite + Three.js / R3F + Tailwind + Mobile Controller
├── .env.example     # Environment variable template
└── package.json     # npm workspaces & root dev/build/test scripts
```

---

## Local Setup & Running

### Prerequisites
- **Node.js** 18+ (tested on Node v26.13.1)
- **npm** 9+

### Install & Start (Dev Mode)
```bash
npm install
npm run dev
```
This builds `@creasestrike/shared` and starts:
- **Backend server**: `http://localhost:3001` (Express + Socket.IO, binds `0.0.0.0`)
- **Frontend client**: `http://localhost:5173` (Vite dev server with `--host` and `/api` + `/socket.io` proxy)

Open `http://localhost:5173` on your desktop!

### Connecting Your Smartphone on Local Wi-Fi
1. Ensure your laptop and smartphone are on the **same Wi-Fi network**.
2. Click **Play with Phone** on the desktop menu.
3. The QR code automatically detects your laptop's LAN IPv4 address (via `/api/network-info`) and points to `http://<LAN_IP>:5173/controller?session=<ID>`.
4. Scan the QR code with your phone camera.
   - **Important note on HTTPS & motion sensors**: Modern iOS Safari and Android Chrome restrict `DeviceMotionEvent` to **HTTPS** (secure contexts). On plain `http://<LAN_IP>:5173`, the controller honestly detects `insecure_context` and automatically enables the **Swipe Pad** fallback. To use physical accelerometer/gyroscope swinging on your phone, serve over HTTPS (e.g. via `cloudflared tunnel`, `ngrok`, or production deployment) and set `PUBLIC_URL` / `VITE_CONTROLLER_BASE_URL` to your `https://` URL.

### Keyboard & Mouse Controls (Desktop)
| Key | Action |
|---|---|
| `Space` / `Enter` | Straight Drive |
| `W` / `↑` | Lofted Six Shot |
| `A` / `←` | On Drive (Leg Side) |
| `D` / `→` | Cover Drive (Off Side) |
| `Q` | Pull / Hook Shot |
| `E` | Cut Shot |
| `S` / `↓` | Defensive Block |
| `P` / `Esc` | Pause / Close Modal |

On-screen batting buttons are also available in the bottom-right HUD for quick mouse testing.

---

## Environment Variables

Copy `.env.example` to `.env` if you want custom values:

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Backend HTTP/WebSocket port |
| `HOST` | `0.0.0.0` | Network interface to bind |
| `PUBLIC_URL` | — | Optional HTTPS origin encoded into QR codes in production |
| `SESSION_TTL_MS` | `1800000` | Session expiration timeout in ms (30 min) |
| `VITE_SERVER_URL` | *(same origin)* | Optional explicit Socket.IO server URL for client |
| `VITE_CONTROLLER_BASE_URL` | *(auto)* | Optional override for mobile controller URL inside QR code |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | — | Reserved in `.env.example` for optional external leaderboard persistence |

---

## Build, Typecheck & Test Commands

```bash
npm run typecheck   # TypeScript checks across shared, server, and client
npm test            # Vitest unit tests (physics, shot engine, scoring, swing detection)
npm run build       # Production build for shared, server, and client
npm start           # Start production server (serves client/dist + API + Socket.IO)
```

---

## Production Deployment

1. Run `npm run build`.
2. Start the server with `NODE_ENV=production PUBLIC_URL=https://your-domain.com npm start` (from the `server/` workspace or root `npm start`).
3. Put the server behind an **HTTPS reverse proxy** (Caddy, Nginx, Render, Railway, Fly.io, etc.) with WebSocket upgrade headers enabled so iOS/Android `DeviceMotionEvent` permissions work seamlessly.

---

## Current Verification & Known Limitations

### Verified
- All 3 TypeScript workspaces (`shared`, `server`, `client`) pass strict typechecking (`npm run typecheck`).
- 11 Vitest unit tests pass covering ball delivery/bounce, six trajectories, shot classification, directionality, misses/bowled wickets, scoring/overs/SR/RR, adaptive calibration, jitter filtering, and swing cooldown.
- Production Vite + `tsc` build succeeds cleanly.

### Known Limitations / Next Enhancements
- **Character assets**: Characters use stylized articulated 3D geometry rather than rigged GLB/GLTF models so the game loads instantaneously with zero external asset licensing risk. You can drop rigged GLB models into `client/src/game/entities/` anytime.
- **Rapier3D WASM**: `@dimforge/rapier3d-compat` is initialized lazily in `rapierStumps.ts` and falls back to deterministic rigid-body kinematics if WASM loading is restricted; flying stumps work reliably in both modes.
- **Supabase leaderboard**: Leaderboard currently persists locally to `server/data/leaderboard.json` out of the box without requiring external API keys.
- **Tournament mode**: Quarter-Final fixture is immediately playable; Semi-Final and Grand Final progression persistence can be added next.
