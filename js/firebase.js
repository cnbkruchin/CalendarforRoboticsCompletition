// ชั้นข้อมูล Firebase: Firestore (ข้อมูลการแข่งขันแบบเรียลไทม์ + ออฟไลน์), Auth (ผู้ดูแล), Cloud Messaging (push)
// SDK โหลดจาก CDN ของ Firebase เฉพาะเมื่อตั้งค่าไว้แล้วเท่านั้น

// โหลดไฟล์ตั้งค่าแบบทนต่อความผิดพลาด — ถ้าไฟล์ผิดรูปแบบ แอปยังเปิดได้ (ใช้ข้อมูลตัวอย่าง) และแสดงคำแนะนำ
let config = {};
export let configError = '';
try {
  const mod = await import('./firebase-config.js');
  config = mod.default || mod.firebaseConfig || {};
  if (!mod.default && !mod.firebaseConfig) {
    configError = 'ไฟล์ js/firebase-config.js ต้องขึ้นต้นด้วย "export default {" (ไม่ใช่ "const firebaseConfig = {") — แก้เฉพาะค่าในเครื่องหมาย "..." แล้วคงโครงไฟล์เดิมไว้';
  }
} catch (e) {
  configError = `อ่านไฟล์ js/firebase-config.js ไม่ได้ (${e.message}) — ตรวจเครื่องหมาย , " { } ในไฟล์`;
}

const C = self.RoboCore;
const SDK_VERSION = '13.3.0';
const CDN = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;

export const configured = !!(config && config.apiKey && config.projectId);
export const pushAvailable = configured && !!config.vapidKey && !!config.serverReminders;
export const projectId = configured ? config.projectId : '';
export const calendarFeedUrl = configured ? (config.calendarFeedUrl || '') : '';

const emu = config.emulator
  ? { firestore: '127.0.0.1:8085', auth: 'http://127.0.0.1:9099', storage: '127.0.0.1:9199', ...(typeof config.emulator === 'object' ? config.emulator : {}) }
  : null;

let initPromise = null;
let app, db, fs;

// เก็บค่าที่ Service Worker ต้องใช้อ่านข้อมูลผ่าน REST ในเบื้องหลัง
if (configured) C.kv.set('fbConfig', { projectId: config.projectId, apiKey: config.apiKey, emulator: emu || false });
else C.kv.set('fbConfig', null);

function appOptions() {
  const { vapidKey, serverReminders, calendarFeedUrl: _c, emulator, ...opts } = config;
  return opts;
}

async function init() {
  if (!configured) throw new Error('ยังไม่ได้ตั้งค่า Firebase (js/firebase-config.js)');
  if (!initPromise) {
    initPromise = (async () => {
      const [appMod, fsMod] = await Promise.all([
        import(`${CDN}/firebase-app.js`),
        import(`${CDN}/firebase-firestore.js`),
      ]);
      app = appMod.initializeApp(appOptions());
      try {
        // แคชข้อมูลลงเครื่อง ใช้งานออฟไลน์ได้ และแชร์ระหว่างหลายแท็บ
        db = fsMod.initializeFirestore(app, {
          localCache: fsMod.persistentLocalCache({ tabManager: fsMod.persistentMultipleTabManager() }),
        });
      } catch (e) {
        db = fsMod.getFirestore(app);
      }
      if (emu) {
        const [h, p] = emu.firestore.split(':');
        fsMod.connectFirestoreEmulator(db, h, Number(p));
      }
      fs = fsMod;
    })();
    initPromise.catch(() => { initPromise = null; });
  }
  return initPromise;
}

// ข้อมูลรายการ + ผู้แก้ไขล่าสุด (_by, _at) สำหรับแสดงในหน้าผู้ดูแล — ไม่ถูกบันทึกกลับลงฐานข้อมูล
const withId = (snap) => {
  const d = snap.data();
  const at = d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : null;
  return { ...C.stripInternal(d), id: snap.id, ...(d.updatedBy ? { _by: d.updatedBy } : {}), ...(at ? { _at: at } : {}) };
};

