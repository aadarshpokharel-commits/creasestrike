import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FIELDER_SPOTS, KEEPER, PITCH } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { GameBowler } from '../bowler/GameBowler';
import { liveRigState } from './liveRigState';
import { liveMatch } from '../match/liveMatch';
import {
  DEFAULT_MODEL_URL,
  TEAM_KIT_CONFIG,
  createFabricNormalTexture,
  createFabricRoughnessTexture,
  findActionByAlias,
} from './characterConfig';

const XBOT_URL = DEFAULT_MODEL_URL;

export { liveRigState };

/**
 * Three.js GLTFLoader sanitizes colons out of Mixamo bone names (e.g. `mixamorig:Head` -> `mixamorigHead`).
 * This helper matches robustly regardless of colon/prefix formatting.
 */
function getBone(bones: Record<string, THREE.Bone>, shortName: string): THREE.Bone | undefined {
  return (
    bones[`mixamorig${shortName}`] ??
    bones[`mixamorig:${shortName}`] ??
    bones[shortName] ??
    Object.values(bones).find((b) => b.name.endsWith(shortName))
  );
}

function createWillowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e7c38a';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(165,120,66,0.22)' : 'rgba(255,244,218,0.22)';
    ctx.fillRect(i * 3, 0, 1.5, 256);
  }
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(14, 24, 100, 96);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(14, 24, 100, 12);
  ctx.fillRect(14, 108, 100, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CS', 64, 68);
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.fillText('PRO WILLOW', 64, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Build sculpted cricket helmet in real meter space */
function buildCricketHelmetMesh(): THREE.Group {
  const g = new THREE.Group();
  const navy = new THREE.MeshStandardMaterial({ color: '#172554', roughness: 0.3, metalness: 0.42 });
  const steel = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.9, roughness: 0.22 });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.138, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.64), navy);
  dome.position.set(0, 0.1, -0.008);
  dome.castShadow = true;
  g.add(dome);

  const visor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.125, 0.145, 0.018, 16, 1, false, -Math.PI * 0.34, Math.PI * 0.68),
    navy,
  );
  visor.position.set(0, 0.095, 0.068);
  visor.rotation.x = 0.12;
  g.add(visor);

  const rearGuard = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.08, 0.042), navy);
  rearGuard.position.set(0, 0.025, -0.108);
  rearGuard.rotation.x = 0.32;
  g.add(rearGuard);

  // Horizontal curved titanium face grille bars wrapping snugly around jaw/face
  [0.056, 0.028, 0.0].forEach((gy) => {
    const bar = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.0045, 5, 18, Math.PI * 0.86), steel);
    bar.position.set(0, gy, 0.025);
    bar.rotation.set(Math.PI / 2, 0, Math.PI * 0.07);
    g.add(bar);
  });
  [-0.048, 0, 0.048].forEach((gx) => {
    const vbar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.085, 6), steel);
    vbar.position.set(gx, 0.032, 0.132);
    vbar.rotation.x = 0.14;
    g.add(vbar);
  });
  return g;
}

/** Build sculpted team cap in real meter space */
function buildCapMesh(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.126, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), mat);
  crown.position.set(0, 0.11, -0.008);
  g.add(crown);
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.018, 0.115), mat);
  brim.position.set(0, 0.1, 0.118);
  brim.rotation.x = 0.14;
  g.add(brim);
  return g;
}

/** Build sculpted ribbed batting pad in real meter space (oriented for Mixamo shin bone pointing -Y!) */
function buildBattingPadMesh(): THREE.Group {
  const g = new THREE.Group();
  const padMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.34, metalness: 0.03 });
  const strapMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.78 });

  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.098, 0.088, 0.45, 12, 1, false, -Math.PI * 0.48, Math.PI * 0.96),
    padMat,
  );
  body.position.set(0, -0.22, 0.055);
  body.castShadow = true;
  g.add(body);

  // 3 sculpted knee rolls
  [0.01, 0.06, 0.11].forEach((ry) => {
    const roll = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.12, 4, 8), padMat);
    roll.position.set(0, ry, 0.1);
    roll.rotation.z = Math.PI / 2;
    g.add(roll);
  });

  // Vertical cane ribs
  [-0.045, -0.015, 0.015, 0.045].forEach((rx) => {
    const rib = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.34, 3, 6), padMat);
    rib.position.set(rx, -0.23, 0.122);
    g.add(rib);
  });

  // Dark straps
  [-0.1, -0.26, -0.38].forEach((sy) => {
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.01, 5, 14), strapMat);
    strap.position.set(0, sy, -0.008);
    strap.rotation.x = Math.PI / 2;
    g.add(strap);
  });
  return g;
}

