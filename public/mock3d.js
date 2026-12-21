// ภาพจำลองสินค้าแบบ 3D (แก้ว เสื้อ โปสเตอร์ใส่กรอบ มือถือ กระเป๋า)
// เสื้อ แก้ว และกระเป๋าใช้โมเดลจาก Meshy AI ใน public/models/ (CC BY 4.0) โปสเตอร์กับมือถือสร้างด้วยโค้ดในไฟล์นี้
// ถ้าโหลดโมเดลไม่ได้ จะใช้รูปทรงที่สร้างด้วยโค้ดแทน
// ภาพที่วางบนสินค้าคือภาพเต็ม 256 พิกเซลไม่มีลายน้ำ (mock.png) ขยายแบบคมชัด
// app.js โหลดไฟล์นี้เฉพาะตอนภาพจำลองเลื่อนเข้ามาในจอ ถ้าเครื่องไม่รองรับ WebGL จะใช้ภาพจำลองแบบเดิม
import * as THREE from './vendor/three/three.module.min.js';

export const KINDS = ['mug', 'tee', 'poster', 'phone', 'tote', 'sticker', 'phonecase', 'cushion', 'puzzle', 'mousepad', 'keychain', 'desktop'];

// ---------- พื้นผิวภาพ ----------
// src: canvas หรือ ImageBitmap (ในเบราว์เซอร์) หรือ { data, width, height } RGBA (ตอนเรนเดอร์ภาพนิ่ง)
export function makeTexture(src) {
  let tex;
  if (src && src.data) {
    // แถวบนของภาพต้องอยู่ด้านบนของพื้นผิว (DataTexture ไม่กลับภาพให้)
    const { data, width: w, height: h } = src, flip = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) flip.set(data.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    tex = new THREE.DataTexture(flip, w, h, THREE.RGBAFormat);
  } else {
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    tex = new THREE.CanvasTexture(c);
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.NearestFilter; // พิกเซลอาร์ต: ขยายแบบคมชัด ไม่เบลอ
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---------- โมเดลจาก Meshy (เสื้อ แก้ว กระเป๋า) ----------
// ไฟล์ใน public/models/ ทำด้วย Meshy AI (สัญญาอนุญาต CC BY 4.0) แล้วย่อด้วย scripts/pack-model.js
// อ่าน GLB เองแบบง่าย: มีแค่ตำแหน่งจุด (int16 หรือ float) กับลำดับสามเหลี่ยม ไม่ต้องใช้ GLTFLoader
export const MODEL_KINDS = ['mug', 'tee', 'tote'];
export function parseGLB(ab) {
  const dv = new DataView(ab);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not GLB');
  const jl = dv.getUint32(12, true);
  const j = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 20, jl)));
  const bin = 20 + jl + 8, prim = j.meshes[0].primitives[0];
  const acc = i => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = a.type === 'VEC3' ? 3 : 1;
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5122: Int16Array }[a.componentType];
    const stride = (v.byteStride || n * T.BYTES_PER_ELEMENT) / T.BYTES_PER_ELEMENT;
    const raw = new T(ab, bin + (v.byteOffset || 0) + (a.byteOffset || 0), (a.count - 1) * stride + n);
    const out = new (T === Uint32Array || T === Uint16Array ? T : Float32Array)(a.count * n);
    const k = a.normalized && T === Int16Array ? 1 / 32767 : 1;
    for (let c = 0; c < a.count; c++) for (let e = 0; e < n; e++) out[c * n + e] = raw[c * stride + e] * k;
    return out;
  };
  const pos = acc(prim.attributes.POSITION), node = j.nodes.find(nd => nd.mesh === 0) || {};
  const s = node.scale || [1, 1, 1], t = node.translation || [0, 0, 0];
  for (let i = 0; i < pos.length; i++) pos[i] = pos[i] * s[i % 3] + t[i % 3];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (prim.indices != null) geo.setIndex(new THREE.BufferAttribute(acc(prim.indices), 1));
  geo.computeVertexNormals();
  return geo;
}
let readModel = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status + ' ' + url); return r.arrayBuffer(); });
// สำหรับการทดสอบและการเรนเดอร์ภาพนิ่งใน Node: อ่านไฟล์จากดิสก์แทน fetch
export function setModelReader(fn) { readModel = fn; }
const models = {}, loaded = {};
// โหลดโมเดลครั้งเดียวแล้วใช้ซ้ำ ถ้าโหลดไม่ได้จะใช้รูปทรงที่สร้างด้วยโค้ดแทน (คืน null)
export function loadModel(kind) {
  if (!MODEL_KINDS.includes(kind)) return Promise.resolve(null);
  return (models[kind] ??= readModel(`/models/${kind}.glb`).then(parseGLB)
    .then(g => (loaded[kind] = g))
    .catch(e => { console.warn('model', kind, e); return null; }));
}

