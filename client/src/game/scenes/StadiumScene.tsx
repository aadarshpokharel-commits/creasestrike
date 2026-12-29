import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { PITCH, STADIUM_BRANDS, formatOvers } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { Crowd, SCREEN_BAYS } from './Crowd';
import { Turf } from './Turf';
import { LIGHTING, type LightingSetup } from './lighting';
import { installStadiumShade } from './stadiumShade';
import layout from './stadiumLayout.json';

export const STADIUM_MODEL_URL = '/models/stadium/stadium.glb';
installStadiumShade();

const BAY = (Math.PI * 2) / layout.bays;
const at = (deg: number, r: number, y = 0): [number, number, number] => [Math.sin((deg * Math.PI) / 180) * r, y, Math.cos((deg * Math.PI) / 180) * r];

/** The model stores its materials by name; these are the ones the time of day changes. */
function useStadiumParts(setup: LightingSetup) {
  const { nodes } = useGLTF(STADIUM_MODEL_URL);
  const materials = useMemo(() => {
    const seen = new Map<string, THREE.Material>();
    const swap = (m: THREE.Material): THREE.Material => {
      const known = seen.get(m.name);
      if (known) return known;
      let made: THREE.Material;
      if (m.name === 'Glow') made = new THREE.MeshBasicMaterial({ color: '#fff6e4', fog: false });
      else {
        const s = (m as THREE.MeshStandardMaterial).clone();
        s.envMapIntensity = m.name === 'Steel' ? 0.35 : 0.15;
        if (s.map) s.map.anisotropy = 8;
        if (m.name === 'Boxes') {
          s.emissive.set('#ffe2b8');
          s.emissiveMap = s.map;
        } else if (m.name === 'Glass') {
          Object.assign(s, { transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.4 });
        } else if (m.name === 'Roof') s.side = THREE.DoubleSide;
        made = s;
      }
      made.name = m.name;
      seen.set(m.name, made);
      return made;
    };
    const parts = (name: string) => {
      const found: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = [];
      nodes[name].traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const original = mesh.material as THREE.Material;
        if (original.name === 'Ribbon' || original.name === 'Screen') return; // drawn live by the game
        found.push({ geometry: mesh.geometry, material: swap(original) });
      });
      return found;
    };
    return { parts: { bays: [parts('BayA'), parts('BayB')], Floodlight: parts('Floodlight'), Sightscreen: parts('Sightscreen'), Screen: parts('Screen'), Dugout: parts('Dugout') }, seen };
  }, [nodes]);

  useEffect(() => {
    const glow = materials.seen.get('Glow') as THREE.MeshBasicMaterial | undefined;
    glow?.color.set('#fff4de').multiplyScalar(setup.lamps);
    const rooms = materials.seen.get('Boxes') as THREE.MeshStandardMaterial | undefined;
    if (rooms) rooms.emissiveIntensity = setup.rooms;
  }, [materials, setup]);
  useEffect(() => () => materials.seen.forEach((m) => m.dispose()), [materials]);
  return materials.parts;
}

type Parts = { geometry: THREE.BufferGeometry; material: THREE.Material }[];

