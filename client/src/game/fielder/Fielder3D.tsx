import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useFrame, useLoader } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FielderController } from './FielderController';
import { FIELDER_CONFIG, type FielderClip } from './fielderConfig';

export interface Fielder3DProps {
  /** Clip to play. Omit to drive the fielder through the ref or onFrame. */
  animation?: FielderClip;
  loop?: boolean;
  speed?: number;
  position?: [x: number, z: number];
  headingDeg?: number;
  castShadow?: boolean;
  /** Called every frame. Return true if it has posed the fielder itself, as `controller.follow` does. */
  onFrame?: (controller: FielderController, delta: number) => boolean | void;
}

/** Animated fielder. Wrap in <Suspense>; the ref exposes the FielderController. Geometry and textures are shared between copies. */
export const Fielder3D = forwardRef<FielderController, Fielder3DProps>(function Fielder3D(props, ref) {
  const { animation, loop, speed = 1, position, headingDeg = 0, castShadow = true } = props;
  const gltf = useLoader(GLTFLoader, FIELDER_CONFIG.url);
  const latest = useRef(props);
  latest.current = props;

  const { controller, details } = useMemo(() => {
    const root = new THREE.Group();
    root.name = 'Fielder3D';
    const model = skeletonClone(gltf.scene);
    model.scale.setScalar(FIELDER_CONFIG.scale);
    root.add(model);
    const small: THREE.Object3D[] = [];
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // bounds are for the bind pose, not the current one
      if (FIELDER_CONFIG.detail.meshes.test(o.name)) small.push(o);
      const { map } = mesh.material as THREE.MeshStandardMaterial;
      if (map) map.anisotropy = 8;
    });
    const made = new FielderController(root, gltf.animations);
    made.play('idle', { startAt: Math.random() * 3 });
    return { controller: made, details: small };
  }, [gltf]);

  useImperativeHandle(ref, () => controller, [controller]);
  useEffect(() => () => { controller.mixer.stopAllAction(); }, [controller]);
  useEffect(() => {
    const skip = /lash|brow|eyes|beard/i;
    controller.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = castShadow && !skip.test(o.name); });
  }, [controller, castShadow]);
  useEffect(() => { controller.speed = speed; }, [controller, speed]);
  const [x, z] = position ?? [NaN, NaN];
  useEffect(() => { if (Number.isFinite(x)) controller.place(x, z, headingDeg); }, [controller, x, z, headingDeg]);
  useEffect(() => { if (animation) controller.play(animation, { loop }); }, [controller, animation, loop]);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1);
    if (!latest.current.onFrame?.(controller, dt)) controller.update(dt);
    const near = camera.position.distanceTo(controller.root.position) < FIELDER_CONFIG.detail.distance;
    for (const o of details) o.visible = near;
  });

  return <primitive object={controller.root} />;
});

export const preloadFielder = () => useLoader.preload(GLTFLoader, FIELDER_CONFIG.url);
