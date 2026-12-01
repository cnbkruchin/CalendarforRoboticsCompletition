// หน้ารายละเอียดรายการแข่งขัน
import { byId } from '../state.js';
import { icon } from '../icons.js';
import { esc, empty, statusBadge, tentativeBadge, followBtn, levelLabel, catType, siteUrl, KIND_LABEL, docsList, docQuickButtons, categoryDocLinks } from '../ui.js';

const C = self.RoboCore;

function steps(c, now) {
  const t = C.timeline(c);
  const list = [];
  if (t.regOpen) list.push({ key: 'open', title: 'เปิดรับสมัคร', when: C.fmtValue(c.registration.open), at: t.regOpen });
  if (t.regClose) list.push({ key: 'close', title: 'ปิดรับสมัคร', when: C.fmtValue(c.registration.close, true), at: t.regClose });
  if (t.start) list.push({ key: 'event', title: 'วันแข่งขัน', when: C.fmtRange(t.start, t.end), at: t.start, end: t.end });
  let currentSet = false;
  return `<ol class="steps">${list.map((s) => {
    const done = s.end ? now > s.end : now >= s.at;
    let cls = done ? 'done' : '';
    if (!done && !currentSet) { cls = 'current'; currentSet = true; }
    const rel = done ? '' : ` · ${C.relDays(C.daysBetween(now, s.at))}`;
    const ico = s.key === 'event' ? 'trophy' : s.key === 'close' ? 'hourglass' : 'calendarPlus';
    return `<li class="step ${cls}">
      <span class="step-dot" aria-hidden="true">${done ? icon('checkMark') : icon(ico)}</span>
      <div><strong>${s.title}${done ? ' <span class="sr-only">(ผ่านแล้ว)</span>' : ''}</strong><span>${esc(s.when)}${esc(rel)}</span></div>
    </li>`;
  }).join('')}</ol>`;
}

function countdown(c, now) {
  const st = C.getStatus(c, now);
  if (st.key === 'cancelled') {
    return `<div class="countdown" style="--tone:var(--critical)"><span class="num">${icon('xCircle')}</span><p><strong>ยกเลิกการแข่งขัน</strong>โปรดติดตามประกาศจากผู้จัด</p></div>`;
  }
  if (st.key === 'ongoing') {
    return `<div class="countdown" style="--tone:var(--live)"><span class="num">${icon('radio')}</span><p><strong>กำลังแข่งขันอยู่ขณะนี้</strong>ถึง ${esc(C.fmtDate(C.timeline(c).end, { weekday: true }))}</p></div>`;
  }
  if (st.key === 'finished') {
    return `<div class="countdown" style="--tone:var(--neutral)"><span class="num">${icon('flag')}</span><p><strong>จบการแข่งขันแล้ว</strong>เมื่อ ${esc(C.fmtDate(C.timeline(c).end))}</p></div>`;
  }
  const m = C.nextMilestone(c, now);
  if (!m) return '';
  const tone = m.kind === 'reg-close' ? (m.days <= 1 ? 'critical' : m.days <= 3 ? 'serious' : m.days <= 7 ? 'warning' : 'good') : 'info';
  const num = m.days === 0 ? 'วันนี้' : `${m.days}<small>วัน</small>`;
  const lead = m.days === 0 ? `${KIND_LABEL[m.kind]}วันนี้` : `อีก ${m.days} วัน${KIND_LABEL[m.kind]}`;
  return `<div class="countdown" style="--tone:var(--${tone})">
    <span class="num">${num}</span>
    <p><strong>${esc(lead)}</strong>${esc(C.fmtDate(m.date, { weekday: true, long: true }))}${m.kind === 'reg-close' && C.hasTime(c.registration.close) ? ` เวลา ${esc(C.fmtTime(m.date))}` : ''}</p>
  </div>`;
}

function infoRow(ico, label, value) {
  if (!value) return '';
  return `<div>${icon(ico)}<dl style="margin:0"><dt>${esc(label)}</dt><dd>${value}</dd></dl></div>`;
}