/* ---------- อ่านข้อมูล ---------- */

/**
 * ติดตามข้อมูลแบบเรียลไทม์ — onData({ ...meta, competitions }, { fromCache }) ถูกเรียกทุกครั้งที่ข้อมูลเปลี่ยน
 * คืนค่าฟังก์ชันสำหรับยกเลิกการติดตาม
 */
export async function watchData(onData, onError) {
  await init();
  let comps = null;
  let meta = {};
  let compsFromCache = true;
  const emit = () => { if (comps) onData({ ...meta, competitions: comps }, { fromCache: compsFromCache }); };
  const u1 = fs.onSnapshot(fs.collection(db, 'competitions'), (snap) => {
    // ครั้งแรกที่เปิดแอปแคชยังว่าง — รอข้อมูลจากเซิร์ฟเวอร์ก่อน จะได้ไม่แสดงหน้าว่างชั่วขณะ
    if (snap.metadata.fromCache && snap.empty && comps === null) return;
    comps = snap.docs.map(withId);
    compsFromCache = snap.metadata.fromCache;
    emit();
  }, onError);
  const u2 = fs.onSnapshot(fs.doc(db, 'meta', 'site'), (snap) => {
    meta = snap.exists() ? C.stripInternal(snap.data()) : {};
    emit();
  }, () => { /* อ่าน meta ไม่ได้ก็ยังแสดงข้อมูลได้ */ });
  return () => { u1(); u2(); };
}

// ดึงข้อมูลล่าสุดจากเซิร์ฟเวอร์ (ปุ่ม "อัปเดตข้อมูล") — คืนค่า null หากออฟไลน์
export async function fetchFromServer() {
  await init();
  try {
    const [cs, ms] = await Promise.all([
      fs.getDocsFromServer(fs.collection(db, 'competitions')),
      fs.getDocFromServer(fs.doc(db, 'meta', 'site')).catch(() => null),
    ]);
    return { ...(ms && ms.exists() ? C.stripInternal(ms.data()) : {}), competitions: cs.docs.map(withId) };
  } catch (e) {
    return null;
  }
}

/* ---------- ผู้ดูแล (Firebase Authentication) ---------- */

let authPromise = null;
let auth, au;
async function initAuth() {
  await init();
  if (!authPromise) {
    authPromise = (async () => {
      au = await import(`${CDN}/firebase-auth.js`);
      auth = au.getAuth(app);
      auth.languageCode = 'th';
      if (emu) au.connectAuthEmulator(auth, emu.auth, { disableWarnings: true });
    })();
    authPromise.catch(() => { authPromise = null; });
  }
  return authPromise;
}

export async function onAuth(cb) {
  await initAuth();
  return au.onAuthStateChanged(auth, cb);
}
export async function signInEmail(email, password) {
  await initAuth();
  return au.signInWithEmailAndPassword(auth, email, password);
}
export async function signInGoogle() {
  await initAuth();
  return au.signInWithPopup(auth, new au.GoogleAuthProvider());
}
export async function resetPassword(email) {
  await initAuth();
  return au.sendPasswordResetEmail(auth, email);
}
export async function signOutUser() {
  await initAuth();
  return au.signOut(auth);
}
// ---------- ผู้ดูแลหลายระดับ ----------
// admins/{uid}: { email, name, role: owner|admin|editor|organizer, competitions: [id], active }
// เอกสารที่ไม่มี role (สร้างก่อนมีระบบระดับ) ถือเป็น owner
const normProfile = (snap) => {
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    uid: snap.id, email: d.email || '', name: d.name || '', role: d.role || 'owner',
    competitions: Array.isArray(d.competitions) ? d.competitions : [], active: d.active !== false,
    addedBy: d.addedBy || '', updatedBy: d.updatedBy || '',
  };
};

