// โหลด js/core.js (classic script) เข้ามาใช้ใน Node
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
require('../js/core.js');
export default globalThis.RoboCore;
