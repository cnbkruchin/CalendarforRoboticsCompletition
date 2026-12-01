// ส่วนประกอบ UI ที่ใช้ซ้ำ
import { icon } from './icons.js';
import { isFollowed } from './state.js';
import { calendarFeedUrl as fbFeedUrl } from './firebase.js';

const C = self.RoboCore;

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const TONE_ICON = {
  good: 'check', warning: 'alert', serious: 'alert', critical: 'alertCircle',
  info: 'clock', live: 'radio', neutral: 'lock', muted: 'flag', overdue: 'hourglass',
};
const STATUS_ICON = {
  soon: 'clock', open: 'check', closing: 'alert', closed: 'lock', upcoming: 'calendar',
  ongoing: 'radio', finished: 'flag', cancelled: 'xCircle',
};
export const KIND_ICON = { 'reg-open': 'calendarPlus', 'reg-close': 'hourglass', 'reg-closed': 'lock', event: 'trophy', ongoing: 'radio' };
export const KIND_LABEL = { 'reg-open': 'เปิดรับสมัคร', 'reg-close': 'ปิดรับสมัคร', 'reg-closed': 'ปิดรับสมัครแล้ว', event: 'วันแข่งขัน', ongoing: 'กำลังแข่งขัน' };

// ระดับความเร่งด่วน (ใช้ทั้งแดชบอร์ด การ์ด และแจ้งเตือน) — สีมาพร้อมไอคอนและข้อความเสมอ
export const URGENCY = {
  critical: { label: 'ด่วนมาก', hint: 'ภายใน 1 วัน', icon: 'alertCircle' },
  serious: { label: 'ด่วน', hint: 'ภายใน 2–3 วัน', icon: 'alert' },
  warning: { label: 'สัปดาห์นี้', hint: 'ภายใน 4–7 วัน', icon: 'hourglass' },
  plan: { label: 'เตรียมตัว', hint: 'อีก 8–30 วัน', icon: 'calendar' },
  overdue: { label: 'เลยกำหนดแล้ว', hint: 'ปิดรับสมัครไปแล้ว', icon: 'lock' },
};
export const urgencyOf = (days) => (days <= 1 ? 'critical' : days <= 3 ? 'serious' : days <= 7 ? 'warning' : 'plan');

export function statusBadge(st, extra = '') {
  let tone = st.tone;
  if (st.key === 'closing' && st.days != null && st.days <= 1) tone = 'critical';
  else if (st.key === 'closing' && st.days != null && st.days <= 3) tone = 'serious';
  return `<span class="badge tone-${tone} ${extra}">${icon(STATUS_ICON[st.key] || 'info')}${esc(st.label)}</span>`;
}

export function tentativeBadge(c) {
  return c.status === 'tentative'
    ? `<span class="badge badge-outline tone-info">${icon('info')}รอยืนยันกำหนดการ</span>` : '';
}

export function levelLabel(c) { return C.LEVELS[c.level] || ''; }

export function catType(type) { return C.CATEGORY_TYPES[type] || C.CATEGORY_TYPES.other; }

// รายการชนิดการแข่งขัน (ไม่ซ้ำ) เรียงตามลำดับมาตรฐาน
export function typesOf(c) {
  const set = new Set((c.categories || []).map((x) => (C.CATEGORY_TYPES[x.type] ? x.type : 'other')));
  return C.CATEGORY_ORDER.filter((t) => set.has(t));
}

export function catChips(c, max = 4) {
  const types = typesOf(c);
  const shown = types.slice(0, max).map((t) => {
    const ct = catType(t);
    return `<span class="chip"><i class="dot c-${ct.slot}"></i>${esc(ct.label)}</span>`;
  });
  if (types.length > max) shown.push(`<span class="chip">+${types.length - max}</span>`);
  return `<div class="chips" aria-label="ประเภทการแข่งขัน">${shown.join('')}</div>`;
}

export function followLabel(on) { return on ? 'กำลังติดตาม' : 'ติดตาม'; }

export function followBtn(c, cls = 'icon-btn follow', withText = false) {
  const on = isFollowed(c.id);
  const aria = withText ? '' : `aria-label="ติดตาม ${esc(c.name)}"`;
  return `<button type="button" class="${cls}" data-action="follow" data-id="${esc(c.id)}" aria-pressed="${on}" ${aria}
    title="${on ? 'เลิกติดตาม' : 'ติดตามรายการนี้เพื่อรับการแจ้งเตือน'}">${icon('star')}${withText ? `<span data-follow-label>${followLabel(on)}</span>` : ''}</button>`;
}

export function dateBox(d) {
  if (!d) return '';
  return `<div class="datebox" aria-hidden="true"><span class="m">${C.TH_MONTHS_SHORT[d.getMonth()]}</span>
    <span class="d">${d.getDate()}</span><span class="y">${C.beYear(d)}</span></div>`;
}

export function venueText(c) {
  const v = c.venue || {};
  return [v.name, v.province].filter(Boolean).join(', ') || 'ยังไม่ระบุสถานที่';
}

