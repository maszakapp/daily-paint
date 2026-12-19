// คำสั่ง curl ที่สคริปต์ Aseprite สร้าง: ต้องใช้ได้ทั้ง Windows (cmd.exe) และ macOS/Linux (sh)
// ต้องมีตัวรัน Lua (lua5.4 / lua หรือ python3 + lupa) ถ้าไม่มีจะข้าม
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, exec } from 'node:child_process';
import { promisify } from 'node:util';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

// ตัวอ่านไฟล์ JSON ในหน้าเว็บ (public/app.js เป็นสคริปต์เบราว์เซอร์ จึงดึงเฉพาะฟังก์ชันนี้มารัน)
const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const fnSrc = appSrc.slice(appSrc.indexOf('function decodePointsWith'), appSrc.indexOf('const decodePoints ='));
const decodePointsWith = new Function('W', fnSrc + 'return decodePointsWith;')(256);

test('เว็บอ่านไฟล์ JSON ที่ Export จาก Aseprite (ไฟล์ตัวอย่างจากผู้ใช้ 2,100 จุด, CRLF)', () => {
  const text = fs.readFileSync(new URL('./fixtures/aseprite-export-1225.txt', import.meta.url), 'utf8');
  const d = decodePointsWith(text, 8);
  assert.equal(d.error, undefined);
  assert.equal(d.cells.length, 2100);
  assert.equal(d.skipped, 0);
  assert.equal(d.outside, 0);
  assert.ok(d.cells.every(([x, y, c]) => x >= 0 && x < 256 && y >= 0 && y < 256 && c >= 0 && c < 8));
  assert.deepEqual(d.cells[0], [79, 0, 7]);
  // BOM จาก Notepad ไม่เป็นปัญหา
  assert.equal(decodePointsWith('\uFEFF' + text, 8).cells.length, 2100);
  // จานสีวันนี้มีแค่ 4 สี: สี 4–7 ถูกข้ามและแจ้งจำนวน
  const small = decodePointsWith(text, 4);
  assert.equal(small.cells.length + small.skipped, 2100);
  assert.ok(small.skipped > 0);
});

test('เว็บปฏิเสธข้อมูลผิดรูปพร้อมเหตุผล และข้ามจุดนอกแคนวาส', () => {
  assert.equal(decodePointsWith('not json', 8).error, 'code.badJson');
  assert.equal(decodePointsWith('{"point":{}}', 8).error, 'code.badJson');
  assert.equal(decodePointsWith('[]', 8).error, 'code.empty');
  assert.deepEqual(decodePointsWith('[{"point":{"x":1,"y":1},"color":1},{"point":{"x":"2","y":1},"color":1}]', 8), { error: 'code.badItem', n: 2 });
  assert.equal(decodePointsWith('[{"point":{"x":1,"y":1},"color":-1}]', 8).error, 'code.badItem');
  const d = decodePointsWith('[{"point":{"x":300,"y":1},"color":1},{"point":{"x":3,"y":3},"color":2},{"point":{"x":3,"y":3},"color":5}]', 8);
  assert.equal(d.outside, 1);
  assert.deepEqual(d.cells, [[3, 3, 5]]); // ตำแหน่งซ้ำใช้อันหลังสุด
  assert.equal(decodePointsWith(JSON.stringify(Array.from({ length: 65537 }, () => ({ point: { x: 0, y: 0 }, color: 0 }))), 8).error, 'code.tooMany');
});

const LUA_FILE = fileURLToPath(new URL('../src/aseprite/daily-paint.lua', import.meta.url));

// รันโค้ด Lua ที่ได้ DP (ส่วนกลางของสคริปต์) แล้วคืนสิ่งที่ส่งออกมาเป็น JSON
function runLua(body) {
  const code = `local DP = dofile(${JSON.stringify(LUA_FILE)})\n${body}`;
  for (const bin of ['lua5.4', 'lua']) {
    const r = spawnSync(bin, ['-e', code], { encoding: 'utf8' });
    if (!r.error) return r.status === 0 ? r.stdout : (() => { throw new Error(r.stderr); })();
  }
  const py = 'import sys\nfrom lupa import LuaRuntime\nLuaRuntime().execute(sys.stdin.read())';
  const r = spawnSync('python3', ['-c', py], { input: code, encoding: 'utf8' });
  if (r.status === 0) return r.stdout;
  return null;
}
const hasLua = runLua('print("ok")')?.trim() === 'ok';
// ส่งข้อความกลับจาก Lua โดยไม่ต้องมีไลบรารี JSON: เข้ารหัสทุกไบต์เป็นเลขฐานสิบหก
const HEX = 'local function hex(s) return (tostring(s):gsub(".", function(c) return string.format("%02x", c:byte()) end)) end\n';
const sh = cmd => promisify(exec)(cmd, { shell: '/bin/sh', encoding: 'utf8' }).then(r => r.stdout, e => e.stdout); // ไม่บล็อก ให้เซิร์ฟเวอร์ในเทสต์ตอบได้
const unhex = s => Buffer.from(s.trim(), 'hex').toString('utf8');

