// ภาพจำลองสินค้าแบบ 3D (แก้ว เสื้อ โปสเตอร์ใส่กรอบ มือถือ กระเป๋า)
// รูปทรงทั้งหมดสร้างด้วยโค้ดในไฟล์นี้ ไม่ใช้โมเดลหรือภาพจากที่อื่น
// ภาพที่วางบนสินค้าคือภาพเล็ก 128 พิกเซลไม่มีลายน้ำ (mock.png) ไม่ใช่ไฟล์เต็มที่ขาย
// app.js โหลดไฟล์นี้เฉพาะตอนภาพจำลองเลื่อนเข้ามาในจอ ถ้าเครื่องไม่รองรับ WebGL จะใช้ภาพจำลองแบบเดิม
import * as THREE from './vendor/three/three.module.min.js';

export const KINDS = ['mug', 'tee', 'poster', 'phone', 'tote'];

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
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// ---------- วัสดุ ----------
const ceramic = () => new THREE.MeshPhysicalMaterial({ color: 0xfbfaf7, roughness: 0.22, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
const cotton = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0 });
const print = (tex, o = {}) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o });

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

export function buildScene(kind, tex) {
  const b = builders[kind](tex);
  const scene = new THREE.Scene();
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
// วาดภาพนิ่งลงใน <canvas> 2D ของแถวภาพจำลอง (ใช้ตัวเรนเดอร์ตัวเดียวร่วมกันทุกภาพ)
export async function paintStill(el, kind, bmp) {
  shared ??= makeRenderer();
  const tex = makeTexture(bmp);
  await renderStill(shared, kind, tex, el.width);
  const g = el.getContext('2d');
  g.clearRect(0, 0, el.width, el.height);
  g.drawImage(shared.domElement, 0, 0, el.width, el.height);
  tex.dispose();
}

// ตัวดูแบบหมุนได้: หมุนช้าๆ เอง ลากเพื่อหมุนเอง (มือถือใช้นิ้ว) คืนฟังก์ชันปิด
export async function openViewer(canvas, kind, bmp) {
  const { OrbitControls } = await import('./vendor/three/OrbitControls.js');
  const renderer = makeRenderer({ canvas });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const tex = makeTexture(bmp);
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
