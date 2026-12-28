import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { BowlerController, type BowlerEvent, type ReleaseEvent } from './BowlerController';
import { BOWLER_CONFIG, type BowlerClip } from './bowlerConfig';

export interface Bowler3DProps {
  /** Clip to play. Change it to cross-fade. Omit to drive the bowler through the ref. */
  animation?: BowlerClip;
  /** Playback rate; 1 is real time, 0 freezes. */
  speed?: number;
  /** Overrides the clip's own looping. */
  loop?: boolean;
  /** False plays clips on the spot instead of travelling. */
  rootMotion?: boolean;
  position?: [x: number, z: number];
  headingDeg?: number;
  castShadow?: boolean;
  onBallRelease?: (event: ReleaseEvent) => void;
  onEvent?: (event: BowlerEvent) => void;
  /** Runs each frame before the animation advances. */
  onFrame?: (controller: BowlerController, delta: number) => void;
}

/** Animated fast bowler. Wrap in <Suspense>; the ref exposes the full BowlerController. */
export const Bowler3D = forwardRef<BowlerController, Bowler3DProps>(function Bowler3D(props, ref) {
  const { animation, speed = 1, loop, rootMotion = true, position, headingDeg = 0, castShadow = true } = props;
  const gltf = useLoader(GLTFLoader, BOWLER_CONFIG.url);
  const latest = useRef(props);
  latest.current = props;

  const controller = useMemo(() => {
    const root = new THREE.Group();
    root.name = 'Bowler3D';
    const model = skeletonClone(gltf.scene);
    model.scale.setScalar(BOWLER_CONFIG.scale);
    root.add(model);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // bounds are for the bind pose, not the current one
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (map) map.anisotropy = 8;
    });
    const c = new BowlerController(root, gltf.animations);
    c.play('idle', { fade: 0 });
    return c;
  }, [gltf]);

  useImperativeHandle(ref, () => controller, [controller]);
  useEffect(() => controller.on((e) => {
    latest.current.onEvent?.(e);
    if (e.type === 'ball_release') latest.current.onBallRelease?.(e);
  }), [controller]);
  useEffect(() => () => { controller.mixer.stopAllAction(); }, [controller]);

  useEffect(() => {
    // small facial and hair cards add nothing to the shadow and cost a draw call each
    const skip = /lash|brow|haircards|beard|eyes/i;
    controller.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = castShadow && !skip.test(o.name); });
  }, [controller, castShadow]);
  useEffect(() => { controller.speed = speed; }, [controller, speed]);
  useEffect(() => { controller.rootMotion = rootMotion; }, [controller, rootMotion]);
  const [x, z] = position ?? [NaN, NaN];
  useEffect(() => { if (Number.isFinite(x)) controller.place(x, z, headingDeg); }, [controller, x, z, headingDeg]);
  useEffect(() => { if (animation) controller.play(animation, { loop }); }, [controller, animation, loop]);

  useFrame((_, delta) => {
    latest.current.onFrame?.(controller, delta);
    controller.update(Math.min(delta, 0.1));
  });

  return <primitive object={controller.root} />;
});

export const preloadBowler = () => useLoader.preload(GLTFLoader, BOWLER_CONFIG.url);