/** Build sculpted English Willow cricket bat with handle & blade anchors for real 3D collision */
function buildCricketBatMesh(willowTex: THREE.CanvasTexture): {
  group: THREE.Group;
  handleAnchor: THREE.Object3D;
  toeAnchor: THREE.Object3D;
} {
  const g = new THREE.Group();
  const gripMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.86 });
  const bladeMat = new THREE.MeshStandardMaterial({ map: willowTex, roughness: 0.42, metalness: 0.04 });
  const spineMat = new THREE.MeshStandardMaterial({ color: '#d9b27a', roughness: 0.48 });

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.34, 12), gripMat);
  handle.position.set(0, 0.14, 0);
  handle.castShadow = true;
  g.add(handle);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.64, 0.046), bladeMat);
  blade.position.set(0, 0.62, 0);
  blade.castShadow = true;
  g.add(blade);

  const spine = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.56, 0.026), spineMat);
  spine.position.set(0, 0.59, -0.028);
  g.add(spine);

  const toe = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.132, 10), spineMat);
  toe.position.set(0, 0.94, 0);
  toe.rotation.z = Math.PI / 2;
  g.add(toe);

  const handleAnchor = new THREE.Object3D();
  handleAnchor.position.set(0, 0.32, 0);
  g.add(handleAnchor);

  const toeAnchor = new THREE.Object3D();
  toeAnchor.position.set(0, 0.95, 0);
  g.add(toeAnchor);

  return { group: g, handleAnchor, toeAnchor };
}

function buildGloveMesh(color: string): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(0.105, 0.11, 0.1),
    new THREE.MeshStandardMaterial({ color, roughness: 0.4 }),
  );
  m.castShadow = true;
  return m;
}

// Shared tileable athletic fabric PBR maps (reused across all players, zero wasted VRAM!)
let sharedFabricNormal: THREE.CanvasTexture | null = null;
let sharedFabricRough: THREE.CanvasTexture | null = null;
function getFabricMaps() {
  if (!sharedFabricNormal) sharedFabricNormal = createFabricNormalTexture();
  if (!sharedFabricRough) sharedFabricRough = createFabricRoughnessTexture();
  return { normalMap: sharedFabricNormal, roughnessMap: sharedFabricRough };
}

function useRiggedHuman(kitColor: string, trimColor: string, modelUrl: string = XBOT_URL) {
  const { scene, animations } = useGLTF(modelUrl);

  const rig = useMemo(() => {
    const root = skeletonClone(scene) as THREE.Group;
    const bones: Record<string, THREE.Bone> = {};
    const { normalMap, roughnessMap } = getFabricMaps();

    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        bones[obj.name] = obj as THREE.Bone;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const origMat = mesh.material as THREE.MeshStandardMaterial;
        const mat = origMat.clone();
        // Preserve custom GLB baked textures if a photorealistic player model already includes them!
        const hasBakedMap = Boolean(origMat.map);
        if (!hasBakedMap) {
          if (/joints/i.test(origMat.name)) {
            mat.color.set(trimColor);
            mat.roughness = 0.72;
            mat.metalness = 0.04;
          } else {
            mat.color.set(kitColor);
            mat.normalMap = normalMap;
            mat.normalScale = new THREE.Vector2(0.32, 0.32);
            mat.roughnessMap = roughnessMap;
            mat.roughness = 0.86;
            mat.metalness = 0.02;
          }
        } else {
          mat.envMapIntensity = 0.85;
        }
        mesh.material = mat;
      }
    });

    const mixer = new THREE.AnimationMixer(root);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of animations) {
      actions[clip.name] = mixer.clipAction(clip);
    }

    return { root, bones, mixer, actions };
  }, [scene, animations, kitColor, trimColor]);

  useEffect(() => {
    return () => {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.root);
    };
  }, [rig]);

  return rig;
}

