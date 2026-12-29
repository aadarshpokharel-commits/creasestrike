import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Umpire3D } from '../game/umpire/Umpire3D';
import type { UmpireController } from '../game/umpire/UmpireController';
import { UMPIRE_CLIPS, type UmpireClip, type UmpireSignal } from '../game/umpire/umpireConfig';

const VIEWS = { front: [0, 1.25, 4.4], back: [0, 1.25, -4.4], left: [4.4, 1.25, 0], right: [-4.4, 1.25, 0], face: [0.3, 1.74, 1.05] } as const;
type View = keyof typeof VIEWS;

function Rig({ view }: { view: View }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: { target: THREE.Vector3; update(): void } | null };
  useEffect(() => {
    if (!controls) return;
    const [x, y, z] = VIEWS[view];
    camera.position.set(x, y, z);
    controls.target.set(0, view === 'face' ? 1.72 : 1.12, 0);
    controls.update();
  }, [view, camera, controls]);
  return null;
}

export function UmpirePreviewPage() {
  const ref = useRef<UmpireController | null>(null);
  const readout = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>('front');
  const [clip, setClip] = useState<UmpireClip>('idle');
  const [speed, setSpeed] = useState(1);
  const [repeat, setRepeat] = useState(false);
  const [bones, setBones] = useState(false);
  const [ready, setReady] = useState(false);
  const helper = useMemo(() => (bones && ready && ref.current ? new THREE.SkeletonHelper(ref.current.root) : null), [bones, ready]);

  const start = (c: UmpireClip) => {
    const u = ref.current;
    if (!u) return;
    setClip(c);
    if (repeat || c === 'idle' || c === 'walk' || c === 'return_to_idle') u.play(c, { loop: repeat || undefined });
    else u.signal(c as UmpireSignal);
  };
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__UMPIRE_PREVIEW__ = { get controller() { return ref.current; }, setView, start, setSpeed };
  });

  const btn = (on: boolean) => `rounded px-3 py-1.5 text-sm ${on ? 'bg-red-700 text-white' : 'bg-slate-700 text-slate-100 hover:bg-slate-600'}`;
  return (
    <div className="fixed inset-0 bg-slate-400">
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 34, near: 0.05, far: 200, position: [0, 1.25, 4.4] }} gl={{ toneMapping: THREE.ACESFilmicToneMapping, preserveDrawingBuffer: true }}>
        <color attach="background" args={['#8c98a6']} />
        <hemisphereLight args={['#dfeaf7', '#5c6b4c', 1.3]} />
        <directionalLight position={[3, 6, 5]} intensity={2.6} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-4} shadow-camera-right={4} shadow-camera-top={4} shadow-camera-bottom={-4} shadow-bias={-0.0004} shadow-normalBias={0.02} />
        <directionalLight position={[-4, 3, -4]} intensity={1.1} color="#cfe2ff" />
        <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[80, 80]} /><meshStandardMaterial color="#6f8a5a" roughness={1} /></mesh>
        <gridHelper args={[80, 160, '#46583a', '#5d7549']} position-y={0.002} />
        <Suspense fallback={null}>
          <Umpire3D
            ref={(c) => { ref.current = c; if (c && !ready) setReady(true); }}
            speed={speed}
            onFrame={(c) => { if (readout.current) readout.current.textContent = `${c.clip}  ${c.time.toFixed(3)} s`; }}
          />
        </Suspense>
        {helper && <primitive object={helper} />}
        <OrbitControls makeDefault enableDamping={false} />
        <Rig view={view} />
      </Canvas>
      {!ready && <div className="absolute inset-0 grid place-items-center text-slate-900">Loading umpire…</div>}
      <div className="absolute left-3 top-3 flex w-52 flex-col gap-3 rounded-lg bg-slate-900/85 p-3 text-slate-100">
        <div className="flex flex-wrap gap-1.5">{(Object.keys(VIEWS) as View[]).map((v) => <button key={v} className={btn(view === v)} onClick={() => setView(v)}>{v}</button>)}</div>
        <div className="flex flex-wrap gap-1.5">{UMPIRE_CLIPS.map((c) => <button key={c} className={btn(clip === c)} onClick={() => start(c)}>{c}</button>)}</div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <label className="flex items-center gap-2">Speed <input className="w-20" type="range" min={0} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(+e.target.value)} /> <span className="w-10 tabular-nums">{speed.toFixed(2)}×</span></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} /> Repeat</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={bones} onChange={(e) => setBones(e.target.checked)} /> Skeleton</label>
          <span ref={readout} className="font-mono text-xs text-slate-300" />
        </div>
      </div>
    </div>
  );
}