export function currentUser() { return auth ? auth.currentUser : null; }

// ติดตามสิทธิ์ของผู้ใช้คนนี้แบบเรียลไทม์ (เช่น ได้รับอนุมัติ/เปลี่ยนระดับแล้วเห็นผลทันที)
export async function watchProfile(uid, cb) {
  await init();
  return fs.onSnapshot(fs.doc(db, 'admins', uid), (snap) => cb(normProfile(snap)), () => cb(null));
}
export async function watchMyRequest(uid, cb) {
  await init();
  return fs.onSnapshot(fs.doc(db, 'accessRequests', uid), (snap) => cb(snap.exists() ? { uid, ...snap.data() } : null), () => cb(null));
}

export async function signUpEmail(email, password) {
  await initAuth();
  return au.createUserWithEmailAndPassword(auth, email, password);
}

export async function requestAccess({ name, message }) {
  await initAuth();
  const u = auth.currentUser;
  await fs.setDoc(fs.doc(db, 'accessRequests', u.uid), {
    email: u.email || '', name: String(name || '').slice(0, 100), message: String(message || '').slice(0, 500),
    requestedAt: fs.serverTimestamp(),
  });
}
export async function cancelRequest() {
  await initAuth();
  await fs.deleteDoc(fs.doc(db, 'accessRequests', auth.currentUser.uid));
}

// สำหรับ owner/admin: รายชื่อผู้ดูแลและคำขอที่รออนุมัติ (เรียลไทม์)
export async function watchTeam(cb, onError) {
  await init();
  let staff = null, requests = null;
  const emit = () => { if (staff && requests) cb({ staff, requests }); };
  const u1 = fs.onSnapshot(fs.collection(db, 'admins'), (snap) => { staff = snap.docs.map(normProfile); emit(); }, onError);
  const u2 = fs.onSnapshot(fs.collection(db, 'accessRequests'), (snap) => {
    requests = snap.docs.map((d) => {
      const r = d.data();
      return { uid: d.id, email: r.email || '', name: r.name || '', message: r.message || '',
        requestedAt: r.requestedAt && r.requestedAt.toMillis ? r.requestedAt.toMillis() : null };
    }).sort((a, b) => (a.requestedAt || 0) - (b.requestedAt || 0));
    emit();
  }, onError);
  return () => { u1(); u2(); };
}

function staffData(p) {
  const out = {
    email: p.email || '', name: p.name || '', role: p.role,
    competitions: p.role === 'organizer' ? (p.competitions || []) : [],
    active: p.active !== false, ...stamp(),
  };
  if (p.addedBy) out.addedBy = p.addedBy;
  return out;
}
export async function saveStaff(uid, profile) {
  await initAuth();
  await fs.setDoc(fs.doc(db, 'admins', uid), staffData(profile));
}
export async function removeStaff(uid) {
  await initAuth();
  await fs.deleteDoc(fs.doc(db, 'admins', uid));
}
export async function approveRequest(uid, profile) {
  await initAuth();
  const me = auth.currentUser;
  const batch = fs.writeBatch(db);
  batch.set(fs.doc(db, 'admins', uid), staffData({ ...profile, addedBy: me.email || me.uid }));
  batch.delete(fs.doc(db, 'accessRequests', uid));
  await batch.commit();
}
export async function rejectRequest(uid) {
  await initAuth();
  await fs.deleteDoc(fs.doc(db, 'accessRequests', uid));
}

