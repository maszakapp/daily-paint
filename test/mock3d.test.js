// ภาพจำลองสินค้า 3D: เสื้อ แก้ว กระเป๋าใช้โมเดล Meshy (มีรูปทรงจากโค้ดสำรอง) ใช้แค่ three.js ในเว็บเอง และโหลดเมื่อจำเป็น
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = f => fs.readFile(new URL('../' + f, import.meta.url), 'utf8');

test('ภาพจำลอง 3D', async t => {
  const M = await import('../public/mock3d.js');
  const THREE = await import('../public/vendor/three/three.module.min.js');

  await t.test('สร้างฉากได้ครบ 5 แบบ และวางภาพตัวอย่างลงบนสินค้า', () => {
    assert.deepEqual(M.KINDS, ['mug', 'tee', 'poster', 'phone', 'tote', 'sticker', 'phonecase', 'cushion', 'puzzle', 'mousepad', 'keychain', 'desktop']);
    const tex = M.makeTexture({ data: new Uint8Array(128 * 128 * 4).fill(200), width: 128, height: 128 });
    assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
    for (const k of M.KINDS) {
      const s = M.buildScene(k, tex);
      let printed = 0;
      s.scene.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m.map === tex)) printed++; });
      assert.ok(printed >= 1, k + ' ต้องมีภาพบนสินค้า');
      const box = new THREE.Box3().setFromObject(s.obj), h = box.max.y - box.min.y;
      if (k !== 'poster') assert.ok(h > 1.5 && h < 3, `${k} สูง ${h}`);
      assert.ok(s.camera.isPerspectiveCamera);
    }
  });

  await t.test('เสื้อ แก้ว กระเป๋าใช้โมเดล Meshy และภาพพิมพ์แนบไปกับผิวด้านหน้า', async () => {
    M.setModelReader(async url => {
      assert.match(url, /^\/models\/(mug|tee|tote)\.glb$/);
      const b = await fs.readFile(new URL('../public' + url, import.meta.url));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    });
    const tex = M.makeTexture({ data: new Uint8Array(64 * 64 * 4).fill(120), width: 64, height: 64 });
    for (const k of M.MODEL_KINDS) {
      const stat = await fs.stat(new URL(`../public/models/${k}.glb`, import.meta.url));
      assert.ok(stat.size < 700_000, `${k}.glb ใหญ่ ${stat.size}`);
      const geo = await M.loadModel(k);
      assert.ok(geo && geo.attributes.position.count > 10_000, k + ' โหลดโมเดลไม่ได้');
      const s = M.buildScene(k, tex);
      const meshes = []; s.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
      const print = meshes.find(o => o.material.map === tex), body = meshes.find(o => o.geometry.index?.count > 30_000);
      assert.ok(body, k + ' ต้องใช้ตัวโมเดล');
      assert.ok(print && print.geometry.attributes.position.count > 300, k + ' ภาพพิมพ์ต้องแนบกับผิว');
      const uv = print.geometry.attributes.uv.array;
      assert.ok(uv.some(u => u > 0.9) && uv.some(u => u < 0.1), k + ' ภาพพิมพ์ต้องเต็มกรอบ');
      // ภาพพิมพ์อยู่ด้านหน้าเท่านั้น
      const n = print.geometry.attributes.normal.array;
      for (let i = 2; i < n.length; i += 3) assert.ok(k === 'mug' || n[i] > 0, k + ' ภาพพิมพ์ไม่ควรอยู่ด้านหลัง');
      const box = new THREE.Box3().setFromObject(s.obj), h = box.max.y - box.min.y;
      assert.ok(h > 1.5 && h < 3, `${k} สูง ${h}`);
    }
    assert.equal(await M.loadModel('poster'), null);
  });

  await t.test('ไม่โหลดอะไรจากเว็บอื่น และมีสัญญาอนุญาตของ three.js', async () => {
    const src = await read('public/mock3d.js');
    assert.doesNotMatch(src, /https?:\/\//);
    for (const m of src.matchAll(/(?:from|import\()\s*'([^']+)'/g)) assert.match(m[1], /^\.\/vendor\/three\//);
    assert.match(await read('public/vendor/three/LICENSE'), /MIT License/);
    // โมเดล Meshy เป็น CC BY 4.0 ต้องให้เครดิตในตัวดู 3D และในข้อกำหนด
    assert.match(await read('public/index.html'), /data-i18n="mock\.credit"[\s\S]*creativecommons\.org\/licenses\/by\/4\.0/);
    const terms = await read('src/legal/terms.html');
    assert.match(terms, /Meshy AI[^<]*<a href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/"/);
    assert.match(terms, /made with Meshy AI/);
    for (const f of ['OrbitControls.js', 'RoomEnvironment.js']) assert.doesNotMatch(await read('public/vendor/three/' + f), /from 'three'/);
  });

  await t.test('ภาพนิ่งหลายช่องที่วาดพร้อมกัน แต่ละช่องได้สินค้าของตัวเอง (ไม่ขึ้นเป็นภาพเดียวกันหมด)', async () => {
    // ตัวเรนเดอร์ปลอม: จำว่าเรนเดอร์ฉากไหนล่าสุด ช่องที่คัดลอกภาพไปจะได้ชื่อฉากนั้น
    const fake = {
      domElement: { drawn: null },
      setSize() {},
      render(scene) { this.domElement.drawn = scene.name; },
    };
    M.setStillRenderer(fake);
    const cells = M.KINDS.map(kind => ({
      kind, got: null, width: 240, height: 240,
      getContext: () => ({ clearRect() {}, drawImage: src => { cells.find(c => c.kind === kind).got = src.drawn; } }),
    }));
    const bmp = { data: new Uint8Array(16 * 16 * 4).fill(90), width: 16, height: 16 };
    await Promise.all(cells.map(c => M.paintStill(c, c.kind, bmp)));
    for (const c of cells) assert.equal(c.got, c.kind, `ช่อง ${c.kind} ได้ภาพ ${c.got}`);
    // ช่องหนึ่งพัง ช่องถัดไปยังวาดได้
    const bad = M.paintStill({ width: 240, height: 240, getContext: () => { throw new Error('x'); } }, 'mug', bmp);
    const next = { kind: 'tee', got: null, width: 240, height: 240, getContext: () => ({ clearRect() {}, drawImage: src => { next.got = src.drawn; } }) };
    await assert.rejects(bad);
    await M.paintStill(next, 'tee', bmp);
    assert.equal(next.got, 'tee');
    M.setStillRenderer(null);
  });

  await t.test('หน้าเว็บโหลด 3D เมื่อต้องใช้ และกลับไปใช้ภาพแบนถ้าไม่รองรับ', async () => {
    const app = await read('public/app.js'), html = await read('public/index.html');
    assert.doesNotMatch(html, /three|mock3d/);
    assert.match(app, /import\('\/mock3d\.js'\)/);
    assert.match(app, /m\.webglOK\(\) \? m : null/);
    assert.match(app, /if \(!ok\) drawMock\(/);
    // ตัวดู 3D ใช้ canvas กันเซฟเหมือนภาพอื่นในร้าน และใช้ภาพเล็ก mock.png
    assert.match(html, /<canvas id="m3dCv" class="prot"/);
    assert.match(app, /loadBmp\(day, 'mock'\)/);
  });
});