// ย่อขยายโมเดลให้สูงเท่าที่ต้องการ ศูนย์กลางอยู่ที่จุดกำเนิด (cx, cz คือจุดกลางของตัวสินค้าก่อนย่อขยาย)
function placed(src, height, cx, cz) {
  const geo = src.clone();
  geo.computeBoundingBox();
  const b = geo.boundingBox, k = height / (b.max.y - b.min.y);
  geo.translate(-(cx ?? (b.min.x + b.max.x) / 2), -(b.min.y + b.max.y) / 2, -(cz ?? (b.min.z + b.max.z) / 2));
  geo.scale(k, k, k);
  geo.computeBoundingBox();
  return geo;
}
// ภาพพิมพ์ที่แนบไปกับผิวโมเดล: ลอกสามเหลี่ยมของผิวด้านหน้าออกมา ให้ UV ตาม uvOf แล้วยกขึ้นจากผิวนิดเดียว
// ส่วนที่อยู่นอกกรอบภาพ (UV นอก 0..1) ไม่วาด ขอบภาพจึงคมแม้ผ้ามีรอยยับ
function decal(geo, uvOf, lift = 0.004) {
  const p = geo.attributes.position, n = geo.attributes.normal, ix = geo.index.array;
  const P = [], N = [], U = [], uv = [];
  for (let t = 0; t < ix.length; t += 3) {
    let ok = true;
    for (let c = 0; c < 3; c++) {
      const i = ix[t + c];
      uv[c] = uvOf(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
      if (!uv[c]) { ok = false; break; }
    }
    if (!ok) continue;
    // ข้ามสามเหลี่ยมที่อยู่นอกกรอบทั้งชิ้น
    if (uv.every(q => q[0] < 0) || uv.every(q => q[0] > 1) || uv.every(q => q[1] < 0) || uv.every(q => q[1] > 1)) continue;
    for (let c = 0; c < 3; c++) {
      const i = ix[t + c], nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      P.push(p.getX(i) + nx * lift, p.getY(i) + ny * lift, p.getZ(i) + nz * lift); N.push(nx, ny, nz); U.push(...uv[c]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}
// วัสดุภาพพิมพ์ที่ไม่วาดส่วนที่ UV อยู่นอกภาพ
function clipped(m) {
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'if (vMapUv.x < 0.0 || vMapUv.x > 1.0 || vMapUv.y < 0.0 || vMapUv.y > 1.0) discard;\n#include <map_fragment>'); };
  m.customProgramCacheKey = () => 'clipped-print';
  return m;
}

// รูปทรงจากโมเดล Meshy (ด้านหน้าหันไปทาง +z ทุกชิ้น หูแก้วอยู่ทาง +x)
const fromModel = {
  tee(tex, src) {
    const geo = placed(src, 2.3);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf6f4f0, roughness: 0.95, side: THREE.DoubleSide })));
    // ภาพพิมพ์กลางอก ยับตามผ้า
    const w = 0.8, cy = 0.28;
    const pg = decal(geo, (x, y, z, nx, ny, nz) => (z > 0 && nz > 0.15 ? [(x + w / 2) / w, (y - cy + w / 2) / w] : null));
    g.add(new THREE.Mesh(pg, clipped(print(tex, { roughness: 0.85 }))));
    return { obj: shadowed(g), floor: geo.boundingBox.min.y, cam: [0, 0.15, 5.9], target: [0, 0, 0], sway: 0.6 };
  },
  mug(tex, src) {
    // จุดกลางของตัวแก้ว: ด้านที่ไม่มีหูจับ (-x) ห่างจากแกนเท่ารัศมี
    src.computeBoundingBox();
    const b0 = src.boundingBox, r0 = (b0.max.z - b0.min.z) / 2;
    const geo = placed(src, 1.8, b0.min.x + r0, (b0.min.z + b0.max.z) / 2);
    const b = geo.boundingBox, R = (b.max.z - b.min.z) / 2;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, ceramic()));
    // ภาพพิมพ์รอบแก้ว: สี่เหลี่ยมจัตุรัสบนผิวโค้งด้านหน้า (ห่างจากหูจับ)
    const ph = 1.05, arc = ph / R, cy = -0.02;
    const pg = decal(geo, (x, y, z, nx, ny, nz) => {
      const r = Math.hypot(x, z);
      if (r < R * 0.96 || (nx * x + nz * z) / r < 0.5) return null;
      return [0.5 + Math.atan2(x, z) / arc, (y - cy) / ph + 0.5];
    }, 0.003);
    g.add(new THREE.Mesh(pg, clipped(print(tex, { roughness: 0.3 }))));
    g.rotation.y = -0.45;
    return { obj: shadowed(g), floor: b.min.y, cam: [0, 1.3, 6.2], target: [0, -0.05, 0] };
  },
  tote(tex, src) {
    const geo = placed(src, 2.3);
    const b = geo.boundingBox, p = geo.attributes.position;
    // ขอบบนของตัวกระเป๋า: จุดสูงสุดของผ้าที่อยู่ริมซ้ายขวา (หูกระเป๋าอยู่ด้านใน)
    let top = b.min.y;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) > b.max.x * 0.85) top = Math.max(top, p.getY(i));
    const bw = b.max.x - b.min.x, w = bw * 0.62, cy = (top + b.min.y) / 2 + 0.02;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe8dcbf, roughness: 0.95, side: THREE.DoubleSide })));
    const pg = decal(geo, (x, y, z, nx, ny, nz) => (z > 0 && nz > 0.2 && y < top - 0.02 ? [(x + w / 2) / w, (y - cy + w / 2) / w] : null));
    g.add(new THREE.Mesh(pg, clipped(print(tex, { roughness: 0.9 }))));
    g.rotation.y = -0.3;
    return { obj: shadowed(g), floor: b.min.y, cam: [0, 0.1, 5.9], target: [0, 0, 0], sway: 0.6 };
  },
};