export function authErrorText(err) {
  const code = (err && err.code) || '';
  return ({
    'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/invalid-login-credentials': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/wrong-password': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/user-not-found': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
    'auth/missing-password': 'กรุณากรอกรหัสผ่าน',
    'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
    'auth/user-disabled': 'บัญชีนี้ถูกระงับ',
    'auth/too-many-requests': 'ลองเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่',
    'auth/popup-closed-by-user': 'ปิดหน้าต่างเข้าสู่ระบบก่อนเสร็จสิ้น',
    'auth/popup-blocked': 'เบราว์เซอร์บล็อกหน้าต่างเข้าสู่ระบบ — อนุญาต pop-up หรือใช้อีเมล/รหัสผ่านแทน',
    'auth/operation-not-allowed': 'ยังไม่ได้เปิดวิธีเข้าสู่ระบบนี้ใน Firebase Console (Authentication → Sign-in method)',
    'auth/unauthorized-domain': 'โดเมนนี้ยังไม่ได้รับอนุญาต — เพิ่มใน Firebase Console → Authentication → Settings → Authorized domains',
    'auth/network-request-failed': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้',
    'auth/email-already-in-use': 'อีเมลนี้มีบัญชีอยู่แล้ว — กด “เข้าสู่ระบบ” แทน',
    'auth/weak-password': 'รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร',
    'auth/admin-restricted-operation': 'ระบบปิดการสมัครบัญชีเอง — ให้เจ้าของระบบสร้างบัญชีใน Firebase Console',
    'permission-denied': 'ไม่มีสิทธิ์เขียนข้อมูล — บัญชีนี้ยังไม่ได้เป็นผู้ดูแล หรือยังไม่ได้ deploy firestore.rules',
  })[code] || (err && err.message) || 'เกิดข้อผิดพลาด';
}

/* ---------- เขียนข้อมูล (เฉพาะผู้ดูแล — บังคับโดย firestore.rules) ---------- */

function stamp() {
  const u = auth && auth.currentUser;
  return { updatedAt: fs.serverTimestamp(), updatedBy: u ? (u.email || u.uid) : '' };
}
function touchMeta(batch) {
  batch.set(fs.doc(db, 'meta', 'site'), { updated: C.dateKey(new Date()), ...stamp() }, { merge: true });
}

// บันทึกรายการ (แทนที่ทั้งเอกสาร) — ถ้าเปลี่ยนรหัส จะลบเอกสารเดิมให้
export async function saveCompetition(comp, previousId) {
  await initAuth();
  const { id, ...data } = C.stripInternal(comp);
  const batch = fs.writeBatch(db);
  batch.set(fs.doc(db, 'competitions', id), { ...data, ...stamp() });
  if (previousId && previousId !== id) batch.delete(fs.doc(db, 'competitions', previousId));
  touchMeta(batch);
  await batch.commit();
}

export async function deleteCompetition(id) {
  await initAuth();
  const batch = fs.writeBatch(db);
  batch.delete(fs.doc(db, 'competitions', id));
  touchMeta(batch);
  await batch.commit();
}

export async function saveMeta(patch) {
  await initAuth();
  const batch = fs.writeBatch(db);
  batch.set(fs.doc(db, 'meta', 'site'), { ...patch, updated: C.dateKey(new Date()), ...stamp() }, { merge: true });
  await batch.commit();
}

/**
 * นำเข้าข้อมูลทั้งชุด (จากไฟล์ JSON) — replace = ลบรายการที่ไม่มีในไฟล์ออกด้วย
 * แบ่งเป็นชุดละไม่เกิน 400 รายการ (Firestore จำกัด 500 ต่อ batch)
 */
export async function importData(data, { replace = false, existingIds = [] } = {}) {
  await initAuth();
  const ops = [];
  const incoming = new Set();
  for (const c of data.competitions || []) {
    const { id, ...rest } = C.stripInternal(c);
    incoming.add(id);
    ops.push((b) => b.set(fs.doc(db, 'competitions', id), { ...rest, ...stamp() }));
  }
  if (replace) for (const id of existingIds) if (!incoming.has(id)) ops.push((b) => b.delete(fs.doc(db, 'competitions', id)));
  const meta = {};
  if (data.title) meta.title = data.title;
  if (typeof data.sample === 'boolean') meta.sample = data.sample;
  ops.push((b) => b.set(fs.doc(db, 'meta', 'site'), { ...meta, updated: C.dateKey(new Date()), ...stamp() }, { merge: true }));
  for (let i = 0; i < ops.length; i += 400) {
    const batch = fs.writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(batch));
    await batch.commit();
  }
  return incoming.size;
}

