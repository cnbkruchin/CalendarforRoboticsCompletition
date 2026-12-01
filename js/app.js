// จุดเริ่มต้นของแอป: router, เมนู, การกระทำส่วนกลาง, Service Worker
import { state, subscribe, loadData, initPrefs, byId, toggleFollow, getTheme, setTheme, SOURCE } from './state.js';
import { icon } from './icons.js';
import { esc, toast, download, siteUrl, bindTooltips, followLabel } from './ui.js';
import * as notify from './notify.js';
import { renderDashboard } from './views/dashboard.js';
import { renderCalendar } from './views/calendar.js';
import { renderList } from './views/list.js';
import { renderDetail } from './views/detail.js';
import { renderAlerts } from './views/alerts.js';
import { renderSettings } from './views/settings.js';
import { renderAdmin } from './views/admin.js';

const C = self.RoboCore;
const view = document.getElementById('view');

const NAV = [
  { href: '#/', match: /^\/$/, label: 'ภาพรวม', ico: 'dashboard' },
  { href: '#/calendar', match: /^\/calendar/, label: 'ปฏิทิน', ico: 'calendar' },
  { href: '#/list', match: /^\/(list|event)/, label: 'รายการ', ico: 'list' },
  { href: '#/alerts', match: /^\/alerts/, label: 'แจ้งเตือน', ico: 'bell', badge: true },
  { href: '#/settings', match: /^\/settings/, label: 'ตั้งค่า', ico: 'settings' },
];

const ROUTES = [
  [/^\/$/, renderDashboard, 'ภาพรวม'],
  [/^\/calendar$/, renderCalendar, 'ปฏิทิน'],
  [/^\/list$/, renderList, 'รายการแข่งขัน'],
  [/^\/event\/(.+)$/, renderDetail, 'รายละเอียด'],
  [/^\/alerts$/, renderAlerts, 'การแจ้งเตือน'],
  [/^\/settings$/, renderSettings, 'ตั้งค่า'],
  [/^\/admin$/, renderAdmin, 'จัดการข้อมูล'],
];

