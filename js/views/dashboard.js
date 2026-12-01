// หน้าภาพรวม (แดชบอร์ด)
import { state } from '../state.js';
import { icon } from '../icons.js';
import { esc, compCard, empty, venueText, typesOf, catType, KIND_LABEL, KIND_ICON, URGENCY, urgencyOf } from '../ui.js';
import { columnChart, barList } from '../charts.js';
import { env } from '../notify.js';
import { configError } from '../firebase.js';

const C = self.RoboCore;

function overlapsMonth(c, y, m) {
  const t = C.timeline(c);
  if (!t.start) return false;
  const ms = new Date(y, m, 1), me = new Date(y, m + 1, 0, 23, 59, 59);
  return t.start <= me && t.end >= ms;
}

// กำหนดการ (เปิดรับ / ปิดรับ / แข่งขัน) ในช่วง N วันข้างหน้า
export function milestonesWithin(list, now, days) {
  const until = C.addDays(C.startOfDay(now), days + 1);
  const out = [];
  for (const c of list) {
    if (c.status === 'cancelled') continue;
    const t = C.timeline(c);
    const add = (kind, date) => { if (date && date >= C.startOfDay(now) && date < until) out.push({ kind, date, comp: c }); };
    add('reg-open', t.regOpen);
    add('reg-close', t.regClose && C.startOfDay(t.regClose));
    add('event', t.start);
  }
  out.sort((a, b) => a.date - b.date);
  return out;
}

// วงแหวนแสดงสัดส่วนเวลารับสมัครที่ผ่านไป (p = 0..1) พร้อมตัวเลขนับถอยหลังตรงกลาง
function ring(p, inner) {
  const r = 46, c = 2 * Math.PI * r;
  const dash = p == null ? c : Math.max(0.02, Math.min(1, p)) * c;
  return `<div class="ring" aria-hidden="true">
    <svg viewBox="0 0 108 108"><circle class="ring-track" cx="54" cy="54" r="${r}"/>
      <circle class="ring-fill" cx="54" cy="54" r="${r}" stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}"/></svg>
    <div class="ring-text">${inner}</div></div>`;
}

function heroCard(list, now) {
  // เป้าหมายหลัก: กำหนดปิดรับสมัครที่ใกล้ที่สุด (สิ่งที่ต้องลงมือทำ) หากไม่มี ใช้กำหนดการถัดไป
  const ms = list.map((c) => ({ c, m: C.nextMilestone(c, now) })).filter((x) => x.m);
  const closing = ms.filter((x) => x.m.kind === 'reg-close').sort((a, b) => a.m.date - b.m.date);
  const pick = closing[0] || ms.sort((a, b) => a.m.date - b.m.date)[0];
  if (!pick) {
    return `<section class="hero u-info" aria-labelledby="hero-t">
      <div class="hero-top"><span class="hero-label">${icon('calendar')}กำหนดการถัดไป</span></div>
      <h2 id="hero-t">ยังไม่มีกำหนดการที่กำลังจะมาถึง</h2>
      <p class="hero-note">เพิ่มรายการแข่งขันได้ที่หน้า “จัดการข้อมูล”</p>
    </section>`;
  }
  const { c, m } = pick;
  const t = C.timeline(c);
  const u = m.kind === 'reg-close' ? urgencyOf(m.days) : m.days <= 1 ? 'serious' : 'info';
  const label = m.kind === 'reg-close' ? 'ปิดรับสมัครที่ใกล้ที่สุด' : m.kind === 'reg-open' ? 'เปิดรับสมัครครั้งถัดไป' : 'การแข่งขันครั้งถัดไป';
  const inner = m.days === 0 ? '<b class="sm">วันนี้</b>' : m.days === 1 ? '<b class="sm">พรุ่งนี้</b>' : `<b>${m.days}</b><small>วัน</small>`;
  const lead = m.days === 0 ? `${KIND_LABEL[m.kind]}วันนี้` : m.days === 1 ? `${KIND_LABEL[m.kind]}พรุ่งนี้` : `อีก ${m.days} วัน${KIND_LABEL[m.kind]}`;
  const href = `#/event/${encodeURIComponent(c.id)}`;
  const timeStr = m.kind === 'reg-close' && C.hasTime(c.registration.close) ? ` เวลา ${C.fmtTime(t.regClose)}` : '';
  const p = m.kind === 'reg-close' ? C.registrationProgress(c, now) : null;
  const tag = m.kind === 'reg-close' ? URGENCY[u] : { label: 'เตรียมตัว', icon: 'calendar' };
  return `<section class="hero u-${u}" aria-labelledby="hero-t">
    <div class="hero-top">
      <span class="hero-label">${icon(m.kind === 'reg-close' ? 'hourglass' : 'calendar')}${label}</span>
      <span class="hero-tag">${icon(tag.icon)}${esc(tag.label)}</span>
    </div>
    <div class="hero-main">
      ${ring(p, inner)}
      <div class="hero-info">
        <p class="hero-lead">${esc(lead)}</p>
        <h2 id="hero-t"><a href="${href}">${esc(c.name)}</a></h2>
        <div class="meta">
          <span>${icon('clock')}${esc(C.fmtDate(m.date, { weekday: true }))}${esc(timeStr)}</span>
          <span>${icon('pin')}${esc(venueText(c))}</span>
        </div>
      </div>
    </div>
    ${p != null ? `<p class="hero-note">ผ่านช่วงรับสมัครมาแล้ว ${Math.round(p * 100)}%</p>` : ''}
    <div class="actions">
      <a class="btn hero-btn" href="${href}">ดูรายละเอียด ${icon('right')}</a>
      <button class="btn hero-btn-ghost" type="button" data-action="ics" data-id="${esc(c.id)}">${icon('calendarPlus')}เพิ่มลงปฏิทิน</button>
    </div>
  </section>`;
}