/* ---------- แจ้งเตือนแบบ Push (Firebase Cloud Messaging) ---------- */

let msgMod = null;
async function messaging() {
  await init();
  if (!msgMod) msgMod = await import(`${CDN}/firebase-messaging.js`);
  if (!(await msgMod.isSupported())) {
    const err = new Error('อุปกรณ์/เบราว์เซอร์นี้ไม่รองรับ push (บน iPhone ต้องติดตั้งแอปลงหน้าจอโฮมก่อน)');
    err.code = 'push/unsupported';
    throw err;
  }
  return msgMod.getMessaging(app);
}

function platform() {
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'web';
}

// prefs: { leadDays, scope, notifyOpen, overdue, followed: [] }
async function writeSubscription(token, prefs) {
  await fs.setDoc(fs.doc(db, 'subscriptions', token), {
    token,
    enabled: true,
    leadDays: prefs.leadDays,
    scope: prefs.scope,
    notifyOpen: !!prefs.notifyOpen,
    overdue: !!prefs.overdue,
    followed: (prefs.followed || []).slice(0, 500),
    platform: platform(),
    updatedAt: fs.serverTimestamp(),
  }, { merge: true });
}

// ลงทะเบียนรับ push — ต้องได้รับอนุญาตแจ้งเตือนก่อน และใช้ Service Worker ของแอป
export async function subscribePush(registration, prefs) {
  const m = await messaging();
  const token = await msgMod.getToken(m, { vapidKey: config.vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error('ไม่ได้รับ token สำหรับ push');
  const old = await C.kv.get('pushToken');
  if (old && old !== token) await fs.deleteDoc(fs.doc(db, 'subscriptions', old)).catch(() => {});
  await writeSubscription(token, prefs);
  await C.kv.set('pushToken', token);
  return token;
}

// อัปเดตการตั้งค่า/รายการที่ติดตามไปยังเซิร์ฟเวอร์
export async function updatePush(prefs) {
  const token = await C.kv.get('pushToken');
  if (!token) return;
  await init();
  await writeSubscription(token, prefs);
}

export async function unsubscribePush() {
  const token = await C.kv.get('pushToken');
  await C.kv.set('pushToken', null);
  if (!token) return;
  await init();
  await fs.deleteDoc(fs.doc(db, 'subscriptions', token)).catch(() => {});
  try {
    const m = await messaging();
    await msgMod.deleteToken(m);
  } catch (e) { /* ignore */ }
}

/* ---------- ไฟล์เอกสาร PDF (Cloud Storage for Firebase — ต้องใช้แผน Blaze) ---------- */

export const storageConfigured = configured && !!config.storageBucket;

let stPromise = null;
let st, stMod;
async function initStorage() {
  await initAuth(); // การอัปโหลดต้องใช้สิทธิ์ผู้ดูแล
  if (!stPromise) {
    stPromise = (async () => {
      stMod = await import(`${CDN}/firebase-storage.js`);
      st = stMod.getStorage(app);
      if (emu) stMod.connectStorageEmulator(st, '127.0.0.1', Number((emu.storage || '127.0.0.1:9199').split(':')[1]));
    })();
    stPromise.catch(() => { stPromise = null; });
  }
  return stPromise;
}

function safeName(name) {
  const base = String(name || 'document').replace(/\.pdf$/i, '')
    .normalize('NFKD').replace(/[^\w฀-๿-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `${base || 'document'}.pdf`;
}

/**
 * อัปโหลดไฟล์ PDF — onProgress(0..1) — คืนค่า { url, path, size, name }
 * คืนค่า task ผ่าน opts.onTask เพื่อให้ยกเลิกได้
 */
export async function uploadPdf(file, { onProgress, onTask } = {}) {
  if (!file) throw new Error('ไม่ได้เลือกไฟล์');
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    const err = new Error('รองรับเฉพาะไฟล์ PDF'); err.code = 'doc/not-pdf'; throw err;
  }
  if (file.size > C.MAX_DOC_BYTES) {
    const err = new Error(`ไฟล์ใหญ่เกิน ${C.fmtBytes(C.MAX_DOC_BYTES)}`); err.code = 'doc/too-large'; throw err;
  }
  await initStorage();
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 8);
  const uid = auth && auth.currentUser ? auth.currentUser.uid : '';
  if (!uid) { const err = new Error('กรุณาเข้าสู่ระบบผู้ดูแลก่อนอัปโหลด'); err.code = 'storage/unauthenticated'; throw err; }
  const path = `documents/${uid}/${stamp}-${rand}-${safeName(file.name)}`;
  const ref = stMod.ref(st, path);
  const task = stMod.uploadBytesResumable(ref, file, {
    contentType: 'application/pdf',
    cacheControl: 'public, max-age=86400',
    contentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  });
  if (onTask) onTask(task);
  await new Promise((resolve, reject) => {
    task.on('state_changed', (snap) => { if (onProgress && snap.totalBytes) onProgress(snap.bytesTransferred / snap.totalBytes); }, reject, resolve);
  });
  return { url: await stMod.getDownloadURL(ref), path, size: file.size, name: file.name };
}

// ลบไฟล์ที่ไม่ได้ใช้แล้ว (ไม่ถือเป็นข้อผิดพลาดถ้าไฟล์ถูกลบไปก่อนแล้ว)
export async function deleteFiles(paths) {
  const list = (paths || []).filter((p) => p && p.startsWith('documents/'));
  if (!list.length) return;
  await initStorage();
  await Promise.all(list.map((p) => stMod.deleteObject(stMod.ref(st, p)).catch(() => {})));
}

export function storageErrorText(err) {
  const code = (err && err.code) || '';
  if (code === 'doc/not-pdf' || code === 'doc/too-large') return err.message;
  return ({
    'storage/unauthorized': 'ไม่มีสิทธิ์อัปโหลด — ตรวจว่าเป็นผู้ดูแล และได้ Publish กฎใน storage.rules แล้ว',
    'storage/unauthenticated': 'กรุณาเข้าสู่ระบบผู้ดูแลก่อนอัปโหลด',
    'storage/canceled': 'ยกเลิกการอัปโหลดแล้ว',
    'storage/quota-exceeded': 'พื้นที่จัดเก็บไฟล์เต็ม',
    'storage/retry-limit-exceeded': 'อินเทอร์เน็ตไม่เสถียร อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง',
    'storage/bucket-not-found': 'ยังไม่ได้เปิดใช้ Cloud Storage ในโปรเจกต์ (ต้องใช้แผน Blaze) — วางลิงก์ PDF จาก Google Drive แทนได้',
    'storage/project-not-found': 'ยังไม่ได้เปิดใช้ Cloud Storage ในโปรเจกต์ (ต้องใช้แผน Blaze) — วางลิงก์ PDF จาก Google Drive แทนได้',
    'storage/object-not-found': 'ยังไม่ได้เปิดใช้ Cloud Storage ในโปรเจกต์ (ต้องใช้แผน Blaze) — วางลิงก์ PDF จาก Google Drive แทนได้',
    'storage/unauthorized-app': 'แอปนี้ไม่ได้รับอนุญาตให้ใช้ Cloud Storage (ตรวจ App Check ใน Firebase Console)',
    'storage/unknown': 'อัปโหลดไม่ได้ — ถ้ายังไม่ได้เปิด Cloud Storage (ต้องใช้แผน Blaze) ให้วางลิงก์ PDF จาก Google Drive แทน',
  })[code] || (err && err.message) || 'อัปโหลดไม่สำเร็จ';
}
