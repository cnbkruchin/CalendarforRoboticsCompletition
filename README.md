# RoboCal — ปฏิทินการแข่งขันหุ่นยนต์ (PWA + Firebase)

เว็บแอปสำหรับรวบรวมและติดตาม **รายการแข่งขันหุ่นยนต์ในแต่ละเดือน** แสดงชื่อรายการ สถานที่ ช่วงเวลารับสมัคร
และประเภทการแข่งขันที่จัดในแต่ละรายการ บนแดชบอร์ดที่อ่านง่าย พร้อม **แจ้งเตือนเมื่อใกล้ถึงกำหนด** และ
**แจ้งเตือนเมื่อเลยกำหนด** ติดตั้งลงหน้าจอหลักได้ทั้ง **iOS และ Android** (Progressive Web App)

ข้อมูลเก็บใน **Firebase Cloud Firestore** — ผู้ดูแลแก้ไขผ่านหน้า “จัดการข้อมูล” แล้วผู้ใช้ทุกคนเห็นทันทีแบบเรียลไทม์

> ถ้ายังไม่ได้ตั้งค่า Firebase แอปจะแสดง **ข้อมูลตัวอย่าง (สมมติ)** จาก `data/competitions.json` แบบอ่านอย่างเดียว

---

## ความสามารถ

| หน้า | รายละเอียด |
|---|---|
| **ภาพรวม (Dashboard)** | กำหนดปิดรับสมัครที่ใกล้ที่สุดพร้อมนับถอยหลัง · ตัวเลขสรุป (เปิดรับสมัคร / ใกล้ปิดรับ / แข่งเดือนนี้ / รอเปิดรับ) · รายการที่ต้องดำเนินการ · กำหนดการ 30 วันข้างหน้า · กราฟรายเดือน · กราฟประเภทการแข่งขัน |
| **ปฏิทิน** | มุมมองรายเดือน (ปัดซ้าย/ขวาบนมือถือ) วันแข่ง ● / ปิดรับสมัคร ▲ / เปิดรับสมัคร ◆ · ส่งออก .ics |
| **รายการ** | ค้นหา + กรองตามสถานะ ประเภท เดือน ภูมิภาค ระดับ และ “ที่ติดตาม” |
| **รายละเอียด** | ไทม์ไลน์ เปิดรับ → ปิดรับ → วันแข่ง · ตารางประเภทการแข่งขัน · แผนที่ · เพิ่มลงปฏิทิน / แชร์ |
| **แจ้งเตือน** | ด่วน · ใกล้ถึงกำหนด · เลยกำหนดรับสมัคร · ตัวเลขบนไอคอนแอป |
| **ตั้งค่า** | เปิด/ปิดการแจ้งเตือน · แจ้งล่วงหน้า 14/7/3/1 วัน/ในวันนั้น · เฉพาะที่ติดตาม · ธีม · สมัครรับปฏิทิน |
| **จัดการข้อมูล** | ผู้ดูแลเข้าสู่ระบบ (อีเมล/รหัสผ่าน หรือ Google) → เพิ่ม/แก้ไข/ทำสำเนา/ลบ · นำเข้า/สำรอง JSON |

ภาษาไทย ปี พ.ศ. · โหมดมืด · ใช้งานออฟไลน์ · รองรับโปรแกรมอ่านหน้าจอ · สีประเภทการแข่งขันผ่านการตรวจสำหรับผู้มีภาวะตาบอดสี

---

## สถาปัตยกรรม

```
 ผู้ใช้ (iOS / Android / คอม)                     Firebase
 ┌──────────────────────────┐   อ่านเรียลไทม์   ┌──────────────────────────────┐
 │ PWA (GitHub Pages หรือ    │ ◀──────────────── │ Firestore                    │
 │ Firebase Hosting)         │                   │  competitions/{id}  ข้อมูล   │
 │  • แคชออฟไลน์              │  ผู้ดูแลเขียน      │  meta/site          ชื่อ/สถานะ│
 │  • แจ้งเตือนในเครื่อง        │ ────────────────▶ │  admins/{uid}       ผู้ดูแล   │
 │  • ลงทะเบียนรับ push        │ ────────────────▶ │  subscriptions/{token} push  │
 └──────────────────────────┘                   └──────────────┬───────────────┘
            ▲  push (FCM)                                      │ ทุกวัน 08:00
            └──────────── Cloud Functions "dailyReminders" ◀────┘
                          หรือ GitHub Actions (แผนฟรี)
```

- **ผู้ใช้ทั่วไปไม่ต้องเข้าสู่ระบบ** — อ่านข้อมูลได้เลย
- **เขียนได้เฉพาะผู้ดูแล** บังคับด้วย `firestore.rules` (ทดสอบแล้วกับ Firebase Emulator)
- ตรรกะสถานะ/การแจ้งเตือนอยู่ใน `js/core.js` ไฟล์เดียว ใช้ร่วมกันทั้งแอป, Service Worker และเซิร์ฟเวอร์

---

## ตั้งค่า Firebase (ครั้งแรก ~15 นาที)

