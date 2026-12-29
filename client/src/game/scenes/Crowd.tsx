import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import type { GraphicsQuality } from '@creasestrike/shared';
import { useGameStore } from '../../stores/gameStore';
import { STADIUM_SHADE_GLSL } from './stadiumShade';
import type { LightingSetup } from './lighting';
import layout from './stadiumLayout.json';

const PEOPLE = 24;
/** Share of the seats taken. */
const FULL: Record<GraphicsQuality, number> = { low: 0.4, medium: 0.7, high: 0.93, ultra: 0.96 };
/** One cell of the sheet, in metres. */
const WIDTH = 1.634;
const HEIGHT = 2.17;

/** Bays whose upper seats are behind a big screen, and the ends with sightscreens. */
export const SCREEN_BAYS = [16, 20];
const SIGHTSCREEN_HALF = 7.4;

// mostly the batting side's gold and white: a blue crowd would hide the fielders
const TEAM = ['#e6a90f', '#f0bb2a', '#d9960c', '#c9ced6', '#c9ced6', '#e2661a', '#1c4fa8'];
const PLAIN = ['#b9b2a4', '#23262d', '#7d8793', '#8c2430', '#2f5a3c', '#c9b28a', '#4a6fa0', '#b9474f', '#9aa6b4', '#39404f', '#a8522c', '#6d4f86'];

function buildSeats(quality: GraphicsQuality) {
  // The same crowd every time, so the ground does not change between matches
  let seed = 20260;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const place: number[] = [];
  const data: number[] = [];
  const tint: number[] = [];
  const color = new THREE.Color();
  const half = Math.PI / layout.bays;
  for (let bay = 0; bay < layout.bays; bay++) {
    const centre = bay * half * 2;
    const kind = bay % 2 === 0 ? 'lower' : 'upper';
    for (const tier of ['lower', 'upper'] as const) {
      if (tier === 'upper' && SCREEN_BAYS.includes(bay)) continue;
      const [v0, v1] = layout.vomitory[tier];
      layout[tier].rows.forEach(([r, h], row) => {
        const edge = half - layout.aisle / r;
        const gap = kind === tier && row >= v0 && row < v1 ? layout.vomitory.half / r : 0;
        const spans = gap ? [[-edge, -gap], [gap, edge]] : [[-edge, edge]];
        for (const [a0, a1] of spans) {
          const n = Math.max(1, Math.round(((a1 - a0) * r) / layout.seatPitch));
          for (let i = 0; i < n; i++) {
            const keep = rnd();
            const who = Math.floor(rnd() * PEOPLE);
            const phase = rnd();
            const keen = rnd();
            const shirt = rnd();
            const pick = rnd();
            if (keep > FULL[quality]) continue;
            const a = centre + a0 + ((i + 0.5) / n) * (a1 - a0);
            const x = Math.sin(a) * (r + 0.27);
            const z = Math.cos(a) * (r + 0.27);
            if (h < 7 && Math.abs(x) < SIGHTSCREEN_HALF) continue; // nobody sits behind the bowler's arm
            place.push(x, h, z);
            data.push(who, phase, keen, layout[tier].light[row]);
            color.set(shirt < 0.62 ? TEAM[Math.floor(pick * TEAM.length)] : PLAIN[Math.floor(pick * PLAIN.length)]);
            tint.push(color.r, color.g, color.b);
          }
        }
      });
    }
  }
  return { place: new Float32Array(place), data: new Float32Array(data), tint: new Float32Array(tint), count: place.length / 3 };
}

const vertex = /* glsl */ `
attribute vec3 place;
attribute vec4 person; // who, phase, keenness, share of the sky seen
attribute vec3 tint;
uniform float time;
uniform float excitement;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vWorld;
varying float vLight;
#include <fog_pars_vertex>
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  float phase = person.y;
  float up = step(person.z * 0.92, excitement);
  float clapping = step(person.z, excitement * 1.6 + 0.10 + 0.06 * sin(time * 0.31 + phase * 40.0));
  float beat = time * (2.6 + phase * 1.6) + phase * 17.0;
  float mood = floor(time * 0.09 + phase * 9.0);
  float frame = step(0.6, hash(mood + phase * 91.0));                      // sitting, or leaning to talk
  frame = mix(frame, 2.0 + step(0.5, fract(beat * 1.5)), clapping);          // clapping in the seat
  float style = floor(hash(phase * 311.0) * 3.0);                            // on their feet
  float cheer = style < 0.5 ? 4.0 + step(0.5, fract(beat)) : style < 1.5 ? (fract(beat) < 0.5 ? 5.0 : 7.0) : (fract(beat * 1.3) < 0.5 ? 6.0 : 4.0);
  frame = mix(frame, cheer, up);
  vec2 cell = vec2(mod(person.x, 2.0) * 8.0 + frame, floor(person.x / 2.0));
  float flip = step(0.5, hash(phase * 57.0));
  vUv = vec2((cell.x + mix(uv.x, 1.0 - uv.x, flip)) / 16.0, 1.0 - (cell.y + 1.0 - uv.y) / 12.0);
  vec3 back = normalize(vec3(place.x, 0.0, place.z));
  vec3 across = vec3(-back.z, 0.0, back.x);
  float size = 0.94 + 0.12 * hash(phase * 733.0);
  float hop = up * abs(sin(beat * 3.14159)) * 0.10;
  vec3 world = place + across * position.x * size + vec3(0.0, position.y * size + hop, 0.0);
  vWorld = world;
  vTint = tint;
  vLight = person.w;
  vec4 mvPosition = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const fragment = /* glsl */ `