function tile({ href, u, ico, label, value, unit = 'รายการ', sub, pulse = false }) {
  return `<a class="tile u-${u} ${pulse ? 'is-hot' : ''}" href="${href}">
    <span class="tile-head"><span class="tile-ico">${icon(ico)}</span><span class="tile-label">${esc(label)}</span></span>
    <span class="tile-value">${value}<small>${esc(unit)}</small></span>
    <span class="tile-sub">${esc(sub)}</span>
  </a>`;
}

// กระดานความเร่งด่วน: แยกกำหนดการ 30 วันข้างหน้าเป็นช่องตามระดับความเร่งด่วน
function laneItem(a, overdue) {
  const n = Math.abs(a.days);
  const when = overdue
    ? `<b>${n}</b><small>วันก่อน</small>`
    : a.days === 0 ? '<b class="sm">วันนี้</b>' : a.days === 1 ? '<b class="sm">พรุ่งนี้</b>' : `<b>${n}</b><small>วัน</small>`;
  const kindLabel = overdue ? 'ปิดรับสมัครแล้ว' : KIND_LABEL[a.kind];
  return `<li><a class="u-item" href="#/event/${encodeURIComponent(a.comp.id)}">
    <span class="u-when">${when}</span>
    <span class="u-text"><strong>${esc(a.comp.name)}</strong>
      <span>${icon(KIND_ICON[a.kind] || 'clock')}${esc(kindLabel)} · ${esc(C.fmtDate(a.date, { noYear: true }))}</span></span>
  </a></li>`;
}

function urgencyLanes(list, now) {
  const lanes = { critical: [], serious: [], warning: [], plan: [], overdue: [] };
  for (const a of C.computeAlerts(list, now, { window: 30 })) {
    if (a.kind === 'ongoing') continue;
    lanes[a.kind === 'reg-closed' ? 'overdue' : urgencyOf(a.days)].push(a);
  }
  for (const k of Object.keys(lanes)) lanes[k].sort((x, y) => (k === 'overdue' ? y.date - x.date : x.date - y.date));
  return lanes;
}

