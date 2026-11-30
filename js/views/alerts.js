// หน้าแจ้งเตือน: รายการที่ใกล้ถึงกำหนด / เลยกำหนด และสถานะการแจ้งเตือนบนอุปกรณ์
import { state } from '../state.js';
import { icon } from '../icons.js';
import { esc, alertRow, empty } from '../ui.js';
import { env, permission } from '../notify.js';

const C = self.RoboCore;

export function deviceCard() {
  const e = env();
  const p = permission();
  const on = p === 'granted' && state.settings.enabled;
  let title, text, tone, action = '';
  if (p === 'unsupported' && e.ios && !e.standalone) {
    tone = 'warning';
    title = 'ติดตั้งแอปก่อนเพื่อรับการแจ้งเตือนบน iPhone/iPad';
    text = 'iOS 16.4 ขึ้นไปรองรับการแจ้งเตือนสำหรับเว็บแอปที่ติดตั้งแล้วเท่านั้น: เปิดหน้านี้ใน Safari → แตะ “แชร์” → “เพิ่มไปยังหน้าจอโฮม” แล้วเปิดแอปจากไอคอนบนหน้าจอโฮม';
  } else if (p === 'unsupported') {
    tone = 'neutral';
    title = 'เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน';
    text = 'ยังดูรายการแจ้งเตือนด้านล่างได้ตามปกติ หรือเพิ่มกำหนดการลงปฏิทินของเครื่องเพื่อรับการเตือน';
  } else if (p === 'denied') {
    tone = 'critical';
    title = 'การแจ้งเตือนถูกปิดกั้น';
    text = 'เปิดสิทธิ์การแจ้งเตือนสำหรับเว็บไซต์/แอปนี้ในการตั้งค่าของเบราว์เซอร์หรือระบบ แล้วกลับมาที่หน้านี้อีกครั้ง';
  } else if (on) {
    tone = 'good';
    title = 'เปิดการแจ้งเตือนบนอุปกรณ์นี้แล้ว';
    text = `${state.settings.push ? 'Push จากเซิร์ฟเวอร์ (ทำงานแม้ไม่ได้เปิดแอป) · ' : ''}แจ้งล่วงหน้า ${state.settings.leadDays.slice().sort((a, b) => b - a).map((d) => (d === 0 ? 'วันนั้น' : `${d} วัน`)).join(', ')} · ${state.settings.scope === 'followed' ? 'เฉพาะรายการที่ติดตาม' : 'ทุกรายการ'}`;
    action = `<button class="btn btn-sm" type="button" data-action="notify-test">${icon('bell')}ทดสอบ</button>
      <a class="btn btn-sm btn-ghost" href="#/settings">ตั้งค่า</a>`;
  } else {
    tone = 'info';
    title = 'รับการแจ้งเตือนเมื่อใกล้ปิดรับสมัครและก่อนวันแข่ง';
    text = 'กดเปิดเพื่ออนุญาตการแจ้งเตือนบนอุปกรณ์นี้';
    action = `<button class="btn btn-primary btn-sm" type="button" data-action="notify-enable">${icon('bell')}เปิดการแจ้งเตือน</button>`;
  }
  return `<div class="banner" style="--tone:var(--${tone})">${icon(on ? 'bell' : p === 'denied' ? 'bellOff' : 'info')}
    <div class="banner-body"><strong>${esc(title)}</strong><span class="muted">${esc(text)}</span></div>
    ${action ? `<div class="row">${action}</div>` : ''}
  </div>`;
}

function group(title, ico, items, emptyText) {
  return `<section class="card" aria-label="${esc(title)}">
    <div class="card-head"><h2>${icon(ico)}${esc(title)} <span class="subtle small">(${items.length})</span></h2></div>
    ${items.length ? `<ul class="alert-list">${items.map(alertRow).join('')}</ul>` : empty(emptyText, '', 'check')}
  </section>`;
}

export function renderAlerts(el, params) {
  const now = new Date();
  const onlyFav = params.get('fav') === '1';
  let alerts = C.computeAlerts(state.list, now, { window: 30 });
  if (onlyFav) alerts = alerts.filter((a) => state.followed.has(a.comp.id));
  const urgent = alerts.filter((a) => ['critical', 'serious', 'live'].includes(a.level));
  const soon = alerts.filter((a) => ['warning', 'info'].includes(a.level));
  const overdue = alerts.filter((a) => a.level === 'overdue');

  el.innerHTML = `<div class="page">
    <header class="page-head">
      <div><p class="eyebrow">ใกล้ถึงกำหนด · เลยกำหนด</p><h1 tabindex="-1">การแจ้งเตือน</h1></div>
      <div class="seg" role="group" aria-label="ขอบเขต">
        <a href="#/alerts" aria-pressed="${!onlyFav}">ทุกรายการ</a>
        <a href="#/alerts?fav=1" aria-pressed="${onlyFav}">${icon('star')} ที่ติดตาม</a>
      </div>
    </header>
    ${deviceCard()}
    <div class="grid-2">
      ${group('ด่วน', 'alertCircle', urgent, 'ไม่มีเรื่องด่วน')}
      ${group('ใกล้ถึงกำหนด (30 วัน)', 'clock', soon, 'ไม่มีกำหนดการใน 30 วันข้างหน้า')}
    </div>
    ${group('เลยกำหนดรับสมัครแล้ว', 'hourglass', overdue, 'ไม่มีรายการที่เพิ่งปิดรับสมัคร')}
    <p class="small subtle">การแจ้งเตือนคำนวณจากวันที่และเวลาของอุปกรณ์นี้ · ข้อมูลล่าสุด ${esc(state.data && state.data.updated ? C.fmtValue(state.data.updated) : '—')}</p>
  </div>`;
}
