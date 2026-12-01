// หน้ารายการแข่งขัน + ตัวกรอง
import { state } from '../state.js';
import { icon } from '../icons.js';
import { esc, compCard, empty, typesOf } from '../ui.js';

const C = self.RoboCore;

const STATUS_FILTERS = [
  { key: 'active', label: 'กำลังจะมาถึง', test: (s) => !['finished', 'cancelled'].includes(s) },
  { key: 'open', label: 'เปิดรับสมัคร', test: (s) => s === 'open' || s === 'closing' },
  { key: 'closing', label: 'ใกล้ปิดรับ', test: (s) => s === 'closing' },
  { key: 'soon', label: 'รอเปิดรับ', test: (s) => s === 'soon' },
  { key: 'closed', label: 'ปิดรับแล้ว', test: (s) => s === 'closed' || s === 'upcoming' },
  { key: 'ongoing', label: 'กำลังแข่ง', test: (s) => s === 'ongoing' },
  { key: 'past', label: 'จบแล้ว/ยกเลิก', test: (s) => s === 'finished' || s === 'cancelled' },
  { key: 'all', label: 'ทั้งหมด', test: () => true },
];

const SORTS = {
  next: 'กำหนดการใกล้ที่สุด',
  event: 'วันแข่งขัน',
  name: 'ชื่อรายการ',
};

function haystack(c) {
  const v = c.venue || {};
  return [c.name, c.nameEn, c.organizer, v.name, v.province, v.address, c.region,
    ...(c.categories || []).map((x) => `${x.name} ${x.level || ''}`), ...(c.tags || []),
    ...(c.documents || []).map((d) => d.title || '')]
    .filter(Boolean).join(' ').toLowerCase();
}

function readFilters(params) {
  return {
    q: params.get('q') || '',
    status: STATUS_FILTERS.some((f) => f.key === params.get('status')) ? params.get('status') : 'active',
    type: params.get('type') || '',
    region: params.get('region') || '',
    level: params.get('level') || '',
    month: params.get('month') || '',
    fav: params.get('fav') === '1',
    sort: SORTS[params.get('sort')] ? params.get('sort') : 'next',
  };
}

function writeFilters(f) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.status !== 'active') p.set('status', f.status);
  for (const k of ['type', 'region', 'level', 'month']) if (f[k]) p.set(k, f[k]);
  if (f.fav) p.set('fav', '1');
  if (f.sort !== 'next') p.set('sort', f.sort);
  const qs = p.toString();
  history.replaceState(null, '', `#/list${qs ? `?${qs}` : ''}`);
}

function apply(f, now) {
  const q = f.q.trim().toLowerCase();
  const sf = STATUS_FILTERS.find((x) => x.key === f.status);
  let out = state.list.filter((c) => {
    if (!sf.test(C.getStatus(c, now).key)) return false;
    if (q && !haystack(c).includes(q)) return false;
    if (f.type && !typesOf(c).includes(f.type)) return false;
    if (f.region && c.region !== f.region) return false;
    if (f.level && c.level !== f.level) return false;
    if (f.month && C.monthKey(C.timeline(c).start) !== f.month) return false;
    if (f.fav && !state.followed.has(c.id)) return false;
    return true;
  });
  const far = 8.64e15;
  if (f.sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'th'));
  else if (f.sort === 'event') out.sort((a, b) => C.timeline(a).start - C.timeline(b).start);
  else {
    out.sort((a, b) => {
      const ma = C.nextMilestone(a, now), mb = C.nextMilestone(b, now);
      const da = ma ? +ma.date : far + (+C.timeline(a).start), db = mb ? +mb.date : far + (+C.timeline(b).start);
      return da - db;
    });
  }
  return out;
}