function urgencyBoard(lanes) {
  const MAX = 4;
  const chips = Object.entries(URGENCY).map(([k, u]) => `<button type="button" class="lane-chip u-${k}" data-lane="${k}" ${lanes[k].length ? '' : 'data-empty'}>
      <i aria-hidden="true"></i>${esc(u.label)}<b>${lanes[k].length}</b></button>`).join('');
  return `<div class="lane-chips" role="group" aria-label="สรุปจำนวนตามระดับความเร่งด่วน">${chips}</div>
    <div class="urgency-board">${Object.entries(URGENCY).map(([k, u]) => {
    const items = lanes[k];
    return `<section class="lane u-${k} ${items.length ? '' : 'is-empty'}" id="lane-box-${k}" aria-labelledby="lane-${k}">
      <header class="lane-head">
        <span class="lane-ico">${icon(u.icon)}</span>
        <span class="lane-title"><h3 id="lane-${k}">${esc(u.label)}</h3><span>${esc(u.hint)}</span></span>
        <span class="lane-count" aria-label="${items.length} รายการ">${items.length}</span>
      </header>
      ${items.length
        ? `<ul class="lane-list">${items.slice(0, MAX).map((a) => laneItem(a, k === 'overdue')).join('')}</ul>
           ${items.length > MAX ? `<a class="lane-more" href="#/alerts">ดูอีก ${items.length - MAX} รายการ ${icon('right')}</a>` : ''}`
        : `<p class="lane-empty">${icon('check')}ไม่มีรายการ</p>`}
    </section>`;
  }).join('')}</div>`;
}

function liveStrip(list, now) {
  const live = list.filter((c) => C.getStatus(c, now).key === 'ongoing');
  if (!live.length) return '';
  return `<div class="live-strip" role="status">
    <span class="live-dot" aria-hidden="true"></span>
    <strong>กำลังแข่งขันวันนี้</strong>
    <span class="live-items">${live.map((c) => `<a href="#/event/${encodeURIComponent(c.id)}">${esc(c.name)}<span> · ${esc(venueText(c))}</span></a>`).join('')}</span>
  </div>`;
}

function agendaList(items, now) {
  if (!items.length) return empty('ไม่มีกำหนดการใน 30 วันข้างหน้า', '', 'calendar');
  const groups = new Map();
  for (const it of items) {
    const k = C.dateKey(it.date);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const today = C.dateKey(now);
  return `<ul class="agenda">${[...groups.entries()].slice(0, 8).map(([k, arr]) => {
    const d = arr[0].date;
    return `<li class="agenda-day">
      <div class="agenda-date ${k === today ? 'is-today' : ''}"><span class="d">${d.getDate()}</span><span class="w">${C.TH_DAYS_SHORT[d.getDay()]} · ${C.TH_MONTHS_SHORT[d.getMonth()]}</span></div>
      <div class="agenda-items">${arr.map((it) => `<a class="agenda-item k-${it.kind}" href="#/event/${encodeURIComponent(it.comp.id)}">
          <span class="kind"><i class="mk mk-${it.kind}" aria-hidden="true"></i>${esc(KIND_LABEL[it.kind])}</span>
          <span class="name">${esc(it.comp.name)}</span></a>`).join('')}</div>
    </li>`;
  }).join('')}</ul>`;
}

function monthlyChart(list, now) {
  const items = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const n = list.filter((c) => c.status !== 'cancelled' && overlapsMonth(c, d.getFullYear(), d.getMonth())).length;
    items.push({
      label: C.TH_MONTHS_SHORT[d.getMonth()],
      sub: d.getMonth() === 0 || i === 0 ? String(C.beYear(d)).slice(-2) : '',
      value: n,
      full: C.fmtMonth(d),
      tip: `${C.fmtMonth(d)}: ${n} รายการ`,
      href: `#/calendar?m=${C.monthKey(d)}`,
      now: i === 0,
    });
  }
  return columnChart(items, { title: 'จำนวนรายการแข่งขันรายเดือน 12 เดือนข้างหน้า' });
}