// ---------- วัสดุ ----------
const ceramic = () => new THREE.MeshPhysicalMaterial({ color: 0xfbfaf7, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
const cotton = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0 });
const print = (tex, o = {}) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o });

function clockTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14;
  g.font = '600 40px system-ui, sans-serif'; g.fillText('Sunday 20 December', 256, 62);
  g.font = '700 150px system-ui, sans-serif'; g.fillText('9:41', 256, 210);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function roundRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
// ให้ UV ของรูปทรงแบนเต็ม 0..1 ตามขอบเขตของรูปทรง (ShapeGeometry ใช้พิกัดจริงเป็น UV)
function fitUV(geo, crop = 1) {
  geo.computeBoundingBox();
  const b = geo.boundingBox, uv = geo.attributes.uv, p = geo.attributes.position;
  const w = b.max.x - b.min.x, h = b.max.y - b.min.y;
  for (let i = 0; i < uv.count; i++) {
    const u = (p.getX(i) - b.min.x) / w, v = (p.getY(i) - b.min.y) / h;
    uv.setXY(i, 0.5 + (u - 0.5) * crop, v);
  }
  uv.needsUpdate = true;
  return geo;
}
// ดัดผิวแบนให้โค้งตามแกน x (เสื้อและกระเป๋าดูมีเนื้อ ไม่แบนเป็นแผ่นไม้)
function bend(geo, k, half) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getX(i) / half; p.setZ(i, p.getZ(i) - k * t * t); }
  p.needsUpdate = true; geo.computeVertexNormals();
  return geo;
}
const shadowed = m => { m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return m; };

