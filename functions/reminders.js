// ตรรกะฝั่งเซิร์ฟเวอร์: ส่งแจ้งเตือน push ตามกำหนดการ และสร้างไฟล์ปฏิทิน (.ics) จากข้อมูลใน Firestore
// ใช้ js/core.js ชุดเดียวกับในแอป (ตอน deploy จะถูกคัดลอกมาเป็น functions/core.js)
'use strict';

// คำนวณ "วัน" ตามเวลาประเทศไทย (เซิร์ฟเวอร์ใช้ UTC เป็นค่าเริ่มต้น)
process.env.TZ = process.env.TZ || 'Asia/Bangkok';

const path = require('path');
const fs = require('fs');

function loadCore() {
  const local = path.join(__dirname, 'core.js');
  require(fs.existsSync(local) ? local : path.join(__dirname, '..', 'js', 'core.js'));
  return globalThis.RoboCore;
}
const C = loadCore();

// token ที่ใช้ไม่ได้แล้ว (ผู้ใช้ถอนการติดตั้ง/ปิดการแจ้งเตือน) — ลบทิ้ง
const DEAD_TOKEN = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

async function loadData(db) {
  const [cs, meta] = await Promise.all([
    db.collection('competitions').get(),
    db.collection('meta').doc('site').get(),
  ]);
  return C.normalize({
    ...(meta.exists ? C.stripInternal(meta.data()) : {}),
    competitions: cs.docs.map((d) => ({ ...C.stripInternal(d.data()), id: d.id })),
  });
}

function absoluteUrl(url, siteUrl) {
  if (!siteUrl || !/^https:\/\//.test(siteUrl)) return undefined;
  try { return new URL(url, siteUrl).href; } catch (e) { return undefined; }
}

/**
 * ส่งแจ้งเตือนให้ทุกอุปกรณ์ที่ลงทะเบียนไว้ ตามการตั้งค่าของแต่ละเครื่อง (ไม่ส่งซ้ำ)
 * คืนค่าสถิติ { subscribers, sent, failed, removed }
 */
async function sendReminders({ db, messaging, siteUrl = '', now = new Date(), dryRun = false, logger = console }) {
  const data = await loadData(db);
  const subs = await db.collection('subscriptions').where('enabled', '==', true).get();
  const stats = { competitions: data.competitions.length, subscribers: subs.size, sent: 0, failed: 0, removed: 0 };

  for (const doc of subs.docs) {
    const s = doc.data();
    if (!s.token) continue;
    const plan = C.planNotifications(data.competitions, {
      settings: s, followed: s.followed || [], log: s.notified || {}, now,
    });
    if (!plan.items.length) continue;

    let dead = false;
    let delivered = 0;
    for (const it of plan.items) {
      const link = absoluteUrl(it.url, siteUrl);
      const message = {
        token: s.token,
        // ส่งแบบ data — Service Worker ของแอป (sw.js) เป็นผู้แสดงการแจ้งเตือน
        data: { title: it.title, body: it.options.body, url: it.url, tag: it.options.tag },
        webpush: { headers: { Urgency: 'high', TTL: '86400' }, ...(link ? { fcmOptions: { link } } : {}) },
      };
      if (dryRun) {
        logger.log(`[dry-run] ${s.platform || 'web'} ${doc.id.slice(0, 10)}… → ${it.title}`);
        stats.sent++;
        continue;
      }
      try {
        await messaging.send(message);
        stats.sent++;
        delivered++;
      } catch (err) {
        const code = err.code || (err.errorInfo && err.errorInfo.code);
        if (DEAD_TOKEN.has(code)) { dead = true; break; }
        stats.failed++;
        logger.warn(`ส่งไม่สำเร็จ (${code || err.message})`);
      }
    }
    if (dryRun) continue;
    if (dead) {
      await doc.ref.delete();
      stats.removed++;
    } else if (delivered) {
      await doc.ref.update({ notified: plan.log, lastSentAt: new Date() });
    }
  }
  return stats;
}

async function buildCalendar({ db, siteUrl = '' }) {
  const data = await loadData(db);
  return C.buildICS(data.competitions, { siteUrl, name: data.title || 'Cwk Calendar Robotics Competitions' });
}

module.exports = { sendReminders, buildCalendar, loadData };
