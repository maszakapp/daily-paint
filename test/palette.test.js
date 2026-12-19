// ส่งออกจานสีของวัน: .hex (Lospec), .gpl (GIMP/Aseprite/Krita), .png แถบสี ไม่ต้องล็อกอิน
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const DB = process.env.TEST_DATABASE_URL;

test('ส่งออกจานสีของวัน', { skip: !DB && 'ไม่มี TEST_DATABASE_URL' }, async () => {
  process.env.DATABASE_URL = DB;
  process.env.JWT_SECRET = 'palette-test-secret';
  process.env.STORAGE_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'paint-pal-'));
  const { pool } = await import('../src/db.js');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await pool.query(await fs.readFile(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const { createApp } = await import('../src/app.js');
  const { dayKey, addDays, dayNumber } = await import('../src/day.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async p => { const r = await fetch(base + p); return { status: r.status, type: r.headers.get('content-type') || '', disp: r.headers.get('content-disposition') || '', body: Buffer.from(await r.arrayBuffer()) }; };
  try {
    const today = (await (await fetch(base + '/api/canvas/today')).json());
    const day = today.day, n = dayNumber(day), pal = today.palette;

    const hex = await get(`/api/canvases/${day}/palette.hex`);
    assert.equal(hex.status, 200);
    assert.match(hex.disp, new RegExp(`dailypaint-day-${n}\\.hex`));
    assert.equal(hex.body.toString(), pal.map(h => h.slice(1).toLowerCase()).join('\n') + '\n');

    const gpl = await get(`/api/canvases/${day}/palette.gpl`);
    assert.equal(gpl.status, 200);
    assert.match(gpl.disp, new RegExp(`dailypaint-day-${n}\\.gpl`));
    const lines = gpl.body.toString().trim().split('\n');
    assert.equal(lines[0], 'GIMP Palette');
    assert.match(lines[1], new RegExp(`^Name: Daily Paint DAY ${n}`));
    assert.equal(lines[2], `Columns: ${pal.length}`);
    const rows = lines.slice(4).map(l => l.trim().split(/\s+/).slice(0, 3).map(Number));
    assert.deepEqual(rows, pal.map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))));

    // แถบสี N×1 (หรือขยาย ?scale=) พิกเซลตรงกับจานสี
    for (const scale of [1, 8]) {
      const png = await get(`/api/canvases/${day}/palette.png?scale=${scale}`);
      assert.equal(png.status, 200);
      assert.equal(png.type, 'image/png');
      const { data, info } = await sharp(png.body).raw().toBuffer({ resolveWithObject: true });
      assert.deepEqual([info.width, info.height], [pal.length * scale, scale]);
      pal.forEach((h, i) => {
        const o = (i * scale) * info.channels;
        assert.deepEqual([...data.subarray(o, o + 3)], [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)));
      });
    }

    // จานสีของพรุ่งนี้ยังเปลี่ยนได้ จึงยังไม่เปิดให้โหลด; นามสกุลอื่นและวันที่ผิดไม่ได้
    assert.equal((await get(`/api/canvases/${addDays(dayKey(), 1)}/palette.hex`)).status, 404);
    assert.equal((await get(`/api/canvases/${day}/palette.exe`)).status, 404);
    assert.equal((await get('/api/canvases/2026-02-30/palette.hex')).status, 404);
    assert.equal((await get('/api/canvases/2020-01-01/palette.hex')).status, 404);
  } finally {
    server.close();
    await pool.end();
  }
});