uniform sampler2D sheet;
uniform sampler2D shirt;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyColor;
varying vec2 vUv;
varying vec3 vTint;
varying vec3 vWorld;
varying float vLight;
#include <common>
#include <fog_pars_fragment>
${STADIUM_SHADE_GLSL}
void main() {
  vec4 c = texture2D(sheet, vUv);
  float a = clamp((c.a - 0.42) / max(fwidth(c.a), 0.08) + 0.5, 0.0, 1.0);
  if (a < 0.02) discard;
  float m = texture2D(shirt, vUv).g;
  vec3 base = mix(c.rgb, c.rgb * 3.6 * vTint, m);
  vec3 n = normalize(vec3(-vWorld.x, 55.0, -vWorld.z));
  float sun = max(dot(n, sunDir), 0.0) * csStadiumSun(vWorld + vec3(0.0, 0.5, 0.0), sunDir);
  gl_FragColor = vec4(base * (skyColor * vLight + sunColor * sun), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** Every seat in the ground. The people are pictures of real 3D figures, turned to the pitch, animated on the graphics card. */
export function Crowd({ quality, setup }: { quality: GraphicsQuality; setup: LightingSetup }) {
  const [sheet, shirt] = useTexture(['/textures/stadium/crowd.webp', '/textures/stadium/crowd_shirt.webp']);
  const geometry = useMemo(() => {
    const seats = buildSeats(quality);
    const g = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(WIDTH, HEIGHT).translate(0, HEIGHT / 2 - 0.01, 0);
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    g.setAttribute('uv', quad.attributes.uv);
    g.setAttribute('place', new THREE.InstancedBufferAttribute(seats.place, 3));
    g.setAttribute('person', new THREE.InstancedBufferAttribute(seats.data, 4));
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(seats.tint, 3));
    g.instanceCount = seats.count;
    return g;
  }, [quality]);

  const material = useMemo(() => {
    sheet.colorSpace = THREE.SRGBColorSpace;
    sheet.anisotropy = 4;
    return new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { sheet: { value: null }, shirt: { value: null }, time: { value: 0 }, excitement: { value: 0 }, sunDir: { value: new THREE.Vector3() }, sunColor: { value: new THREE.Color() }, skyColor: { value: new THREE.Color() } },
      ]),
    });
  }, [sheet]);

  useEffect(() => {
    const u = material.uniforms;
    u.sheet.value = sheet;
    u.shirt.value = shirt;
    u.sunDir.value.set(...setup.sun.position).normalize();
    u.sunColor.value.set(setup.sun.color).multiplyScalar(setup.sun.intensity * 0.27);
    u.skyColor.value.set(setup.hemisphere.sky).lerp(new THREE.Color('#ffffff'), 0.5).multiplyScalar(setup.hemisphere.intensity * 0.5 + setup.fill.intensity * 0.12);
  }, [material, sheet, shirt, setup]);

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((_state, delta) => {
    const { phase, lastOutcome } = useGameStore.getState();
    if (phase === 'paused') return;
    const dt = Math.min(delta, 0.05);
    const u = material.uniforms;
    u.time.value += dt;
    const big = phase === 'outcome' && (lastOutcome?.isSix || lastOutcome?.isBoundary || lastOutcome?.isWicket);
    const goal = big ? (lastOutcome?.isSix || lastOutcome?.isWicket ? 1 : 0.75) : phase === 'ball_in_play' ? 0.16 : 0.02;
    u.excitement.value += (goal - u.excitement.value) * (1 - Math.exp(-dt * (goal > u.excitement.value ? 3.2 : 0.8)));
  });

  return <mesh geometry={geometry} material={material} frustumCulled={false} />;
}
