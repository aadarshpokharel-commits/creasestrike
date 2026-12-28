import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Bowler3D } from '../game/bowler/Bowler3D';
import type { BowlerController } from '../game/bowler/BowlerController';
import { BOWLER_CLIPS, BOWLER_MOTION, type BowlerClip } from '../game/bowler/bowlerConfig';

const VIEWS = { front: [0, 1.25, 4], back: [0, 1.25, -4], left: [4, 1.25, 0], right: [-4, 1.25, 0], face: [0.35, 1.75, 0.95] } as const;
type View = keyof typeof VIEWS;

function Rig({ view, target }: { view: View; target: React.MutableRefObject<BowlerController | null> }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update(): void } | null };
  const last = useRef(new THREE.Vector3());
  useEffect(() => {
    if (!controls) return;
    const p = target.current?.root.position ?? new THREE.Vector3();
    const [x, y, z] = VIEWS[view];
    camera.position.set(p.x + x, y, p.z + z);
    controls.target.set(p.x, view === 'face' ? 1.72 : 1.0, p.z);
    last.current.copy(p);
    controls.update();
  }, [view, camera, controls, target]);
  useFrame(() => {
    const p = target.current?.root.position;
    if (!p || !controls) return;
    camera.position.add(p.clone().sub(last.current));
    controls.target.add(p.clone().sub(last.current));
    last.current.copy(p);
  });
  return null;
}

/** Ball that leaves the hand at the release event and falls under gravity. */
function LooseBall({ release }: { release: React.MutableRefObject<{ p: THREE.Vector3; t: number } | null> }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    const r = release.current;
    if (!ref.current) return;
    ref.current.visible = !!r && r.t < 2;
    if (!r) return;
    r.t += dt;
    ref.current.position.set(r.p.x, Math.max(0.036, r.p.y - 1.2 * r.t - 4.905 * r.t * r.t), r.p.z + 33 * r.t);
  });
  return (
    <mesh ref={ref} visible={false} castShadow>
      <sphereGeometry args={[0.036, 24, 24]} />
      <meshStandardMaterial color="#eee9dc" roughness={0.4} />
    </mesh>
  );
}

export function BowlerPreviewPage() {
  const ref = useRef<BowlerController | null>(null);
  const release = useRef<{ p: THREE.Vector3; t: number } | null>(null);
  const readout = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>('front');
  const [clip, setClip] = useState<BowlerClip | 'full'>('idle');
  const [speed, setSpeed] = useState(1);
  const [travel, setTravel] = useState(false);
  const [bones, setBones] = useState(false);
  const [ready, setReady] = useState(false);
  const helper = useMemo(() => (bones && ready && ref.current ? new THREE.SkeletonHelper(ref.current.root) : null), [bones, ready]);

  const start = (c: BowlerClip | 'full') => {
    const b = ref.current;
    if (!b) return;
    setClip(c);
    release.current = null;
    b.place(0, 0);
    b.setBallVisible(!['follow_through', 'return', 'celebrate'].includes(c));
    if (c === 'full') { b.rootMotion = true; setTravel(true); b.bowl({ x: 0, z: 10 }); }
    else b.play(c, { loop: true });
  };
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__BOWLER_PREVIEW__ = { get controller() { return ref.current; }, setView, start, setSpeed, setTravel };
  });

  const btn = (on: boolean) => `rounded px-3 py-1.5 text-sm ${on ? 'bg-sky-600 text-white' : 'bg-slate-700 text-slate-100 hover:bg-slate-600'}`;
  return (
    <div className="fixed inset-0 bg-slate-400">
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 34, near: 0.05, far: 200, position: [0, 1.25, 4] }} gl={{ toneMapping: THREE.ACESFilmicToneMapping, preserveDrawingBuffer: true }}>
        <color attach="background" args={['#8c98a6']} />
        <hemisphereLight args={['#dfeaf7', '#5c6b4c', 1.3]} />
        <directionalLight position={[3, 6, 5]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-4} shadow-bias={-0.0004} shadow-normalBias={0.02} />
        <directionalLight position={[-4, 3, -4]} intensity={1.1} color="#cfe2ff" />
        <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[80, 80]} /><meshStandardMaterial color="#6f8a5a" roughness={1} /></mesh>
        <gridHelper args={[80, 160, '#46583a', '#5d7549']} position-y={0.002} />
        <Suspense fallback={null}>
          <Bowler3D
            ref={(c) => { ref.current = c; if (c && !ready) setReady(true); }}
            speed={speed}
            rootMotion={travel}
            onBallRelease={(e) => { release.current = { p: e.position.clone(), t: e.lateBy }; }}
            onFrame={(c) => { if (readout.current) readout.current.textContent = `${c.clip}  ${c.time.toFixed(3)} s`; }}
          />
        </Suspense>
        {helper && <primitive object={helper} />}
        <LooseBall release={release} />
        <OrbitControls makeDefault enableDamping={false} />
        <Rig view={view} target={ref} />
      </Canvas>
      {!ready && <div className="absolute inset-0 grid place-items-center text-slate-900">Loading bowler…</div>}
      <div className="absolute left-3 top-3 flex w-52 flex-col gap-3 rounded-lg bg-slate-900/85 p-3 text-slate-100">
        <div className="flex flex-wrap gap-1.5">{(Object.keys(VIEWS) as View[]).map((v) => <button key={v} className={btn(view === v)} onClick={() => setView(v)}>{v}</button>)}</div>
        <div className="flex flex-wrap gap-1.5">
          <button className={btn(clip === 'full')} onClick={() => start('full')}>full delivery</button>
          {BOWLER_CLIPS.map((c) => <button key={c} className={btn(clip === c)} onClick={() => start(c)}>{c}</button>)}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">Speed <input className="w-20" type="range" min={0} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(+e.target.value)} /> <span className="w-10 tabular-nums">{speed.toFixed(2)}×</span></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={travel} onChange={(e) => setTravel(e.target.checked)} /> Travel</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={bones} onChange={(e) => setBones(e.target.checked)} /> Skeleton</label>
          <span ref={readout} className="font-mono text-xs text-slate-300" />
          <span className="text-xs text-slate-400">release at {BOWLER_MOTION.release.time.toFixed(3)} s of ball_release</span>
        </div>
      </div>
    </div>
  );
}