// ---------- รูปทรงสินค้า (สูงประมาณ 2 หน่วย ศูนย์กลางที่จุดกำเนิด) ----------
const builders = {
  // สติกเกอร์ไดคัท / แม่เหล็กติดตู้เย็น: ขอบขาวรอบภาพ
  sticker(tex) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(1.9, 1.9, 0.2), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, clearcoat: 0.6 }));
    g.add(base);
    const art = new THREE.Mesh(fitUV(new THREE.ShapeGeometry(roundRect(1.66, 1.66, 0.1), 8)), print(tex, { roughness: 0.25 }));
    art.position.z = 0.042; g.add(art);
    g.rotation.set(-0.12, -0.3, 0.06);
    return { obj: shadowed(g), floor: -1.05, cam: [0, 0.2, 5.6], target: [0, 0, 0] };
  },
  // เคสมือถือ: ภาพเต็มฝาหลัง มีกล้องนูน
  phonecase(tex) {
    const g = new THREE.Group();
    const W = 0.98, H = 2.02, R = 0.16;
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(W, H, R), { depth: 0.08, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.035, bevelSegments: 6, curveSegments: 16 }),
      new THREE.MeshPhysicalMaterial({ color: 0x1d1e22, roughness: 0.5 }));
    body.position.z = -0.04; g.add(body);
    const back = new THREE.Mesh(fitUV(new THREE.ShapeGeometry(roundRect(W - 0.02, H - 0.02, R - 0.01), 16), (W - 0.02) / (H - 0.02)), print(tex, { roughness: 0.3 }));
    back.rotation.y = Math.PI; back.position.z = -0.078; g.add(back);
    const bump = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(0.38, 0.38, 0.09), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }),
      new THREE.MeshPhysicalMaterial({ color: 0x1d1e22, roughness: 0.35 }));
    bump.rotation.y = Math.PI; bump.position.set(W / 2 - 0.27, H / 2 - 0.27, -0.08); g.add(bump);
    for (const [x, y] of [[-0.08, 0.08], [0.08, -0.08], [-0.08, -0.08]]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 32), new THREE.MeshPhysicalMaterial({ color: 0x0c0c10, roughness: 0.05, clearcoat: 1 }));
      lens.rotation.x = Math.PI / 2; lens.position.set(W / 2 - 0.27 + x, H / 2 - 0.27 + y, -0.125); g.add(lens);
    }
    g.rotation.set(-0.08, Math.PI + 0.32, -0.03);
    return { obj: shadowed(g), floor: -1.12, cam: [0, 0.1, 6.2], target: [0, 0, 0] };
  },
  // หมอนอิง: ผ้าพองตรงกลาง ภาพอยู่ด้านหน้า
  cushion(tex) {
    const g = new THREE.Group(), S = 1.9;
    const puff = (front) => {
      const geo = new THREE.PlaneGeometry(S, S, 48, 48), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / (S / 2), y = p.getY(i) / (S / 2), f = Math.cos(x * Math.PI / 2) * Math.cos(y * Math.PI / 2);
        p.setZ(i, (front ? 1 : -1) * (0.04 + 0.34 * Math.pow(Math.max(0, f), 0.7)));
        p.setX(i, p.getX(i) * (1 - 0.05 * f)); p.setY(i, p.getY(i) * (1 - 0.05 * f));
      }
      p.needsUpdate = true; geo.computeVertexNormals();
      if (!front) geo.scale(-1, 1, 1);
      return geo;
    };
    g.add(new THREE.Mesh(puff(true), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })));
    g.add(new THREE.Mesh(puff(false), cotton(0xe8e2d6)));
    g.rotation.set(-0.08, -0.35, 0.04);
    return { obj: shadowed(g), floor: -0.98, cam: [0, 0.3, 5.8], target: [0, 0, 0] };
  },
  // จิ๊กซอว์: ภาพบนแผ่น มีรอยต่อ และชิ้นหนึ่งยกออกมา
  puzzle(tex) {
    const g = new THREE.Group(), S = 2, N = 6, c = S / N;
    const board = new THREE.Mesh(new THREE.BoxGeometry(S + 0.04, S + 0.04, 0.05), new THREE.MeshStandardMaterial({ color: 0xd9cfbd, roughness: 0.9 }));
    board.position.z = -0.03; g.add(board);
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(S, S), print(tex, { roughness: 0.8 })));
    const pts = [];
    for (let k = 1; k < N; k++) { const v = -S / 2 + k * c; pts.push(-S / 2, v, 0.003, S / 2, v, 0.003, v, -S / 2, 0.003, v, S / 2, 0.003); }
    const lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 })));
    // ชิ้นที่ยกออก: ช่องว่างสีเข้ม และชิ้นภาพวางเฉียงข้างๆ
    const [i, j] = [4, 1];
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(c, c), new THREE.MeshStandardMaterial({ color: 0xb8ad98, roughness: 1 }));
    hole.position.set(-S / 2 + (i + 0.5) * c, -S / 2 + (j + 0.5) * c, 0.004); g.add(hole);
    const pg = new THREE.PlaneGeometry(c, c), uv = pg.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i + uv.getX(k)) / N, (j + uv.getY(k)) / N);
    const piece = new THREE.Mesh(pg, print(tex, { roughness: 0.8 }));
    piece.position.set(S / 2 + 0.25, -S / 2 + 0.3, 0.12); piece.rotation.z = 0.4; g.add(piece);
    g.rotation.set(-0.55, -0.2, 0);
    return { obj: shadowed(g), floor: -0.95, cam: [0, 0.6, 5.8], target: [0, -0.1, 0] };
  },
  // แผ่นรองเมาส์: ยางดำ ขอบโค้ง ภาพเต็มด้านบน
  mousepad(tex) {
    const g = new THREE.Group(), S = 2.1;
    const pad = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(S, S, 0.14), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.95 }));
    pad.position.z = -0.05; g.add(pad);
    const top = new THREE.Mesh(fitUV(new THREE.ShapeGeometry(roundRect(S - 0.02, S - 0.02, 0.13), 8)), print(tex, { roughness: 0.75 }));
    top.position.z = 0.002; g.add(top);
    g.rotation.set(-0.62, -0.25, 0);
    return { obj: shadowed(g), floor: -0.95, cam: [0, 0.6, 5.8], target: [0, -0.1, 0] };
  },
  // พวงกุญแจอะคริลิก: แผ่นใส ภาพอยู่ข้างใน ห่วงและพวงด้านบน
  keychain(tex) {
    const g = new THREE.Group(), S = 1.35;
    const acrylic = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(S, S + 0.25, 0.16), { depth: 0.09, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 4 }),
      new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transmission: 0.9, thickness: 0.1, clearcoat: 1, transparent: true, opacity: 0.55 }));
    acrylic.position.set(0, -0.12, -0.045); g.add(acrylic);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(S - 0.12, S - 0.12), print(tex, { roughness: 0.3 }));
    art.position.set(0, -0.24, 0.001); g.add(art);
    const metal = new THREE.MeshPhysicalMaterial({ color: 0xc9ccd2, metalness: 1, roughness: 0.25 });
    const hole = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 12, 32), metal); hole.position.set(0, 0.62, 0.05); g.add(hole);
    for (let k = 0; k < 3; k++) {
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 10, 24), metal);
      link.scale.set(0.7, 1.2, 1); link.rotation.y = k % 2 ? Math.PI / 2 : 0; link.position.set(0, 0.72 + k * 0.11, 0.05); g.add(link);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 16, 64), metal); ring.position.set(0, 1.3, 0.05); ring.rotation.y = 0.9; g.add(ring);
    g.rotation.set(0, -0.3, 0.05);
    return { obj: shadowed(g), floor: -1.0, cam: [0, 0.35, 6.2], target: [0, 0.2, 0], sway: 0.5 };
  },
  // วอลเปเปอร์คอม: จอภาพพร้อมขาตั้ง ภาพเต็มจอ (ตัดบนล่างให้พอดีจอกว้าง)
  desktop(tex) {
    const g = new THREE.Group(), W = 2.7, H = 1.62;
    const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(W, H, 0.06), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3 }),
      new THREE.MeshPhysicalMaterial({ color: 0x1b1c20, metalness: 0.4, roughness: 0.4 }));
    frame.position.set(0, 0.35, -0.07); g.add(frame);
    const geo = new THREE.PlaneGeometry(W - 0.1, H - 0.1), uv = geo.attributes.uv, a = (W - 0.1) / (H - 0.1);
    for (let k = 0; k < uv.count; k++) uv.setY(k, 0.5 + (uv.getY(k) - 0.5) / a);
    const screen = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.1, clearcoat: 1 }));
    screen.position.set(0, 0.35, 0.016); g.add(screen);
    const stand = new THREE.MeshPhysicalMaterial({ color: 0xc8cad0, metalness: 0.8, roughness: 0.3 });
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.6, 0.06), stand); neck.position.set(0, -0.62, -0.12); g.add(neck);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.035, 0.5), stand); foot.position.set(0, -0.93, -0.05); g.add(foot);
    g.rotation.set(-0.05, -0.32, 0);
    return { obj: shadowed(g), floor: -0.95, cam: [0, 0.3, 6.4], target: [0, 0.1, 0] };
  },

  mug(tex) {
    const g = new THREE.Group();
    // ผนังแก้วมีความหนา: ด้านนอก ขอบปาก ด้านใน และก้น หมุนรอบแกน y
    const pts = [[0, -0.9], [0.72, -0.9], [0.79, -0.86], [0.8, -0.8], [0.8, 0.88], [0.785, 0.91], [0.755, 0.91], [0.74, 0.88], [0.74, -0.78], [0, -0.78]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    g.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 96), ceramic()));
    // ภาพพิมพ์รอบแก้ว: สี่เหลี่ยมจัตุรัสบนผิวโค้ง หันเข้าหากล้อง
    const ph = 1.05, arc = ph / 0.8;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.803, 0.803, ph, 64, 1, true, -arc / 2, arc), print(tex, { roughness: 0.3 })));
    // หูจับ
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.085, 24, 64, Math.PI * 1.15), ceramic());
    handle.rotation.z = -Math.PI * 1.15 / 2; handle.scale.set(1, 1.15, 1); handle.position.set(0.8, 0.02, 0);
    // หมุนให้หูจับอยู่ด้านข้าง (ตั้งฉากกับภาพ)
    g.add(handle);
    g.rotation.y = -0.45;
    return { obj: shadowed(g), floor: -0.9, cam: [0, 1.3, 6.2], target: [0, -0.05, 0] };
  },
  tee(tex) {
    // เสื้อแขวนบนไม้แขวน: ผ้าเป็นแผ่นตาราง (ตัดเป็นทรงเสื้อด้วย alphaMap) มีรอยยับและโค้งตามตัว แกว่งเบาๆ
    const g = new THREE.Group();
    const outline = [[-0.3, 1.0], [-0.2, 0.9], [0, 0.85], [0.2, 0.9], [0.3, 1.0], [0.62, 0.92], [0.98, 0.7], [1.16, 0.2], [0.78, 0.04],
      [0.72, -1.08], [0.36, -1.12], [0, -1.13], [-0.36, -1.12], [-0.72, -1.08], [-0.78, 0.04], [-1.16, 0.2], [-0.98, 0.7], [-0.62, 0.92]];
    const S = 2.4, N = 512, a = new Uint8Array(N * N * 4);
    const inside = (x, y) => { let c = false; for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) { const [xi, yi] = outline[i], [xj, yj] = outline[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const v = inside((px + 0.5) / N * S - S / 2, (py + 0.5) / N * S - S / 2) ? 255 : 0, k = (py * N + px) * 4;
      a[k] = a[k + 1] = a[k + 2] = v; a[k + 3] = 255;
    }
    const alpha = new THREE.DataTexture(a, N, N, THREE.RGBAFormat); alpha.needsUpdate = true;
    // รอยยับและความโค้งของผ้า
    const z = (x, y) => -0.16 * (x / 1.1) ** 2 + 0.018 * Math.sin(x * 7 + y * 2) + 0.012 * Math.sin(y * 9 - x * 3) - 0.04 * Math.max(0, Math.abs(x) - 0.75);
    const cloth = (front) => {
      const geo = new THREE.PlaneGeometry(S, S, 96, 96), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, (front ? 0.07 : -0.07) + z(p.getX(i), p.getY(i)) * (front ? 1 : 0.6));
      p.needsUpdate = true; geo.computeVertexNormals();
      const m = new THREE.MeshStandardMaterial({ color: front ? 0xffffff : 0xf1eee8, roughness: 0.95, alphaMap: alpha, alphaTest: 0.5, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, m);
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: alpha, alphaTest: 0.5 });
      return mesh;
    };
    g.add(cloth(true), cloth(false));
    // ภาพพิมพ์ที่หน้าอก ยับตามผ้า
    const pg = new THREE.PlaneGeometry(0.8, 0.8, 32, 32), pp = pg.attributes.position;
    for (let i = 0; i < pp.count; i++) pp.setZ(i, 0.074 + z(pp.getX(i), pp.getY(i) + 0.2));
    pp.needsUpdate = true; pg.computeVertexNormals();
    const pm = new THREE.Mesh(pg, print(tex, { roughness: 0.85 })); pm.position.y = 0.2; g.add(pm);
    // ไม้แขวนเสื้อ
    const wood = new THREE.MeshPhysicalMaterial({ color: 0xb88a5a, roughness: 0.5, clearcoat: 0.4 });
    const bar = new THREE.CatmullRomCurve3([[-1.0, 0.72], [-0.5, 0.94], [0, 1.02], [0.5, 0.94], [1.0, 0.72]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(bar, 48, 0.035, 12), wood));
    const hook = new THREE.CatmullRomCurve3([[0, 1.02], [0, 1.2], [0.05, 1.32], [0.16, 1.34], [0.2, 1.24]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(hook, 32, 0.016, 8), new THREE.MeshStandardMaterial({ color: 0x9a9a9e, metalness: 0.9, roughness: 0.3 })));
    g.position.y = -0.08;
    return { obj: shadowed(g), floor: -1.3, cam: [0, 0.1, 7.2], target: [0, 0, 0], sway: 0.5 };
  },
  poster(tex) {
    const g = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), new THREE.MeshStandardMaterial({ color: 0xf1eee8, roughness: 1 }));
    wall.position.z = -0.06; wall.receiveShadow = true; g.add(wall);
    // กรอบไม้สีดำ: สี่เหลี่ยมมีรูตรงกลาง
    const W = 1.5, H = 1.95, F = 0.1, outer = roundRect(W, H, 0.015);
    outer.holes.push(roundRect(W - 2 * F, H - 2 * F, 0.005));
    const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 3 }),
      new THREE.MeshPhysicalMaterial({ color: 0x232323, roughness: 0.45, clearcoat: 0.3 }));
    frame.castShadow = true; g.add(frame);
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * F, H - 2 * F), new THREE.MeshStandardMaterial({ color: 0xfaf8f3, roughness: 0.95 }));
    mat.position.z = 0.02; mat.receiveShadow = true; g.add(mat);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0), print(tex, { roughness: 0.7 }));
    pic.position.set(0, 0.08, 0.025); pic.receiveShadow = true; g.add(pic);
    return { obj: g, floor: null, cam: [0, 0, 5.6], target: [0, 0, 0], sway: 0.35 };
  },
  phone(tex) {
    const g = new THREE.Group();
    const W = 0.98, H = 2.02, R = 0.16;
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(W, H, R), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 6, curveSegments: 16 }),
      new THREE.MeshPhysicalMaterial({ color: 0x2a2b30, metalness: 0.7, roughness: 0.32, clearcoat: 0.6 }));
    body.position.z = -0.035; g.add(body);
    // จอ: ภาพตัดให้เต็มจอ (จอแคบกว่าภาพสี่เหลี่ยมจัตุรัส) และเรืองแสงเล็กน้อย
    const sw = W - 0.09, sh = H - 0.09;
    const screen = new THREE.Mesh(fitUV(new THREE.ShapeGeometry(roundRect(sw, sh, R - 0.04), 16), sw / sh),
      new THREE.MeshPhysicalMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 }));
    screen.position.z = 0.067; g.add(screen);
    const island = new THREE.Mesh(new THREE.ShapeGeometry(roundRect(0.26, 0.075, 0.037), 8), new THREE.MeshBasicMaterial({ color: 0x0b0b0c }));
    island.position.set(0, sh / 2 - 0.09, 0.069); g.add(island);
    // นาฬิกาหน้าจอล็อก (วันที่และเวลา) วาดเป็นภาพเมื่อมีหน้าเว็บ
    const clock = clockTexture();
    if (clock) {
      const cm = new THREE.Mesh(new THREE.PlaneGeometry(sw * 0.86, sw * 0.43), new THREE.MeshBasicMaterial({ map: clock, transparent: true }));
      cm.position.set(0, sh / 2 - 0.36, 0.068); g.add(cm);
    }
    // กล้องด้านหลัง
    const camBox = new THREE.Mesh(new THREE.ExtrudeGeometry(roundRect(0.36, 0.36, 0.08), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 2 }),
      new THREE.MeshPhysicalMaterial({ color: 0x34353b, metalness: 0.6, roughness: 0.25 }));
    camBox.rotation.y = Math.PI; camBox.position.set(W / 2 - 0.26, H / 2 - 0.26, -0.07); g.add(camBox);
    for (const [x, y] of [[-0.07, 0.07], [0.07, -0.07], [-0.07, -0.07]]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 32), new THREE.MeshPhysicalMaterial({ color: 0x0c0c10, metalness: 0.2, roughness: 0.05, clearcoat: 1 }));
      lens.rotation.x = Math.PI / 2; lens.position.set(W / 2 - 0.26 + x, H / 2 - 0.26 + y, -0.115); g.add(lens);
    }
    g.rotation.set(-0.08, -0.32, 0.03);
    return { obj: shadowed(g), floor: -1.12, cam: [0, 0.1, 6.2], target: [0, 0, 0] };
  },
  tote(tex) {
    const g = new THREE.Group();
    const W = 1.55, H = 1.6, canvas = cotton(0xe8dcbf);
    const geo = new THREE.ExtrudeGeometry(roundRect(W, H, 0.03), { depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.03, bevelSegments: 5, curveSegments: 8 });
    geo.translate(0, -0.25, -0.08);
    // ผ้าป่องตรงกลางเล็กน้อย
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = p.getX(i) / (W / 2), z = p.getZ(i); p.setZ(i, z + Math.sign(z || 1) * 0.05 * (1 - t * t)); }
    p.needsUpdate = true; geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, canvas));
    // หูกระเป๋า 2 ข้าง (หน้าและหลัง)
    for (const z of [0.15, -0.15]) {
      const curve = new THREE.CatmullRomCurve3([[-0.36, 0.5], [-0.34, 0.85], [-0.2, 1.1], [0, 1.16], [0.2, 1.1], [0.34, 0.85], [0.36, 0.5]].map(([x, y]) => new THREE.Vector3(x, y, z)));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.035, 10), cotton(0xd5c59f)));
    }
    const pg = new THREE.PlaneGeometry(0.95, 0.95, 16, 16), pp = pg.attributes.position;
    for (let i = 0; i < pp.count; i++) { const t = pp.getX(i) / (W / 2); pp.setZ(i, 0.142 + 0.05 * (1 - t * t)); }
    pp.needsUpdate = true; pg.computeVertexNormals();
    const pic = new THREE.Mesh(pg, print(tex, { roughness: 0.9 })); pic.position.y = -0.27; g.add(pic);
    g.rotation.y = -0.3;
    return { obj: shadowed(g), floor: -1.12, cam: [0, 0.15, 6.4], target: [0, 0, 0] };
  },
};