function parseHash() {
  const raw = decodeURI(location.hash.replace(/^#/, '')) || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(qs || '') };
}

/* ---------- เมนู ---------- */
function renderNav() {
  const { path } = parseHash();
  const n = notify.urgentCount();
  const badge = n ? `<span class="nav-badge" aria-label="${n} เรื่องด่วน">${n > 99 ? '99+' : n}</span>` : '';
  const item = (it) => `<a href="${it.href}" ${it.match.test(path) ? 'aria-current="page"' : ''}>${icon(it.ico)}<span>${it.label}</span>${it.badge ? badge : ''}</a>`;
  document.querySelector('.bottomnav').innerHTML = NAV.map(item).join('');
  document.querySelector('.side-nav').innerHTML = NAV.map(item).join('') +
    `<hr><a href="#/admin" ${/^\/admin/.test(path) ? 'aria-current="page"' : ''}>${icon('database')}<span>จัดการข้อมูล</span></a>`;
  const bell = document.querySelector('[data-bell]');
  bell.innerHTML = icon('bell') + badge;
  bell.setAttribute('aria-label', n ? `การแจ้งเตือน (${n} เรื่องด่วน)` : 'การแจ้งเตือน');
  const refresh = document.querySelector('.appbar [data-action="refresh"]');
  if (!refresh.innerHTML) refresh.innerHTML = icon('refresh');
  const upd = document.querySelector('[data-updated]');
  if (upd) upd.textContent = state.data && state.data.updated ? `ข้อมูลล่าสุด ${C.fmtValue(state.data.updated)} · ${state.list.length} รายการ` : '';
  syncInstallButtons();
}

/* ---------- Router ---------- */
let lastPath = null;
function route() {
  const { path, params } = parseHash();
  const openDialog = document.querySelector('dialog[open]');
  if (openDialog) {
    // อย่าวาดหน้าใหม่ขณะแก้ไขข้อมูลในหน้าต่าง — วาดให้ทันทีหลังปิดหน้าต่าง
    if (!openDialog.__routePending) {
      openDialog.__routePending = true;
      openDialog.addEventListener('close', () => setTimeout(route, 0), { once: true });
    }
    return;
  }
  renderNav();
  view.setAttribute('aria-busy', 'false');
  if (!state.loaded) return;
  if (state.error && !state.list.length) {
    view.innerHTML = `<div class="page"><div class="card"><div class="empty">${icon('alertCircle')}<strong>โหลดข้อมูลไม่สำเร็จ</strong><p>ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง</p>
      <button class="btn btn-primary" type="button" data-action="refresh">${icon('refresh')}ลองอีกครั้ง</button></div></div></div>`;
    return;
  }
  const hit = ROUTES.find(([re]) => re.test(path)) || ROUTES[0];
  const m = path.match(hit[0]) || [];
  const host = document.createElement('div');
  const keepScroll = lastPath === path;
  const y = window.scrollY;
  try {
    view.replaceChildren(host);
    const out = hit[1](host, params, m[1]);
    if (out && out.catch) out.catch(showError);
  } catch (err) { showError(err); }
  if (!/^\/event\//.test(path)) document.title = `${hit[2]} · Cwk Calendar`;
  if (keepScroll) window.scrollTo(0, y);
  else {
    window.scrollTo(0, 0);
    if (lastPath !== null) requestAnimationFrame(() => { const h = view.querySelector('h1'); if (h) h.focus({ preventScroll: true }); });
  }
  lastPath = path;
  syncInstallButtons();
}
function showError(err) {
  console.error(err);
  view.innerHTML = `<div class="page"><div class="card"><div class="empty">${icon('alertCircle')}<strong>เกิดข้อผิดพลาดในการแสดงผล</strong><p>${esc(err.message)}</p></div></div></div>`;
}

/* ---------- การกระทำส่วนกลาง (event delegation) ---------- */
function filenameFor(name) { return `${name.replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) || 'robocal'}.ics`; }

async function share(c) {
  const url = `${siteUrl()}#/event/${encodeURIComponent(c.id)}`;
  const t = C.timeline(c);
  const text = `${c.name} · แข่งขัน ${C.fmtRange(t.start, t.end)}${c.registration && c.registration.close ? ` · ปิดรับสมัคร ${C.fmtValue(c.registration.close, true)}` : ''}`;
  if (navigator.share) {
    try { await navigator.share({ title: c.name, text, url }); } catch (e) { /* ผู้ใช้ยกเลิก */ }
  } else {
    await copy(`${text}\n${url}`, 'คัดลอกลิงก์แล้ว');
  }
}
async function copy(text, msg = 'คัดลอกแล้ว') {
  try { await navigator.clipboard.writeText(text); toast(msg, { tone: 'success' }); } catch (e) { prompt('คัดลอกข้อความนี้', text); }
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  const opts = { siteUrl: siteUrl() };
  switch (a) {
    case 'follow': {
      e.preventDefault();
      const c = byId(el.dataset.id);
      const on = await toggleFollow(el.dataset.id);
      document.querySelectorAll(`[data-action="follow"][data-id="${CSS.escape(el.dataset.id)}"]`).forEach((b) => {
        b.setAttribute('aria-pressed', String(on));
        const lbl = b.querySelector('[data-follow-label]');
        if (lbl) lbl.textContent = followLabel(on);
      });
      toast(on ? `ติดตาม “${c ? c.name : ''}” แล้ว — จะได้รับการแจ้งเตือนก่อนกำหนด` : 'เลิกติดตามแล้ว', { tone: on ? 'success' : 'info' });
      const list = view.firstElementChild;
      if (list && list.__refresh && /fav=1/.test(location.hash)) list.__refresh();
      break;
    }
    case 'ics': {
      const c = byId(el.dataset.id);
      if (c) download(filenameFor(c.name), C.buildICS([c], { ...opts, name: c.name }), 'text/calendar');
      toast('ดาวน์โหลดไฟล์ปฏิทินแล้ว — เปิดไฟล์เพื่อเพิ่มลงแอปปฏิทิน (มีการเตือนล่วงหน้าในตัว)', { duration: 6000 });
      break;
    }
    case 'ics-all':
      download('cwk-calendar-all.ics', C.buildICS(state.list.filter((c) => C.getStatus(c).key !== 'finished'), opts), 'text/calendar');
      break;
    case 'ics-month': {
      const [y, m] = el.dataset.m.split('-').map(Number);
      const s = new Date(y, m - 1, 1), en = new Date(y, m, 0, 23, 59, 59);
      const list = state.list.filter((c) => {
        const t = C.timeline(c);
        return (t.start <= en && t.end >= s) || (t.regClose && t.regClose >= s && t.regClose <= en);
      });
      if (!list.length) { toast('ไม่มีรายการในเดือนนี้'); break; }
      download(`cwk-calendar-${el.dataset.m}.ics`, C.buildICS(list, opts), 'text/calendar');
      break;
    }
    case 'ics-filtered': {
      const list = view.firstElementChild && view.firstElementChild.__filtered;
      if (!list || !list.length) { toast('ไม่มีรายการให้ส่งออก'); break; }
      download('cwk-calendar-selected.ics', C.buildICS(list, opts), 'text/calendar');
      break;
    }
    case 'share': { const c = byId(el.dataset.id); if (c) share(c); break; }
    case 'scroll-docs': {
      const sec = document.getElementById('docs');
      if (sec) { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); sec.focus({ preventScroll: true }); }
      break;
    }
    case 'copy': copy(el.dataset.text, 'คัดลอกลิงก์แล้ว'); break;
    case 'refresh': {
      const btn = document.querySelector('.appbar [data-action="refresh"]');
      btn.classList.add('spin');
      const ok = await loadData({ force: true });
      btn.classList.remove('spin');
      toast(ok ? 'อัปเดตข้อมูลล่าสุดแล้ว' : 'ออฟไลน์ — กำลังแสดงข้อมูลที่บันทึกไว้ในเครื่อง', { tone: ok ? 'success' : 'info' });
      break;
    }
    case 'notify-enable': {
      const p = await notify.enable();
      if (p === 'granted') toast('เปิดการแจ้งเตือนแล้ว', { tone: 'success' });
      else if (p === 'denied') toast('การแจ้งเตือนถูกปิดกั้นในการตั้งค่าของเบราว์เซอร์', { tone: 'error' });
      else if (p === 'unsupported') toast('อุปกรณ์/เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน', { tone: 'error' });
      route();
      break;
    }
    case 'notify-test': notify.test(); break;
    case 'install': promptInstall(); break;
    case 'dismiss-install':
      try { localStorage.setItem('robocal.installDismissed', '1'); } catch (err) { /* ignore */ }
      el.closest('.banner').remove();
      break;
    default: break;
  }
});

/* ---------- ติดตั้งแอป (PWA) ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  syncInstallButtons();
});
window.addEventListener('appinstalled', () => { deferredPrompt = null; syncInstallButtons(); toast('ติดตั้ง Cwk Calendar แล้ว', { tone: 'success' }); });
function syncInstallButtons() {
  document.querySelectorAll('[data-action="install"]').forEach((b) => {
    b.hidden = !deferredPrompt;
    if (!b.innerHTML.trim()) b.innerHTML = `${icon('download')}ติดตั้งแอป`;
  });
}
async function promptInstall() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  syncInstallButtons();
}

/* ---------- Service Worker ---------- */
function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const promptUpdate = (worker) => {
      toast('มีเวอร์ชันใหม่ของแอป', {
        duration: 0,
        action: { label: 'อัปเดตเลย', onClick: () => worker.postMessage({ type: 'skip-waiting' }) },
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w);
      });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((err) => console.warn('SW registration failed', err));

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !navigator.serviceWorker.controller) return;
    reloading = true;
    location.reload();
  });
}