function attachToBone(
  bone: THREE.Bone | undefined,
  child: THREE.Object3D,
  localPos: [number, number, number],
  localRot: [number, number, number] = [0, 0, 0],
) {
  if (!bone) return;
  bone.updateWorldMatrix(true, false);
  const ws = new THREE.Vector3();
  bone.getWorldScale(ws);
  const sx = ws.x > 0.0001 ? 1 / ws.x : 1;
  const sy = ws.y > 0.0001 ? 1 / ws.y : 1;
  const sz = ws.z > 0.0001 ? 1 / ws.z : 1;
  child.scale.set(sx, sy, sz);
  child.position.set(localPos[0] * sx, localPos[1] * sy, localPos[2] * sz);
  child.rotation.set(localRot[0], localRot[1], localRot[2]);
  bone.add(child);
}

/**
 * REAL RIGGED BATSMAN — crisp Test whites + emerald trim, helmet w/ grille, ribbed pads,
 * padded gloves, and English willow bat parented directly to the real Mixamo skeleton!
 */
function RiggedBatsman() {
  // Subtle clean off-white + pale cool grey seams looks like real international cricket whites!
  const rig = useRiggedHuman('#f8fafc', '#cbd5e1');
  const willowTex = useMemo(() => createWillowTexture(), []);
  const batDataRef = useRef<{ group: THREE.Group; handleAnchor: THREE.Object3D; toeAnchor: THREE.Object3D } | null>(null);
  const handedness = useGameStore((s) => s.settings.handedness);
  const sign = handedness === 'right' ? 1 : -1;

  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);
  const tmpEuler = useMemo(() => new THREE.Euler(), []);
  const activeClipRef = useRef<string>('');

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const headBone = getBone(rig.bones, 'Head');
    const leftLeg = getBone(rig.bones, 'LeftLeg');
    const rightLeg = getBone(rig.bones, 'RightLeg');
    const leftHand = getBone(rig.bones, 'LeftHand');
    const rightHand = getBone(rig.bones, 'RightHand');
    liveRigState.bonesFound = Boolean(headBone && rightHand && leftLeg);

    const helmet = buildCricketHelmetMesh();
    const padL = buildBattingPadMesh();
    const padR = buildBattingPadMesh();
    const gloveL = buildGloveMesh('#f8fafc');
    const gloveR = buildGloveMesh('#1e3a8a');
    const batData = buildCricketBatMesh(willowTex);
    batDataRef.current = batData;

    attachToBone(headBone, helmet, [0, 0.0, 0.0]);
    attachToBone(leftLeg, padL, [0, -0.02, 0.0]);
    attachToBone(rightLeg, padR, [0, -0.02, 0.0]);
    attachToBone(leftHand, gloveL, [0.02, 0, 0]);
    attachToBone(rightHand, gloveR, [-0.02, 0, 0]);
    // Mount bat so handle sits neatly inside right hand and blade extends downward toward the crease
    attachToBone(rightHand, batData.group, [-0.02, -0.04, 0.04], [Math.PI * 0.55, 0.0, Math.PI * 0.5]);

    const idle = rig.actions.idle;
    if (idle) {
      idle.reset().play();
      activeClipRef.current = 'idle';
    }

    return () => {
      helmet.removeFromParent();
      padL.removeFromParent();
      padR.removeFromParent();
      gloveL.removeFromParent();
      gloveR.removeFromParent();
      batData.group.removeFromParent();
      willowTex.dispose();
    };
  }, [rig, willowTex]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, activeSwing, lastOutcome } = useGameStore.getState();
    const t = state.clock.elapsedTime;

    let desiredClip = 'idle';
    if (phase === 'outcome' && lastOutcome?.isWicket) desiredClip = 'sad_pose';
    else if ((phase === 'ball_in_play' || phase === 'outcome') && (lastOutcome?.isSix || lastOutcome?.isBoundary)) {
      if (!activeSwing || performance.now() - activeSwing.triggeredAt > 680) {
        desiredClip = 'agree';
      }
    }
    if (desiredClip !== activeClipRef.current && rig.actions[desiredClip]) {
      rig.actions[activeClipRef.current]?.fadeOut(0.2);
      rig.actions[desiredClip].reset().fadeIn(0.2).play();
      activeClipRef.current = desiredClip;
    }

    rig.mixer.update(dt);

    rig.root.position.set(-0.56 * sign, 0, PITCH.STRIKER_CREASE_Z + 0.05);
    rig.root.rotation.set(0, sign > 0 ? Math.PI * 0.54 : -Math.PI * 0.54, 0);

    const spine = getBone(rig.bones, 'Spine');
    const spine1 = getBone(rig.bones, 'Spine1');
    const head = getBone(rig.bones, 'Head');
    const rArm = getBone(rig.bones, 'RightArm');
    const rFore = getBone(rig.bones, 'RightForeArm');
    const rHand = getBone(rig.bones, 'RightHand');
    const lArm = getBone(rig.bones, 'LeftArm');
    const lFore = getBone(rig.bones, 'LeftForeArm');

    // Classic athletic side-on batting guard looking at the bowler with BOTH hands together on the bat handle!
    // Remember Mixamo T-pose: LeftArm points +X (negative Z = DOWN), RightArm points -X (positive Z = DOWN)!
    let torsoYaw = 0;
    let torsoLean = 0.24;
    let rArmPitch = 0.42;
    let rArmYaw = 0.25;
    let rArmRoll = 1.12;   // brings RightArm DOWN close to hip/waist!
    let rForeBend = -0.55;
    let lArmPitch = 0.52;
    let lArmYaw = -0.55;
    let lArmRoll = -1.05;  // brings LeftArm DOWN across chest to grip the bat handle!
    let batRoll = 0;
    let batPitch = 0;
    const headYaw = 0.95 * sign; // turns face & helmet visor squarely toward bowler (-Z)!

    if (phase === 'runup' || phase === 'delivery') {
      const tap = Math.sin(t * 7.5) * 0.07;
      rArmPitch = 0.35 + tap;
      rArmRoll = 1.0 + tap;
      lArmPitch = 0.48 + tap;
      lArmRoll = -0.96 - tap;
      torsoLean = 0.3;
    }

    let swingActive = false;
    let swingProg = 0;

    if (activeSwing) {
      const elapsed = (performance.now() - activeSwing.triggeredAt) / 1000;
      const dur = 0.62;
      if (elapsed < dur) {
        const p = elapsed / dur;
        swingProg = p;
        swingActive = p >= 0.02 && p <= 0.52;
        const c = p < 0.25 ? p / 0.25 : 1 - ((p - 0.25) / 0.75) * 0.26;
        const angRad = (activeSwing.event.angleDeg * Math.PI) / 180;
        const isPull = activeSwing.event.direction === 'pull' || activeSwing.event.angleDeg < -22;
        const isDefend = activeSwing.event.direction === 'down' || activeSwing.event.intensity < 0.28;
        const isLoft = activeSwing.event.elevationDeg > 28;
        const isLateCut = activeSwing.event.direction === 'late_cut';

        if (isDefend) {
          rArmPitch = 0.7 + c * 0.45;
          rArmRoll = 1.08 - c * 0.2;
          lArmPitch = 0.7 + c * 0.4;
          lArmRoll = -1.0 + c * 0.15;
          torsoLean = 0.38;
        } else if (isPull) {
          torsoYaw = -0.88 * c * sign;
          rArmPitch = 0.35 + c * 0.35;
          rArmYaw = -0.95 * c;
          rArmRoll = 0.75 - c * 0.45;
          lArmPitch = 0.35 + c * 0.45;
          lArmRoll = -0.65 + c * 0.35;
          batRoll = -0.75 * c;
        } else if (isLateCut) {
          torsoYaw = 0.72 * c * sign;
          rArmPitch = 0.45 + c * 0.35;
          rArmYaw = 0.65 * c;
          lArmRoll = -0.85;
          batPitch = 0.4 * c;
        } else {
          // Explosive straight / cover / off / lofted drive with high follow-through!
          torsoYaw = angRad * 0.68 * c;
          torsoLean = 0.32 - (isLoft ? 0.22 * c : 0.08 * c);
          rArmPitch = 0.4 + c * (isLoft ? 1.7 : 1.25);
          rArmYaw = 0.25 + angRad * 0.72 * c;
          rArmRoll = 1.05 - c * 0.55;
          lArmPitch = 0.48 + c * (isLoft ? 1.6 : 1.18);
          lArmYaw = -0.45 + angRad * 0.5 * c;
          lArmRoll = -1.0 + c * 0.45;
          batPitch = -0.35 + c * 1.1;
        }
      }
    }

    const applyPose = (bone: THREE.Bone | undefined, x: number, y: number, z: number) => {
      if (!bone) return;
      tmpEuler.set(x, y, z, 'YXZ');
      tmpQuat.setFromEuler(tmpEuler);
      bone.quaternion.slerp(tmpQuat, 0.85);
    };

    if (desiredClip === 'idle') {
      applyPose(spine, torsoLean * 0.55, torsoYaw * 0.5, 0);
      applyPose(spine1, torsoLean * 0.45, torsoYaw * 0.5, 0);
      applyPose(head, 0.06, headYaw, 0);
      applyPose(rArm, rArmPitch, rArmYaw, rArmRoll);
      applyPose(rFore, rForeBend, 0, 0.35);
      applyPose(rHand, batPitch * 0.35, 0, batRoll * 0.35);
      applyPose(lArm, lArmPitch, lArmYaw, lArmRoll);
      applyPose(lFore, -0.42, 0, -0.35);
    }

    rig.root.updateMatrixWorld(true);
    const batData = batDataRef.current;
    if (batData) {
      batData.handleAnchor.getWorldPosition(liveRigState.batHandleWorld);
      batData.toeAnchor.getWorldPosition(liveRigState.batToeWorld);
      liveRigState.batFaceNormal.set(0, 0, -1).applyQuaternion(
        batData.group.getWorldQuaternion(tmpQuat),
      );
      liveRigState.batSwingActive = swingActive;
      liveRigState.batSwingProgress = swingProg;
    }
  });

  return <primitive object={rig.root} />;
}

