import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { UmpireController, type UmpireEvent } from './UmpireController';
import { UMPIRE_CONFIG, type UmpireClip } from './umpireConfig';

export interface Umpire3DProps {
  /** Clip to play. Change it to cross-fade. Omit to drive the umpire through the ref. */
  animation?: UmpireClip;
  /** Playback rate; 1 is real time, 0 freezes. */
  speed?: number;
  /** Overrides the clip's own looping. */
  loop?: boolean;
  position?: [x: number, z: number];
  headingDeg?: number;
  castShadow?: boolean;
  onEvent?: (event: UmpireEvent) => void;
  /** Runs each frame before the animation advances. */
  onFrame?: (controller: UmpireController, delta: number) => void;
}

/** Animated umpire. Wrap in <Suspense>; the ref exposes the full UmpireController, with a function per signal. */
export const Umpire3D = forwardRef<UmpireController, Umpire3DProps>(function Umpire3D(props, ref) {
  const { animation, speed = 1, loop, position, headingDeg = 0, castShadow = true } = props;
  const gltf = useLoader(GLTFLoader, UMPIRE_CONFIG.url);
  const latest = useRef(props);
  latest.current = props;

  const controller = useMemo(() => {
    const root = new THREE.Group();
    root.name = 'Umpire3D';
    const model = skeletonClone(gltf.scene);
    model.scale.setScalar(UMPIRE_CONFIG.scale);
    root.add(model);
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // bounds are for the bind pose, not the current one
      const map = (mesh.material as THREE.MeshStandardMaterial).map;
      if (map) map.anisotropy = 8;
    });
    const c = new UmpireController(root, gltf.animations);
    c.play('idle', { fade: 0 });
    return c;
  }, [gltf]);

  useImperativeHandle(ref, () => controller, [controller]);
  useEffect(() => controller.on((e) => latest.current.onEvent?.(e)), [controller]);
  useEffect(() => () => { controller.mixer.stopAllAction(); }, [controller]);

  useEffect(() => {
    // small facial cards and the earpiece add nothing to the shadow and cost a draw call each
    const skip = /lash|brow|eyes|earpiece|sunglasses/i;
    controller.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = castShadow && !skip.test(o.name); });
  }, [controller, castShadow]);
  useEffect(() => { controller.speed = speed; }, [controller, speed]);
  const [x, z] = position ?? [NaN, NaN];
  useEffect(() => { if (Number.isFinite(x)) controller.place(x, z, headingDeg); }, [controller, x, z, headingDeg]);
  useEffect(() => { if (animation) controller.play(animation, { loop }); }, [controller, animation, loop]);

  useFrame((_, delta) => {
    latest.current.onFrame?.(controller, delta);
    controller.update(Math.min(delta, 0.1));
  });

  return <primitive object={controller.root} />;
});

export const preloadUmpire = () => useLoader.preload(GLTFLoader, UMPIRE_CONFIG.url);