function categoryChart(list, now) {
  const active = list.filter((c) => c.status !== 'cancelled' && C.getStatus(c, now).key !== 'finished');
  const counts = new Map();
  for (const c of active) for (const t of typesOf(c)) counts.set(t, (counts.get(t) || 0) + 1);
  const items = [...counts.entries()]
    .map(([t, v]) => ({ label: catType(t).label, slot: catType(t).slot, value: v, href: `#/list?type=${t}` }))
    .sort((a, b) => b.value - a.value || a.slot - b.slot);
  if (!items.length) return empty('ยังไม่มีข้อมูลประเภทการแข่งขัน', '', 'tag');
  return barList(items, { title: 'จำนวนรายการแข่งขันที่จัดแต่ละประเภท' });
}

function installCard() {
  const e = env();
  if (e.standalone) return '';
  try { if (localStorage.getItem('robocal.installDismissed')) return ''; } catch (err) { /* ignore */ }
  const text = e.ios
    ? 'บน iPhone/iPad: แตะปุ่ม “แชร์” ใน Safari แล้วเลือก “เพิ่มไปยังหน้าจอโฮม” เพื่อใช้งานแบบแอปและรับการแจ้งเตือน'
    : 'ติดตั้งลงหน้าจอหลักเพื่อเปิดได้เร็ว ใช้งานออฟไลน์ และรับการแจ้งเตือน';
  return `<div class="banner" style="--tone:var(--brand)">
    ${icon('phone')}
    <div class="banner-body"><strong>ติดตั้ง Cwk Calendar เป็นแอป</strong><span class="muted">${esc(text)}</span></div>
    <div class="row">
      <button class="btn btn-primary btn-sm" type="button" data-action="install" hidden></button>
      <button class="icon-btn" type="button" data-action="dismiss-install" aria-label="ปิดคำแนะนำการติดตั้ง">${icon('x')}</button>
    </div>
  </div>`;
}

