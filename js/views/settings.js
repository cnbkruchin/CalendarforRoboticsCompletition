// หน้าตั้งค่า: การแจ้งเตือน, ธีม, ปฏิทิน, การติดตั้งแอป
import { state, saveSettings, getTheme, setTheme, SOURCE } from '../state.js';
import * as fb from '../firebase.js';
import { icon } from '../icons.js';
import { esc, feedUrl, toast } from '../ui.js';
import { env, permission, enable, disable, check } from '../notify.js';
import { deviceCard } from './alerts.js';

const C = self.RoboCore;
const LEADS = [14, 7, 3, 1, 0];

export function renderSettings(el) {
  const s = state.settings;
  const e = env();
  const theme = getTheme();
  const feed = feedUrl();
  const webcal = feed.replace(/^https?:/, 'webcal:');
  const granted = permission() === 'granted';

  el.innerHTML = `<div class="page" style="max-width:880px">
    <header class="page-head"><div><p class="eyebrow">ปรับแต่งการใช้งาน</p><h1 tabindex="-1">ตั้งค่า</h1></div></header>

    <section class="card" aria-labelledby="n-t">
      <div class="card-head"><h2 id="n-t">${icon('bell')}การแจ้งเตือนบนอุปกรณ์</h2></div>
      <div class="stack">
        ${deviceCard()}
        <div>
          <label class="switch"><div><strong>เปิดการแจ้งเตือน</strong><small>แจ้งเมื่อใกล้ปิดรับสมัคร ก่อนวันแข่ง และเมื่อเลยกำหนด</small></div>
            <input type="checkbox" data-set="enabled" ${s.enabled && granted ? 'checked' : ''} ${permission() === 'unsupported' || permission() === 'denied' ? 'disabled' : ''}></label>
          <div class="switch"><div><strong>ขอบเขต</strong><small>เลือกว่าจะรับการแจ้งเตือนจากรายการใด</small></div>
            <div class="seg" role="group" aria-label="ขอบเขตการแจ้งเตือน">
              <button type="button" data-scope="all" aria-pressed="${s.scope === 'all'}">ทุกรายการ</button>
              <button type="button" data-scope="followed" aria-pressed="${s.scope === 'followed'}">${icon('star')} ที่ติดตาม</button>
            </div></div>
          <div class="switch" style="align-items:flex-start;flex-wrap:wrap"><div><strong>แจ้งเตือนล่วงหน้า</strong><small>ใช้กับวันปิดรับสมัคร วันเปิดรับสมัคร และวันแข่งขัน</small></div>
            <div class="checks">${LEADS.map((d) => `<label class="check"><input type="checkbox" data-lead="${d}" ${s.leadDays.includes(d) ? 'checked' : ''}>${d === 0 ? 'ในวันนั้น' : `${d} วัน`}</label>`).join('')}</div></div>
          <label class="switch"><div><strong>แจ้งเมื่อเปิดรับสมัคร</strong><small>แจ้งเมื่อรายการใหม่เริ่มเปิดรับสมัคร</small></div>
            <input type="checkbox" data-set="notifyOpen" ${s.notifyOpen ? 'checked' : ''}></label>
          <label class="switch"><div><strong>แจ้งเมื่อเลยกำหนดรับสมัคร</strong><small>เตือนว่ารายการที่ยังไม่ได้สมัครได้ปิดรับไปแล้ว</small></div>
            <input type="checkbox" data-set="overdue" ${s.overdue ? 'checked' : ''}></label>
        </div>
        ${s.push ? `<p class="small" style="color:var(--good-text)">${icon('check')} รับแจ้งเตือนแบบ Push จากเซิร์ฟเวอร์อยู่ — ได้รับการแจ้งเตือนแม้ไม่ได้เปิดแอป</p>` : ''}
        <p class="small subtle">${s.push ? 'การตั้งค่าและรายการที่ติดตามจะถูกส่งไปยังเซิร์ฟเวอร์อัตโนมัติ' : e.android ? 'Android (Chrome): เมื่อติดตั้งแอปแล้ว ระบบจะตรวจกำหนดการในเบื้องหลังเป็นระยะ และแจ้งเตือนทันทีเมื่อเปิดแอป' : e.ios ? 'iOS: ระบบจะตรวจกำหนดการและแจ้งเตือนทุกครั้งที่เปิดแอป แนะนำให้เพิ่มกำหนดการลงแอปปฏิทินด้วยเพื่อรับการเตือนแม้ไม่ได้เปิดแอป' : 'ระบบจะตรวจกำหนดการทุกครั้งที่เปิดแอปและทุก 30 นาทีขณะเปิดอยู่'}</p>
      </div>
    </section>

    <section class="card" aria-labelledby="cal-t">
      <div class="card-head"><h2 id="cal-t">${icon('calendar')}ซิงก์กับแอปปฏิทินของเครื่อง</h2></div>
      <p class="muted small" style="margin-bottom:12px">วิธีที่ได้ผลแน่นอนที่สุดสำหรับการเตือนแม้ไม่ได้เปิดแอป — ทุกกำหนดการมีการตั้งเตือนล่วงหน้า 7 วัน, 3 วัน, 1 วัน และในวันนั้น</p>
      <div class="stack">
        <div class="row">
          <a class="btn btn-primary" href="${esc(webcal)}" data-feed hidden>${icon('calendarPlus')}สมัครรับปฏิทิน (อัปเดตอัตโนมัติ)</a>
          <button class="btn" type="button" data-action="ics-all">${icon('download')}ดาวน์โหลดทั้งหมด (.ics)</button>
          <button class="btn" type="button" data-action="copy" data-text="${esc(feed)}" data-feed hidden>${icon('copy')}คัดลอกลิงก์ปฏิทิน</button>
        </div>
        <ol class="steps-howto">
          <li><strong>iPhone/iPad:</strong> แตะ “สมัครรับปฏิทิน” → “สมัครรับ” (หากต้องการเสียงเตือน ให้ปิดตัวเลือก “เอาการแจ้งเตือนออก” ในหน้าการตั้งค่าปฏิทินที่สมัครรับ)</li>
          <li><strong>Android / Google Calendar:</strong> คัดลอกลิงก์ → เปิด calendar.google.com บนคอมพิวเตอร์ → “ปฏิทินอื่น ๆ” → “+” → “จาก URL” → วางลิงก์</li>
          <li>หรือกด “เพิ่มลงปฏิทิน” ในหน้ารายละเอียดของแต่ละรายการ</li>
        </ol>
      </div>
    </section>

    <section class="card" aria-labelledby="th-t">
      <div class="card-head"><h2 id="th-t">${icon('sun')}ธีมการแสดงผล</h2></div>
      <div class="seg" role="group" aria-label="ธีม" style="width:max-content;max-width:100%">
        <button type="button" data-theme-set="auto" aria-pressed="${theme === 'auto'}">${icon('monitor')} ตามระบบ</button>
        <button type="button" data-theme-set="light" aria-pressed="${theme === 'light'}">${icon('sun')} สว่าง</button>
        <button type="button" data-theme-set="dark" aria-pressed="${theme === 'dark'}">${icon('moon')} มืด</button>
      </div>
    </section>

    <section class="card" aria-labelledby="in-t">
      <div class="card-head"><h2 id="in-t">${icon('phone')}ติดตั้งเป็นแอป (PWA)</h2></div>
      ${e.standalone ? `<p class="muted">${icon('check')} กำลังใช้งานในโหมดแอปที่ติดตั้งแล้ว</p>` : `
      <div class="stack">
        <button class="btn btn-primary" type="button" data-action="install" hidden></button>
        <ol class="steps-howto">
          <li><strong>iPhone/iPad (Safari):</strong> แตะปุ่ม “แชร์” ${icon('share')} → “เพิ่มไปยังหน้าจอโฮม” → “เพิ่ม”</li>
          <li><strong>Android (Chrome):</strong> แตะเมนู ⋮ → “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”</li>
          <li><strong>คอมพิวเตอร์ (Chrome/Edge):</strong> คลิกไอคอนติดตั้งในแถบที่อยู่</li>
        </ol>
      </div>`}
    </section>

    <section class="card" aria-labelledby="d-t">
      <div class="card-head"><h2 id="d-t">${icon('database')}ข้อมูล</h2><a class="btn btn-sm" href="#/admin">${icon('edit')}จัดการข้อมูล</a></div>
      <div class="info-list">
        <div>${icon('file')}<dl style="margin:0"><dt>แหล่งข้อมูล</dt><dd>${SOURCE === 'firebase'
          ? `Firebase Firestore · โปรเจกต์ <code>${esc(fb.projectId)}</code> · อัปเดตแบบเรียลไทม์${state.fromCache ? ' (ออฟไลน์ — แสดงข้อมูลที่บันทึกไว้ในเครื่อง)' : ''}`
          : 'ไฟล์ตัวอย่าง <code>data/competitions.json</code> (ยังไม่ได้เชื่อมต่อ Firebase)'}</dd></dl></div>
        <div>${icon('refresh')}<dl style="margin:0"><dt>ปรับปรุงล่าสุด</dt><dd>${esc(state.data && state.data.updated ? C.fmtValue(state.data.updated) : '—')} · ${state.list.length} รายการ</dd></dl></div>
      </div>
    </section>
  </div>`;

  // แสดงปุ่มสมัครรับปฏิทินเมื่อมี URL ปฏิทินที่ใช้งานได้
  (async () => {
    let ok = !!fb.calendarFeedUrl;
    if (!ok) {
      try { ok = (await fetch(feed, { method: 'HEAD', cache: 'no-store' })).ok; } catch (err) { ok = false; }
    }
    if (ok) el.querySelectorAll('[data-feed]').forEach((b) => { b.hidden = false; });
  })();

  el.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (t.dataset.set === 'enabled') {
      if (t.checked) {
        const p = await enable();
        if (p !== 'granted') { t.checked = false; toast(p === 'denied' ? 'การแจ้งเตือนถูกปิดกั้นในการตั้งค่าของเบราว์เซอร์' : 'ไม่สามารถเปิดการแจ้งเตือนได้', { tone: 'error' }); }
        else toast('เปิดการแจ้งเตือนแล้ว', { tone: 'success' });
      } else {
        await disable();
        toast('ปิดการแจ้งเตือนแล้ว');
      }
      window.dispatchEvent(new HashChangeEvent('hashchange')); // วาดหน้าใหม่
    } else if (t.dataset.set) {
      await saveSettings({ [t.dataset.set]: t.checked });
      check();
    } else if (t.dataset.lead != null) {
      const leads = [...el.querySelectorAll('[data-lead]:checked')].map((x) => +x.dataset.lead);
      await saveSettings({ leadDays: leads.length ? leads : [0] });
      check();
    }
  });
  el.addEventListener('click', async (ev) => {
    const sc = ev.target.closest('[data-scope]');
    if (sc) {
      await saveSettings({ scope: sc.dataset.scope });
      el.querySelectorAll('[data-scope]').forEach((b) => b.setAttribute('aria-pressed', String(b === sc)));
      check();
    }
    const th = ev.target.closest('[data-theme-set]');
    if (th) {
      setTheme(th.dataset.themeSet);
      el.querySelectorAll('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b === th)));
    }
  });
}
