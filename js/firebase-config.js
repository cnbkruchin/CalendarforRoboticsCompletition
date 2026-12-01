// =============================================================
//  ตั้งค่าการเชื่อมต่อ Firebase
//  ค่ามาจาก Firebase Console → Project settings → General → Your apps → Web app
//  ค่าเหล่านี้ "ไม่ใช่ความลับ" — ความปลอดภัยของข้อมูลควบคุมด้วยไฟล์ firestore.rules
//
//  ⚠️ ถ้าแก้ไขไฟล์นี้ ให้คงบรรทัด "export default {" และ "};" ไว้เสมอ
//     แก้เฉพาะค่าในเครื่องหมาย "..." เท่านั้น
// =============================================================
export default {
  apiKey: "AIzaSyANdL4jwUKLG3UpD3pgWhFd7UKzUmOVcQ8",
  authDomain: "calendarroboticscompetition.firebaseapp.com",
  databaseURL: "https://calendarroboticscompetition-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "calendarroboticscompetition",
  storageBucket: "calendarroboticscompetition.firebasestorage.app",
  messagingSenderId: "614382603626",
  appId: "1:614382603626:web:8d05c5a17b32b5b2846913",
  measurementId: "G-R26ERE89Y9",

  // ---------- ตัวเลือกเพิ่มเติม ----------

  // แจ้งเตือนแบบ Push (ทำงานแม้ไม่ได้เปิดแอป ทั้ง iOS 16.4+ และ Android)
  // 1) Cloud Messaging → Web configuration → Web Push certificates → Generate key pair → คัดลอก "Key pair" มาใส่
  vapidKey: "",
  // 2) ตั้งเป็น true หลังติดตั้งตัวส่งแจ้งเตือนแล้ว (Cloud Functions "dailyReminders" หรือ GitHub Actions)
  //    ถ้ายังเป็น false แอปจะแจ้งเตือนจากในเครื่องตามเดิม
  serverReminders: false,

  // URL ปฏิทิน .ics สำหรับ "สมัครรับปฏิทิน" (เช่น Cloud Function "calendar")
  calendarFeedUrl: "",

  // ใช้ Firebase Emulator ระหว่างพัฒนา (ปกติให้เป็น false)
  emulator: false,
};