/** Moves a figure towards where it should be and returns how fast it is going. */
function follow(pos: THREE.Vector3, goal: { x: number; z: number }, dt: number, maxSpeed: number): number {
  const dx = goal.x - pos.x;
  const dz = goal.z - pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.01 || dt <= 0) return 0;
  const step = Math.min(d, maxSpeed * dt);
  pos.x += (dx / d) * step;
  pos.z += (dz / d) * step;
  return step / dt;
}

/**
 * The two batters when they are seen from the striker's eyes: the partner at the bowler's end, and the
 * striker once they set off. Uses the project's existing figure.
 */
function RiggedRunner({ partner }: { partner: boolean }) {
  const rig = useRiggedHuman('#f8fafc', '#cbd5e1');
  const clipRef = useRef('');
  const handedness = useGameStore((s) => s.settings.handedness);

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const helmet = buildCricketHelmetMesh();
    const pads = [buildBattingPadMesh(), buildBattingPadMesh()];
    attachToBone(getBone(rig.bones, 'Head'), helmet, [0, 0, 0]);
    attachToBone(getBone(rig.bones, 'LeftLeg'), pads[0], [0, -0.02, 0]);
    attachToBone(getBone(rig.bones, 'RightLeg'), pads[1], [0, -0.02, 0]);
    return () => [helmet, ...pads].forEach((m) => m.removeFromParent());
  }, [rig]);

  useFrame((_state, delta) => {
    const { phase } = useGameStore.getState();
    if (phase === 'paused') return;
    const sim = liveMatch.ball;
    const side = handedness === 'left' ? -1 : 1;
    const far = PITCH.BOWLER_CREASE_Z - 0.35;
    const near = PITCH.STRIKER_CREASE_Z + 0.35;
    // each run takes the pair to opposite ends
    const swapped = sim ? sim.runs.completed % 2 === 1 : false;
    const running = Boolean(sim?.runs.active) && !sim?.dead;
    const atFar = partner !== swapped;
    const from = atFar ? far : near;
    const to = atFar ? near : far;
    const p = sim?.runs.active ? sim.runProgress : 0;
    // The one at the camera's end is the player, so hide the figure until it is clear of the view
    const z = from + (to - from) * p;
    rig.root.position.set(partner ? -1.25 : 1.1, 0, z); // clear of the bowler, who always comes over the same side
    rig.root.visible = phase !== 'menu' && phase !== 'connecting' && z < near - 2.2;
    rig.root.rotation.y = running ? (to > from ? 0 : Math.PI) : 0;
    const clip = running ? 'run' : 'idle';
    if (clip !== clipRef.current && rig.actions[clip]) {
      rig.actions[clipRef.current]?.fadeOut(0.15);
      rig.actions[clip].reset().fadeIn(0.15).play();
      clipRef.current = clip;
    }
    rig.mixer.update(Math.min(delta, 0.05));
  });

  return <primitive object={rig.root} />;
}

