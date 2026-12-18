// ที่เก็บไฟล์ภาพ: เริ่มด้วยโฟลเดอร์ในเครื่อง
// ถ้าจะย้ายไป Cloudflare R2 / S3 ให้เขียนฟังก์ชัน put/get ชุดใหม่ที่ทำงานแบบเดียวกัน
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';

const full = key => {
  const p = path.resolve(config.storageDir, key);
  if (!p.startsWith(path.resolve(config.storageDir) + path.sep)) throw new Error('bad key');
  return p;
};

export async function put(key, buffer) {
  const p = full(key);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, buffer);
  return key;
}

export const get = key => fs.readFile(full(key));
