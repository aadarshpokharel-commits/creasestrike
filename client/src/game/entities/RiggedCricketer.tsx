import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { FIELDER_SPOTS, PHYSICS, PITCH } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import {
  DEFAULT_MODEL_URL,
  TEAM_KIT_CONFIG,
  createFabricNormalTexture,
  createFabricRoughnessTexture,
  findActionByAlias,
} from './characterConfig';

const XBOT_URL = DEFAULT_MODEL_URL;

/** Live world-space kinematic state shared between RiggedCricketer and CricketBall */
export const liveRigState = {
  bowlerHandWorld: new THREE.Vector3(0.35, 2.08, -8.9),
  batHandleWorld: new THREE.Vector3(-0.2, 1.0, 8.6),
  batToeWorld: new THREE.Vector3(0.1, 0.25, 8.6),
  batFaceNormal: new THREE.Vector3(0, 0, -1),
  batSwingProgress: 0,
  batSwingActive: false,
  bonesFound: false,
};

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

/** Builds the custom painted bowler head with natural skin tone, eyes, brows, styled dark hair & trimmed beard */
function buildStyledBowlerHead(): THREE.Group {
  const g = new THREE.Group();

  // Painted human face texture (warm South-Asian skin tone, crisp brows, eyes, nose shadow, trimmed beard)
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a8704a';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle forehead & cheek highlight
  const fg = ctx.createRadialGradient(128, 110, 14, 128, 128, 108);
  fg.addColorStop(0, 'rgba(218,162,120,0.45)');
  fg.addColorStop(1, 'rgba(92,54,30,0.3)');
  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, 256, 256);
  // Trimmed dark beard & jawline
  ctx.fillStyle = '#181412';
  ctx.beginPath();
  ctx.ellipse(128, 198, 66, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  // Mustache
  ctx.fillRect(98, 152, 60, 12);
  // Subtle lips
  ctx.fillStyle = '#733e32';
  ctx.fillRect(108, 170, 40, 8);
  // Eyebrows & intense focused eyes
  ctx.fillStyle = '#151210';
  ctx.fillRect(78, 92, 34, 8);
  ctx.fillRect(144, 92, 34, 8);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(84, 106, 22, 10);
  ctx.fillRect(150, 106, 22, 10);
  ctx.fillStyle = '#1a120d';
  ctx.beginPath();
  ctx.arc(95, 111, 5, 0, Math.PI * 2);
  ctx.arc(161, 111, 5, 0, Math.PI * 2);
  ctx.fill();

  const faceTex = new THREE.CanvasTexture(c);
  faceTex.colorSpace = THREE.SRGBColorSpace;

  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 22, 20),
    new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.56, metalness: 0.02 }),
  );
  head.position.set(0, 0.08, 0.012);
  head.rotation.y = -Math.PI / 2;
  head.castShadow = true;
  g.add(head);

  // Sculpted thick dark styled hair (top + slight swept quiff + back taper)
  const hairMat = new THREE.MeshStandardMaterial({ color: '#141110', roughness: 0.78 });
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.126, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
    hairMat,
  );
  hairCap.position.set(0, 0.095, -0.008);
  hairCap.rotation.x = -0.22;
  g.add(hairCap);

  const quiff = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 0.13), hairMat);
  quiff.position.set(0, 0.175, 0.045);
  quiff.rotation.x = -0.18;
  g.add(quiff);

  return g;
}

