// Cloud Functions ของ Cwk Calendar Robotics Competitions (ต้องใช้แผน Blaze) — deploy: firebase deploy --only functions
//   dailyReminders : ทุกวัน 08:00 น. (เวลาไทย) ส่งแจ้งเตือน push ใกล้ปิดรับสมัคร / ใกล้วันแข่ง / เลยกำหนด
//   calendar       : URL ไฟล์ปฏิทิน .ics สำหรับ "สมัครรับปฏิทิน" (อัปเดตตามข้อมูลล่าสุดเสมอ)
// ตั้งค่า SITE_URL (URL ของเว็บแอป) ได้ตอน deploy ครั้งแรก หรือในไฟล์ functions/.env
'use strict';
process.env.TZ = 'Asia/Bangkok';

const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onRequest } = require('firebase-functions/v2/https');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { sendReminders, buildCalendar } = require('./reminders');

initializeApp();

const REGION = 'asia-southeast1';
const SITE_URL = defineString('SITE_URL', {
  default: '',
  description: 'URL ของเว็บแอป เช่น https://<user>.github.io/<repo>/ (ใช้ทำลิงก์ในการแจ้งเตือนและปฏิทิน)',
});

exports.dailyReminders = onSchedule(
  { schedule: '0 8 * * *', timeZone: 'Asia/Bangkok', region: REGION, retryCount: 1 },
  async () => {
    const stats = await sendReminders({
      db: getFirestore(), messaging: getMessaging(), siteUrl: SITE_URL.value(), logger,
    });
    logger.info('ส่งแจ้งเตือนแล้ว', stats);
  },
);

exports.calendar = onRequest({ region: REGION, cors: true }, async (req, res) => {
  const ics = await buildCalendar({ db: getFirestore(), siteUrl: SITE_URL.value() });
  res.set('Content-Type', 'text/calendar; charset=utf-8');
  res.set('Content-Disposition', 'inline; filename="cwk-calendar.ics"');
  res.set('Cache-Control', 'public, max-age=900');
  res.status(200).send(ics);
});
