// สถานะกลางของแอป: ข้อมูลรายการแข่งขัน, รายการที่ติดตาม, การตั้งค่า
import * as fb from './firebase.js';

const C = self.RoboCore;

export const DATA_URL = 'data/competitions.json';
// แหล่งข้อมูล: 'firebase' (Firestore) เมื่อตั้งค่า js/firebase-config.js แล้ว, มิฉะนั้น 'json' (ไฟล์ตัวอย่าง)
export const SOURCE = fb.configured ? 'firebase' : 'json';

export const state = {
  data: null,
  list: [],
  followed: new Set(),
  settings: { ...C.DEFAULT_SETTINGS },
  loaded: false,
  error: null,
  fromCache: false,
  fetchedAt: null,
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(reason) { for (const fn of listeners) fn(reason); }

export async function initPrefs() {
  const [followed, settings] = await Promise.all([C.kv.get('followed'), C.kv.get('settings')]);
  state.followed = new Set(Array.isArray(followed) ? followed : []);
  state.settings = { ...C.DEFAULT_SETTINGS, ...(settings || {}) };
}

export function setData(data, { fromCache = false } = {}) {
  state.data = C.normalize(data);
  state.list = state.data.competitions;
  state.loaded = true;
  state.error = null;
  state.fromCache = fromCache;
  state.fetchedAt = new Date();
  emit('data');
}

export async function loadData({ force = false } = {}) {
  return SOURCE === 'firebase' ? loadFirebase(force) : loadJson(force);
}

// ข้อมูลล่าสุดที่เก็บไว้ในเครื่อง (แยกตามแหล่งข้อมูล) — ใช้แสดงผลทันทีและตอนออฟไลน์
async function cachedData() {
  const cached = await C.kv.get('lastData');
  return cached && (cached._source || 'json') === SOURCE ? cached : null;
}
function remember(data) { C.kv.set('lastData', { ...data, _source: SOURCE }); }

function fail(err) {
  state.error = err;
  state.loaded = true;
  emit('error');
}

async function loadJson(force) {
  try {
    const res = await fetch(DATA_URL + (force ? `?t=${Date.now()}` : ''), { cache: force ? 'reload' : 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    setData(data, { fromCache: res.headers.get('x-robocal-cache') === 'hit' });
    remember(data);
    return true;
  } catch (err) {
    const cached = await cachedData();
    if (cached) setData(cached, { fromCache: true });
    else fail(err);
    return false;
  }
}

let unwatch = null;
async function loadFirebase(force) {
  if (!state.loaded) {
    const cached = await cachedData();
    if (cached) setData(cached, { fromCache: true });
  }
  if (force && unwatch) {
    const data = await fb.fetchFromServer();
    if (data) { setData(data); remember(data); }
    return !!data;
  }
  if (unwatch) return !state.fromCache;
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    // ออฟไลน์ครั้งแรกและยังไม่มีข้อมูลในเครื่อง — ไม่รอนานเกินไป
    setTimeout(() => {
      if (!state.loaded) fail(new Error('เชื่อมต่อฐานข้อมูลไม่ได้'));
      finish();
    }, 10000);
    fb.watchData((data, meta) => {
      setData(data, { fromCache: meta.fromCache });
      if (!meta.fromCache) remember(data);
      finish();
    }, (err) => {
      console.warn('Firestore', err);
      if (!state.list.length) fail(err);
      finish();
    }).then((u) => { unwatch = u; }).catch((err) => {
      console.warn('Firebase init', err);
      if (!state.list.length) fail(err);
      finish();
    });
  });
  return !state.fromCache;
}

export const byId = (id) => state.list.find((c) => c.id === id);
export const isFollowed = (id) => state.followed.has(id);

export async function toggleFollow(id) {
  if (state.followed.has(id)) state.followed.delete(id);
  else state.followed.add(id);
  await C.kv.set('followed', [...state.followed]);
  emit('follow');
  return state.followed.has(id);
}

export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await C.kv.set('settings', state.settings);
  emit('settings');
}

// ธีม: 'auto' | 'light' | 'dark' (เก็บใน localStorage เพื่อให้โหลดก่อนวาดหน้า)
export function getTheme() {
  try { return localStorage.getItem('robocal.theme') || 'auto'; } catch (e) { return 'auto'; }
}
export function setTheme(theme) {
  try { localStorage.setItem('robocal.theme', theme); } catch (e) { /* ignore */ }
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((m, i) => {
    const scheme = theme === 'auto' ? (i === 0 ? 'light' : 'dark') : theme;
    m.setAttribute('content', scheme === 'dark' ? '#0e1218' : '#f4f6fb');
    if (theme === 'auto') m.setAttribute('media', `(prefers-color-scheme: ${scheme})`);
    else m.removeAttribute('media');
  });
}
