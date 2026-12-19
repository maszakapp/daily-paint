// ภาพจำลองสินค้า 3D: รูปทรงสร้างด้วยโค้ด ใช้แค่ three.js ในเว็บเอง และโหลดเมื่อจำเป็น
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const read = f => fs.readFile(new URL('../' + f, import.meta.url), 'utf8');

test('ภาพจำลอง 3D', async t => {
  const M = await import('../public/mock3d.js');
  const THREE = await import('../public/vendor/three/three.module.min.js');

  await t.test('สร้างฉากได้ครบ 5 แบบ และวางภาพตัวอย่างลงบนสินค้า', () => {
    assert.deepEqual(M.KINDS, ['mug', 'tee', 'poster', 'phone', 'tote']);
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

  await t.test('ไม่โหลดอะไรจากเว็บอื่น และมีสัญญาอนุญาตของ three.js', async () => {
    const src = await read('public/mock3d.js');
    assert.doesNotMatch(src, /https?:\/\//);
    for (const m of src.matchAll(/(?:from|import\()\s*'([^']+)'/g)) assert.match(m[1], /^\.\/vendor\/three\//);
    assert.match(await read('public/vendor/three/LICENSE'), /MIT License/);
    for (const f of ['OrbitControls.js', 'RoomEnvironment.js']) assert.doesNotMatch(await read('public/vendor/three/' + f), /from 'three'/);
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
