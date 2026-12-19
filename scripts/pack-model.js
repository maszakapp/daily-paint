// ย่อไฟล์โมเดล GLB จาก Meshy ให้เล็กลงก่อนใส่ในเว็บ: เก็บเฉพาะตำแหน่งจุด (int16) กับลำดับสามเหลี่ยม (uint16)
// ใช้: node scripts/pack-model.js input.glb public/models/tee.glb
// ไฟล์ที่ได้ยังเป็น glTF ปกติ (KHR_mesh_quantization) ตัวเว็บอ่านเองใน public/mock3d.js ไม่ต้องใช้ไลบรารีเพิ่ม
import fs from 'node:fs';

const [, , src, dst] = process.argv;
if (!src || !dst) { console.error('usage: node scripts/pack-model.js input.glb output.glb'); process.exit(1); }

const buf = fs.readFileSync(src);
if (buf.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB file');
const jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
const binStart = 20 + jsonLen + 8, bin = buf.subarray(binStart);
const prim = json.meshes[0].primitives[0];
const read = (idx) => {
  const a = json.accessors[idx], v = json.bufferViews[a.bufferView], off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const n = { SCALAR: 1, VEC3: 3 }[a.type] * a.count;
  const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  return T.from(new T(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * T.BYTES_PER_ELEMENT)));
};
const pos = read(prim.attributes.POSITION), idx = read(prim.indices), count = pos.length / 3;
if (count > 65535) throw new Error('too many vertices for uint16 indices: ' + count);

const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) { const k = i % 3; min[k] = Math.min(min[k], pos[i]); max[k] = Math.max(max[k], pos[i]); }
const t = min.map((m, k) => (m + max[k]) / 2), s = min.map((m, k) => Math.max(1e-9, (max[k] - m) / 2));
// int16 xyz + 1 ว่าง เพื่อให้แต่ละจุดยาว 8 ไบต์ (glTF ให้ขนาดต่อจุดหารด้วย 4 ลงตัว)
const q = new Int16Array(count * 4);
for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) q[i * 4 + k] = Math.round((pos[i * 3 + k] - t[k]) / s[k] * 32767);
const ind = Uint16Array.from(idx);
const pad = b => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
const posBuf = Buffer.from(q.buffer), indBuf = pad(Buffer.from(ind.buffer));
const out = {
  asset: { version: '2.0', generator: 'daily-paint pack-model (source: Meshy AI, CC BY 4.0)' },
  extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
  scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, translation: t, scale: s }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  accessors: [
    { bufferView: 0, componentType: 5122, normalized: true, count, type: 'VEC3', min: [-32767, -32767, -32767], max: [32767, 32767, 32767] },
    { bufferView: 1, componentType: 5123, count: ind.length, type: 'SCALAR' },
  ],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: posBuf.length, byteStride: 8, target: 34962 },
    { buffer: 0, byteOffset: posBuf.length, byteLength: ind.length * 2, target: 34963 },
  ],
  buffers: [{ byteLength: posBuf.length + indBuf.length }],
};
const j = Buffer.from(JSON.stringify(out)), jb = Buffer.concat([j, Buffer.alloc((4 - j.length % 4) % 4, 0x20)]);
const binChunk = Buffer.concat([posBuf, indBuf]);
const header = Buffer.alloc(12); header.write('glTF', 0, 'latin1'); header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jb.length + 8 + binChunk.length, 8);
const ch = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.write(type, 4, 'latin1'); return b; };
fs.writeFileSync(dst, Buffer.concat([header, ch(jb.length, 'JSON'), jb, ch(binChunk.length, 'BIN\0'), binChunk]));
console.log(`${dst}: ${count} vertices, ${ind.length / 3} triangles, ${fs.statSync(dst).size} bytes`);