/** Builds original royal-blue & saffron-orange jersey chest/back overlays & collar */
function buildBowlerJerseyOverlay(): THREE.Group {
  const g = new THREE.Group();

  // Polo collar with orange piping
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.105, 0.055, 16),
    new THREE.MeshStandardMaterial({ color: '#0b4ec2', roughness: 0.78 }),
  );
  collar.position.set(0, 0.34, 0.0);
  g.add(collar);
  const collarRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.092, 0.008, 6, 18),
    new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.55 }),
  );
  collarRim.position.set(0, 0.365, 0.0);
  collarRim.rotation.x = Math.PI / 2;
  g.add(collarRim);

  // Chest graphic canvas (original `STRIKERS` / `93` aesthetic matching royal-blue + saffron palette!)
  const fc = document.createElement('canvas');
  fc.width = 256;
  fc.height = 192;
  const fctx = fc.getContext('2d')!;
  fctx.fillStyle = '#0e5cd6';
  fctx.fillRect(0, 0, 256, 192);
  // Subtle geometric shoulder stripe
  fctx.fillStyle = '#f97316';
  fctx.fillRect(0, 0, 256, 8);
  // Original crest circle
  fctx.strokeStyle = '#fbbf24';
  fctx.lineWidth = 4;
  fctx.beginPath();
  fctx.arc(198, 44, 16, 0, Math.PI * 2);
  fctx.stroke();
  fctx.fillStyle = '#38bdf8';
  fctx.fillRect(190, 38, 16, 12);
  // Bold front lettering
  fctx.fillStyle = '#f97316';
  fctx.font = '900 44px system-ui, sans-serif';
  fctx.textAlign = 'center';
  fctx.fillText('STRIKE', 128, 118);
  fctx.strokeStyle = '#ffffff';
  fctx.lineWidth = 2;
  fctx.strokeText('STRIKE', 128, 118);
  const fTex = new THREE.CanvasTexture(fc);
  fTex.colorSpace = THREE.SRGBColorSpace;

  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.28),
    new THREE.MeshStandardMaterial({ map: fTex, roughness: 0.85 }),
  );
  front.position.set(0, 0.14, 0.145);
  g.add(front);

  // Back plate with player number `93`
  const bc = document.createElement('canvas');
  bc.width = 256;
  bc.height = 256;
  const bctx = bc.getContext('2d')!;
  bctx.fillStyle = '#0e5cd6';
  bctx.fillRect(0, 0, 256, 256);
  bctx.fillStyle = '#f8fafc';
  bctx.font = '800 32px system-ui, sans-serif';
  bctx.textAlign = 'center';
  bctx.fillText('PACE', 128, 56);
  bctx.fillStyle = '#f97316';
  bctx.font = '900 132px system-ui, sans-serif';
  bctx.fillText('93', 128, 198);
  bctx.strokeStyle = '#ffffff';
  bctx.lineWidth = 3;
  bctx.strokeText('93', 128, 198);
  const bTex = new THREE.CanvasTexture(bc);
  bTex.colorSpace = THREE.SRGBColorSpace;

  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(0.32, 0.34),
    new THREE.MeshStandardMaterial({ map: bTex, roughness: 0.85 }),
  );
  back.position.set(0, 0.14, -0.145);
  back.rotation.y = Math.PI;
  g.add(back);

  return g;
}

/** White triple athletic side stripes on royal-blue cricket trousers */
function buildTrouserStripe(side: -1 | 1): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.65 });
  [-0.018, 0, 0.018].forEach((oz) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.42, 0.011), mat);
    s.position.set(0.088 * side, -0.22, oz);
    g.add(s);
  });
  return g;
}

/** Crisp white spiked cricket shoe with royal-blue athletic stripes */
function buildBowlerShoe(): THREE.Group {
  const g = new THREE.Group();
  const shoeMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.42 });
  const blueMat = new THREE.MeshStandardMaterial({ color: '#0e5cd6', roughness: 0.48 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.075, 0.255), shoeMat);
  body.position.set(0, 0.0, 0.055);
  body.castShadow = true;
  g.add(body);

  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.022, 0.26), blueMat);
  sole.position.set(0, -0.036, 0.055);
  g.add(sole);

  [-0.03, 0, 0.03].forEach((oz) => {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.038, 0.012), blueMat);
    stripe.position.set(0, 0.005, 0.045 + oz);
    stripe.rotation.x = 0.35;
    g.add(stripe);
  });

  return g;
}

/**
 * REAL RIGGED FAST BOWLER — Royal-blue & saffron-orange jersey (#93), styled dark hair & beard,
 * bare forearms, triple white trouser stripes, white spiked shoes, and 4-phase fast-bowling action:
 *   1. Run-Up  2. High-Arm Delivery  3. Forward Follow-Through  4. Fist-Pump Celebration
 */
