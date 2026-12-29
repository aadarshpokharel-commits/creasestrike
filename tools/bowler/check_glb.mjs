// Structural validation of the exported GLB: node tools/bowler/check_glb.mjs [file]
import fs from 'node:fs';
const file = process.argv[2] ?? 'client/public/models/bowler/bowler.glb';
const b = fs.readFileSync(file); const jl = b.readUInt32LE(12);
const g = JSON.parse(b.subarray(20, 20 + jl)); const bin = b.subarray(20 + jl + 8);
const fail = []; const ok = (c, m) => { if (!c) fail.push(m); };
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const T = { 5121: [Uint8Array, 1], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const read = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], [C, s] = T[a.componentType]; const o = (v.byteOffset ?? 0) + (a.byteOffset ?? 0); const n = a.count * N[a.type]; ok(!v.byteStride || v.byteStride === s * N[a.type], 'interleaved'); return new C(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + n * s)); };
ok(b.readUInt32LE(0) === 0x46546c67 && b.readUInt32LE(8) === b.length, 'header');
let tris = 0, verts = 0; const lo = [9, 9, 9], hi = [-9, -9, -9];
for (const m of g.meshes) for (const p of m.primitives) {
  const a = p.attributes, pos = read(a.POSITION), idx = read(p.indices), nv = pos.length / 3; tris += idx.length / 3; verts += nv;
  ok(pos.every(Number.isFinite), m.name + ' position'); ok(idx.every((i) => i < nv), m.name + ' index'); ok(a.NORMAL !== undefined && a.TEXCOORD_0 !== undefined, m.name + ' normals/uv'); ok(p.material !== undefined, m.name + ' material');
  if (a.WEIGHTS_0 !== undefined) { const w = read(a.WEIGHTS_0), J = read(a.JOINTS_0); let bad = 0; const mx = w instanceof Float32Array ? 1 : w instanceof Uint8Array ? 255 : 65535; for (let i = 0; i < nv; i++) if (Math.abs((w[4 * i] + w[4 * i + 1] + w[4 * i + 2] + w[4 * i + 3]) / mx - 1) > .02) bad++; ok(!bad, `${m.name} ${bad} unweighted`); ok(J.every((j) => j < g.skins[0].joints.length), m.name + ' joints');
    for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); } } else ok(m.name.includes('Ball'), m.name + ' is not skinned');
}
for (const m of g.materials) ok(m.pbrMetallicRoughness?.baseColorTexture, m.name + ' texture');
for (const t of g.textures) { const s = t.source ?? t.extensions?.EXT_texture_webp?.source; ok(g.images[s]?.bufferView !== undefined, 'image embedded'); }
const want = file.includes('umpire')
  ? ['idle', 'four_signal', 'six_signal', 'out_signal', 'no_ball_signal', 'wide_signal', 'dead_ball', 'over_signal', 'walk', 'return_to_idle']
  : file.includes('fielder')
  ? ['idle', 'ready_position', 'run_forward', 'run_backward', 'run_left', 'run_right', 'collect_ground_ball', 'catch_low', 'catch_chest', 'catch_high', 'dive_left', 'dive_right', 'pickup_and_throw', 'throw_overarm', 'celebrate', 'return_to_position']
  : ['idle', 'run_up', 'gather', 'delivery_stride', 'ball_release', 'follow_through', 'return', 'celebrate'];
const clips = g.animations.map((a) => { let d = 0, q = 0; for (const s of a.samplers) { const t = read(s.input), v = read(s.output); d = Math.max(d, t.at(-1)); ok(v.every(Number.isFinite), a.name + ' values'); q++; } return `${a.name} ${d.toFixed(3)}s ${q}ch`; });
for (const w of want) ok(g.animations.some((a) => a.name === w), 'clip ' + w); ok(g.animations.length === want.length, 'extra clips');
console.log(JSON.stringify({ MB: +(b.length / 1e6).toFixed(2), tris, verts, min: lo.map((x) => +x.toFixed(3)), max: hi.map((x) => +x.toFixed(3)), joints: g.skins.map((s) => s.joints.length), images: g.images.map((i) => `${i.name} ${(g.bufferViews[i.bufferView].byteLength / 1024) | 0}K`), clips, jointNames: g.skins[0].joints.map((j) => g.nodes[j].name).join(' ') }, null, 1));
console.log(fail.length ? 'FAIL ' + [...new Set(fail)].join('; ') : 'PASS all structural checks'); process.exit(fail.length ? 1 : 0);