/** The same model in several places, one draw call for each of its materials. */
function Copies({ parts, places }: { parts: Parts; places: { position?: [number, number, number]; turn: number }[] }) {
  const meshes = useMemo(() => {
    const o = new THREE.Object3D();
    return parts.map(({ geometry, material }) => {
      const mesh = new THREE.InstancedMesh(geometry, material, places.length);
      places.forEach((p, i) => {
        o.position.set(...(p.position ?? [0, 0, 0]));
        o.rotation.set(0, p.turn, 0);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.frustumCulled = false;
      return mesh;
    });
  }, [parts, places]);
  useEffect(() => () => meshes.forEach((m) => m.dispose()), [meshes]);
  return <>{meshes.map((m, i) => <primitive key={i} object={m} />)}</>;
}

const rad = THREE.MathUtils.degToRad;
const BAYS_A = Array.from({ length: layout.bays / 2 }, (_, i) => ({ turn: i * 2 * BAY }));
const BAYS_B = Array.from({ length: layout.bays / 2 }, (_, i) => ({ turn: (i * 2 + 1) * BAY }));
const FLOODLIGHTS = [38, 90, 146, 214, 270, 322].map((d) => ({ position: at(d, 121), turn: rad(d) }));
const SIGHTSCREENS = [0, 180].map((d) => ({ position: at(d, 72.2), turn: rad(d) }));
const SCREENS = SCREEN_BAYS.map((b) => ({ position: at(b * 10, 86.7, 19.3), turn: b * BAY }));
const DUGOUTS = [108, 132].map((d) => ({ position: at(d, 72.3), turn: rad(d) }));

function brandStrip(words: readonly string[], colours: readonly (readonly [string, string])[], w: number, h: number, repeat: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const seg = w / words.length;
  words.forEach((word, i) => {
    const [bg, accent] = colours[i % colours.length];
    const shade = g.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, bg);
    shade.addColorStop(1, `color-mix(in srgb, ${bg} 72%, black)`);
    g.fillStyle = shade;
    g.fillRect(i * seg, 0, seg + 1, h);
    g.fillStyle = accent;
    for (const x of [0.05, 0.075, 0.915, 0.94]) {
      g.beginPath();
      g.moveTo((i + x) * seg, h);
      g.lineTo((i + x) * seg + h * 0.45, 0);
      g.lineTo((i + x) * seg + h * 0.62, 0);
      g.lineTo((i + x) * seg + h * 0.17, h);
      g.fill();
    }
    g.fillStyle = bg === '#e8ebef' ? '#10141c' : '#ffffff';
    g.font = `800 ${Math.round(h * 0.6)}px "Barlow Condensed", "Arial Narrow", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(word, (i + 0.5) * seg, h * 0.54, seg * 0.74);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(-repeat, 1); // read from inside the ring
  t.anisotropy = 16;
  return t;
}

const BOARD_COLOURS = [['#10141c', '#ff7a1a'], ['#8f1616', '#fecaca'], ['#e8ebef', '#e2661a'], ['#0f3d27', '#86efac'], ['#10141c', '#fbbf24'], ['#5b2a86', '#e9d5ff']] as const;

/** Lit boards: round the boundary, and on the front of the upper deck. */
function Boards({ brightness }: { brightness: number }) {
  const [low, high] = useMemo(() => [
    brandStrip(STADIUM_BRANDS, BOARD_COLOURS, 4096, 72, 5),
    brandStrip(['CREASESTRIKE CUP', 'THE FINAL OVERS', 'CREASESTRIKE CUP', 'STRIKER PRO'], [['#0a2a7d', '#ff7a1a'], ['#0b57c4', '#ffffff']], 4096, 96, 5),
  ], []);
  const back = useMemo(() => new THREE.MeshStandardMaterial({ color: '#15181d', roughness: 0.7, side: THREE.DoubleSide }), []);
  useEffect(() => () => { low.dispose(); high.dispose(); back.dispose(); }, [low, high, back]);
  useFrame((_s, dt) => {
    if (useGameStore.getState().phase === 'paused') return;
    high.offset.x = (high.offset.x + dt * 0.006) % 1;
  });
  const tone = useMemo(() => new THREE.Color().setScalar(brightness), [brightness]);
  return (
    <group>
      <mesh position={[0, 0.79, 0]}>
        <cylinderGeometry args={[71.05, 71.0, 0.96, 180, 1, true]} />
        <meshBasicMaterial map={low} color={tone} side={THREE.BackSide} />
      </mesh>
      <mesh position={[0, 1.275, 0]} rotation={[-Math.PI / 2, 0, 0]} material={back}>
        <ringGeometry args={[71.03, 71.3, 180]} />
      </mesh>
      <mesh position={[0, 0.16, 0]} material={back}>
        <cylinderGeometry args={[71.02, 71.02, 0.34, 180, 1, true]} />
      </mesh>
      <mesh position={[0, 13.85, 0]}>
        <cylinderGeometry args={[87.79, 87.79, 1.14, 216, 1, true]} />
        <meshBasicMaterial map={high} color={tone} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

/** Padded triangular cushions that mark the boundary. */
function BoundaryCushions() {
  const map = useMemo(() => brandStrip(['CREASESTRIKE', 'STRIKER PRO'], [['#f3f5f7', '#ff7a1a'], ['#0b46b8', '#ffffff']], 1024, 64, 48), []);
  const { inside, outside } = useMemo(() => {
    // white cushions carry dark lettering
    const g = (map.image as HTMLCanvasElement).getContext('2d')!;
    g.fillStyle = '#0b2f8a';
    g.font = '800 38px "Barlow Condensed", "Arial Narrow", system-ui, sans-serif';
    g.fillStyle = '#f3f5f7';
    g.fillRect(90, 0, 330, 64);
    g.fillStyle = '#0b2f8a';
    g.fillText('CREASESTRIKE', 256, 35, 300);
    // the darker joints between cushions
    g.fillStyle = 'rgba(0,0,0,0.45)';
    for (const x of [0, 512]) g.fillRect(x, 0, 5, 64);
    map.needsUpdate = true;
    const R = PITCH.BOUNDARY_RADIUS;
    const ring = (r0: number, y0: number, r1: number, y1: number) => new THREE.CylinderGeometry(r1, r0, y1 - y0, 240, 1, true).translate(0, (y0 + y1) / 2, 0);
    return { inside: ring(R - 0.22, 0, R, 0.36), outside: ring(R + 0.22, 0, R, 0.36) };
  }, [map]);
  useEffect(() => () => { map.dispose(); inside.dispose(); outside.dispose(); }, [map, inside, outside]);
  return (
    <group>
      <mesh geometry={inside}><meshStandardMaterial map={map} roughness={0.55} side={THREE.BackSide} /></mesh>
      <mesh geometry={outside}><meshStandardMaterial color="#0b46b8" roughness={0.55} /></mesh>
    </group>
  );
}

function Sky({ url }: { url: string }) {
  const map = useTexture(url);
  const geometry = useMemo(() => {
    const nu = 72;
    const nv = 24;
    const g = new THREE.PlaneGeometry(1, 1, nu, nv);
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const az = uv.getX(i) * Math.PI * 2;
      const el = Math.pow(uv.getY(i), 1.35) * (Math.PI / 2); // as painted by tools/stadium/textures.py
      p.setXYZ(i, Math.sin(az) * Math.cos(el) * 330, Math.sin(el) * 330 - 4, Math.cos(az) * Math.cos(el) * 330);
    }
    return g;
  }, []);
  map.colorSpace = THREE.SRGBColorSpace;
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} renderOrder={-10} frustumCulled={false}>
      <meshBasicMaterial map={map} side={THREE.DoubleSide} fog={false} depthWrite={false} />
    </mesh>
  );
}

/** Flags round the roof, moved by the graphics card. */
function Flags() {
  const { flags, poles, time } = useMemo(() => {
    const n = 18;
    const time = { value: 0 };
    const cloth = new THREE.PlaneGeometry(2.7, 1.6, 12, 4).translate(1.35, 0, 0);
    const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
    material.onBeforeCompile = (s) => {
      s.uniforms.time = time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;').replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
         transformed.z += sin(position.x * 2.6 - time * 6.5 + ph) * 0.11 * position.x + sin(position.x * 1.1 - time * 3.1 + ph) * 0.12 * position.x;
         transformed.y -= position.x * position.x * 0.035;`,
      );
    };
    const flags = new THREE.InstancedMesh(cloth, material, n);
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 5.2, 6), new THREE.MeshStandardMaterial({ color: '#e6e9ec', roughness: 0.4 }), n);
    const o = new THREE.Object3D();
    const colours = ['#0f4fbf', '#f4f6f8', '#ff7a1a'];
    for (let i = 0; i < n; i++) {
      const [x, , z] = at(i * 20 + 5, 83.2);
      o.rotation.set(0, 0.5, 0); // one wind for all of them
      o.position.set(x, 35.2, z);
      o.updateMatrix();
      flags.setMatrixAt(i, o.matrix);
      flags.setColorAt(i, new THREE.Color(colours[i % 3]));
      o.position.y = 33.5;
      o.updateMatrix();
      poles.setMatrixAt(i, o.matrix);
    }
    flags.frustumCulled = poles.frustumCulled = false;
    return { flags, poles, time };
  }, []);
  useFrame((_s, dt) => void (time.value += Math.min(dt, 0.05)));
  useEffect(() => () => [flags, poles].forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); }), [flags, poles]);
  return <><primitive object={flags} /><primitive object={poles} /></>;
}

