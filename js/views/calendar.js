// หน้าปฏิทินรายเดือน
import { state } from '../state.js';
import { icon } from '../icons.js';
import { esc, empty, statusBadge, venueText, KIND_LABEL, catChips } from '../ui.js';

const C = self.RoboCore;

// รวมรายการที่เกิดขึ้นในแต่ละวัน: วันแข่งขัน (ทุกวันในช่วง), วันเปิดรับ, วันปิดรับ
function itemsByDay(list, from, to) {
  const map = new Map();
  const add = (d, item) => {
    if (d < from || d > to) return;
    const k = C.dateKey(d);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  };
  for (const c of list) {
    const t = C.timeline(c);
    const cancelled = c.status === 'cancelled';
    if (t.start) {
      for (let d = C.startOfDay(t.start); d <= t.end; d = C.addDays(d, 1)) {
        add(d, { kind: cancelled ? 'cancelled' : 'event', comp: c, order: 0 });
      }
    }
    if (!cancelled && t.regClose) add(C.startOfDay(t.regClose), { kind: 'reg-close', comp: c, order: 1 });
    if (!cancelled && t.regOpen) add(t.regOpen, { kind: 'reg-open', comp: c, order: 2 });
  }
  for (const arr of map.values()) arr.sort((a, b) => a.order - b.order);
  return map;
}

const SHORT = { event: 'แข่ง', 'reg-close': 'ปิดรับ', 'reg-open': 'เปิดรับ', cancelled: 'ยกเลิก' };
const LONG = { ...KIND_LABEL, cancelled: 'ยกเลิกการแข่งขัน' };