export function renderDetail(el, params, id) {
  const c = byId(decodeURIComponent(id));
  if (!c) {
    el.innerHTML = `<div class="page"><a class="back" href="#/list">${icon('left')}กลับไปหน้ารายการ</a>
      <div class="card">${empty('ไม่พบรายการแข่งขันนี้', 'อาจถูกลบหรือเปลี่ยนรหัสแล้ว', 'search', '<a class="btn btn-primary btn-sm" href="#/list">ดูรายการทั้งหมด</a>')}</div></div>`;
    return;
  }
  const now = new Date();
  const st = C.getStatus(c, now);
  const v = c.venue || {};
  const map = C.mapUrl(v);
  const gcal = C.googleCalendarUrl(c, siteUrl());
  const contact = c.contact || {};
  const regUrl = c.registration && c.registration.url;
  document.title = `${c.name} · Cwk Calendar`;

  const contactHtml = [
    contact.phone && `<a href="tel:${esc(contact.phone.replace(/[^\d+]/g, ''))}">${esc(contact.phone)}</a>`,
    contact.email && `<a href="mailto:${esc(contact.email)}">${esc(contact.email)}</a>`,
    contact.line && `LINE: ${esc(contact.line)}`,
    contact.facebook && `<a href="${esc(contact.facebook)}" target="_blank" rel="noopener">Facebook</a>`,
  ].filter(Boolean).join('<br>');

  el.innerHTML = `<div class="page">
    <a class="back" href="#/list">${icon('left')}รายการแข่งขัน</a>
    <header class="detail-head">
      <div class="detail-badges">${statusBadge(st)}${tentativeBadge(c)}${c.level ? `<span class="badge badge-outline">${icon('layers')}${esc(levelLabel(c))}</span>` : ''}</div>
      <div class="split" style="align-items:flex-start">
        <div style="min-width:0;flex:1">
          <h1 tabindex="-1">${esc(c.name)}</h1>
          ${c.nameEn ? `<p class="sub">${esc(c.nameEn)}</p>` : ''}
          ${c.organizer ? `<p class="sub">จัดโดย ${esc(c.organizer)}</p>` : ''}
        </div>
        ${followBtn(c, 'btn follow-btn', true)}
      </div>
      <div class="detail-actions">
        ${regUrl && ['open', 'closing'].includes(st.key) ? `<a class="btn btn-primary" href="${esc(regUrl)}" target="_blank" rel="noopener">${icon('edit')}สมัครแข่งขัน</a>` : ''}
        <button class="btn ${regUrl && ['open', 'closing'].includes(st.key) ? '' : 'btn-primary'}" type="button" data-action="ics" data-id="${esc(c.id)}">${icon('calendarPlus')}เพิ่มลงปฏิทิน (iPhone/อื่น ๆ)</button>
        ${gcal ? `<a class="btn" href="${esc(gcal)}" target="_blank" rel="noopener">${icon('calendar')}Google Calendar</a>` : ''}
        ${docQuickButtons(c)}
        <button class="btn" type="button" data-action="share" data-id="${esc(c.id)}">${icon('share')}แชร์</button>
        ${c.website ? `<a class="btn" href="${esc(c.website)}" target="_blank" rel="noopener">${icon('external')}เว็บไซต์</a>` : ''}
      </div>
    </header>

    <div class="detail-grid">
      <div class="stack" style="gap:18px">
        <section class="card" aria-labelledby="tl-t">
          <div class="card-head"><h2 id="tl-t">${icon('clock')}กำหนดการ</h2></div>
          <div class="stack" style="gap:18px">${countdown(c, now)}${steps(c, now)}</div>
        </section>

        <section class="card" id="docs" aria-labelledby="docs-t" tabindex="-1">
          <div class="card-head"><h2 id="docs-t">${icon('paperclip')}เอกสารการแข่งขัน (${C.docsOf(c).length})</h2></div>
          ${C.docsOf(c).length ? docsList(c) : `<p class="muted small">ผู้จัดยังไม่ได้แนบเอกสารกติกา สนามแข่งขัน หรือกำหนดการ${c.website ? ' — ดูเพิ่มเติมได้ที่เว็บไซต์ของผู้จัด' : ''}</p>`}
        </section>

        <section class="card" aria-labelledby="cat-t">
          <div class="card-head"><h2 id="cat-t">${icon('tag')}ประเภทการแข่งขัน (${(c.categories || []).length})</h2></div>
          ${(c.categories || []).length ? `<div class="table-wrap"><table class="data cat-table">
            <thead><tr><th>ประเภท</th><th>ระดับ / รุ่น</th><th>ทีม</th><th>ค่าสมัคร</th></tr></thead>
            <tbody>${c.categories.map((cat) => {
              const ct = catType(cat.type);
              return `<tr>
                <td><span class="cat-name"><i class="dot c-${ct.slot}" aria-hidden="true"></i><span>${esc(cat.name)}<br><span class="small subtle">${esc(ct.label)}</span></span></span>${cat.note ? `<div class="small muted">${esc(cat.note)}</div>` : ''}${categoryDocLinks(c, cat.name)}</td>
                <td>${esc(cat.level || '—')}</td>
                <td class="nowrap">${esc(cat.teamSize || '—')}</td>
                <td class="nowrap">${esc(cat.fee || '—')}</td>
              </tr>`;
            }).join('')}</tbody></table></div>` : empty('ยังไม่ระบุประเภทการแข่งขัน', '', 'tag')}
        </section>

        ${c.description ? `<section class="card" aria-labelledby="desc-t"><div class="card-head"><h2 id="desc-t">${icon('info')}รายละเอียด</h2></div><p style="white-space:pre-line">${esc(c.description)}</p></section>` : ''}
      </div>

      <aside class="card" aria-labelledby="info-t">
        <div class="card-head"><h2 id="info-t">${icon('pin')}ข้อมูลการแข่งขัน</h2></div>
        <div class="info-list">
          ${infoRow('pin', 'สถานที่', `${esc(v.name || 'ยังไม่ระบุ')}${v.address ? `<br><span class="muted small">${esc(v.address)}</span>` : ''}${v.province ? `<br><span class="muted small">จังหวัด${esc(v.province)}</span>` : ''}${map ? `<br><a class="small" href="${esc(map)}" target="_blank" rel="noopener">เปิดแผนที่ ${icon('external')}</a>` : ''}`)}
          ${infoRow('trophy', 'วันแข่งขัน', esc(C.fmtRange(C.timeline(c).start, C.timeline(c).end)))}
          ${infoRow('hourglass', 'ช่วงรับสมัคร', c.registration && c.registration.close ? `${esc(C.fmtValue(c.registration.open))} – ${esc(C.fmtValue(c.registration.close, true))}` : '')}
          ${infoRow('coins', 'ค่าสมัคร', esc(c.fee))}
          ${infoRow('globe', 'ภูมิภาค', esc(c.region))}
          ${infoRow('call', 'ติดต่อ', contactHtml)}
        </div>
      </aside>
    </div>
  </div>`;
}
