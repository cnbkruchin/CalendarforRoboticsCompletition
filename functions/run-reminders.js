#!/usr/bin/env node
// รันตัวส่งแจ้งเตือนนอก Cloud Functions — เช่นจาก GitHub Actions ตามเวลา (ใช้ได้กับแผน Spark ฟรี)
//
//   FIREBASE_SERVICE_ACCOUNT='{...json ของ service account...}'  (หรือ GOOGLE_APPLICATION_CREDENTIALS=ไฟล์)
//   SITE_URL=https://<user>.github.io/<repo>/                       (ไม่บังคับ)
//   node run-reminders.js [--dry-run] [--ics ไฟล์ปลายทาง.ics] [--no-push]
'use strict';
process.env.TZ = 'Asia/Bangkok';

const fs = require('fs');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { sendReminders, buildCalendar } = require('./reminders');

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

  const options = {};
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    options.credential = cert(sa);
    options.projectId = sa.project_id;
  }
  if (process.env.FIREBASE_PROJECT_ID) options.projectId = process.env.FIREBASE_PROJECT_ID;
  initializeApp(options);

  const db = getFirestore();
  const siteUrl = process.env.SITE_URL || '';

  const icsOut = value('--ics');
  if (icsOut) {
    fs.writeFileSync(icsOut, await buildCalendar({ db, siteUrl }));
    console.log(`✓ เขียนไฟล์ปฏิทิน ${icsOut}`);
  }
  if (!flag('--no-push')) {
    const stats = await sendReminders({ db, messaging: getMessaging(), siteUrl, dryRun: flag('--dry-run') });
    console.log('✓ ส่งแจ้งเตือน', JSON.stringify(stats));
  }
}

main().catch((err) => { console.error('✗', err.message || err); process.exit(1); });