/* ---------- เริ่มต้น ---------- */
async function start() {
  setTheme(getTheme());
  bindTooltips(document);
  window.addEventListener('hashchange', route);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTheme(getTheme()));
  subscribe((reason) => {
    if (reason === 'data' || reason === 'error') {
      // ข้อมูลอัปเดตแบบเรียลไทม์ — ไม่วาดหน้าใหม่ขณะผู้ใช้กำลังพิมพ์ในฟอร์ม
      const typing = document.activeElement && view.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (!typing) route(); else renderNav();
      notify.check();
    }
    if (reason === 'follow' || reason === 'settings') { renderNav(); notify.syncPush(); }
  });
  registerSW();
  await initPrefs();
  await loadData();

  // ตรวจการแจ้งเตือนเมื่อกลับมาเปิดแอป และทุก 30 นาทีขณะเปิดอยู่
  let lastCheck = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // Firestore อัปเดตแบบเรียลไทม์อยู่แล้ว; โหมดไฟล์ JSON ให้โหลดใหม่เมื่อห่างจากครั้งก่อนเกิน 10 นาที
    if (SOURCE === 'json' && Date.now() - lastCheck > 10 * 60 * 1000) loadData();
    else { route(); notify.check(); }
    lastCheck = Date.now();
  });
  setInterval(() => { notify.check(); renderNav(); }, 30 * 60 * 1000);
  if (notify.permission() === 'granted' && state.settings.enabled) {
    notify.registerPeriodicSync();
    notify.refreshPush();
  }
}

start();
