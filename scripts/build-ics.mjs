// สร้างไฟล์ปฏิทิน calendar.ics สำหรับให้ผู้ใช้ subscribe — ใช้งาน: node scripts/build-ics.mjs [outFile] [siteUrl]
import { readFileSync, writeFileSync } from 'node:fs';
import C from './load-core.mjs';

process.env.TZ = process.env.TZ || 'Asia/Bangkok';
const out = process.argv[2] || 'calendar.ics';
const siteUrl = process.argv[3] || process.env.SITE_URL || '';
const data = JSON.parse(readFileSync('data/competitions.json', 'utf8'));
const list = C.normalize(data).competitions;
writeFileSync(out, C.buildICS(list, { siteUrl, name: data.title || 'ปฏิทินการแข่งขันหุ่นยนต์' }));
console.log(`✓ เขียน ${out} (${list.length} รายการ)`);