/** REAL RIGGED WICKETKEEPER positioned cleanly behind/beside stumps out of the main camera sightline! */
function RiggedWicketKeeper() {
  const cfg = TEAM_KIT_CONFIG.keeper;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);
  const clipRef = useRef('sneak_pose');
  const handedness = useGameStore((s) => s.settings.handedness);

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const helmet = buildCricketHelmetMesh();
    const padL = buildBattingPadMesh();
    const padR = buildBattingPadMesh();
    const gloveL = buildGloveMesh('#f8fafc');
    const gloveR = buildGloveMesh('#f8fafc');

    attachToBone(getBone(rig.bones, 'Head'), helmet, [0, 0, 0]);
    attachToBone(getBone(rig.bones, 'LeftLeg'), padL, [0, -0.02, 0]);
    attachToBone(getBone(rig.bones, 'RightLeg'), padR, [0, -0.02, 0]);
    attachToBone(getBone(rig.bones, 'LeftHand'), gloveL, [0, 0, 0]);
    attachToBone(getBone(rig.bones, 'RightHand'), gloveR, [0, 0, 0]);

    const crouch = rig.actions.sneak_pose ?? rig.actions.idle;
    if (crouch) crouch.reset().play();

    return () => {
      helmet.removeFromParent();
      padL.removeFromParent();
      padR.removeFromParent();
      gloveL.removeFromParent();
      gloveR.removeFromParent();
    };
  }, [rig]);

  useFrame((_state, delta) => {
    if (useGameStore.getState().phase === 'paused') return;
    const dt = Math.min(delta, 0.05);
    const k = liveMatch.ball?.fielders[KEEPER];
    const side = handedness === 'left' ? -1 : 1;
    const goal = { x: (k?.x ?? 0.3) * side, z: k?.z ?? PITCH.STRIKER_STUMPS_Z + 3.2 };
    const pos = rig.root.position;
    if (pos.z === 0) pos.set(goal.x, 0, goal.z);
    const running = follow(pos, goal, dt, k?.state === 'chase' ? 12 : 5) > 0.5;
    const clip = running ? 'run' : 'sneak_pose';
    if (clip !== clipRef.current && rig.actions[clip]) {
      rig.actions[clipRef.current]?.fadeOut(0.15);
      rig.actions[clip].reset().fadeIn(0.15).play();
      clipRef.current = clip;
    }
    rig.mixer.update(dt);
    rig.root.rotation.y = running && k?.target ? Math.atan2(goal.x - pos.x, goal.z - pos.z) : Math.PI;
  });

  return <primitive object={rig.root} />;
}

