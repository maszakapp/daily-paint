// หน้าแรกใส่เลขเวอร์ชันให้ไฟล์สคริปต์/สไตล์ และไม่ให้เบราว์เซอร์ใช้หน้าเก่าที่จำไว้
import test from 'node:test';
import assert from 'node:assert/strict';

test('หน้าแรกมีเลขเวอร์ชันของไฟล์และไม่แคช', async () => {
  process.env.JWT_SECRET ||= 'cache-test-secret';
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await fetch(base + '/');
    assert.equal(r.headers.get('cache-control'), 'no-cache');
    const html = await r.text();
    const m = html.match(/src="\/app\.js\?v=([0-9a-f]{10})"/);
    assert.ok(m, 'app.js มีเลขเวอร์ชัน');
    assert.match(html, /href="\/style\.css\?v=[0-9a-f]{10}"/);
    assert.match(html, /src="\/i18n\.js\?v=[0-9a-f]{10}"/);
    // นาฬิกานับถอยหลังซ่อนไว้ตั้งแต่แรก (ไม่โผล่ระหว่างโหลด)
    assert.match(html, /id="cdBox" hidden/);
    const js = await fetch(`${base}/app.js?v=${m[1]}`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('cache-control'), /immutable/);
    assert.equal((await fetch(base + '/app.js')).headers.get('cache-control'), 'no-cache');
  } finally { server.close(); }
});