// ---------- ฉาก ----------
let envTex = null;
async function environment(renderer) {
  if (envTex !== null) return envTex;
  try {
    const { RoomEnvironment } = await import('./vendor/three/RoomEnvironment.js');
    const pm = new THREE.PMREMGenerator(renderer);
    envTex = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pm.dispose();
  } catch { envTex = false; }
  return envTex;
}

// ใช้โมเดล Meshy ถ้าโหลดไว้แล้ว (loadModel) ไม่อย่างนั้นใช้รูปทรงที่สร้างด้วยโค้ด
export function buildScene(kind, tex) {
  const b = loaded[kind] ? fromModel[kind](tex, loaded[kind]) : builders[kind](tex);
  const scene = new THREE.Scene();
  scene.name = kind;
  scene.add(b.obj);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd8d2c6, 1.3); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(2.5, 4, 4); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 6; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 15 });
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xfff4e6, 0.5); fill.position.set(-4, 1.5, 3); scene.add(fill);
  if (b.floor != null) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = b.floor - 0.001; floor.receiveShadow = true; scene.add(floor);
  }
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  camera.position.set(...b.cam); camera.lookAt(...b.target);
  return { scene, camera, obj: b.obj, sway: b.sway || 0, base: b.obj.rotation.y, target: new THREE.Vector3(...b.target) };
}