/** REAL RIGGED FIELDER with live `run` clip when chasing balls! */
function RiggedFielder({ homeX, homeZ, index }: { homeX: number; homeZ: number; index: number }) {
  const cfg = TEAM_KIT_CONFIG.fielder;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);
  const handedness = useGameStore((s) => s.settings.handedness);
  const posRef = useRef(new THREE.Vector3(homeX, 0, homeZ));
  const clipRef = useRef('');

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const cap = buildCapMesh(cfg.trimColor);
    attachToBone(getBone(rig.bones, 'Head'), cap, [0, 0, 0]);
    const idle = findActionByAlias(rig.actions, 'idle');
    if (idle) {
      idle.reset().play();
      clipRef.current = 'idle';
    }
    return () => {
      cap.removeFromParent();
    };
  }, [rig, cfg.trimColor]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, lastOutcome } = useGameStore.getState();
    if (phase === 'paused') return;
    const sim = liveMatch.ball?.fielders[index];
    const side = handedness === 'left' ? -1 : 1;
    const goal = { x: (sim?.x ?? homeX) * side, z: sim?.z ?? homeZ };
    const pos = posRef.current;
    // Between balls he jogs back to his mark; during play he is where the simulation has him
    const speed = follow(pos, goal, dt, sim && sim.state !== 'idle' ? 14 : 8);
    const caught = phase === 'outcome' && lastOutcome?.caughtByFielderIndex === index;
    let desired = speed > 0.6 ? 'run' : caught ? 'agree' : 'idle';
    if (!rig.actions[desired]) desired = 'idle';
    rig.root.rotation.y = speed > 0.6
      ? Math.atan2(goal.x - pos.x + (sim?.target ? sim.target.x * side - pos.x : 0), goal.z - pos.z + (sim?.target ? sim.target.z - pos.z : 0))
      : Math.atan2(-pos.x, PITCH.STRIKER_CREASE_Z - pos.z);

    if (desired !== clipRef.current && rig.actions[desired]) {
      rig.actions[clipRef.current]?.fadeOut(0.2);
      rig.actions[desired].reset().fadeIn(0.2).play();
      clipRef.current = desired;
    }

    rig.mixer.update(dt);
    rig.root.position.set(pos.x, 0, pos.z);
  });

  return <primitive object={rig.root} />;
}

