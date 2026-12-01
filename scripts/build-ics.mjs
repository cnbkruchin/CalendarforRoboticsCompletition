// สร้างไฟล์ปฏิทิน calendar.ics สำหรับให้ผู้ใช้ subscribe
// ใช้งาน: node scripts/build-ics.mjs [ไฟล์ปลายทาง] [URL เว็บไซต์]
// ถ้าตั้ง FIREBASE_PROJECT_ID (และ FIREBASE_API_KEY) จะอ่านข้อมูลจาก Firestore แทนไฟล์ data/competitions.json
import { readFileSync, writeFileSync } from 'node:fs';
import C from './load-core.mjs';

process.env.TZ = process.env.TZ || 'Asia/Bangkok';
const out = process.argv[2] || 'calendar.ics';
const siteUrl = process.argv[3] || process.env.SITE_URL || '';
const projectId = process.env.FIREBASE_PROJECT_ID;

const data = projectId
  ? await C.fetchFirestore({
    projectId,
    apiKey: process.env.FIREBASE_API_KEY || '',
    emulator: process.env.FIRESTORE_EMULATOR_HOST ? { firestore: process.env.FIRESTORE_EMULATOR_HOST } : false,
  })
  : JSON.parse(readFileSync('data/competitions.json', 'utf8'));
const list = C.normalize(data).competitions;
writeFileSync(out, C.buildICS(list, { siteUrl, name: data.title || 'Cwk Calendar Robotics Competitions' }));
console.log(`✓ เขียน ${out} (${list.length} รายการ จาก${projectId ? ` Firestore: ${projectId}` : ' data/competitions.json'})`);