1. สร้างโปรเจกต์ที่ [Firebase Console](https://console.firebase.google.com/)
2. **Build → Firestore Database → Create database** → region `asia-southeast1` (สิงคโปร์) → *Production mode*
3. **Build → Authentication → Get started → Sign-in method** → เปิด **Email/Password** (และ **Google** ถ้าต้องการ)
   → แท็บ **Users → Add user** สร้างบัญชีผู้ดูแล
4. **Authentication → Settings → Authorized domains** → เพิ่มโดเมนเว็บ เช่น `cnbkruchin.github.io`
5. **Project settings → General → Your apps → Web (`</>`)** → คัดลอกค่า `firebaseConfig`
   ไปใส่ในไฟล์ **`js/firebase-config.js`** (ค่าเหล่านี้ไม่ใช่ความลับ ใส่ใน repo ได้)
6. ใช้กฎความปลอดภัย: **Firestore → Rules** → วางเนื้อหาไฟล์ `firestore.rules` → **Publish**
   (หรือ `npx firebase-tools deploy --only firestore:rules`)
7. เปิดแอป → เมนู **จัดการข้อมูล** → เข้าสู่ระบบ → แอปจะแสดง **UID** ของคุณ
   → Firestore → **Start collection** `admins` → Document ID = UID นั้น → เพิ่มฟิลด์ `email` → Save
8. กลับมาที่ **จัดการข้อมูล** → **นำเข้าข้อมูลตัวอย่าง** หรือ **นำเข้าไฟล์ JSON** หรือ **เพิ่มรายการ** เอง
   แล้วปิดเครื่องหมาย “ข้อมูลตัวอย่าง” เมื่อใส่ข้อมูลจริงแล้ว

> แผน **Spark (ฟรี)** เพียงพอสำหรับข้อ 1–8 (อ่าน 50,000 / เขียน 20,000 ครั้งต่อวัน)

---

## เผยแพร่เว็บแอป

**วิธี A — GitHub Pages (ง่ายที่สุด)**
Settings → Pages → **Deploy from a branch** → เลือก branch นี้ และ `/ (root)` → Save
แอปจะอยู่ที่ `https://cnbkruchin.github.io/CalendarforRoboticsCompletition/`

**วิธี B — Firebase Hosting** (ทุกอย่างอยู่ที่ Firebase ที่เดียว และเข้าสู่ระบบด้วย Google ได้เสถียรที่สุด)
```bash
npx firebase-tools login
npx firebase-tools use --add          # เลือกโปรเจกต์
npx firebase-tools deploy --only hosting,firestore:rules
```

ติดตั้งบนมือถือ: **iPhone/iPad (Safari)** ปุ่ม “แชร์” → “เพิ่มไปยังหน้าจอโฮม” · **Android (Chrome)** เมนู ⋮ → “ติดตั้งแอป”

> แก้ไข**โค้ด**ของแอปแล้ว ให้เพิ่มเลข `VERSION` ใน `sw.js` ด้วย เพื่อให้ผู้ใช้ได้รับเวอร์ชันใหม่ทันที
> (การแก้ไข**ข้อมูล**ใน Firestore ไม่ต้องทำอะไรเพิ่ม — ผู้ใช้เห็นทันที)

---

## การแจ้งเตือน

| ช่องทาง | iOS / iPadOS | Android | ต้องตั้งค่าเพิ่ม |
|---|---|---|---|
| รายการแจ้งเตือนในแอป + ตัวเลขบนไอคอน | ✅ | ✅ | — |
| แจ้งเตือนของระบบเมื่อเปิดแอป | ✅ iOS 16.4+ (ติดตั้งลงหน้าจอโฮมแล้ว) | ✅ | — |
| **Push จากเซิร์ฟเวอร์ (แม้ไม่ได้เปิดแอป)** | ✅ iOS 16.4+ (ติดตั้งลงหน้าจอโฮมแล้ว) | ✅ | Cloud Messaging + ตัวส่ง (ด้านล่าง) |
| ปฏิทินของเครื่อง (.ics) พร้อมการเตือน 7/3/1 วัน | ✅ | ✅ | — |

แจ้งล่วงหน้า **7 / 3 / 1 วัน และในวันนั้น** (ปรับได้) สำหรับวันปิดรับสมัคร วันเปิดรับสมัคร และวันแข่งขัน ·
แจ้ง **“เลยกำหนดรับสมัคร”** หลังวันปิดรับ · เลือกรับเฉพาะรายการที่กด ☆ ติดตามได้ · ไม่ส่งซ้ำ

### เปิดใช้ Push (Firebase Cloud Messaging)

1. **Project settings → Cloud Messaging → Web configuration → Web Push certificates → Generate key pair**
   → คัดลอก Key pair ไปใส่ `vapidKey` ใน `js/firebase-config.js`
2. ติดตั้ง **ตัวส่งแจ้งเตือน** (เลือก 1 แบบ):
   - **Cloud Functions** (ต้องเปลี่ยนเป็นแผน *Blaze* — การใช้งานระดับนี้มักไม่เสียค่าใช้จ่าย แต่ต้องผูกบัตร)
     ```bash
     cd functions && npm ci && cd ..
     npx firebase-tools deploy --only functions
     ```
     ได้ 2 ฟังก์ชัน: `dailyReminders` (ส่งทุกวัน 08:00 น.) และ `calendar` (URL ปฏิทิน .ics ที่อัปเดตเสมอ —
     นำ URL ไปใส่ `calendarFeedUrl` ใน `js/firebase-config.js`)
   - **GitHub Actions** (แผน *Spark* ฟรี) — ทำตามคำอธิบายในไฟล์ [`deploy/push-reminders.yml`](deploy/push-reminders.yml)
3. ตั้ง `serverReminders: true` ใน `js/firebase-config.js`
4. ผู้ใช้กด **“เปิดการแจ้งเตือน”** ในแอป — อุปกรณ์จะลงทะเบียนรับ push และส่งการตั้งค่า/รายการที่ติดตามไปยังเซิร์ฟเวอร์อัตโนมัติ

> ถ้า `serverReminders` ยังเป็น `false` แอปจะแจ้งเตือนจากในเครื่องตามปกติ (ไม่มีผลเสีย)

---

## รูปแบบข้อมูล

แต่ละรายการคือเอกสารใน collection `competitions` (Document ID = รหัสรายการ เช่น `siam-robo-league-2026`)
ไฟล์นำเข้า/สำรองใช้รูปแบบเดียวกับ `data/competitions.json` — โครงสร้างเต็มอยู่ใน `data/schema.json`

```jsonc
{
  "id": "siam-robo-league-2026",          // a-z 0-9 และ - (ใช้ใน URL, ห้ามซ้ำ)
  "name": "Siam Robo League 2026",
  "organizer": "สมาพันธ์หุ่นยนต์เยาวชน",
  "level": "national",                     // local | regional | national | international
  "region": "กรุงเทพฯ และปริมณฑล",
  "status": "confirmed",                   // confirmed | tentative | cancelled
  "venue": { "name": "ศูนย์การประชุมแห่งชาติสิริกิติ์", "province": "กรุงเทพมหานคร" },
  "registration": { "open": "2026-11-01", "close": "2026-12-02", "url": "https://…" },
  "event": { "start": "2026-12-19", "end": "2026-12-20" },
  "fee": "500–1,200 บาท/ทีม",
  "categories": [
    { "name": "Robot Sumo 3 kg", "type": "sumo", "level": "มัธยม", "teamSize": "2–3 คน", "fee": "800 บาท" }
  ]
}
```

- วันที่ใช้ **ปี ค.ศ.** `YYYY-MM-DD` (แอปแสดงเป็น พ.ศ.) · ปิดรับสมัครแบบระบุเวลาได้ เช่น `2026-12-02T17:00`
- `type`: `line` เดินตามเส้น · `sumo` ซูโม่ · `soccer` ฟุตบอล · `rescue` กู้ภัย · `ai` AI & Coding ·
  `lego` LEGO/RoboMission · `drone` โดรน · `maze` เขาวงกต · `other` อื่น ๆ

---

## พัฒนาในเครื่อง

```bash
npm start                 # เปิดเว็บที่ http://localhost:8080
npm test                  # ทดสอบตรรกะหลัก (สถานะ, การแจ้งเตือน, .ics, ตัวแปลงข้อมูล Firestore)
npm run validate          # ตรวจ data/competitions.json
npm run emulators         # Firebase Emulator (Firestore + Auth) — ต้องมี Java
```

ทดสอบกับ Emulator: ตั้ง `emulator: true` และ `apiKey: 'demo-key'`, `projectId: 'demo-robocal'` ใน `js/firebase-config.js` ชั่วคราว

## โครงสร้างโปรเจกต์

```
index.html · manifest.webmanifest · sw.js      แอป PWA + Service Worker (ออฟไลน์, push, แจ้งเตือนเบื้องหลัง)
css/app.css                                    ดีไซน์ (โทเค็นสี สว่าง/มืด)
js/core.js                                     ตรรกะกลาง (ใช้ร่วมกับ SW และเซิร์ฟเวอร์)
js/firebase-config.js                          ⚙️ ค่าการเชื่อมต่อ Firebase  ← ใส่ค่าที่นี่
js/firebase.js                                 Firestore / Auth / Cloud Messaging
js/app.js · state.js · ui.js · charts.js · notify.js · icons.js
js/views/                                      dashboard · calendar · list · detail · alerts · settings · admin
firestore.rules · firestore.indexes.json · firebase.json
functions/                                     Cloud Functions: dailyReminders, calendar + run-reminders.js
data/competitions.json · data/schema.json      ข้อมูลตัวอย่าง (ใช้นำเข้า) + โครงสร้างข้อมูล
scripts/ · tests/                              สคริปต์ (validate, build-ics, build-icons) และเทสต์
deploy/                                        GitHub Actions (ไม่บังคับ): เผยแพร่ Pages, ส่งแจ้งเตือน
```
