import { config } from './config.js';
import { createApp } from './app.js';
import { startJobs } from './jobs.js';

createApp().listen(config.port, () => {
  console.log(`เซิร์ฟเวอร์ทำงานที่ ${config.publicUrl} (พอร์ต ${config.port})`);
  startJobs();
});