export function renderList(el, params) {
  const now = new Date();
  const f = readFilters(params);
  const statusCounts = Object.fromEntries(STATUS_FILTERS.map((sf) => [sf.key,
    state.list.filter((c) => sf.test(C.getStatus(c, now).key)).length]));
  const regions = [...new Set(state.list.map((c) => c.region).filter(Boolean))];
  const months = [...new Set(state.list.map((c) => C.monthKey(C.timeline(c).start)))].sort();
  const usedTypes = C.CATEGORY_ORDER.filter((t) => state.list.some((c) => typesOf(c).includes(t)));

  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;

  el.innerHTML = `<div class="page">
    <header class="page-head">
      <div><p class="eyebrow">ค้นหาและกรอง</p><h1 tabindex="-1">รายการแข่งขัน</h1></div>
      <div class="actions"><button class="btn" type="button" data-action="ics-filtered">${icon('download')}ส่งออกผลลัพธ์ (.ics)</button></div>
    </header>

    <section class="card filters" aria-label="ตัวกรอง">
      <label class="search"><span class="sr-only">ค้นหา</span>${icon('search')}
        <input type="search" name="q" value="${esc(f.q)}" placeholder="ค้นหาชื่อรายการ สถานที่ จังหวัด หรือประเภท…" autocomplete="off" enterkeyhint="search">
      </label>
      <div class="seg" role="group" aria-label="สถานะ">
        ${STATUS_FILTERS.map((sf) => `<button type="button" data-status="${sf.key}" aria-pressed="${sf.key === f.status}">${sf.label}<span class="count">${statusCounts[sf.key]}</span></button>`).join('')}
      </div>
      <div class="filter-row">
        <select name="type" aria-label="ประเภทการแข่งขัน">${opt('', 'ทุกประเภท', f.type)}${usedTypes.map((t) => opt(t, C.CATEGORY_TYPES[t].label, f.type)).join('')}</select>
        <select name="month" aria-label="เดือนที่แข่งขัน">${opt('', 'ทุกเดือน', f.month)}${months.map((m) => opt(m, C.fmtMonth(C.parseDate(`${m}-01`)), f.month)).join('')}</select>
        <select name="region" aria-label="ภูมิภาค">${opt('', 'ทุกภูมิภาค', f.region)}${regions.map((r) => opt(r, r, f.region)).join('')}</select>
        <select name="level" aria-label="ระดับการแข่งขัน">${opt('', 'ทุกระดับ', f.level)}${Object.entries(C.LEVELS).map(([k, v]) => opt(k, v, f.level)).join('')}</select>
        <button type="button" class="toggle-chip" data-fav aria-pressed="${f.fav}">${icon('star')}ที่ติดตาม</button>
      </div>
    </section>

    <div class="result-meta">
      <span data-count></span>
      <label class="row small"><span>เรียงตาม</span>
        <select name="sort" style="width:auto;min-height:36px;padding-top:4px;padding-bottom:4px">${Object.entries(SORTS).map(([k, v]) => opt(k, v, f.sort)).join('')}</select>
      </label>
    </div>
    <div data-results></div>
  </div>`;

  const results = el.querySelector('[data-results]');
  const countEl = el.querySelector('[data-count]');
  const update = () => {
    const out = apply(f, new Date());
    countEl.textContent = `พบ ${out.length} รายการ`;
    results.innerHTML = out.length
      ? `<div class="cards">${out.map((c) => compCard(c, now)).join('')}</div>`
      : `<div class="card">${empty('ไม่พบรายการที่ตรงกับเงื่อนไข', 'ลองเปลี่ยนคำค้นหาหรือล้างตัวกรอง', 'search',
        '<button class="btn btn-sm" type="button" data-clear>ล้างตัวกรองทั้งหมด</button>')}</div>`;
    el.__filtered = out;
  };
  update();

  let timer = 0;
  el.querySelector('input[name="q"]').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { f.q = e.target.value; writeFilters(f); update(); }, 150);
  });
  el.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => { f[s.name] = s.value; writeFilters(f); update(); }));
  el.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]');
    if (!b) return;
    f.status = b.dataset.status;
    el.querySelectorAll('[data-status]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    writeFilters(f); update();
  });
  el.querySelector('[data-fav]').addEventListener('click', (e) => {
    f.fav = !f.fav;
    e.currentTarget.setAttribute('aria-pressed', String(f.fav));
    writeFilters(f); update();
  });
  results.addEventListener('click', (e) => {
    if (!e.target.closest('[data-clear]')) return;
    const target = '#/list?status=all';
    if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
    else location.hash = target;
  });
  // ให้แสดงผลลัพธ์ใหม่เมื่อกดติดตาม (กรณีกรองเฉพาะที่ติดตาม)
  el.__refresh = update;
}