export function regMeter(c, st, now) {
  const r = c.registration || {};
  if (!r.close) return '';
  const p = C.registrationProgress(c, now);
  const t = C.timeline(c);
  let tone = 'good', right = '', u = 'info';
  if (st.key === 'soon') { tone = 'neutral'; u = 'info'; right = `เปิดรับ${C.relDays(st.days)}`; }
  else if (st.key === 'open' || st.key === 'closing') {
    const d = C.daysBetween(now, t.regClose);
    tone = d <= 1 ? 'critical' : d <= 3 ? 'serious' : d <= 7 ? 'warning' : 'good';
    u = urgencyOf(d);
    right = d === 0 ? 'ปิดรับวันนี้' : d === 1 ? 'ปิดรับพรุ่งนี้' : `เหลือ ${d} วัน`;
  } else { tone = 'neutral'; u = 'overdue'; right = 'ปิดรับแล้ว'; }
  const pct = p == null ? (st.key === 'soon' ? 0 : 100) : Math.round(p * 100);
  return `<div class="reg">
    <div class="reg-row"><span>รับสมัคร ${esc(C.fmtRange(t.regOpen || t.regClose, t.regClose))}</span><b class="dpill u-${u}">${icon(URGENCY[u] ? URGENCY[u].icon : 'clock')}${esc(right)}</b></div>
    <div class="meter m-${tone}" role="progressbar" aria-label="ระยะเวลารับสมัครที่ผ่านไป" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
  </div>`;
}

export function compCard(c, now = new Date()) {
  const st = C.getStatus(c, now);
  const t = C.timeline(c);
  const href = `#/event/${encodeURIComponent(c.id)}`;
  const level = levelLabel(c);
  const regOpen = st.key === 'open' || st.key === 'closing';
  const u = regOpen ? urgencyOf(C.daysBetween(now, t.regClose)) : st.key === 'ongoing' ? 'live' : '';
  return `<article class="card comp ${c.status === 'cancelled' ? 'is-cancelled' : ''} ${u ? `has-u u-${u}` : ''}">
    <div class="comp-head">
      ${dateBox(t.start)}
      <div>
        <h3><a href="${href}">${esc(c.name)}</a></h3>
        <p class="comp-org">${esc(c.organizer || '')}${c.organizer && level ? ' · ' : ''}${esc(level)}</p>
      </div>
      ${followBtn(c)}
    </div>
    <div class="comp-meta">
      <span>${icon('pin')}<span>${esc(venueText(c))}</span></span>
      <span>${icon('trophy')}<span>แข่งขัน ${esc(C.fmtRange(t.start, t.end))}</span></span>
    </div>
    ${['soon', 'open', 'closing', 'closed'].includes(st.key) ? regMeter(c, st, now) : ''}
    ${catChips(c)}
    <div class="comp-foot">${statusBadge(st)}${tentativeBadge(c)}${docsChip(c)}</div>
  </article>`;
}

export function alertRow(a) {
  const tone = a.level === 'overdue' ? 'neutral' : a.level;
  const href = `#/event/${encodeURIComponent(a.comp.id)}`;
  const when = a.kind === 'ongoing'
    ? `<b>วันนี้</b>${esc(C.fmtRange(C.timeline(a.comp).start, C.timeline(a.comp).end))}`
    : `<b>${esc(C.relDays(a.days))}</b>${esc(C.fmtDate(a.date, { noYear: true }))}`;
  return `<li><a class="alert-row tone-${tone}" href="${href}">
    <span class="alert-ico" aria-hidden="true">${icon(KIND_ICON[a.kind] || TONE_ICON[tone])}</span>
    <span class="alert-text"><strong>${esc(a.title)}</strong><span>${esc(a.comp.name)} · ${esc(venueText(a.comp))}</span></span>
    <span class="alert-when">${when}</span>
  </a></li>`;
}

export function empty(title, text = '', ico = 'calendar', action = '') {
  return `<div class="empty">${icon(ico)}<strong>${esc(title)}</strong>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}

let toastTimer = 0;
export function toast(message, { tone = 'info', action = null, duration = 4200, html = false } = {}) {
  const box = document.querySelector('.toasts');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${icon(tone === 'error' ? 'alertCircle' : tone === 'success' ? 'check' : 'info')}<span>${html ? message : esc(message)}</span>`;
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn btn-sm';
    b.type = 'button';
    b.textContent = action.label;
    b.addEventListener('click', () => { action.onClick(); el.remove(); });
    el.appendChild(b);
  }
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  if (duration) setTimeout(() => el.remove(), duration);
  clearTimeout(toastTimer);
}

