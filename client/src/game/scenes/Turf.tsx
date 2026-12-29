import { useEffect, useMemo } from 'react';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { PITCH } from '@creasestrike/shared';

const T = '/textures/stadium/';
/** Metres covered by one repeat of the grass texture. */
const GRASS_TILE = 1.6;
const NORMAL = new THREE.Vector2(1.1, 1.1);
const TURF_RADIUS = 74.2;

const DECLARE = /* glsl */ `
uniform sampler2D macroMap;
varying vec3 vGround;
float csBand(float x) { float s = sin(x * 3.14159265); return s / (abs(s) + 0.04); }
`;

/** Tints the neutral blade texture: mown stripes that change with the angle you see them from, patches, and the drier square. */
const COLOUR = /* glsl */ `
{
  vec2 p = vGround.xz;
  vec3 far = texture2D(map, p / 5.3 + 0.31).rgb;
  float distance_ = length(vViewPosition);
  diffuseColor.rgb = mix(diffuseColor.rgb, far, 0.30 + 0.25 * smoothstep(6.0, 30.0, distance_));
  vec3 m1 = texture2D(macroMap, p / 38.0).rgb;
  vec3 m2 = texture2D(macroMap, p / 9.0 + 0.4).rgb;
  vec3 view = normalize(cameraPosition - vGround);
  float along = view.z / max(length(view.xz), 0.05);
  float lengthways = csBand(p.x / 4.4 + 0.5);
  float crossways = csBand(p.y / 4.4);
  float square = (1.0 - smoothstep(11.4, 11.9, abs(p.x) + (m2.g - 0.5) * 0.5)) * (1.0 - smoothstep(13.2, 13.7, abs(p.y) + (m2.r - 0.5) * 0.5));
  float stripe = lengthways * along * 0.17 + crossways * (view.x / max(length(view.xz), 0.05)) * 0.12 + crossways * 0.05;
  vec3 lush = mix(vec3(0.046, 0.128, 0.014), vec3(0.078, 0.172, 0.022), m1.r);
  lush = mix(lush, vec3(0.130, 0.175, 0.038), smoothstep(0.62, 0.95, m2.b * 0.5 + m1.g * 0.6) * 0.45);
  vec3 table = mix(vec3(0.088, 0.160, 0.030), vec3(0.128, 0.182, 0.044), m2.r);
  // used strips either side of this one
  float lane = abs(abs(p.x) - 3.75);
  float lane2 = abs(abs(p.x) - 7.45);
  float used = max(1.0 - smoothstep(1.25, 1.75, lane + (m2.g - 0.5) * 0.7), 0.55 * (1.0 - smoothstep(1.2, 1.8, lane2 + (m2.r - 0.5) * 0.8))) * (1.0 - smoothstep(10.2, 11.6, abs(p.y) + (m2.b - 0.5)));
  table = mix(table, vec3(0.285, 0.235, 0.120), used * (0.34 + 0.34 * smoothstep(0.3, 0.75, m2.b)));
  vec3 ground = mix(lush * (1.0 + stripe), table * (1.0 + stripe * 0.35), square);
  diffuseColor.rgb = ground * (diffuseColor.rgb * 2.0 * 0.85 + 0.15) * (0.90 + 0.2 * m2.g) * 1.12;
}
`;

function Grass() {
  const [map, normalMap, macro] = useTexture([`${T}grass.webp`, `${T}grass_n.webp`, `${T}macro.webp`]);
  const geometry = useMemo(() => {
    const g = new THREE.CircleGeometry(TURF_RADIUS, 96).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) uv.set([p.getX(i) / GRASS_TILE, -p.getZ(i) / GRASS_TILE], i * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return g;
  }, []);
  const material = useMemo(() => {
    for (const t of [map, normalMap, macro]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 16;
      t.needsUpdate = true;
    }
    map.colorSpace = THREE.NoColorSpace; // it is a brightness pattern around one half, not a colour
    const m = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.94, envMapIntensity: 0.12 });
    m.onBeforeCompile = (s) => {
      s.uniforms.macroMap = { value: macro };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${DECLARE}`).replace('#include <map_fragment>', `#include <map_fragment>\n${COLOUR}`);
    };
    return m;
  }, [map, normalMap, macro]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  return <mesh geometry={geometry} material={material} receiveShadow />;
}

function Strip() {
  const [map, normalMap] = useTexture([`${T}pitch.webp`, `${T}pitch_n.webp`]);
  useMemo(() => {
    map.colorSpace = THREE.SRGBColorSpace;
    for (const t of [map, normalMap]) t.anisotropy = 16;
  }, [map, normalMap]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 0]} receiveShadow renderOrder={1}>
      <planeGeometry args={[3.35, 23.2]} />
      <meshStandardMaterial map={map} color="#e2c9a2" normalMap={normalMap} normalScale={NORMAL} roughness={0.95} envMapIntensity={0.2} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}

/** Name painted on the outfield, thin enough for the grass to show through. */
function GroundLogo({ x, z, turn }: { x: number; z: number; turn: number }) {
  const alpha = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 1024, 200);
    g.fillStyle = '#fff';
    g.font = '900 150px "Arial Narrow", Impact, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('CREASESTRIKE', 512, 106, 980);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 16;
    return t;
  }, []);
  useEffect(() => () => alpha.dispose(), [alpha]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, turn]} position={[x, 0.012, z]} receiveShadow renderOrder={1}>
      <planeGeometry args={[17, 5.6]} />
      <meshStandardMaterial color="#e9f0f4" alphaMap={alpha} transparent opacity={0.72} roughness={0.95} depthWrite={false} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}

function CircleMarks() {
  const mesh = useMemo(() => {
    const n = 48;
    const m = new THREE.InstancedMesh(new THREE.CircleGeometry(0.17, 14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f4f6f6', roughness: 0.9 }), n);
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      // two half circles centred on the middle stumps, joined by straight lines
      const a = (i / n) * Math.PI * 2;
      o.position.set(Math.sin(a) * PITCH.INNER_CIRCLE_RADIUS, 0.012, Math.cos(a) * PITCH.INNER_CIRCLE_RADIUS);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }
    m.receiveShadow = true;
    m.frustumCulled = false;
    return m;
  }, []);
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose(); mesh.dispose(); }, [mesh]);
  return <primitive object={mesh} />;
}

export function Turf() {
  return (
    <group>
      <Grass />
      <Strip />
      <GroundLogo x={-21} z={-39} turn={0.32} />
      <GroundLogo x={21} z={-39} turn={-0.32} />
      <GroundLogo x={0} z={40} turn={Math.PI} />
      <CircleMarks />
    </group>
  );
}