/** The match score, live on both big screens. */
function BigScreens({ brightness }: { brightness: number }) {
  const score = useGameStore((s) => s.score);
  const lastOutcome = useGameStore((s) => s.lastOutcome);
  const phase = useGameStore((s) => s.phase);

  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 576;
    return c;
  }, []);

  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, [canvas]);

  useEffect(() => {
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#071122';
    ctx.fillRect(0, 0, 1024, 576);
    ctx.setTransform(1.6, 0, 0, 1.95, 0, 38);

    const grad = ctx.createLinearGradient(0, 0, 640, 0);
    grad.addColorStop(0, '#10b981');
    grad.addColorStop(0.5, '#f5b301');
    grad.addColorStop(1, '#10b981');
    ctx.fillStyle = grad;
    ctx.fillRect(0, -20, 640, 9);
    ctx.fillRect(0, 267, 640, 9);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CREASESTRIKE INTERNATIONAL STADIUM', 320, 48);

    if (phase === 'ball_in_play' || phase === 'outcome') {
      if (lastOutcome?.isSix) {
        ctx.fillStyle = '#fbbf24';
        ctx.font = '900 100px system-ui, sans-serif';
        ctx.fillText('SIX! 6', 320, 152);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 28px system-ui, sans-serif';
        ctx.fillText(`${Math.round(lastOutcome.distanceMeters)}M MAXIMUM`, 320, 206);
        texture.needsUpdate = true;
        return;
      }
      if (lastOutcome?.isBoundary) {
        ctx.fillStyle = '#34d399';
        ctx.font = '900 94px system-ui, sans-serif';
        ctx.fillText('FOUR! 4', 320, 152);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 26px system-ui, sans-serif';
        ctx.fillText('BOUNDARY', 320, 206);
        texture.needsUpdate = true;
        return;
      }
      if (lastOutcome?.isWicket) {
        ctx.fillStyle = '#ef4444';
        ctx.font = '900 84px system-ui, sans-serif';
        ctx.fillText('WICKET!', 320, 152);
        ctx.fillStyle = '#fca5a5';
        ctx.font = '700 26px system-ui, sans-serif';
        ctx.fillText((lastOutcome.wicketType ?? 'OUT').toUpperCase(), 320, 206);
        texture.needsUpdate = true;
        return;
      }
      if (lastOutcome?.isWide || lastOutcome?.isNoBall) {
        ctx.fillStyle = '#f59e0b';
        ctx.font = '900 76px system-ui, sans-serif';
        ctx.fillText(lastOutcome.isWide ? 'WIDE +1' : 'NO BALL +1', 320, 152);
        ctx.fillStyle = '#fde68a';
        ctx.font = '700 24px system-ui, sans-serif';
        ctx.fillText(lastOutcome.isNoBall ? 'FREE HIT NEXT BALL' : 'EXTRA RUN', 320, 206);
        texture.needsUpdate = true;
        return;
      }
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 96px system-ui, sans-serif';
    ctx.fillText(`${score.runs}/${score.wickets}`, 320, 152);

    const extras = score.wides + score.noBalls + score.byes + score.legByes;
    ctx.fillStyle = '#34d399';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(
      `OV ${formatOvers(score.balls)}   •   4s: ${score.fours}   •   6s: ${score.sixes}   •   EXT: ${extras}`,
      320,
      208,
    );
    texture.needsUpdate = true;
  }, [canvas, texture, score, lastOutcome, phase]);

  useEffect(() => () => texture.dispose(), [texture]);
  const tone = useMemo(() => new THREE.Color().setScalar(brightness), [brightness]);

  return (
    <>
      {SCREENS.map((s) => (
        <mesh key={s.turn} position={s.position} rotation={[0, s.turn + Math.PI, 0]}>
          <planeGeometry args={[14.6, 8.2]} />
          <meshBasicMaterial map={texture} color={tone} />
        </mesh>
      ))}
    </>
  );
}