test('คำสั่ง curl ของสคริปต์ Aseprite', { skip: !hasLua && 'ไม่มีตัวรัน Lua' }, async () => {
  const cmd = unhex(runLua(HEX + 'print(hex(DP.apiCommand("GET", "https://paint.example/api/aseprite/me", "dp_abc")))'));
  // Windows cmd.exe ตัดคำสั่งตรงตัวขึ้นบรรทัดใหม่ ทำให้ curl ไม่ได้ URL แล้วได้ HTTP 0
  assert.doesNotMatch(cmd, /[\r\n]/);
  assert.ok(cmd.includes(' -w "\\n%{http_code}" '), cmd); // \n แบบตัวอักษร ให้ curl แปลงเอง
  assert.ok(cmd.endsWith(' "https://paint.example/api/aseprite/me" 2>&1'), cmd);

  const up = unhex(runLua(HEX + 'print(hex(DP.apiCommand("POST", "https://paint.example/x", "dp_abc", [[C:\\Users\\A B\\Temp\\up.json]])))'));
  assert.ok(up.includes(' --data-binary @"C:\\Users\\A B\\Temp\\up.json" '), up);
  assert.doesNotMatch(up, /[\r\n]/);

  // ค่าที่มีเครื่องหมายคำพูดหรือขึ้นบรรทัดใหม่ถูกตัดทิ้ง (escape แบบเดียวที่ใช้ได้ทั้งสองระบบไม่มี)
  assert.equal(unhex(runLua(HEX + 'print(hex(DP.q("a\\"b\\nc")))')), '"abc"');

  // แยกผลลัพธ์: สำเร็จ, ต่อไม่ได้ (curl พิมพ์ error + 000), Windows ไม่มี curl, CRLF
  const parse = out => JSON.parse(unhex(runLua(HEX + `local c, b = DP.parseApi(${JSON.stringify(out)}); print(hex('{"code":' .. c .. ',"msg":"' .. DP.apiError(c, b):gsub('[\\\\"]', ''):gsub('%c', ' ') .. '"}'))`)));
  assert.deepEqual(parse('{"used":3}\n200'), { code: 200, msg: 'HTTP 200' });
  const fail = parse('curl: (6) Could not resolve host: paint.example\n000');
  assert.equal(fail.code, 0);
  assert.match(fail.msg, /Could not resolve host/);
  assert.match(parse("'curl' is not recognized as an internal or external command,\r\n").msg, /not recognized/);
  assert.deepEqual(parse('{"error":"nope"}\r\n401\r\n'), { code: 401, msg: 'nope' });

  // ไฟล์ที่ปุ่ม Export JSON file เขียน อ่านกลับบนเว็บได้ครบ
  const exported = unhex(runLua(HEX + 'local g = {}; g[0] = 1; g[5 * 256 + 79] = 7; g[255 * 256 + 255] = 3; print(hex((DP.encodePoints(g))))'));
  assert.equal(exported, '[\n{"point":{"x":0,"y":0},"color":1},\n{"point":{"x":79,"y":5},"color":7},\n{"point":{"x":255,"y":255},"color":3}\n]');
  assert.deepEqual(decodePointsWith(exported, 8).cells, [[0, 0, 1], [79, 5, 7], [255, 255, 3]]);

  // ไฟล์ Export มีวันที่ด้วย เว็บรู้ว่ามาจากจานสีของวันไหน
  const withDay = unhex(runLua(HEX + 'local g = {}; g[0] = 1; print(hex((DP.encodeExport("2026-12-19", g))))'));
  assert.equal(withDay, '{"day":"2026-12-19","pixels":[\n{"point":{"x":0,"y":0},"color":1}\n]}');
  assert.deepEqual(decodePointsWith(withDay, 8), { date: '2026-12-19', cells: [[0, 0, 1]], skipped: 0, outside: 0 });

  // Windows ชื่อผู้ใช้ภาษาไทย: ใช้โฟลเดอร์ Public แทนที่อยู่ที่ cmd.exe อ่านเพี้ยน
  const safe = (p, win, pub) => unhex(runLua(HEX + `print(hex(DP.safeTempDir(${JSON.stringify(p)}, ${win}, ${pub === null ? 'nil' : JSON.stringify(pub)})))`));
  assert.equal(safe('C:\\Users\\สมชาย\\AppData\\Local\\Temp', true, 'C:\\Users\\Public'), 'C:\\Users\\Public');
  assert.equal(safe('C:\\Users\\สมชาย\\AppData\\Local\\Temp', true, null), 'C:\\Users\\Public');
  assert.equal(safe('C:\\Users\\Som\\AppData\\Local\\Temp', true, 'C:\\Users\\Public'), 'C:\\Users\\Som\\AppData\\Local\\Temp');
  assert.equal(safe('/tmp/สมชาย', false, null), '/tmp/สมชาย'); // macOS/Linux ไม่เปลี่ยน

  // สคริปต์เลือกสีพื้นหลังแบบเดียวกับเว็บ (Lua นับลำดับจาก 1)
  const bgLua = runLua('print(DP.bgIndex({{27,42,74},{42,157,143},{233,196,106},{253,240,213},{244,162,97}}))').trim();
  assert.equal(bgLua, '4');

  // รันคำสั่งจริงผ่าน sh กับเซิร์ฟเวอร์ในเครื่อง (macOS/Linux)
  if (process.platform === 'win32' || spawnSync('curl', ['--version']).error) return;
  const srv = http.createServer((req, res) => res.end(req.headers.authorization)).listen(0);
  const port = srv.address().port;
  try {
    const real = unhex(runLua(HEX + `print(hex(DP.apiCommand("GET", "http://127.0.0.1:${port}/api/aseprite/me", "dp_abc")))`));
    const out = await sh(real);
    assert.equal(out, 'Bearer dp_abc\n200');
    await new Promise(r => srv.close(r));
    const down = await sh(real);
    assert.match(down, /\n000$/);
  } finally { if (srv.listening) srv.close(); }
});
