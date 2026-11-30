// =============================================================
//  ตั้งค่าการเชื่อมต่อ Firebase
//  คัดลอกค่าจาก Firebase Console → Project settings → General → Your apps → Web app (</>)
//  ค่าเหล่านี้ "ไม่ใช่ความลับ" — ความปลอดภัยของข้อมูลควบคุมด้วยไฟล์ firestore.rules
//
//  ถ้าเว้น apiKey / projectId ว่างไว้ แอปจะแสดงข้อมูลตัวอย่างจาก data/competitions.json (อ่านอย่างเดียว)
// =============================================================
export default {
  apiKey: '',
  authDomain: '',          // เช่น my-project.firebaseapp.com
  projectId: '',           // เช่น my-project
  storageBucket: '',
  messagingSenderId: '',
  appId: '',

  // ---------- ตัวเลือกเพิ่มเติม ----------

  // แจ้งเตือนแบบ Push (ทำงานแม้ไม่ได้เปิดแอป ทั้ง iOS 16.4+ และ Android)
  // 1) Cloud Messaging → Web configuration → Web Push certificates → Generate key pair → คัดลอก "Key pair" มาใส่
  vapidKey: '',
  // 2) ตั้งเป็น true หลัง deploy ตัวส่งแจ้งเตือนแล้ว (Cloud Functions "dailyReminders" หรือ GitHub Actions)
  //    ถ้ายังเป็น false แอปจะแจ้งเตือนจากในเครื่องตามเดิม
  serverReminders: false,

  // URL ปฏิทิน .ics สำหรับ "สมัครรับปฏิทิน" (เช่น Cloud Function "calendar")
  // ตัวอย่าง: https://asia-southeast1-my-project.cloudfunctions.net/calendar
  calendarFeedUrl: '',

  // ใช้ Firebase Emulator ระหว่างพัฒนา (true หรือ { firestore: '127.0.0.1:8085', auth: 'http://127.0.0.1:9099' })
  emulator: false,
};