export function renderDashboard(el) {
  const now = new Date();
  const list = state.list;
  const active = list.filter((c) => c.status !== 'cancelled');
  const st = new Map(list.map((c) => [c.id, C.getStatus(c, now)]));
  const openNow = active.filter((c) => ['open', 'closing'].includes(st.get(c.id).key))
    .sort((a, b) => C.timeline(a).regClose - C.timeline(b).regClose);
  const closing = openNow.filter((c) => st.get(c.id).key === 'closing');
  const closingSoonest = closing.length ? C.daysBetween(now, C.timeline(closing[0]).regClose) : null;
  const thisMonth = active.filter((c) => overlapsMonth(c, now.getFullYear(), now.getMonth()));
  const soon = active.filter((c) => st.get(c.id).key === 'soon');
  const lanes = urgencyLanes(list, now);
  const urgent = lanes.critical.length + lanes.serious.length;
  const agenda = milestonesWithin(list, now, 30);

  el.innerHTML = `<div class="page dash">
    <header class="page-head">
      <div>
        <p class="eyebrow">${esc(C.fmtDate(now, { weekday: true, long: true }))}</p>
        <h1 tabindex="-1">ภาพรวมการแข่งขันหุ่นยนต์</h1>
        <p class="dash-summary ${urgent ? 'u-critical' : 'u-plan'}">${urgent
          ? `${icon('alertCircle')}มี <b>${urgent}</b> เรื่องที่ต้องดำเนินการภายใน 3 วัน`
          : `${icon('check')}ไม่มีเรื่องเร่งด่วนภายใน 3 วันนี้`}</p>
      </div>
      <div class="actions">
        <a class="btn" href="#/calendar">${icon('calendar')}ปฏิทิน</a>
        <a class="btn btn-primary" href="#/list">${icon('list')}รายการทั้งหมด</a>
      </div>
    </header>

    ${configError ? `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}
      <div class="banner-body"><strong>การตั้งค่า Firebase ผิดรูปแบบ — กำลังแสดงข้อมูลตัวอย่างแทน</strong><span class="muted">${esc(configError)}</span></div></div>` : ''}
    ${state.data && state.data.sample ? `<div class="banner" style="--tone:var(--warning)">${icon('info')}
      <div class="banner-body"><strong>กำลังแสดงข้อมูลตัวอย่าง</strong><span class="muted">รายการทั้งหมดเป็นข้อมูลสมมติเพื่อสาธิตการทำงาน แก้ไขเป็นข้อมูลจริงได้ที่ <a href="#/admin">จัดการข้อมูล</a></span></div></div>` : ''}
    ${installCard()}
    ${liveStrip(list, now)}

    <div class="dash-top">
      ${heroCard(list, now)}
      <div class="kpis">
        ${tile({ href: '#/list?status=open', u: 'plan', ico: 'check', label: 'เปิดรับสมัครอยู่', value: openNow.length, sub: openNow.length ? `ปิดรับเร็วสุด ${C.fmtDate(C.timeline(openNow[0]).regClose, { noYear: true })}` : 'ไม่มีรายการที่เปิดรับ' })}
        ${tile({ href: '#/list?status=closing', u: closing.length ? urgencyOf(closingSoonest) : 'overdue', ico: 'hourglass', label: 'ใกล้ปิดรับสมัคร', value: closing.length, sub: 'ภายใน 7 วันข้างหน้า', pulse: closingSoonest != null && closingSoonest <= 1 })}
        ${tile({ href: `#/calendar?m=${C.monthKey(now)}`, u: 'info', ico: 'trophy', label: 'แข่งขันเดือนนี้', value: thisMonth.length, sub: C.fmtMonth(now) })}
        ${tile({ href: '#/list?status=soon', u: 'live', ico: 'calendarPlus', label: 'รอเปิดรับสมัคร', value: soon.length, sub: `ติดตามอยู่ ${state.followed.size} รายการ` })}
      </div>
    </div>

    <section class="card board-card" aria-labelledby="board-t">
      <div class="card-head">
        <h2 id="board-t">${icon('bell')}ระดับความเร่งด่วน</h2>
        <a class="link" href="#/alerts">การแจ้งเตือนทั้งหมด ${icon('right')}</a>
      </div>
      <p class="card-sub">กำหนดการ 30 วันข้างหน้า แยกตามเวลาที่เหลือ · แตะชิปเพื่อไปยังระดับนั้น</p>
      ${urgencyBoard(lanes)}
    </section>

    <div class="grid-2">
      <section class="card" aria-labelledby="agenda-t">
        <div class="card-head"><h2 id="agenda-t">${icon('calendar')}กำหนดการ 30 วันข้างหน้า</h2><a class="link" href="#/calendar">เปิดปฏิทิน ${icon('right')}</a></div>
        ${agendaList(agenda, now)}
      </section>
      <section class="card" aria-labelledby="chart2-t">
        <div class="card-head"><h2 id="chart2-t">${icon('tag')}ประเภทการแข่งขันที่เปิดให้ลง</h2></div>
        <p class="card-sub">จำนวนรายการที่ยังไม่จบซึ่งจัดการแข่งขันประเภทนั้น</p>
        ${categoryChart(list, now)}
      </section>
    </div>

    <section class="card" aria-labelledby="chart1-t">
      <div class="card-head"><h2 id="chart1-t">${icon('dashboard')}จำนวนการแข่งขันรายเดือน</h2></div>
      <p class="card-sub">12 เดือนข้างหน้า (ไม่รวมรายการที่ยกเลิก) · แตะแท่งเพื่อเปิดปฏิทินเดือนนั้น</p>
      ${monthlyChart(list, now)}
    </section>

    <section aria-labelledby="open-t" class="stack">
      <div class="split"><h2 id="open-t" class="section-title">${icon('check')}เปิดรับสมัครตอนนี้</h2><a class="link small" href="#/list?status=open">ดูทั้งหมด</a></div>
      ${openNow.length ? `<div class="cards">${openNow.slice(0, 6).map((c) => compCard(c, now)).join('')}</div>` : `<div class="card">${empty('ยังไม่มีรายการที่เปิดรับสมัคร', 'ดูรายการที่กำลังจะเปิดรับได้ในหน้ารายการแข่งขัน', 'calendar')}</div>`}
    </section>
  </div>`;

  // แตะชิปสรุป → เลื่อนไปยังช่องความเร่งด่วนนั้น
  el.querySelector('.lane-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-lane]');
    if (!chip) return;
    const box = el.querySelector(`#lane-box-${chip.dataset.lane}`);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    box.classList.remove('flash');
    void box.offsetWidth;
    box.classList.add('flash');
  });
}
