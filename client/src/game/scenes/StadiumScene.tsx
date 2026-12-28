import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { PITCH, STADIUM_BRANDS, formatOvers, type GraphicsQuality, type LightingPreset } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';

const CROWD_COUNT_BY_QUALITY: Record<GraphicsQuality, number> = {
  low: 900,
  medium: 1900,
  high: 3200,
  ultra: 4200,
};

function createSkyTexture(preset: LightingPreset): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  if (preset === 'day') {
    g.addColorStop(0, '#1e5ba8');
    g.addColorStop(0.32, '#4a90d9');
    g.addColorStop(0.56, '#a5d2f2');
    g.addColorStop(0.66, '#dceef9');
    g.addColorStop(1, '#315236');
  } else if (preset === 'golden') {
    g.addColorStop(0, '#193b70');
    g.addColorStop(0.28, '#3f76b5');
    g.addColorStop(0.5, '#9ec4e3');
    g.addColorStop(0.61, '#f4d3a1');
    g.addColorStop(0.67, '#e8be8a');
    g.addColorStop(1, '#264227');
  } else {
    g.addColorStop(0, '#040916');
    g.addColorStop(0.4, '#091830');
    g.addColorStop(0.62, '#142c4d');
    g.addColorStop(1, '#08180d');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Lush high-resolution checkerboard cross-cut mowing stadium turf */
function createOutfieldTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  // Rich base emerald-green stadium grass
  ctx.fillStyle = '#2d7a2b';
  ctx.fillRect(0, 0, size, size);

  // Classic international cross-hatched checkerboard mowing stripes
  const stripes = 18;
  const sw = size / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(98, 178, 56, 0.34)' : 'rgba(20, 72, 24, 0.25)';
    ctx.fillRect(i * sw, 0, sw, size);
  }
  for (let j = 0; j < stripes; j++) {
    ctx.fillStyle = j % 2 === 0 ? 'rgba(130, 198, 72, 0.22)' : 'rgba(16, 60, 20, 0.22)';
    ctx.fillRect(0, j * sw, size, sw);
  }

  // Slight natural sun warmth near center square
  const rad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size * 0.5);
  rad.addColorStop(0, 'rgba(164, 212, 92, 0.14)');
  rad.addColorStop(0.7, 'rgba(30, 90, 30, 0.04)');
  rad.addColorStop(1, 'rgba(14, 42, 16, 0.3)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Painted sponsor ground logos (original CreaseStrike marks matching aerial reference)
  ctx.save();
  ctx.globalAlpha = 0.72;
  const drawMat = (cx: number, cy: number, color: string, label: string, rot = 0) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = color;
    ctx.fillRect(-48, -18, 96, 36);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(-44, -14, 88, 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);
    ctx.restore();
  };
  drawMat(size * 0.31, size * 0.76, '#059669', 'STRIKER', 0.35);
  drawMat(size * 0.69, size * 0.76, '#0284c7', 'APEX', -0.35);
  drawMat(size * 0.31, size * 0.24, '#0284c7', 'VELOCITY', -0.35);
  drawMat(size * 0.69, size * 0.24, '#059669', 'CREASESTRIKE', 0.35);
  ctx.restore();

  // Organic fine blade variation
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(210, 240, 140, 0.08)' : 'rgba(12, 48, 12, 0.1)';
    ctx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 9000; i++) {
    const shade = 100 + Math.floor(Math.random() * 56);
    bctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    bctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = 4;
  return { map, bump };
}

