import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useGameStore } from '../../stores/gameStore';
import { batPose } from '@creasestrike/shared';
import { liveMatch } from '../match/liveMatch';
import { liveRigState } from './liveRigState';

/** High-resolution English willow texture with subtle grain + original STRIKE X / CS back graphic */
function createBatFaceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;

  // Rich English willow wood tone
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#c8a675');
  grad.addColorStop(0.2, '#e2c496');
  grad.addColorStop(0.5, '#ebd1a8');
  grad.addColorStop(0.8, '#e2c496');
  grad.addColorStop(1, '#c8a675');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 1024);

  // Authentic vertical wood grain lines
  for (let i = 0; i < 64; i++) {
    const x = (i / 64) * 512 + (Math.random() - 0.5) * 4;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(130,90,46,0.22)' : 'rgba(170,126,68,0.12)';
    ctx.fillRect(x, 0, 2 + Math.random() * 2, 1024);
  }

  // Slight natural ball impact scuff marks near sweet spot
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = 'rgba(135,28,28,0.14)';
    ctx.beginPath();
    ctx.arc(170 + Math.random() * 170, 560 + Math.random() * 240, 14 + Math.random() * 12, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Dramatic modern carbon/cyan/white embossed back sticker (original CreaseStrike design) */
function createBatBackTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;

  // Base willow wood around sticker edges
  ctx.fillStyle = '#d9ba8b';
  ctx.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 56; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130,90,46,0.18)' : 'rgba(255,244,218,0.1)';
    ctx.fillRect((i / 56) * 512, 0, 2, 1024);
  }

  // Diagonal matte carbon black center band
  ctx.fillStyle = '#181c22';
  ctx.beginPath();
  ctx.moveTo(58, 250);
  ctx.lineTo(454, 150);
  ctx.lineTo(468, 990);
  ctx.lineTo(44, 990);
  ctx.closePath();
  ctx.fill();

  // Subtle woven carbon mesh dots
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 260; y < 980; y += 12) {
    for (let x = 60; x < 450; x += 12) {
      ctx.fillRect(x + ((y / 12) % 2) * 5, y, 4, 4);
    }
  }

  // Electric sky-cyan V-wing graphics (original!)
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(100, 120);
  ctx.lineTo(256, 260);
  ctx.lineTo(412, 120);
  ctx.stroke();

  ctx.strokeStyle = '#0ea5e9';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(115, 290);
  ctx.lineTo(256, 175);
  ctx.lineTo(397, 290);
  ctx.stroke();

  // Vertical crisp side rail accent
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(66, 360, 12, 460);
  ctx.fillRect(434, 360, 12, 460);

  // Original bold vertical wordmark
  ctx.save();
  ctx.translate(256, 625);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '900 108px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('STRIKE', 0, -2);
  ctx.restore();

  // Small crisp CS crest emblem
  ctx.fillStyle = '#0ea5e9';
  ctx.beginPath();
  ctx.arc(256, 385, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CS', 256, 386);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Rubber grip ring texture for realistic ribbed handle */
function createGripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 64, 256);
  for (let y = 0; y < 256; y += 10) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, y, 64, 4);
    ctx.fillStyle = '#38bdf8';
    if (y > 200) ctx.fillRect(0, y, 64, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Detailed First-Person Cricket Bat Viewmodel locked to the player's eye camera.
 * Positioned naturally in the lower-right foreground (or lower-left for left-handers),
 * sweeps dynamically across the crease for every cricket shot, and updates live world
 * blade coordinates (`liveRigState.batHandleWorld` / `batToeWorld`) for collision detection!
 */
export function FirstPersonBat() {
  const { camera } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const swingGroupRef = useRef<THREE.Group>(null);
  const handleAnchorRef = useRef<THREE.Object3D>(null);
  const toeAnchorRef = useRef<THREE.Object3D>(null);

  const handedness = useGameStore((s) => s.settings.handedness);
  const sign = handedness === 'right' ? 1 : -1;

  const faceTex = useMemo(() => createBatFaceTexture(), []);
  const backTex = useMemo(() => createBatBackTexture(), []);
  const gripTex = useMemo(() => createGripTexture(), []);

  useEffect(
    () => () => {
      faceTex.dispose();
      backTex.dispose();
      gripTex.dispose();
    },
    [faceTex, backTex, gripTex],
  );

  // Reusable math objects for zero-GC 60 FPS frame updates
  const world = useMemo(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3(), m: new THREE.Matrix4(), restQuat: new THREE.Quaternion() }), []);
  const tmpQuat = useMemo(() => new THREE.Quaternion(), []);

  useFrame((state) => {
    const root = rootRef.current;
    const sg = swingGroupRef.current;
    if (!root || !sg) return;

    const { phase, activeSwing } = useGameStore.getState();
    const t = state.clock.elapsedTime;

    // Hide bat cleanly during the orbiting main menu if desired — OR keep it subtly lowered for hero vibe
    const isMenu = phase === 'menu' || phase === 'connecting';
    root.visible = !isMenu && !liveMatch.lookingBack && !liveMatch.watchingUmpire && !liveMatch.drawnIn;
    if (isMenu) return;

    // Lock root directly to camera world transform (true FPS viewmodel!)
    root.position.copy(camera.position);
    root.quaternion.copy(camera.quaternion);

    // Resting stance framing matches reference image closely:
    // Upright sculpted cricket bat in lower-right foreground, blade facing player's view showing rich STRIKE sticker!
    const breathY = Math.sin(t * 2.4) * 0.008;
    const breathRotZ = Math.sin(t * 1.9) * 0.012;
    let posX = 0.36 * sign;
    let posY = -0.3 + breathY;
    let posZ = -0.82;
    let rotX = -0.18;
    let rotY = 0.24 * sign;
    let rotZ = 0.1 * sign + breathRotZ;

    // Subtle anticipation tap during bowler run-up & delivery
    if (phase === 'runup' || phase === 'delivery') {
      const lift = Math.max(0, Math.sin(t * 5.2)) * 0.025;
      posY += lift;
      rotX -= 0.05;
    }

    let swingActive = false;
    let swingProg = 0;

    // A practice swish in the run-up has no ball to meet, so it stays a camera-space flourish
    const plan = liveMatch.ball?.swing ?? null;
    if (activeSwing && !plan) {
      const elapsed = (performance.now() - activeSwing.triggeredAt) / 1000;
      const dur = 0.56;
      if (elapsed < dur) {
        const p = elapsed / dur;
        swingProg = p;
        swingActive = p >= 0.04 && p <= 0.52;
        // Fast explosive downswing (0 -> 0.32), smooth follow-through hold (0.32 -> 1.0)
        const c = p < 0.32 ? Math.sin((p / 0.32) * (Math.PI / 2)) : 1 - Math.pow((p - 0.32) / 0.68, 2) * 0.35;
        const dir = activeSwing.event.direction;
        const angRad = (activeSwing.event.angleDeg * Math.PI) / 180;

        if (dir === 'down' || activeSwing.event.intensity < 0.28) {
          // Firm forward defensive block
          posX = 0.08 * sign;
          posY = -0.26;
          posZ = -0.78 - c * 0.22;
          rotX = -0.45 * c;
          rotY = 0.0;
          rotZ = 0.04 * sign;
        } else if (dir === 'pull' || activeSwing.event.angleDeg < -22) {
          // Horizontal powerful pull/hook whipping right-to-left across screen!
          posX = (0.36 - c * 0.92) * sign;
          posY = -0.1 + c * 0.16;
          posZ = -0.72 - Math.sin(c * Math.PI) * 0.22;
          rotX = -0.65 * c;
          rotY = -0.8 * c * sign;
          rotZ = (0.25 + c * 1.38) * sign;
        } else if (dir === 'cut' || dir === 'late_cut') {
          // Sharp off-side horizontal slash
          posX = (0.28 + c * 0.48) * sign;
          posY = -0.18 + c * 0.08;
          posZ = -0.72 - Math.sin(c * Math.PI) * 0.16;
          rotX = -0.5 * c;
          rotY = 0.72 * c * sign;
          rotZ = (-0.2 - c * 1.05) * sign;
        } else if (dir === 'up' || activeSwing.event.elevationDeg > 28) {
          // Massive lofted slog swinging low-to-high across the pitch!
          posX = (0.34 - c * 0.56) * sign;
          posY = -0.42 + c * 0.52;
          posZ = -0.7 - Math.sin(c * Math.PI) * 0.34;
          rotX = 0.3 - c * 1.55;
          rotY = angRad * 0.6 * c;
          rotZ = (0.18 + c * 0.7) * sign;
        } else {
          // Classic straight / cover / off / on drive sweeping down through the line of the ball
          posX = (0.34 - c * 0.42 + Math.sin(angRad) * 0.35 * c) * sign;
          posY = -0.36 + c * 0.28;
          posZ = -0.72 - Math.sin(c * Math.PI) * 0.28;
          rotX = 0.15 - c * 1.25;
          rotY = angRad * 0.55 * c;
          rotZ = (0.1 + c * 0.35) * sign;
        }
      }
    }

    sg.position.set(posX, posY, posZ);
    sg.rotation.set(rotX, rotY, rotZ);
    sg.scale.setScalar(0.68);

    // Playing a stroke: put the bat exactly where the simulation has it, so the visible blade is what meets the ball
    if (plan && liveMatch.ball) {
      const now = liveMatch.ball.time;
      const into = THREE.MathUtils.smoothstep(now, plan.pressedAt, Math.max(plan.pressedAt + 0.02, plan.hitAt - 0.035));
      const outOf = THREE.MathUtils.smoothstep(now, plan.hitAt + 0.28, plan.hitAt + 0.75);
      const w = into * (1 - outOf);
      swingActive = w > 0.5;
      swingProg = w;
      if (w > 0) {
        const pose = batPose(plan, now);
        const side = liveMatch.side;
        world.y.set(-pose.toToe.x * side, -pose.toToe.y, -pose.toToe.z);
        world.z.set(-pose.face.x * side, -pose.face.y, -pose.face.z);
        world.x.crossVectors(world.y, world.z);
        world.quat.setFromRotationMatrix(world.m.makeBasis(world.x, world.y, world.z));
        // the sweet spot is 4 cm below the middle of this mesh
        world.pos.set(pose.sweet.x * side, pose.sweet.y, pose.sweet.z).addScaledVector(world.y, 0.04);
        // express it relative to the camera, which the group follows
        world.restQuat.copy(root.quaternion).invert();
        world.pos.sub(root.position).applyQuaternion(world.restQuat);
        world.quat.premultiply(world.restQuat);
        sg.position.lerp(world.pos, w);
        sg.quaternion.slerp(world.quat, w);
        sg.scale.setScalar(0.68 + 0.32 * w);
      }
    }

    // Export real world-space blade coordinates for swept bat-ball collision telemetry!
    root.updateMatrixWorld(true);
    if (handleAnchorRef.current && toeAnchorRef.current) {
      handleAnchorRef.current.getWorldPosition(liveRigState.batHandleWorld);
      toeAnchorRef.current.getWorldPosition(liveRigState.batToeWorld);
      liveRigState.batFaceNormal.set(0, 0, -1).applyQuaternion(sg.getWorldQuaternion(tmpQuat));
      liveRigState.batSwingActive = swingActive;
      liveRigState.batSwingProgress = swingProg;
    }
  });

  // Materials array for BoxGeometry (+X, -X, +Y, -Y, +Z back facing player, -Z front hitting ball)
  const edgeMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#c8a675', roughness: 0.5, metalness: 0.03 }),
    [],
  );
  const faceMat = useMemo(
    () => new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.42, metalness: 0.05 }),
    [faceTex],
  );
  const backMat = useMemo(
    () => new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.36, metalness: 0.14 }),
    [backTex],
  );
  useEffect(
    () => () => {
      edgeMat.dispose();
      faceMat.dispose();
      backMat.dispose();
    },
    [edgeMat, faceMat, backMat],
  );

  return (
    <group ref={rootRef}>
      <group ref={swingGroupRef} position={[0.36, -0.3, -0.82]} scale={0.68}>
        {/* Detailed English Willow Blade (+Z faces camera showing STRIKE sticker, -Z faces bowler!) */}
        <mesh position={[0, 0.02, 0]} material={[edgeMat, edgeMat, edgeMat, edgeMat, backMat, faceMat]} castShadow>
          <boxGeometry args={[0.135, 0.62, 0.044]} />
        </mesh>

        {/* Sculpted thick back spine ridge */}
        <mesh position={[0, 0.01, 0.026]}>
          <boxGeometry args={[0.048, 0.54, 0.018]} />
          <meshStandardMaterial color="#1f2937" roughness={0.38} metalness={0.22} />
        </mesh>

        {/* Sleek beveled wooden shoulder */}
        <mesh position={[0, 0.355, 0]}>
          <boxGeometry args={[0.088, 0.06, 0.038]} />
          <meshStandardMaterial color="#d8b989" roughness={0.48} />
        </mesh>

        {/* Rounded toe guard */}
        <mesh position={[0, -0.295, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.022, 0.022, 0.132, 10]} />
          <meshStandardMaterial color="#1e293b" roughness={0.6} />
        </mesh>

        {/* Black ribbed rubber handle */}
        <mesh position={[0, 0.54, 0]}>
          <cylinderGeometry args={[0.021, 0.023, 0.32, 14]} />
          <meshStandardMaterial map={gripTex} roughness={0.86} />
        </mesh>

        {/* Exact world-space collision anchors along the blade */}
        <object3D ref={handleAnchorRef} position={[0, 0.28, 0]} />
        <object3D ref={toeAnchorRef} position={[0, -0.3, 0]} />
      </group>
    </group>
  );
}