export function makeRenderer(opts = {}) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false, ...opts });
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  return r;
}

export async function renderStill(renderer, kind, tex, size) {
  await loadModel(kind);
  renderer.setSize(size, size, false);
  const s = buildScene(kind, tex);
  const env = await environment(renderer);
  if (env) { s.scene.environment = env; s.scene.environmentIntensity = 0.6; }
  renderer.render(s.scene, s.camera);
  dispose(s.scene);
}

function dispose(scene) {
  scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); [].concat(o.material).forEach(m => m.dispose()); } });
}

// ---------- ในเบราว์เซอร์: ภาพนิ่งในแถวภาพจำลอง และตัวดูแบบหมุนได้ ----------
let shared = null;
export function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
// สำหรับการทดสอบ: ใช้ตัวเรนเดอร์ปลอมแทน WebGL
export function setStillRenderer(r) { shared = r; }
// ทุกภาพนิ่งใช้ตัวเรนเดอร์ตัวเดียวกัน จึงต้องวาดทีละภาพ: ถ้าหลายภาพวาดพร้อมกัน ภาพที่เรนเดอร์ทีหลังจะทับ
// ภาพของช่องอื่นก่อนที่ช่องนั้นจะคัดลอกไป (เคยทำให้ทุกช่องขึ้นเป็นพวงกุญแจเหมือนกันหมด)
let stillQueue = Promise.resolve();
export function queueStill(job) {
  const run = stillQueue.then(job);
  stillQueue = run.catch(() => {});
  return run;
}
// วาดภาพนิ่งลงใน <canvas> 2D ของแถวภาพจำลอง
export function paintStill(el, kind, bmp) {
  return queueStill(async () => {
    shared ??= makeRenderer();
    const tex = makeTexture(bmp);
    try {
      await renderStill(shared, kind, tex, el.width);
      const g = el.getContext('2d');
      g.clearRect(0, 0, el.width, el.height);
      g.drawImage(shared.domElement, 0, 0, el.width, el.height);
    } finally { tex.dispose(); }
  });
}