function SixFireworks() {
  const fireworksBurst = useGameStore((s) => s.fireworksBurst);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const timerRef = useRef(99);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const particles = useMemo(() => {
    const arr: { origin: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color }[] = [];
    const origins = [
      new THREE.Vector3(-34, 36, -88),
      new THREE.Vector3(0, 40, -94),
      new THREE.Vector3(34, 36, -88),
    ];
    const colors = ['#fbbf24', '#34d399', '#38bdf8', '#f43f5e', '#f8fafc'];
    for (let o = 0; o < origins.length; o++) {
      for (let i = 0; i < 48; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI;
        const speed = 8 + Math.random() * 14;
        arr.push({
          origin: origins[o],
          dir: new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * speed,
            Math.cos(phi) * speed + 5,
            Math.sin(phi) * Math.sin(theta) * speed,
          ),
          color: new THREE.Color(colors[(i + o) % colors.length]),
        });
      }
    }
    return arr;
  }, []);

  useEffect(() => {
    if (fireworksBurst > 0) timerRef.current = 0;
  }, [fireworksBurst]);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    particles.forEach((p, i) => mesh.setColorAt(i, p.color));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [particles]);

  useFrame((_state, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    if (timerRef.current > 2.6) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    timerRef.current += Math.min(delta, 0.05);
    const t = timerRef.current;
    const scale = Math.max(0.01, 1 - t / 2.6);
    particles.forEach((p, i) => {
      dummy.position.set(
        p.origin.x + p.dir.x * t,
        p.origin.y + p.dir.y * t - 4.9 * t * t,
        p.origin.z + p.dir.z * t,
      );
      dummy.scale.setScalar(scale * 0.8);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, particles.length]} visible={false}>
      <sphereGeometry args={[0.45, 6, 6]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
  );
}

export function StadiumScene() {
  const preset = useGameStore((s) => s.settings.lightingPreset);
  const quality = useGameStore((s) => s.settings.graphicsQuality);
  const setup = LIGHTING[preset];
  const parts = useStadiumParts(setup);
  const shadowSize = quality === 'low' ? 512 : quality === 'medium' ? 1024 : 2048;

  return (
    <group>
      <color attach="background" args={[setup.fog.color]} />
      <fog attach="fog" args={[setup.fog.color, setup.fog.near, setup.fog.far]} />
      <Sky url={setup.sky} />

      {/* The sun has to stay the first directional light: the stadium's shade applies to that one */}
      <directionalLight
        position={setup.sun.position}
        intensity={setup.sun.intensity}
        color={setup.sun.color}
        castShadow={quality !== 'low'}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-near={10}
        shadow-camera-far={150}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-42, 38, -32]} intensity={setup.fill.intensity} color={setup.fill.color} />
      <hemisphereLight args={[setup.hemisphere.sky, setup.hemisphere.ground, setup.hemisphere.intensity]} />
      <ambientLight intensity={setup.ambient.intensity} color={setup.ambient.color} />

      <Turf />
      <BoundaryCushions />
      <Boards brightness={setup.boards} />

      <Copies parts={parts.bays[0]} places={BAYS_A} />
      <Copies parts={parts.bays[1]} places={BAYS_B} />
      <Copies parts={parts.Floodlight} places={FLOODLIGHTS} />
      <Copies parts={parts.Sightscreen} places={SIGHTSCREENS} />
      <Copies parts={parts.Screen} places={SCREENS} />
      <Copies parts={parts.Dugout} places={DUGOUTS} />
      <BigScreens brightness={setup.boards} />
      <Flags />
      <Crowd quality={quality} setup={setup} />
      <SixFireworks />
    </group>
  );
}

useGLTF.preload(STADIUM_MODEL_URL);
