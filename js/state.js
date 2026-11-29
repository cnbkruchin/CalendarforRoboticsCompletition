// สถานะกลางของแอป: ข้อมูลรายการแข่งขัน, รายการที่ติดตาม, การตั้งค่า
const C = self.RoboCore;

export const DATA_URL = 'data/competitions.json';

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
  try {
    const res = await fetch(DATA_URL + (force ? `?t=${Date.now()}` : ''), { cache: force ? 'reload' : 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    setData(data, { fromCache: res.headers.get('x-robocal-cache') === 'hit' });
    C.kv.set('lastData', data);
    return true;
  } catch (err) {
    const cached = await C.kv.get('lastData');
    if (cached) {
      setData(cached, { fromCache: true });
    } else {
      state.error = err;
      state.loaded = true;
      emit('error');
    }
    return false;
  }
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