export function download(filename, text, type = 'text/plain') {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function siteUrl() {
  return location.href.split('#')[0].replace(/index\.html$/, '');
}

// URL ปฏิทินสำหรับสมัครรับ (subscribe): ตั้งใน js/firebase-config.js (calendarFeedUrl)
// หรือไฟล์ calendar.ics ที่ GitHub Actions สร้างไว้ข้างเว็บไซต์
export function feedUrl() { return fbFeedUrl || new URL('calendar.ics', siteUrl()).href; }

/* ---------- Tooltip สำหรับกราฟ ---------- */
export function bindTooltips(root = document) {
  const tip = document.getElementById('tooltip');
  if (!tip || root.__tips) return;
  root.__tips = true;
  const showFor = (el) => {
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = r.left + r.width / 2 - tw / 2;
    x = Math.max(8, Math.min(window.innerWidth - tw - 8, x));
    let y = r.top - th - 8;
    if (y < 8) y = r.bottom + 8;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { tip.hidden = true; };
  root.addEventListener('pointerover', (e) => { const el = e.target.closest('[data-tip]'); if (el) showFor(el); });
  root.addEventListener('pointerout', (e) => { if (e.target.closest('[data-tip]')) hide(); });
  root.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) showFor(el); });
  root.addEventListener('focusout', hide);
  window.addEventListener('scroll', hide, { passive: true });
}

/* ---------- เอกสารแนบ (PDF) ---------- */

export const DOC_ICON = { rules: 'book', field: 'map', schedule: 'calendarClock', other: 'fileText' };
const docType = (d) => (C.DOC_TYPES[d.type] ? d.type : 'other');
export const docHref = (d) => C.docUrl(d.url, siteUrl());

function docSource(d) {
  const url = docHref(d);
  if (/drive\.google\.com|docs\.google\.com/.test(url)) return 'Google Drive';
  if (/firebasestorage|storage\.googleapis/.test(url)) return '';
  try {
    const host = new URL(url).hostname;
    return host === location.hostname ? '' : host.replace(/^www\./, '');
  } catch (e) { return ''; }
}

// ชิปบนการ์ดรายการ: จำนวนเอกสารแนบ
export function docsChip(c) {
  const n = C.docsOf(c).length;
  return n ? `<span class="chip" title="มีเอกสาร PDF แนบ ${n} ไฟล์">${icon('paperclip')}เอกสาร ${n}</span>` : '';
}

export function docItem(d) {
  const t = C.DOC_TYPES[docType(d)];
  const meta = [d.category ? `ประเภท ${d.category}` : 'ทั้งรายการ', C.fmtBytes(d.size), docSource(d)].filter(Boolean).join(' · ');
  return `<li><a class="doc-item" href="${esc(docHref(d))}" target="_blank" rel="noopener"
      aria-label="เปิด ${esc(d.title || t.label)} (PDF เปิดในแท็บใหม่)">
    <span class="doc-badge" aria-hidden="true">PDF</span>
    <span class="doc-text"><strong>${esc(d.title || t.label)}</strong><span>${esc(meta)}</span></span>
    <span class="doc-open" aria-hidden="true">${icon('external')}</span>
  </a></li>`;
}

// เอกสารทั้งหมดของรายการ แบ่งกลุ่มตามประเภท (กติกา · สนามแข่งขัน · กำหนดการ · อื่น ๆ)
export function docsList(c) {
  const docs = C.docsOf(c);
  if (!docs.length) return '';
  return `<div class="doc-groups">${C.DOC_ORDER.map((type) => {
    const items = docs.filter((d) => docType(d) === type);
    if (!items.length) return '';
    return `<div class="doc-group"><h3>${icon(DOC_ICON[type])}${esc(C.DOC_TYPES[type].label)}</h3>
      <ul class="doc-list">${items.map(docItem).join('')}</ul></div>`;
  }).join('')}</div>`;
}

// ปุ่มลัดในหน้ารายละเอียด: เปิด PDF ได้ทันทีถ้ามีไฟล์เดียว ถ้ามีหลายไฟล์ให้เลื่อนไปที่ส่วนเอกสาร
export function docQuickButtons(c) {
  const docs = C.docsOf(c);
  return C.DOC_ORDER.filter((t) => t !== 'other').map((type) => {
    const items = docs.filter((d) => docType(d) === type);
    if (!items.length) return '';
    const label = C.DOC_TYPES[type].short;
    return items.length === 1
      ? `<a class="btn" href="${esc(docHref(items[0]))}" target="_blank" rel="noopener">${icon(DOC_ICON[type])}${esc(label)} (PDF)</a>`
      : `<button class="btn" type="button" data-action="scroll-docs">${icon(DOC_ICON[type])}${esc(label)} (${items.length})</button>`;
  }).join('');
}

// ลิงก์เอกสารเฉพาะประเภทการแข่งขัน (แสดงในตารางประเภทการแข่งขัน)
export function categoryDocLinks(c, categoryName) {
  const docs = C.docsOf(c).filter((d) => d.category === categoryName);
  if (!docs.length) return '';
  return `<div class="cat-docs">${docs.map((d) => `<a href="${esc(docHref(d))}" target="_blank" rel="noopener">${icon(DOC_ICON[docType(d)])}${esc(C.DOC_TYPES[docType(d)].short)}</a>`).join('')}</div>`;
}
