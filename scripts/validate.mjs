// ตรวจความถูกต้องของไฟล์ข้อมูล — ใช้งาน: node scripts/validate.mjs [path]
import { readFileSync } from 'node:fs';
import C from './load-core.mjs';

const file = process.argv[2] || 'data/competitions.json';
let data;
try {
  data = JSON.parse(readFileSync(file, 'utf8'));
} catch (err) {
  console.error(`✗ อ่าน ${file} ไม่ได้: ${err.message}`);
  process.exit(1);
}
const { errors, warnings } = C.validate(data);
for (const w of warnings) console.warn(`⚠ ${w}`);
for (const e of errors) console.error(`✗ ${e}`);
if (errors.length) {
  console.error(`\nพบข้อผิดพลาด ${errors.length} ข้อใน ${file}`);
  process.exit(1);
}
console.log(`✓ ${file}: ${data.competitions.length} รายการ ถูกต้อง${warnings.length ? ` (คำเตือน ${warnings.length} ข้อ)` : ''}`);
