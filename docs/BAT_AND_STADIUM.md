# Bat and stadium

![The view from the crease](images/stadium-day.jpg)

## Where things are

| Item | Where |
|---|---|
| Bat, gloves and sleeves | `client/public/models/bat/bat.glb` |
| Bat in the player's hands | `client/src/game/entities/FirstPersonBat.tsx` |
| Stands, floodlights, sightscreen, big screen, dugout | `client/public/models/stadium/stadium.glb` |
| Grass, pitch, sky and crowd pictures | `client/public/textures/stadium/` |
| Scene, crowd, turf | `StadiumScene.tsx`, `Crowd.tsx`, `Turf.tsx` in `client/src/game/scenes/` |
| Light for day, evening and night | `client/src/game/scenes/lighting.ts` |
| Seat rows, written by the build | `client/src/game/scenes/stadiumLayout.json` |
| Build scripts | `tools/bat/`, `tools/stadium/` |

## Bat

![The bat and gloves](images/bat.jpg)

- **Shape:** a lofted blade with a spine, thick edges, a slightly rounded face and toe, a cane splice, and a bound rubber grip. 9,500 faces; textures are 1536 x 2048.
- **Same size as the simulation's bat:** the outline in `tools/bat/shape.py` follows `BAT` in `shared/src/sim/bat.ts`, and a test compares the two. During a stroke the model is placed by the same `batPose` function that decides contact.
- **After contact** the bat leaves the simulated position and moves to a finishing pose. In a check of 2,127 simulated hits, one came after that point.
- **Arms:** the gloves are fixed to the handle. Each elbow is solved between the wrist and a shoulder out of view.
- The CREASESTRIKE and VOLT 27 marks are original.

## Stadium

![Spectators and the evening lights](images/stadium-play.jpg)

- **Stands:** 36 bays of 10 degrees, two kinds alternating, with 42 rows of seats, stairs, entrances, hospitality boxes and a trussed roof. Each kind is loaded once and repeated, so the whole bowl takes 14 draw calls.
- **Soft shading** is worked out in Blender from how much sky each point sees, and stored in the model.
- **Sun shade** from the roof and upper deck is calculated for each pixel in `stadiumShade.ts`. It applies to the grass and the players as well as the stands.
- **Spectators** are flat pictures of 24 real 3D people in eight poses. They sit, talk, clap, and stand and cheer for boundaries and wickets. Shirts are tinted per person, mostly gold and white, because blue fans hid the blue fielders.
- **Turf:** a blade texture with mown stripes that change with the viewing angle, and drier used pitches either side of the match strip. The creases are at the positions the simulation uses.

| Graphics setting | Seats filled |
|---|---|
| Low | 40% |
| Medium | 70% |
| High | 93% |
| Ultra | 96% |

High and Ultra also use smoother edges and a glow around the lights.

## Rebuilding

Set up Blender as described in the [bowler guide](BOWLER.md#rebuilding), with `BOWLER_WORK` pointing at a separate folder for each. Painting needs Python with NumPy and Pillow, and the lettering uses the Bahnschrift font that comes with Windows.

```bash
# bat
python tools/bat/textures.py "$BOWLER_WORK"
tools/bowler/run.sh ../bat/build.py

# stadium (use another BOWLER_WORK, with a crowd folder inside it)
for part in grass pitch sky stand; do python tools/stadium/textures.py $part "$BOWLER_WORK" client/public/textures/stadium; done
tools/bowler/run.sh ../stadium/build.py
tools/bowler/run.sh ../stadium/crowd.py 0 24
python tools/stadium/crowd_atlas.py "$BOWLER_WORK" client/public/textures/stadium
```

If `tools/bat/build.py` prints new wrist positions, copy them to `HANDS` in `FirstPersonBat.tsx`.

## Sources and licences

The spectators' bodies, clothes, shoes, hair and skin come from the MakeHuman system assets, listed as CC0 by the MakeHuman community. Everything else here was made for this project.

## Known limits

- Spectators are flat, so they would look wrong from inside the stands. The game never goes there.
- The grass is a texture, without separate blades.
- Moving shadows cover only the middle of the ground, about 28 m from the centre. Fielders further out are shaded by the roof but cast no shadow.
- The outside of the stadium is not modelled.