function parseMonth(m, now) {
  const mm = /^(\d{4})-(\d{2})$/.exec(m || '');
  return mm ? new Date(+mm[1], +mm[2] - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
}

function dayDetail(items, date) {
  const title = C.fmtDate(date, { weekday: true, long: true });
  if (!items || !items.length) {
    return `<h3>${esc(title)}</h3>${empty('ไม่มีกำหนดการในวันนี้', '', 'calendar')}`;
  }
  const now = new Date();
  return `<h3>${esc(title)}</h3>
    <div class="agenda-items">${items.map((it) => `<a class="agenda-item k-${it.kind}" href="#/event/${encodeURIComponent(it.comp.id)}" style="display:grid;gap:4px">
      <span class="kind"><i class="mk mk-${it.kind}" aria-hidden="true"></i>${esc(LONG[it.kind])}</span>
      <span class="name" style="white-space:normal">${esc(it.comp.name)}</span>
      <span class="small muted">${icon('pin')} ${esc(venueText(it.comp))}</span>
      <span>${statusBadge(C.getStatus(it.comp, now))}</span>
    </a>`).join('')}</div>`;
}

export function renderCalendar(el, params) {
  const now = new Date();
  const month = parseMonth(params.get('m'), now);
  const y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1);
  const gridStart = C.addDays(first, -first.getDay());
  const last = new Date(y, m + 1, 0);
  const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
  const gridEnd = C.addDays(gridStart, weeks * 7 - 1);
  const byDay = itemsByDay(state.list, gridStart, C.addDays(gridEnd, 1));
  const prev = new Date(y, m - 1, 1), next = new Date(y, m + 1, 1);
  const todayKey = C.dateKey(now);
  const sel = params.get('d') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('d'))
    ? C.parseDate(params.get('d'))
    : (now.getFullYear() === y && now.getMonth() === m ? C.startOfDay(now) : first);

  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = C.addDays(gridStart, i);
    const k = C.dateKey(d);
    const items = byDay.get(k) || [];
    const out = d.getMonth() !== m;
    const isSel = C.dateKey(sel) === k;
    const kinds = [...new Set(items.map((it) => it.kind))];
    const label = `${C.fmtDate(d, { weekday: true })}${items.length ? `: ${items.length} กำหนดการ` : ''}`;
    cells.push(`<button type="button" class="cal-cell ${out ? 'out' : ''} ${k === todayKey ? 'today' : ''}" data-day="${k}"
        aria-pressed="${isSel}" aria-label="${esc(label)}">
      <span class="num">${d.getDate()}</span>
      <span class="cal-marks" aria-hidden="true">${kinds.map((kd) => `<i class="mk mk-${kd}"></i>`).join('')}</span>
      <span class="cal-pills" aria-hidden="true">${items.slice(0, 3).map((it) => `<span class="pill k-${it.kind}" title="${esc(LONG[it.kind])}: ${esc(it.comp.name)}"><span>${esc(SHORT[it.kind])} · ${esc(it.comp.name)}</span></span>`).join('')}
        ${items.length > 3 ? `<span class="more">+${items.length - 3} รายการ</span>` : ''}</span>
    </button>`);
  }

  // รายการแข่งขันในเดือนนี้ทั้งหมด
  const monthStart = first, monthEnd = new Date(y, m + 1, 0, 23, 59, 59);
  const inMonth = state.list.filter((c) => {
    const t = C.timeline(c);
    const evIn = t.start && t.start <= monthEnd && t.end >= monthStart;
    const closeIn = t.regClose && t.regClose >= monthStart && t.regClose <= monthEnd;
    const openIn = t.regOpen && t.regOpen >= monthStart && t.regOpen <= monthEnd;
    return evIn || closeIn || openIn;
  });

  el.innerHTML = `<div class="page">
    <header class="page-head">
      <div><p class="eyebrow">ปฏิทินการแข่งขัน</p><h1 tabindex="-1">${esc(C.fmtMonth(month))}</h1></div>
      <div class="actions">
        <button class="btn" type="button" data-action="ics-month" data-m="${C.monthKey(month)}">${icon('download')}ส่งออกเดือนนี้ (.ics)</button>
      </div>
    </header>

    <div class="cal-wrap">
      <section class="card" aria-label="ปฏิทินเดือน ${esc(C.fmtMonth(month))}">
        <div class="cal-toolbar">
          <div class="cal-nav">
            <a class="icon-btn" href="#/calendar?m=${C.monthKey(prev)}" aria-label="เดือนก่อนหน้า: ${esc(C.fmtMonth(prev))}">${icon('left')}</a>
            <h2 aria-live="polite">${esc(C.fmtMonth(month))}</h2>
            <a class="icon-btn" href="#/calendar?m=${C.monthKey(next)}" aria-label="เดือนถัดไป: ${esc(C.fmtMonth(next))}">${icon('right')}</a>
          </div>
          <a class="btn btn-sm" href="#/calendar?m=${C.monthKey(now)}">วันนี้</a>
        </div>
        <div class="legend" style="margin-bottom:12px">
          <span><i class="mk mk-event"></i>วันแข่งขัน</span>
          <span><i class="mk mk-reg-close"></i>ปิดรับสมัคร</span>
          <span><i class="mk mk-reg-open"></i>เปิดรับสมัคร</span>
          <span><i class="mk mk-cancelled"></i>ยกเลิก</span>
        </div>
        <div class="cal-grid">
          ${C.TH_DAYS_SHORT.map((d, i) => `<div class="cal-dow ${i === 0 || i === 6 ? 'we' : ''}" aria-hidden="true">${d}</div>`).join('')}
          ${cells.join('')}
        </div>
      </section>

      <aside class="card day-panel" aria-live="polite" data-day-panel>
        ${dayDetail(byDay.get(C.dateKey(sel)), sel)}
      </aside>
    </div>

    <section class="card" aria-labelledby="month-list-t">
      <div class="card-head"><h2 id="month-list-t">${icon('list')}รายการที่เกี่ยวข้องในเดือนนี้ (${inMonth.length})</h2></div>
      ${inMonth.length ? `<div class="table-wrap"><table class="data">
        <thead><tr><th>รายการ</th><th>วันแข่งขัน</th><th>รับสมัคร</th><th>สถานที่</th><th>สถานะ</th></tr></thead>
        <tbody>${inMonth.map((c) => {
          const t = C.timeline(c);
          return `<tr>
            <td><a href="#/event/${encodeURIComponent(c.id)}"><strong>${esc(c.name)}</strong></a><div style="margin-top:6px">${catChips(c, 3)}</div></td>
            <td class="nowrap">${esc(C.fmtRange(t.start, t.end))}</td>
            <td class="nowrap">${t.regClose ? esc(C.fmtRange(t.regOpen || t.regClose, t.regClose)) : '—'}</td>
            <td>${esc(venueText(c))}</td>
            <td>${statusBadge(C.getStatus(c, now))}</td>
          </tr>`;
        }).join('')}</tbody></table></div>` : empty('ไม่มีรายการในเดือนนี้', 'ลองเลื่อนไปดูเดือนอื่น', 'calendar')}
    </section>
  </div>`;

  // เลือกวัน — อัปเดตแผงรายละเอียดโดยไม่ต้องวาดใหม่ทั้งหน้า
  el.querySelector('.cal-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-day]');
    if (!cell) return;
    el.querySelectorAll('.cal-cell[aria-pressed="true"]').forEach((c) => c.setAttribute('aria-pressed', 'false'));
    cell.setAttribute('aria-pressed', 'true');
    const d = C.parseDate(cell.dataset.day);
    el.querySelector('[data-day-panel]').innerHTML = dayDetail(byDay.get(cell.dataset.day), d);
    history.replaceState(null, '', `#/calendar?m=${C.monthKey(d)}&d=${cell.dataset.day}`);
    if (d.getMonth() !== m) location.hash = `#/calendar?m=${C.monthKey(d)}&d=${cell.dataset.day}`;
    else if (window.innerWidth < 1100) el.querySelector('[data-day-panel]').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // ปัดซ้าย/ขวาเพื่อเปลี่ยนเดือน (มือถือ)
  let sx = null, sy = null;
  const grid = el.querySelector('.cal-grid');
  grid.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  grid.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      location.hash = `#/calendar?m=${C.monthKey(dx < 0 ? next : prev)}`;
    }
  }, { passive: true });
}