// ตัวดูแบบหมุนได้: หมุนช้าๆ เอง ลากเพื่อหมุนเอง (มือถือใช้นิ้ว) คืนฟังก์ชันปิด
export async function openViewer(canvas, kind, bmp) {
  const { OrbitControls } = await import('./vendor/three/OrbitControls.js');
  const renderer = makeRenderer({ canvas });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const tex = makeTexture(bmp);
  await loadModel(kind);
  const s = buildScene(kind, tex);
  const env = await environment(renderer);
  if (env) { s.scene.environment = env; s.scene.environmentIntensity = 0.6; }
  const controls = new OrbitControls(s.camera, canvas);
  controls.target.copy(s.target);
  controls.enableDamping = true; controls.enablePan = false;
  controls.minDistance = 3.5; controls.maxDistance = 9;
  controls.minPolarAngle = Math.PI * 0.25; controls.maxPolarAngle = Math.PI * 0.62;
  if (s.sway) { controls.minAzimuthAngle = -0.6; controls.maxAzimuthAngle = 0.6; }
  else { controls.autoRotate = true; controls.autoRotateSpeed = 1.2; }
  let touched = false;
  controls.addEventListener('start', () => { touched = true; controls.autoRotate = false; });
  const fit = () => {
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 300;
    renderer.setSize(w, h, false); s.camera.aspect = w / h; s.camera.updateProjectionMatrix();
  };
  fit();
  const ro = 'ResizeObserver' in window ? new ResizeObserver(fit) : null; ro?.observe(canvas);
  let raf = 0, t0 = performance.now();
  const loop = now => {
    // โปสเตอร์ติดผนัง: แกว่งซ้ายขวาเล็กน้อยแทนการหมุนรอบ
    if (s.sway && !touched) s.obj.rotation.y = s.base + Math.sin((now - t0) / 1600) * s.sway;
    controls.update(); renderer.render(s.scene, s.camera);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => { cancelAnimationFrame(raf); ro?.disconnect(); controls.dispose(); dispose(s.scene); tex.dispose(); renderer.dispose(); };
}