function RiggedBowler() {
  const cfg = TEAM_KIT_CONFIG.bowler;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);
  const activeClipRef = useRef('');
  const runupStartPerfRef = useRef(0);
  const prevPhaseRef = useRef('');
  const tmpEuler = useMemo(() => new THREE.Euler(), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);

  useEffect(() => {
    rig.root.updateMatrixWorld(true);
    const headMesh = buildStyledBowlerHead();
    const jersey = buildBowlerJerseyOverlay();
    const stripeLUp = buildTrouserStripe(1);
    const stripeRUp = buildTrouserStripe(-1);
    const stripeLLo = buildTrouserStripe(1);
    const stripeRLo = buildTrouserStripe(-1);
    const shoeL = buildBowlerShoe();
    const shoeR = buildBowlerShoe();

    // Warm athletic bare forearms (matching fast bowler short-sleeve jersey look!)
    const forearmMat = new THREE.MeshStandardMaterial({ color: '#a8704a', roughness: 0.56 });
    const lForeSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 6, 10), forearmMat);
    const rForeSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 6, 10), forearmMat);

    attachToBone(getBone(rig.bones, 'Head'), headMesh, [0, 0, 0]);
    attachToBone(getBone(rig.bones, 'Spine1'), jersey, [0, -0.02, 0]);
    attachToBone(getBone(rig.bones, 'LeftUpLeg'), stripeLUp, [0, 0.0, 0]);
    attachToBone(getBone(rig.bones, 'RightUpLeg'), stripeRUp, [0, 0.0, 0]);
    attachToBone(getBone(rig.bones, 'LeftLeg'), stripeLLo, [0, 0.0, 0]);
    attachToBone(getBone(rig.bones, 'RightLeg'), stripeRLo, [0, 0.0, 0]);
    attachToBone(getBone(rig.bones, 'LeftFoot'), shoeL, [0, -0.04, 0.0]);
    attachToBone(getBone(rig.bones, 'RightFoot'), shoeR, [0, -0.04, 0.0]);
    attachToBone(getBone(rig.bones, 'LeftForeArm'), lForeSleeve, [0.13, 0, 0], [0, 0, Math.PI / 2]);
    attachToBone(getBone(rig.bones, 'RightForeArm'), rForeSleeve, [-0.13, 0, 0], [0, 0, Math.PI / 2]);

    const idle = findActionByAlias(rig.actions, 'idle');
    if (idle) {
      idle.reset().play();
      activeClipRef.current = 'idle';
    }
    return () => {
      headMesh.removeFromParent();
      jersey.removeFromParent();
      stripeLUp.removeFromParent();
      stripeRUp.removeFromParent();
      stripeLLo.removeFromParent();
      stripeRLo.removeFromParent();
      shoeL.removeFromParent();
      shoeR.removeFromParent();
      lForeSleeve.removeFromParent();
      rForeSleeve.removeFromParent();
    };
  }, [rig]);

  useFrame((_state, delta) => {
    const dt = Math.min(delta, 0.05);
    const { phase, ballElapsedSec, lastOutcome } = useGameStore.getState();

    if (phase === 'runup' && prevPhaseRef.current !== 'runup') {
      runupStartPerfRef.current = performance.now();
    }
    prevPhaseRef.current = phase;

    const startZ = -18.8;
    const releaseZ = PITCH.BOWLER_CREASE_Z - 0.15;

    let desiredClip = 'idle';
    if (phase === 'runup' || (phase === 'delivery' && ballElapsedSec < 0.65)) {
      desiredClip = 'run';
    }
    if (desiredClip !== activeClipRef.current && rig.actions[desiredClip]) {
      rig.actions[activeClipRef.current]?.fadeOut(0.18);
      const next = rig.actions[desiredClip];
      next.reset().fadeIn(0.18).play();
      next.timeScale = desiredClip === 'run' ? 1.38 : 1.0;
      activeClipRef.current = desiredClip;
    }

    rig.mixer.update(dt);

    rig.root.rotation.set(0, 0, 0);
    const spine = getBone(rig.bones, 'Spine1');
    const rArm = getBone(rig.bones, 'RightArm');
    const lArm = getBone(rig.bones, 'LeftArm');
    const apply = (bone: THREE.Bone | undefined, x: number, y: number, z: number, k = 0.9) => {
      if (!bone) return;
      tmpEuler.set(x, y, z, 'YXZ');
      tmpQuat.setFromEuler(tmpEuler);
      bone.quaternion.slerp(tmpQuat, k);
    };

    if (phase === 'runup') {
      const elapsedMs = performance.now() - runupStartPerfRef.current;
      const p = Math.min(1, elapsedMs / PHYSICS.RUNUP_DURATION_MS);
      const z = startZ + (releaseZ - startZ) * p;
      const hop = p > 0.78 ? Math.sin(((p - 0.78) / 0.22) * Math.PI) * 0.28 : 0;
      rig.root.position.set(0.32, hop, z);

      // Phase 2: High vertical fast-bowling arm action & slight lean-away head coil at delivery stride!
      if (p > 0.62) {
        const w = (p - 0.62) / 0.38;
        apply(spine, 0.14 * w, -0.35 * w, -0.18 * w);
        apply(rArm, -w * Math.PI * 1.48, 0, 0.22, 0.94);
        apply(lArm, -0.5 + w * 1.45, 0, -0.65, 0.9);
      }
    } else if (phase === 'delivery') {
      // Phase 3: Explosive forward Follow-Through over bracing front leg!
      const follow = Math.min(1, ballElapsedSec / 0.58);
      rig.root.position.set(0.32, Math.max(0, (1 - follow) * 0.1), releaseZ + follow * 2.75);
      apply(spine, 0.45 * follow + 0.12, 0.28 * follow, 0.14 * follow);
      apply(rArm, -Math.PI * 1.48 - follow * 1.15, 0.35 * follow, -0.25, 0.9);
      apply(lArm, 0.75 * follow, 0, -0.55, 0.85);
    } else if (phase === 'outcome' && lastOutcome?.isWicket) {
      // Phase 4: Iconic Fist-Pump skyward wicket celebration matching reference sheet!
      rig.root.position.set(0.28, 0, -6.2);
      rig.root.rotation.set(0, -0.22, 0);
      apply(spine, -0.14, 0.15, 0);
      apply(rArm, -0.25, 0, -1.95, 0.92); // high fist pump!
      apply(lArm, 0.18, 0, 0.85, 0.88);
    } else {
      rig.root.position.set(0.32, 0, startZ);
    }

    rig.root.updateMatrixWorld(true);
    const hand = getBone(rig.bones, 'RightHand');
    if (hand) {
      hand.getWorldPosition(liveRigState.bowlerHandWorld);
    }
  });

  return <primitive object={rig.root} />;
}

