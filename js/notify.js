// การแจ้งเตือนบนอุปกรณ์ (Notification API + Service Worker + Periodic Background Sync + App Badge)
import { state, saveSettings } from './state.js';
import * as fb from './firebase.js';

const C = self.RoboCore;
const PERIODIC_TAG = 'robocal-deadlines';

export function env() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return {
    ios, android, standalone,
    notification: 'Notification' in window,
    sw: 'serviceWorker' in navigator,
    badge: 'setAppBadge' in navigator,
  };
}

export function permission() {
  return 'Notification' in window ? Notification.permission : 'unsupported';
}

async function swReady(timeout = 3000) {
  if (!('serviceWorker' in navigator)) return null;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((r) => setTimeout(() => r(null), timeout)),
  ]);
}

export async function show(title, options = {}) {
  const reg = await swReady();
  if (reg && reg.showNotification) return reg.showNotification(title, options);
  if ('Notification' in window) {
    const n = new Notification(title, options);
    n.onclick = () => { window.focus(); if (options.data && options.data.url) location.hash = options.data.url.split('#')[1] || '/'; };
  }
  return undefined;
}

export async function registerPeriodicSync() {
  const reg = await swReady();
  if (!reg || !('periodicSync' in reg)) return false;
  try {
    const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
    if (status.state !== 'granted') return false;
    await reg.periodicSync.register(PERIODIC_TAG, { minInterval: 6 * 60 * 60 * 1000 });
    return true;
  } catch (e) {
    return false;
  }
}

export async function unregisterPeriodicSync() {
  const reg = await swReady();
  try { if (reg && 'periodicSync' in reg) await reg.periodicSync.unregister(PERIODIC_TAG); } catch (e) { /* ignore */ }
}

// การตั้งค่าที่ส่งให้เซิร์ฟเวอร์ใช้ตัดสินว่าจะส่ง push อะไร
export function pushPrefs() {
  const s = state.settings;
  return { leadDays: s.leadDays, scope: s.scope, notifyOpen: s.notifyOpen, overdue: s.overdue, followed: [...state.followed] };
}

// ลงทะเบียน push กับ Firebase Cloud Messaging (ถ้าตั้งค่าไว้) — ล้มเหลวก็ยังใช้การแจ้งเตือนในเครื่องได้
export async function enablePush() {
  if (!fb.pushAvailable || permission() !== 'granted') return false;
  try {
    const reg = await swReady(8000);
    if (!reg) throw new Error('Service Worker ยังไม่พร้อม');
    await fb.subscribePush(reg, pushPrefs());
    await saveSettings({ push: true });
    return true;
  } catch (e) {
    console.warn('push subscribe failed', e);
    await saveSettings({ push: false });
    return false;
  }
}

// ขออนุญาตและเปิดการแจ้งเตือน (ต้องเรียกจากการกดปุ่มของผู้ใช้)
export async function enable() {
  if (!('Notification' in window)) return 'unsupported';
  let p = Notification.permission;
  if (p === 'default') p = await Notification.requestPermission();
  if (p === 'granted') {
    await saveSettings({ enabled: true });
    await enablePush();
    await registerPeriodicSync();
    await check();
  }
  return p;
}

export async function disable() {
  if (state.settings.push) await fb.unsubscribePush().catch(() => {});
  await saveSettings({ enabled: false, push: false });
  await unregisterPeriodicSync();
}

// ส่งการตั้งค่าล่าสุดไปยังเซิร์ฟเวอร์ (หน่วงเวลาเล็กน้อยเพื่อรวมการเปลี่ยนแปลงหลายครั้ง)
let syncTimer = 0;
export function syncPush() {
  if (!state.settings.push) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { fb.updatePush(pushPrefs()).catch((e) => console.warn('push sync failed', e)); }, 800);
}

// เมื่อเปิดแอป: ต่ออายุ token ของ push (token อาจเปลี่ยนได้)
export async function refreshPush() {
  if (!state.settings.enabled || permission() !== 'granted') return;
  if (fb.pushAvailable) await enablePush();
  else if (state.settings.push) await saveSettings({ push: false }); // ปิดระบบ push ฝั่งเซิร์ฟเวอร์แล้ว → กลับไปแจ้งเตือนในเครื่อง
}

export async function check() {
  updateBadge();
  if (permission() !== 'granted' || !state.settings.enabled || !state.list.length) return 0;
  try {
    return await C.runNotificationCheck(state.list, show);
  } catch (e) {
    console.warn('notification check failed', e);
    return 0;
  }
}

export async function test() {
  return show('ทดสอบการแจ้งเตือน · Cwk Calendar', {
    body: 'การแจ้งเตือนบนอุปกรณ์นี้ทำงานปกติ ✅',
    tag: 'robocal-test',
    icon: './icons/icon-192.png',
    badge: './icons/badge-96.png',
    data: { url: './#/alerts' },
  });
}

// จำนวนเรื่องด่วน (แสดงบนไอคอนแอปและแถบเมนู)
export function urgentCount(now = new Date()) {
  return C.computeAlerts(state.list, now, { window: 7 })
    .filter((a) => ['critical', 'serious', 'warning', 'live'].includes(a.level)).length;
}

export function updateBadge() {
  if (!('setAppBadge' in navigator)) return;
  const n = urgentCount();
  Promise.resolve()
    .then(() => (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()))
    .catch(() => { /* ไม่รองรับหรือไม่ได้รับอนุญาต */ });
}