/** Realistic sandy-clay international cricket pitch with footmarks, chalky creases & grass edges */
function createPitchTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 512;
  const h = 1536;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 768;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 768);

  // Feathered grass apron border into rolled clay
  const edgeGrad = ctx.createLinearGradient(0, 0, w, 0);
  edgeGrad.addColorStop(0, '#4f8636');
  edgeGrad.addColorStop(0.06, '#a49b6c');
  edgeGrad.addColorStop(0.14, '#cbb185');
  edgeGrad.addColorStop(0.5, '#d8c196');
  edgeGrad.addColorStop(0.86, '#cbb185');
  edgeGrad.addColorStop(0.94, '#a49b6c');
  edgeGrad.addColorStop(1, '#4f8636');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle green grass tinge across the rolled pitch length (realistic Test strip)
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0, 'rgba(90, 120, 62, 0.25)');
  vGrad.addColorStop(0.18, 'rgba(205, 178, 132, 0.1)');
  vGrad.addColorStop(0.5, 'rgba(220, 196, 148, 0.08)');
  vGrad.addColorStop(0.82, 'rgba(205, 178, 132, 0.1)');
  vGrad.addColorStop(1, 'rgba(90, 120, 62, 0.25)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Worn bowler landing footmarks & batting guard scuffs
  const drawWear = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, `rgba(116, 86, 52, ${alpha})`);
    g.addColorStop(0.6, `rgba(146, 114, 72, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(146, 114, 72, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(rx, ry), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWear(w * 0.58, h * 0.14, 52, 95, 0.42);
  drawWear(w * 0.42, h * 0.14, 34, 72, 0.25);
  drawWear(w * 0.48, h * 0.87, 56, 86, 0.38);
  drawWear(w * 0.5, h * 0.65, 38, 65, 0.14); // good-length bounce patch

  // Fine compacted earth texture, tiny cracks, grass wisps
  for (let i = 0; i < 9500; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const isEdge = x < 48 || x > w - 48;
    if (isEdge) {
      ctx.fillStyle = Math.random() > 0.35 ? 'rgba(62, 128, 38, 0.55)' : 'rgba(160, 146, 98, 0.3)';
    } else {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(98, 72, 42, 0.18)' : 'rgba(248, 236, 206, 0.2)';
    }
    ctx.fillRect(x, y, Math.random() > 0.85 ? 3 : 2, Math.random() > 0.85 ? 4 : 2);
  }

  // Authentic soft organic dried clay pitch cracks
  ctx.strokeStyle = 'rgba(92, 68, 42, 0.22)';
  ctx.lineWidth = 1.25;
  bctx.strokeStyle = 'rgba(58, 58, 58, 0.45)';
  bctx.lineWidth = 1.3;
  for (let cIdx = 0; cIdx < 85; cIdx++) {
    let cx = 56 + Math.random() * (w - 112);
    let cy = 60 + Math.random() * (h - 120);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    bctx.beginPath();
    bctx.moveTo(cx * 0.5, cy * 0.5);
    const segs = 3 + Math.floor(Math.random() * 4);
    for (let s = 0; s < segs; s++) {
      cx += (Math.random() - 0.5) * 28;
      cy += (Math.random() - 0.5) * 34;
      ctx.lineTo(cx, cy);
      bctx.lineTo(cx * 0.5, cy * 0.5);
    }
    ctx.stroke();
    bctx.stroke();
  }

  for (let i = 0; i < 5000; i++) {
    const s = 92 + Math.floor(Math.random() * 72);
    bctx.fillStyle = `rgb(${s},${s},${s})`;
    bctx.fillRect(Math.random() * 256, Math.random() * 768, 2, 2);
  }

  // Chalky crisp white crease lines (authentic textured edges)
  const toY = (z: number) => ((z + 11.6) / 23.2) * h;
  const drawChalkLine = (x1: number, y1: number, x2: number, y2: number, thickness = 7) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    if (y1 === y2) ctx.fillRect(x1, y1 - thickness / 2, x2 - x1, thickness);
    else ctx.fillRect(x1 - thickness / 2, y1, thickness, y2 - y1);
    // Subtle chalk speckles
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let i = 0; i < 28; i++) {
      const px = x1 + Math.random() * (x2 - x1);
      const py = y1 + Math.random() * (y2 - y1);
      ctx.fillRect(px - 2, py - 2, 4, 4);
    }
  };

  const drawEndCrease = (stumpZ: number, poppingZ: number) => {
    const sy = toY(stumpZ);
    const py = toY(poppingZ);
    // Bowling crease
    drawChalkLine(w * 0.14, sy, w * 0.86, sy, 8);
    // Popping crease (extends wide)
    drawChalkLine(w * 0.02, py, w * 0.98, py, 9);
    // Return creases
    const minY = Math.min(sy, py) - 24;
    const maxY = Math.max(sy, py) + 28;
    drawChalkLine(w * 0.14, minY, w * 0.14, maxY, 7);
    drawChalkLine(w * 0.86, minY, w * 0.86, maxY, 7);
    // Wide guideline marks inside popping crease
    const wideLeft = w * 0.21;
    const wideRight = w * 0.79;
    drawChalkLine(wideLeft, Math.min(sy, py), wideLeft, Math.max(sy, py), 5);
    drawChalkLine(wideRight, Math.min(sy, py), wideRight, Math.max(sy, py), 5);
  };
  drawEndCrease(-PITCH.STRIKER_STUMPS_Z, -PITCH.STRIKER_CREASE_Z);
  drawEndCrease(PITCH.STRIKER_STUMPS_Z, PITCH.STRIKER_CREASE_Z);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = 4;
  return { map, bump };
}

function createAdBoardTexture(): THREE.CanvasTexture {
  const w = 2048;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const palettes = [
    ['#047857', '#ecfdf5'],
    ['#0f172a', '#fbbf24'],
    ['#0369a1', '#e0f2fe'],
    ['#be123c', '#ffe4e6'],
    ['#065f46', '#6ee7b7'],
    ['#1e293b', '#38bdf8'],
  ];

  const segW = w / STADIUM_BRANDS.length;
  STADIUM_BRANDS.forEach((brand, i) => {
    const [bg, accent] = palettes[i % palettes.length];
    ctx.fillStyle = bg;
    ctx.fillRect(i * segW, 0, segW, h);
    ctx.fillStyle = accent;
    ctx.fillRect(i * segW, 0, segW, 7);
    ctx.fillRect(i * segW, h - 7, segW, 7);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(brand, i * segW + segW / 2, h / 2 + 2);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  // Negative X repeat fixes mirrored text when viewed on THREE.BackSide of perimeter cylinder!
  tex.repeat.set(-3, 1);
  return tex;
}

function StadiumJumbotron() {
  const score = useGameStore((s) => s.score);
  const lastOutcome = useGameStore((s) => s.lastOutcome);
  const phase = useGameStore((s) => s.phase);

  const canvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 256;
    return c;
  }, []);

  const texture = useMemo(() => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [canvas]);

  useEffect(() => {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#071122';
    ctx.fillRect(0, 0, 640, 256);

    const grad = ctx.createLinearGradient(0, 0, 640, 0);
    grad.addColorStop(0, '#10b981');
    grad.addColorStop(0.5, '#f5b301');
    grad.addColorStop(1, '#10b981');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 640, 12);
    ctx.fillRect(0, 244, 640, 12);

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

  return (
    <group position={[0, 14.5, -67.5]}>
      <mesh position={[-10.5, -7.5, -1.2]}>
        <boxGeometry args={[1.2, 15, 1.2]} />
        <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[10.5, -7.5, -1.2]}>
        <boxGeometry args={[1.2, 15, 1.2]} />
        <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0, -0.5]}>
        <boxGeometry args={[25, 10.6, 1.2]} />
        <meshStandardMaterial color="#0f172a" metalness={0.65} roughness={0.38} />
      </mesh>
      <mesh position={[0, 0, 0.16]}>
        <planeGeometry args={[23.2, 9.2]} />
        <meshBasicMaterial map={texture} />
      </mesh>
    </group>
  );
}

function createRibbonTexture(label1: string, label2: string): THREE.CanvasTexture {
  const w = 1024;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#0284c7');
  g.addColorStop(0.5, '#0ea5e9');
  g.addColorStop(1, '#0284c7');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label1, w * 0.25, h / 2 + 1);
  ctx.fillText(label2, w * 0.75, h / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(-4, 1);
  return t;
}

/** Multi-part densely packed spectator crowd (torso + head, rich yellow/blue/team palette!) */
function InstancedCrowd({ quality }: { quality: GraphicsQuality }) {
  const count = CROWD_COUNT_BY_QUALITY[quality];
  const torsoRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);
  const phase = useGameStore((s) => s.phase);
  const lastOutcome = useGameStore((s) => s.lastOutcome);

  const meta = useMemo(() => {
    const arr: {
      x: number;
      y: number;
      z: number;
      yaw: number;
      phase: number;
      shirtColor: THREE.Color;
      skinColor: THREE.Color;
    }[] = [];
    // Authentic packed stadium fan jersey mix (heavy gold/yellow + navy/white/red accents matching reference!)
    const shirts = [
      '#facc15', '#eab308', '#f8fafc', '#0f172a', '#facc15',
      '#fde047', '#0284c7', '#dc2626', '#f8fafc', '#334155', '#fbbf24',
    ];
    const skins = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#f6d5b0'];
    const rows = 9;
    for (let i = 0; i < count; i++) {
      const row = i % rows;
      const tier = Math.floor(row / 3);
      const angle = ((i * 0.6180339887) % 1) * Math.PI * 2;
      const sector = (angle * 180) / Math.PI;
      if (sector % 36 < 1.5) continue;

      const r = 70.6 + row * 0.48 + tier * 0.1;
      const y = 1.9 + row * 0.46;
      arr.push({
        x: Math.sin(angle) * r,
        y,
        z: Math.cos(angle) * r,
        yaw: angle + Math.PI,
        phase: Math.random() * Math.PI * 2,
        shirtColor: new THREE.Color(shirts[(i * 7) % shirts.length]),
        skinColor: new THREE.Color(skins[i % skins.length]),
      });
    }
    return arr;
  }, [count]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    const torso = torsoRef.current;
    const head = headRef.current;
    if (!torso || !head) return;
    meta.forEach((m, i) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(0, m.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      torso.setMatrixAt(i, dummy.matrix);
      torso.setColorAt(i, m.shirtColor);

      dummy.position.set(m.x, m.y + 0.62, m.z);
      dummy.updateMatrix();
      head.setMatrixAt(i, dummy.matrix);
      head.setColorAt(i, m.skinColor);
    });
    torso.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
    if (torso.instanceColor) torso.instanceColor.needsUpdate = true;
    if (head.instanceColor) head.instanceColor.needsUpdate = true;
  }, [meta, dummy]);

  useFrame((state) => {
    const torso = torsoRef.current;
    const head = headRef.current;
    if (!torso || !head) return;
    const t = state.clock.elapsedTime;
    const excited =
      (phase === 'ball_in_play' || phase === 'outcome') &&
      (lastOutcome?.isSix || lastOutcome?.isBoundary || lastOutcome?.isWicket);
    const amp = excited ? 0.58 : 0.05;
    const freq = excited ? 9.8 : 1.7;
    const stride = excited ? 3 : 8;
    const offset = Math.floor(t * 60) % stride;

    for (let i = offset; i < meta.length; i += stride) {
      const m = meta[i];
      const lift = Math.abs(Math.sin(t * freq + m.phase)) * amp;
      dummy.position.set(m.x, m.y + lift, m.z);
      dummy.rotation.set(0, m.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      torso.setMatrixAt(i, dummy.matrix);

      dummy.position.set(m.x, m.y + 0.62 + lift, m.z);
      dummy.updateMatrix();
      head.setMatrixAt(i, dummy.matrix);
    }
    torso.instanceMatrix.needsUpdate = true;
    head.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={torsoRef} args={[undefined, undefined, meta.length]} frustumCulled={false}>
        <boxGeometry args={[0.58, 0.72, 0.32]} />
        <meshStandardMaterial roughness={0.85} metalness={0.02} />
      </instancedMesh>
      <instancedMesh ref={headRef} args={[undefined, undefined, meta.length]} frustumCulled={false}>
        <sphereGeometry args={[0.21, 6, 6]} />
        <meshStandardMaterial roughness={0.78} metalness={0.02} />
      </instancedMesh>
    </group>
  );
}

/** Architectural cantilevered roof canopy ribs inspired by aerial international bowl */
function StadiumArchitecture() {
  const ribbonLower = useMemo(() => createRibbonTexture('THE FINAL OVERS', 'CREASESTRIKE'), []);
  const ribbonUpper = useMemo(() => createRibbonTexture('CREASESTRIKE CUP', 'STRIKER PRO'), []);
  useEffect(
    () => () => {
      ribbonLower.dispose();
      ribbonUpper.dispose();
    },
    [ribbonLower, ribbonUpper],
  );

  const ribs = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < 36; i++) {
      arr.push((i / 36) * 360);
    }
    return arr;
  }, []);

  return (
    <group>
      {/* Lower bright cyan boundary fence skirt */}
      <mesh position={[0, 0.95, 0]}>
        <cylinderGeometry args={[70.8, 70.8, 1.9, 72, 1, true]} />
        <meshStandardMaterial color="#0284c7" roughness={0.55} side={THREE.BackSide} />
      </mesh>
      {/* Lower concourse concrete apron & seating tiers */}
      <mesh position={[0, 3.6, 0]}>
        <cylinderGeometry args={[75.5, 71.0, 5.2, 72, 1, true]} />
        <meshStandardMaterial color="#1e293b" roughness={0.92} side={THREE.BackSide} />
      </mesh>
      {/* Electric-blue glowing mid-tier LED fascia ribbon */}
      <mesh position={[0, 6.8, 0]}>
        <cylinderGeometry args={[75.2, 75.2, 1.85, 72, 1, true]} />
        <meshBasicMaterial map={ribbonLower} side={THREE.BackSide} />
      </mesh>
      {/* Second concrete/glass hospitality tier */}
      <mesh position={[0, 10.2, 0]}>
        <cylinderGeometry args={[80.5, 75.8, 5.2, 72, 1, true]} />
        <meshStandardMaterial color="#334155" roughness={0.85} side={THREE.BackSide} />
      </mesh>
      {/* Upper electric-blue LED fascia ribbon */}
      <mesh position={[0, 13.5, 0]}>
        <cylinderGeometry args={[79.8, 79.8, 1.85, 72, 1, true]} />
        <meshBasicMaterial map={ribbonUpper} side={THREE.BackSide} />
      </mesh>
      {/* Warm gold/wood-slat upper stand matching reference image! */}
      <mesh position={[0, 17.5, 0]}>
        <cylinderGeometry args={[86.5, 80.5, 6.4, 72, 1, true]} />
        <meshStandardMaterial color="#a17f3c" roughness={0.88} side={THREE.BackSide} />
      </mesh>

      {/* Crisp white balcony fascia bands separating tiers */}
      <mesh position={[0, 12.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[79.8, 0.32, 6, 72]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.45} metalness={0.25} />
      </mesh>

      {/* Sweeping dark roof overhang */}
      <mesh position={[0, 21.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[71.5, 89.5, 72]} />
        <meshStandardMaterial color="#1f2937" roughness={0.7} metalness={0.3} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 20.8, 0]}>
        <cylinderGeometry args={[73.0, 71.8, 1.8, 72, 1, true]} />
        <meshStandardMaterial color="#334155" roughness={0.7} side={THREE.BackSide} />
      </mesh>

      {/* 36 Radial steel roof ribs */}
      {ribs.map((deg) => {
        const rad = (deg * Math.PI) / 180;
        const rx = Math.sin(rad) * 80.5;
        const rz = Math.cos(rad) * 80.5;
        return (
          <mesh key={deg} position={[rx, 21.1, rz]} rotation={[0, rad, 0]}>
            <boxGeometry args={[0.7, 0.8, 18]} />
            <meshStandardMaterial color="#475569" metalness={0.68} roughness={0.38} />
          </mesh>
        );
      })}
    </group>
  );
}

function FloodlightTower({ angleDeg, night }: { angleDeg: number; night: boolean }) {
  const rad = (angleDeg * Math.PI) / 180;
  const r = 96;
  const x = Math.sin(rad) * r;
  const z = Math.cos(rad) * r;
  return (
    <group position={[x, 0, z]} rotation={[0, rad + Math.PI, 0]}>
      <mesh position={[0, 22, 0]}>
        <cylinderGeometry args={[0.75, 1.9, 44, 8]} />
        <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.34} />
      </mesh>
      <group position={[0, 44.5, 1.2]} rotation={[0.38, 0, 0]}>
        <mesh>
          <boxGeometry args={[13.5, 6.6, 1.4]} />
          <meshStandardMaterial color="#1e293b" metalness={0.65} roughness={0.38} />
        </mesh>
        <mesh position={[0, 0, 0.72]}>
          <planeGeometry args={[12.4, 5.6]} />
          <meshBasicMaterial color={night ? '#fffbeb' : '#f1f5f9'} />
        </mesh>
        {night && (
          <mesh position={[0, 0, 0.9]}>
            <planeGeometry args={[20, 12]} />
            <meshBasicMaterial color="#fef3c7" transparent opacity={0.22} depthWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  );
}

function OuterCitySkyline() {
  const blocks = useMemo(() => {
    const arr: { x: number; z: number; w: number; h: number; d: number; c: string }[] = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const dist = 128 + (i % 5) * 14;
      const h = 14 + ((i * 19) % 34);
      arr.push({
        x: Math.sin(a) * dist,
        z: Math.cos(a) * dist,
        w: 9 + (i % 4) * 4,
        h,
        d: 9 + ((i * 3) % 4) * 3,
        c: i % 2 === 0 ? '#64748b' : '#475569',
      });
    }
    return arr;
  }, []);

  return (
    <group>
      {/* Distant green city/park ground plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.18, 0]}>
        <ringGeometry args={[86, 220, 48]} />
        <meshStandardMaterial color="#1e4422" roughness={1} />
      </mesh>
      {blocks.map((b, i) => (
        <mesh key={i} position={[b.x, b.h / 2 - 2, b.z]}>
          <boxGeometry args={[b.w, b.h, b.d]} />
          <meshStandardMaterial color={b.c} roughness={0.85} />
        </mesh>
      ))}
    </group>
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
      new THREE.Vector3(-28, 28, -74),
      new THREE.Vector3(0, 34, -78),
      new THREE.Vector3(28, 28, -74),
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
  const lightingPreset = useGameStore((s) => s.settings.lightingPreset);
  const graphicsQuality = useGameStore((s) => s.settings.graphicsQuality);

  const skyTex = useMemo(() => createSkyTexture(lightingPreset), [lightingPreset]);
  const outfield = useMemo(() => createOutfieldTextures(), []);
  const pitch = useMemo(() => createPitchTextures(), []);
  const adTex = useMemo(() => createAdBoardTexture(), []);

  useEffect(() => () => skyTex.dispose(), [skyTex]);
  useEffect(
    () => () => {
      outfield.map.dispose();
      outfield.bump.dispose();
      pitch.map.dispose();
      pitch.bump.dispose();
      adTex.dispose();
    },
    [outfield, pitch, adTex],
  );

  const innerCirclePts = useMemo(() => {
    const dashes: { x: number; z: number; rot: number }[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      dashes.push({ x: Math.sin(a) * PITCH.INNER_CIRCLE_RADIUS, z: Math.cos(a) * PITCH.INNER_CIRCLE_RADIUS, rot: a });
    }
    return dashes;
  }, []);

  const isNight = lightingPreset === 'night';
  const isDay = lightingPreset === 'day';
  const shadowSize = graphicsQuality === 'ultra' ? 2048 : graphicsQuality === 'high' ? 2048 : graphicsQuality === 'medium' ? 1024 : 512;

  return (
    <group>
      <color attach="background" args={[isNight ? '#061124' : isDay ? '#7db7ea' : '#b8d3eb']} />
      <fog attach="fog" args={[isNight ? '#0d1f3c' : isDay ? '#c7e3f7' : '#e6cfb2', 95, 255]} />

      {/* Realistic sky gradient dome */}
      <mesh position={[0, 12, 0]} scale={[-1, 1, 1]}>
        <sphereGeometry args={[210, 32, 24]} />
        <meshBasicMaterial map={skyTex} side={THREE.BackSide} fog={false} />
      </mesh>

      {/* Sunlight + sky/turf hemisphere bounce lighting */}
      <hemisphereLight
        args={[
          isNight ? '#7fb3ff' : isDay ? '#c8e6ff' : '#ffdcb0',
          '#275c26',
          isNight ? 0.78 : isDay ? 1.15 : 1.05,
        ]}
      />
      <ambientLight intensity={isNight ? 0.25 : 0.34} color={isNight ? '#dbeafe' : '#fff8ec'} />
      <directionalLight
        position={isNight ? [36, 54, 34] : [48, 52, 32]}
        intensity={isNight ? 1.45 : isDay ? 2.25 : 2.1}
        color={isNight ? '#fff6e0' : isDay ? '#ffffff' : '#ffe5ba'}
        castShadow={graphicsQuality !== 'low'}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-near={10}
        shadow-camera-far={150}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-42, 38, -32]} intensity={isNight ? 0.8 : 0.65} color="#93c5fd" />

      {/* Main lush checkerboard grass oval */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <circleGeometry args={[PITCH.BOUNDARY_RADIUS + 6, 84]} />
        <meshStandardMaterial
          map={outfield.map}
          bumpMap={outfield.bump}
          bumpScale={0.04}
          roughness={0.92}
          metalness={0.01}
        />
      </mesh>

      {/* Outer turf track apron */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
        <ringGeometry args={[PITCH.BOUNDARY_RADIUS + 5.5, 92, 72]} />
        <meshStandardMaterial color="#18471c" roughness={1} />
      </mesh>

      {/* Surrounding square turf strips (authentic international ground) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
        <planeGeometry args={[14.5, 25.5]} />
        <meshStandardMaterial color="#678d42" roughness={0.94} />
      </mesh>
      {[-4.2, 4.2].map((ox) => (
        <mesh key={ox} rotation={[-Math.PI / 2, 0, 0]} position={[ox, 0.001, 0]} receiveShadow>
          <planeGeometry args={[2.8, 22.8]} />
          <meshStandardMaterial color="#a69f70" roughness={0.96} transparent opacity={0.48} />
        </mesh>
      ))}

      {/* Active center cricket pitch strip */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]} receiveShadow>
        <planeGeometry args={[PITCH.WIDTH + 0.3, 23.2]} />
        <meshStandardMaterial
          map={pitch.map}
          bumpMap={pitch.bump}
          bumpScale={0.025}
          roughness={0.96}
          metalness={0.0}
        />
      </mesh>

      {/* 30-yard inner fielding circle dashes */}
      {innerCirclePts.map((d, i) => (
        <mesh key={i} position={[d.x, 0.013, d.z]} rotation={[-Math.PI / 2, 0, -d.rot]}>
          <planeGeometry args={[1.45, 0.16]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.78} />
        </mesh>
      ))}

      {/* Cushioned boundary rope with subtle alternating stripes */}
      <mesh position={[0, 0.16, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[PITCH.BOUNDARY_RADIUS, 0.22, 10, 96]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.5} />
      </mesh>

      {/* Perimeter LED advertising boards */}
      <mesh position={[0, 1.05, 0]}>
        <cylinderGeometry args={[PITCH.BOUNDARY_RADIUS + 2.6, PITCH.BOUNDARY_RADIUS + 2.6, 1.75, 72, 1, true]} />
        <meshBasicMaterial map={adTex} side={THREE.BackSide} />
      </mesh>

      {/* Crisp white Sightscreen directly behind bowler */}
      <group position={[0, 3.3, -PITCH.BOUNDARY_RADIUS + 0.6]}>
        <mesh castShadow>
          <boxGeometry args={[12.5, 6.2, 0.7]} />
          <meshStandardMaterial color="#475569" roughness={0.68} />
        </mesh>
        <mesh position={[0, 3.25, 0]}>
          <boxGeometry args={[12.8, 0.35, 0.8]} />
          <meshStandardMaterial color="#0f172a" />
        </mesh>
      </group>

      {/* Multi-tier roofed international stadium bowl */}
      <StadiumArchitecture />

      {/* Individual seated multi-part crowd */}
      <InstancedCrowd quality={graphicsQuality} />

      {/* Outer skyline */}
      <OuterCitySkyline />

      {/* 6 Floodlight Towers */}
      {[34, 92, 148, 212, 268, 326].map((deg) => (
        <FloodlightTower key={deg} angleDeg={deg} night={isNight} />
      ))}

      {/* Live Jumbotron Scoreboard */}
      <StadiumJumbotron />

      {/* Six Celebration Fireworks */}
      <SixFireworks />
    </group>
  );
}