/** REAL RIGGED WICKETKEEPER positioned cleanly behind/beside stumps out of the main camera sightline! */
function RiggedWicketKeeper() {
  const cfg = TEAM_KIT_CONFIG.keeper;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);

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
    const { phase, lastOutcome } = useGameStore.getState();
    rig.mixer.update(Math.min(delta, 0.05));
    // Standing slightly wider & further back keeps camera sightline 100% clear!
    const z = phase === 'outcome' && lastOutcome?.wicketType === 'stumped' ? PITCH.STRIKER_STUMPS_Z + 1.05 : PITCH.STRIKER_STUMPS_Z + 3.2;
    rig.root.position.set(0.62, 0, z);
    rig.root.rotation.set(0, Math.PI, 0);
  });

  return <primitive object={rig.root} />;
}

/** REAL RIGGED FIELDER with live `run` clip when chasing balls! */
function RiggedFielder({ homeX, homeZ, index }: { homeX: number; homeZ: number; index: number }) {
  const cfg = TEAM_KIT_CONFIG.fielder;
  const rig = useRiggedHuman(cfg.kitColor, cfg.trimColor, cfg.url);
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

    let targetX = homeX;
    let targetZ = homeZ;
    let speed = 5.5;
    let catching = false;

    if (phase === 'ball_in_play' && lastOutcome?.contact) {
      const lp = lastOutcome.landingPos;
      const d = Math.hypot(lp.x - homeX, lp.z - homeZ);
      if (lastOutcome.caughtByFielderIndex === index || d < 24) {
        targetX = lp.x;
        targetZ = lp.z;
        speed = lastOutcome.caughtByFielderIndex === index ? 11.5 : 8.5;
        catching = lastOutcome.caughtByFielderIndex === index;
      }
    }

    const dx = targetX - posRef.current.x;
    const dz = targetZ - posRef.current.z;
    const dist = Math.hypot(dx, dz);

    let desired = 'idle';
    if (dist > 0.4) {
      desired = 'run';
      const step = Math.min(dist, speed * dt);
      posRef.current.x += (dx / dist) * step;
      posRef.current.z += (dz / dist) * step;
      rig.root.rotation.y = Math.atan2(dx, dz);
    } else {
      desired = catching ? 'agree' : 'idle';
      rig.root.rotation.y = Math.atan2(-posRef.current.x, PITCH.STRIKER_CREASE_Z - posRef.current.z);
    }

    if (desired !== clipRef.current && rig.actions[desired]) {
      rig.actions[clipRef.current]?.fadeOut(0.2);
      rig.actions[desired].reset().fadeIn(0.2).play();
      clipRef.current = desired;
    }

    rig.mixer.update(dt);
    rig.root.position.set(posRef.current.x, 0, posRef.current.z);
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
      <RiggedBowler />
      <RiggedUmpire />
      <RiggedWicketKeeper />
      {FIELDER_SPOTS.map((f, i) => (
        <RiggedFielder key={f.name} homeX={f.x} homeZ={f.z} index={i} />
      ))}
    </group>
  );
}

useGLTF.preload(XBOT_URL);
