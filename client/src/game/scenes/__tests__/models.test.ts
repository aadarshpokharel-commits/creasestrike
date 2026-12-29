import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAT, PITCH } from '@creasestrike/shared';
import layout from '../stadiumLayout.json';
import { LIGHTING } from '../lighting';
import { installStadiumShade } from '../stadiumShade';

interface Gltf {
  nodes: { name: string; mesh?: number; translation?: number[] }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
  accessors: { min?: number[]; max?: number[]; count: number }[];
  materials: { name: string }[];
}

function load(path: string): Gltf {
  const file = readFileSync(resolve(__dirname, '../../../../public', path));
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8')) as Gltf;
}

function bounds(g: Gltf, node: string, material?: string) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const n = g.nodes.find((x) => x.name === node)!;
  for (const p of g.meshes[n.mesh!].primitives) {
    if (material && g.materials[p.material].name !== material) continue;
    const a = g.accessors[p.attributes.POSITION];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], a.min![i]);
      max[i] = Math.max(max[i], a.max![i]);
    }
  }
  return { min, max };
}

describe('bat model', () => {
  const bat = load('models/bat/bat.glb');

  it('has the outline the simulation hits the ball with', () => {
    const { min, max } = bounds(bat, 'Bat', 'Willow');
    expect(min[1]).toBeCloseTo(-BAT.TO_TOE, 2);
    expect(max[0]).toBeGreaterThan(BAT.HALF_WIDTH - 0.002);
    expect(max[0]).toBeLessThan(BAT.HALF_WIDTH + 0.004);
    expect(min[0]).toBeCloseTo(-max[0], 2);
    expect(-min[2]).toBeCloseTo(BAT.HALF_DEPTH, 2); // the face
    expect(max[1]).toBeGreaterThan(BAT.TO_SHOULDER);
  });

  it('has gloves on the handle and sleeves to join them to the player', () => {
    const gloves = bounds(bat, 'Gloves');
    expect(gloves.min[1]).toBeGreaterThan(BAT.TO_SHOULDER);
    for (const name of ['SleeveFore', 'SleeveUpper']) expect(bat.nodes.some((n) => n.name === name)).toBe(true);
  });
});

describe('stadium model', () => {
  const stadium = load('models/stadium/stadium.glb');

  it('keeps every stand outside the playing area', () => {
    const edge = PITCH.BOUNDARY_RADIUS;
    for (const bay of ['BayA', 'BayB']) expect(bounds(stadium, bay).min[2]).toBeGreaterThan(edge + 4);
    for (const { rows } of [layout.lower, layout.upper]) for (const [r] of rows) expect(r).toBeGreaterThan(edge + 4);
  });

  it('rises row by row, with each row further back', () => {
    for (const { rows } of [layout.lower, layout.upper]) {
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i][0]).toBeGreaterThan(rows[i - 1][0]);
        expect(rows[i][1]).toBeGreaterThan(rows[i - 1][1]);
      }
    }
  });
});

describe('stadium shade', () => {
  it('fits the version of three.js in use, and is only added once', () => {
    installStadiumShade();
    const once = THREE.ShaderChunk.lights_fragment_begin;
    expect(once).toContain('csStadiumSun(');
    installStadiumShade();
    expect(THREE.ShaderChunk.lights_fragment_begin).toBe(once);
  });

  it('never covers the pitch, at any time of day', () => {
    const [h, inner] = [layout.roof.outer[1], layout.roof.inner[0]];
    for (const { sun } of Object.values(LIGHTING)) {
      const [x, y, z] = sun.position;
      const reach = (h / y) * Math.hypot(x, z);
      expect(reach + PITCH.LENGTH / 2 + 3).toBeLessThan(inner);
    }
  });
});