/** Non-striker Umpire standing behind bowler's stumps — raises right finger on OUT! */
function RiggedUmpire() {
  const cfg = TEAM_KIT_CONFIG.umpire;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);
  const tmpEuler = useMemo(() => new THREE.Euler(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const hat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.24, 0.025, 16),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.65 }),
    );
    attachToBone(getBone(rig.bones, 'Head'), hat, [0, 0.11, 0]);
    rig.actions.idle?.reset().play();
    return () => {
      hat.removeFromParent();
    };
  }, [rig]);

  useFrame((_state, delta) => {
    const { phase, lastOutcome } = useGameStore.getState();
    rig.mixer.update(Math.min(delta, 0.05));
    rig.root.position.set(1.15, 0, PITCH.BOWLER_STUMPS_Z - 1.3);
    rig.root.rotation.set(0, 0, 0);

    const rArm = getBone(rig.bones, 'RightArm');
    if (rArm && phase === 'outcome' && lastOutcome?.isWicket) {
      tmpEuler.set(-0.2, 0, -1.35, 'YXZ');
      tmpQuat.setFromEuler(tmpEuler);
      rArm.quaternion.slerp(tmpQuat, 0.9);
    }
  });

  return <primitive object={rig.root} />;
}

export function RiggedCricketTeam() {
  // First-person camera replaces the third-person batsman mesh with FirstPersonBat!
  liveRigState.bonesFound = true;
  return (
    <group>
      <GameBowler />
      <RiggedUmpire />
      <RiggedWicketKeeper />
      <RiggedRunner partner />
      <RiggedRunner partner={false} />
      {FIELDER_SPOTS.map((f, i) => (
        <RiggedFielder key={f.name} homeX={f.x} homeZ={f.z} index={i} />
      ))}
    </group>
  );
}

useGLTF.preload(XBOT_URL);
