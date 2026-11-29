// หน้าจัดการข้อมูล: แก้ไขรายการแข่งขันแล้วบันทึก (commit) ลงไฟล์ JSON บน GitHub โดยตรง
import { state, setData } from '../state.js';
import { icon } from '../icons.js';
import { esc, toast, download, empty } from '../ui.js';
import { loadConfig, saveConfig, forgetToken, fetchFile, saveFile, saveTextFile, pagesUrl } from '../github.js';

const C = self.RoboCore;
const clone = (o) => JSON.parse(JSON.stringify(o));

// ตัดฟิลด์ว่าง ({} / [] / "") ออกก่อนบันทึก เพื่อให้ไฟล์ JSON สะอาดอ่านง่าย
function clean(v) {
  if (Array.isArray(v)) return v.map(clean).filter((x) => x !== undefined);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      const cv = clean(val);
      const isEmpty = cv === undefined || cv === '' || (Array.isArray(cv) && !cv.length && k !== 'competitions')
        || (cv && typeof cv === 'object' && !Array.isArray(cv) && !Object.keys(cv).length);
      if (!isEmpty) o[k] = cv;
    }
    return o;
  }
  return v;
}

// สถานะการแก้ไขคงอยู่ตลอดการใช้งาน (แม้สลับหน้า)
const session = { draft: null, original: null, sha: null, source: 'site', dirty: false, busy: false };

async function ensureDraft() {
  if (session.draft) return;
  const saved = await C.kv.get('adminDraft');
  if (saved && saved.draft) Object.assign(session, saved, { busy: false });
  else if (state.data) {
    const { competitions, ...rest } = state.data;
    session.original = { ...rest, competitions: clone(competitions) };
    delete session.original.$schema;
    session.original = clean({ $schema: './schema.json', ...session.original });
    session.draft = clone(session.original);
    session.source = 'site';
  }
}
function persist() {
  C.kv.set('adminDraft', session.dirty ? { draft: session.draft, original: session.original, sha: session.sha, source: session.source, dirty: true } : null);
}
function markDirty() { session.dirty = true; persist(); }

function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .replace(/[_\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}
function uniqueId(base, exceptIdx) {
  let id = base || `comp-${Date.now().toString(36)}`;
  const taken = (x) => session.draft.competitions.some((c, i) => c.id === x && i !== exceptIdx);
  let n = 2;
  const root = id;
  while (taken(id)) id = `${root}-${n++}`;
  return id;
}

/* ---------- ฟอร์มแก้ไขรายการ ---------- */

const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);

function catRow(cat = {}) {
  return `<div class="cat-row" data-cat>
    <div class="cat-fields">
      <input type="text" data-cat-field="name" value="${esc(cat.name || '')}" placeholder="ชื่อประเภท เช่น ซูโม่ 3 กก." aria-label="ชื่อประเภทการแข่งขัน" required>
      <select data-cat-field="type" aria-label="ชนิด">${C.CATEGORY_ORDER.map((t) => `<option value="${t}" ${(cat.type || 'other') === t ? 'selected' : ''}>${esc(C.CATEGORY_TYPES[t].label)}</option>`).join('')}</select>
      <input type="text" data-cat-field="level" value="${esc(cat.level || '')}" placeholder="ระดับชั้น/รุ่น" aria-label="ระดับชั้นหรือรุ่น">
      <input type="text" data-cat-field="teamSize" value="${esc(cat.teamSize || '')}" placeholder="ขนาดทีม" aria-label="ขนาดทีม">
      <input type="text" data-cat-field="fee" value="${esc(cat.fee || '')}" placeholder="ค่าสมัคร" aria-label="ค่าสมัคร">
    </div>
    <button type="button" class="icon-btn" data-cat-remove aria-label="ลบประเภทนี้">${icon('trash')}</button>
  </div>`;
}

function field(label, name, c, { type = 'text', req = false, span = false, hint = '', placeholder = '' } = {}) {
  return `<label class="field ${span ? 'span-2' : ''}"><span>${esc(label)}${req ? ' <span class="req">*</span>' : ''}</span>
    <input type="${type}" name="${name}" value="${esc(get(c, name) || '')}" ${req ? 'required' : ''} placeholder="${esc(placeholder)}">
    ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}</label>`;
}
function select(label, name, c, options) {
  const cur = get(c, name) || '';
  return `<label class="field"><span>${esc(label)}</span><select name="${name}">
    ${options.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
}

function editorHtml(c, isNew) {
  const close = (c.registration && c.registration.close) || '';
  const closeDate = close.slice(0, 10), closeTime = close.length > 10 ? close.slice(11, 16) : '';
  const view = { ...c, registration: { ...(c.registration || {}), close: closeDate, closeTime } };
  return `<form method="dialog" class="editor" novalidate>
    <div class="dialog-head"><h2>${isNew ? 'เพิ่มรายการแข่งขัน' : 'แก้ไขรายการแข่งขัน'}</h2>
      <button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="dialog-body">
      <div class="form-grid">
        ${field('ชื่อรายการแข่งขัน', 'name', view, { req: true, span: true })}
        ${field('ชื่อภาษาอังกฤษ', 'nameEn', view)}
        ${field('รหัส (ใช้ใน URL)', 'id', view, { hint: 'a-z, 0-9 และ - · เว้นว่างเพื่อสร้างอัตโนมัติ', placeholder: 'เช่น siam-robo-2027' })}
        ${field('ผู้จัด', 'organizer', view, { span: true })}
        ${select('ระดับ', 'level', view, [['', '— ไม่ระบุ —'], ...Object.entries(C.LEVELS)])}
        ${select('ภูมิภาค', 'region', view, [['', '— ไม่ระบุ —'], ...C.REGIONS.map((r) => [r, r])])}
        ${select('สถานะ', 'status', view, [['confirmed', 'ยืนยันแล้ว'], ['tentative', 'รอยืนยัน'], ['cancelled', 'ยกเลิก']])}
      </div>
      <fieldset><legend>สถานที่แข่งขัน</legend><div class="form-grid">
        ${field('ชื่อสถานที่', 'venue.name', view, { span: true })}
        ${field('ที่อยู่', 'venue.address', view)}
        ${field('จังหวัด', 'venue.province', view)}
        ${field('ลิงก์แผนที่ (ไม่บังคับ)', 'venue.mapUrl', view, { type: 'url', span: true, hint: 'เว้นว่างเพื่อค้นหาจากชื่อสถานที่ใน Google Maps อัตโนมัติ' })}
      </div></fieldset>
      <fieldset><legend>กำหนดการ</legend><div class="form-grid">
        ${field('เปิดรับสมัคร', 'registration.open', view, { type: 'date' })}
        <div class="form-grid" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:8px">
          ${field('ปิดรับสมัคร', 'registration.close', view, { type: 'date' })}
          ${field('เวลาปิด', 'registration.closeTime', view, { type: 'time', hint: 'ไม่บังคับ' })}
        </div>
        ${field('วันเริ่มแข่งขัน', 'event.start', view, { type: 'date', req: true })}
        ${field('วันสุดท้ายของการแข่งขัน', 'event.end', view, { type: 'date', hint: 'เว้นว่างหากแข่งวันเดียว' })}
        ${field('ลิงก์สมัคร', 'registration.url', view, { type: 'url', span: true })}
      </div></fieldset>
      <fieldset><legend>ประเภทการแข่งขันที่จัด</legend>
        <div class="cat-rows" data-cats>${(c.categories && c.categories.length ? c.categories : [{}]).map(catRow).join('')}</div>
        <button type="button" class="btn btn-sm" data-cat-add style="margin-top:10px">${icon('plus')}เพิ่มประเภท</button>
      </fieldset>
      <fieldset><legend>ข้อมูลเพิ่มเติม</legend><div class="form-grid">
        ${field('ค่าสมัคร (สรุป)', 'fee', view, { placeholder: 'เช่น 500 บาท/ทีม' })}
        ${field('เว็บไซต์', 'website', view, { type: 'url' })}
        ${field('โทรศัพท์', 'contact.phone', view, { type: 'tel' })}
        ${field('อีเมล', 'contact.email', view, { type: 'email' })}
        ${field('LINE', 'contact.line', view)}
        ${field('Facebook (URL)', 'contact.facebook', view, { type: 'url' })}
        <label class="field span-2"><span>รายละเอียด</span><textarea name="description">${esc(c.description || '')}</textarea></label>
      </div></fieldset>
      <div data-errors></div>
    </div>
    <div class="dialog-foot">
      <button type="button" class="btn" data-close>ยกเลิก</button>
      <button type="submit" class="btn btn-primary">${icon('checkMark')}บันทึกรายการ</button>
    </div>
  </form>`;
}

function readEditor(form, base) {
  const out = clone(base || {});
  const set = (path, value) => {
    const keys = path.split('.');
    let o = out;
    keys.slice(0, -1).forEach((k) => { o[k] = o[k] && typeof o[k] === 'object' ? o[k] : {}; o = o[k]; });
    const last = keys[keys.length - 1];
    if (value === '' || value == null) delete o[last]; else o[last] = value;
  };
  form.querySelectorAll('[name]').forEach((inp) => {
    if (inp.name === 'registration.closeTime') return;
    set(inp.name, inp.value.trim());
  });
  const time = form.querySelector('[name="registration.closeTime"]').value;
  if (out.registration && out.registration.close && time) out.registration.close += `T${time}`;
  out.categories = [...form.querySelectorAll('[data-cat]')].map((row) => {
    const cat = {};
    row.querySelectorAll('[data-cat-field]').forEach((i) => { if (i.value.trim()) cat[i.dataset.catField] = i.value.trim(); });
    return cat;
  }).filter((cat) => cat.name);
  for (const k of ['venue', 'registration', 'contact', 'event']) {
    if (out[k] && typeof out[k] === 'object' && !Object.keys(out[k]).length) delete out[k];
  }
  if (out.status === 'confirmed') delete out.status;
  return out;
}

function openEditor(idx, onDone) {
  const isNew = idx == null;
  const base = isNew ? {} : session.draft.competitions[idx];
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', isNew ? 'เพิ่มรายการแข่งขัน' : 'แก้ไขรายการแข่งขัน');
  dlg.innerHTML = editorHtml(base, isNew);
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) close();
    if (e.target.closest('[data-cat-add]')) {
      dlg.querySelector('[data-cats]').insertAdjacentHTML('beforeend', catRow());
      dlg.querySelector('[data-cats] [data-cat]:last-child input').focus();
    }
    const rm = e.target.closest('[data-cat-remove]');
    if (rm) rm.closest('[data-cat]').remove();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const obj = readEditor(form, base);
    if (!obj.id) obj.id = uniqueId(slugify(obj.nameEn || obj.name) || null, isNew ? -1 : idx);
    const { errors, warnings } = C.validate({ competitions: [obj] });
    if (session.draft.competitions.some((c, i) => c.id === obj.id && i !== idx)) errors.unshift('รหัส (id) นี้ถูกใช้แล้ว');
    const box = form.querySelector('[data-errors]');
    if (errors.length) {
      box.innerHTML = `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>กรุณาแก้ไขข้อมูล</strong><ul class="errors">${errors.map((x) => `<li>${esc(x.replace(/^#1 \([^)]*\): /, ''))}</li>`).join('')}</ul></div></div>`;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    // ลำดับตามวันแข่งขันเพื่อให้ไฟล์อ่านง่าย
    const list = session.draft.competitions;
    if (isNew) list.push(obj); else list[idx] = obj;
    list.sort((a, b) => String(a.event.start).localeCompare(String(b.event.start)));
    markDirty();
    close();
    toast(warnings.length ? `บันทึกแล้ว (มีคำเตือน ${warnings.length} ข้อ)` : 'บันทึกรายการในฉบับร่างแล้ว', { tone: 'success' });
    onDone();
  });
  dlg.showModal();
  form.querySelector('[name="name"]').focus();
}

/* ---------- หน้าหลัก ---------- */

export async function renderAdmin(el) {
  await ensureDraft();
  const cfg = loadConfig();
  const d = session.draft;
  const now = new Date();
  const comps = d ? d.competitions : [];
  const v = d ? C.validate(d) : { errors: [], warnings: [] };
  const srcLabel = { site: 'เว็บไซต์ (ฉบับที่เผยแพร่)', github: `GitHub · ${cfg.owner}/${cfg.repo}${cfg.branch ? `@${cfg.branch}` : ''}`, file: 'ไฟล์ที่นำเข้า' }[session.source];

  el.innerHTML = `<div class="page" style="max-width:980px">
    <header class="page-head"><div><p class="eyebrow">สำหรับผู้ดูแลข้อมูล</p><h1 tabindex="-1">จัดการข้อมูล</h1></div></header>

    <div class="banner">${icon('info')}<div class="banner-body"><strong>ข้อมูลทั้งหมดเก็บอยู่ในไฟล์ <code>${esc(cfg.path)}</code> บน GitHub</strong>
      <span class="muted">แก้ไขรายการในหน้านี้แล้วกด “บันทึกขึ้น GitHub” ระบบจะ commit ไฟล์ให้ และ GitHub Actions จะเผยแพร่เว็บใหม่อัตโนมัติภายในราว 1–2 นาที หรือแก้ไขไฟล์ JSON โดยตรงบนเว็บ GitHub ก็ได้</span></div></div>

    <section class="card" aria-labelledby="gh-t">
      <div class="card-head"><h2 id="gh-t">${icon('cloud')}เชื่อมต่อ GitHub</h2>${cfg.token ? '<span class="badge tone-good">' + icon('check') + 'มีโทเค็นแล้ว</span>' : ''}</div>
      <form class="stack" data-gh>
        <div class="form-grid">
          <label class="field"><span>เจ้าของ (owner)</span><input type="text" name="owner" value="${esc(cfg.owner)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="field"><span>Repository</span><input type="text" name="repo" value="${esc(cfg.repo)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="field"><span>Branch</span><input type="text" name="branch" value="${esc(cfg.branch)}" placeholder="เว้นว่าง = default branch" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="field"><span>ไฟล์ข้อมูล</span><input type="text" name="path" value="${esc(cfg.path)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="field span-2"><span>Personal access token (fine-grained)</span>
            <input type="password" name="token" value="${esc(cfg.token)}" autocomplete="off" placeholder="github_pat_…">
            <span class="hint">สร้างที่ GitHub → Settings → Developer settings → Fine-grained tokens · เลือกเฉพาะ repository นี้ · สิทธิ์ Contents: Read and write · โทเค็นถูกเก็บในเบราว์เซอร์นี้เท่านั้นและส่งไปที่ api.github.com เท่านั้น</span>
          </label>
        </div>
        <label class="check"><input type="checkbox" name="remember" ${cfg.remember ? 'checked' : ''}>จดจำโทเค็นบนอุปกรณ์นี้ (ไม่แนะนำบนเครื่องสาธารณะ)</label>
        <div class="row">
          <button class="btn btn-primary" type="submit">${icon('download')}โหลดข้อมูลจาก GitHub</button>
          ${cfg.token ? `<button class="btn btn-ghost" type="button" data-forget>${icon('trash')}ลบโทเค็น</button>` : ''}
        </div>
      </form>
    </section>

    <section class="card" aria-labelledby="ls-t">
      <div class="card-head"><h2 id="ls-t">${icon('list')}รายการแข่งขัน (${comps.length})</h2>
        <button class="btn btn-primary btn-sm" type="button" data-add>${icon('plus')}เพิ่มรายการ</button></div>
      <p class="small muted" style="margin:-6px 0 10px">แหล่งที่โหลด: ${esc(srcLabel)}${session.dirty ? ' · <span class="dirty">มีการแก้ไขที่ยังไม่บันทึกขึ้น GitHub</span>' : ''}</p>
      ${d ? `<label class="check" style="margin-bottom:10px"><input type="checkbox" data-sample ${d.sample ? 'checked' : ''}>ทำเครื่องหมายว่าเป็น “ข้อมูลตัวอย่าง” (แสดงป้ายเตือนบนแดชบอร์ด)</label>` : ''}
      ${v.errors.length ? `<div class="banner" style="--tone:var(--critical);margin-bottom:10px">${icon('alertCircle')}<div class="banner-body"><strong>พบข้อผิดพลาด ${v.errors.length} ข้อ</strong><ul class="errors">${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
      <div class="admin-list">${comps.length ? comps.map((c, i) => {
        const st = C.getStatus(c, now);
        return `<div class="admin-item">
          <div style="min-width:0"><strong>${esc(c.name)}</strong><small>${esc(C.fmtRange(C.timeline(c).start, C.timeline(c).end))} · ${esc(st.label)} · <code>${esc(c.id)}</code></small></div>
          <div class="acts">
            <button class="icon-btn" type="button" data-edit="${i}" aria-label="แก้ไข ${esc(c.name)}">${icon('edit')}</button>
            <button class="icon-btn" type="button" data-dup="${i}" aria-label="ทำสำเนา ${esc(c.name)}">${icon('copy')}</button>
            <button class="icon-btn btn-danger" type="button" data-del="${i}" aria-label="ลบ ${esc(c.name)}">${icon('trash')}</button>
          </div></div>`;
      }).join('') : empty('ยังไม่มีรายการ', 'กด “เพิ่มรายการ” เพื่อเริ่มต้น', 'list')}</div>
    </section>

    <section class="card" aria-labelledby="sv-t">
      <div class="card-head"><h2 id="sv-t">${icon('save')}บันทึกและส่งออก</h2></div>
      <div class="stack">
        <label class="field"><span>ข้อความ commit</span><input type="text" data-msg value="อัปเดตข้อมูลการแข่งขัน ${esc(C.fmtDate(now))}"></label>
        <div class="row">
          <button class="btn btn-primary" type="button" data-save ${!session.dirty || !cfg.token || v.errors.length ? 'disabled' : ''}>${icon('cloud')}บันทึกขึ้น GitHub</button>
          <button class="btn" type="button" data-export>${icon('download')}ดาวน์โหลด JSON</button>
          <label class="btn" style="cursor:pointer">${icon('upload')}นำเข้า JSON<input type="file" accept="application/json,.json" data-import hidden></label>
          ${session.dirty ? `<button class="btn btn-ghost btn-danger" type="button" data-reset>${icon('refresh')}ยกเลิกการแก้ไขทั้งหมด</button>` : ''}
        </div>
        ${!cfg.token ? '<p class="small subtle">ต้องใส่โทเค็นก่อนจึงจะบันทึกขึ้น GitHub ได้ หรือดาวน์โหลด JSON ไปอัปโหลดแทนไฟล์เดิมใน repository</p>' : ''}
        ${v.warnings.length ? `<details><summary class="small muted">คำเตือน ${v.warnings.length} ข้อ (ไม่บังคับแก้)</summary><ul class="warnings">${v.warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      </div>
    </section>
  </div>`;

  const rerender = () => renderAdmin(el);
  const ghForm = el.querySelector('[data-gh]');
  const readCfg = () => {
    const f = new FormData(ghForm);
    return {
      owner: String(f.get('owner') || '').trim(), repo: String(f.get('repo') || '').trim(),
      branch: String(f.get('branch') || '').trim(), path: String(f.get('path') || '').trim() || 'data/competitions.json',
      token: String(f.get('token') || '').trim(), remember: !!f.get('remember'),
    };
  };

  ghForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const c = readCfg();
    saveConfig(c);
    if (session.dirty && !confirm('มีการแก้ไขที่ยังไม่บันทึก ต้องการโหลดข้อมูลจาก GitHub ทับหรือไม่?')) return;
    const btn = ghForm.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const { sha, data } = await fetchFile(c);
      Object.assign(session, { original: clone(data), draft: clone(data), sha, source: 'github', dirty: false });
      persist();
      toast(`โหลดข้อมูลจาก GitHub แล้ว (${(data.competitions || []).length} รายการ)`, { tone: 'success' });
      rerender();
    } catch (err) {
      toast(err.message, { tone: 'error', duration: 8000 });
      btn.disabled = false;
    }
  });
  ghForm.addEventListener('change', () => saveConfig(readCfg()));
  const forget = el.querySelector('[data-forget]');
  if (forget) forget.addEventListener('click', () => { forgetToken(); toast('ลบโทเค็นออกจากอุปกรณ์นี้แล้ว'); rerender(); });

  el.querySelector('[data-add]').addEventListener('click', () => { if (session.draft) openEditor(null, rerender); });
  const sample = el.querySelector('[data-sample]');
  if (sample) sample.addEventListener('change', () => { session.draft.sample = sample.checked; markDirty(); rerender(); });

  el.querySelector('.admin-list').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const list = session.draft.competitions;
    if (b.dataset.edit != null) openEditor(+b.dataset.edit, rerender);
    if (b.dataset.dup != null) {
      const copy = clone(list[+b.dataset.dup]);
      copy.id = uniqueId(`${copy.id}-copy`, -1);
      copy.name = `${copy.name} (สำเนา)`;
      list.splice(+b.dataset.dup + 1, 0, copy);
      markDirty(); rerender();
      openEditor(+b.dataset.dup + 1, rerender);
    }
    if (b.dataset.del != null) {
      const c = list[+b.dataset.del];
      if (!confirm(`ลบ “${c.name}” ออกจากข้อมูล?`)) return;
      list.splice(+b.dataset.del, 1);
      markDirty(); rerender();
      toast('ลบรายการแล้ว (ยังไม่ได้บันทึกขึ้น GitHub)');
    }
  });

  el.querySelector('[data-export]').addEventListener('click', () => {
    if (!session.draft) return;
    download('competitions.json', `${JSON.stringify(clean({ ...session.draft, updated: C.dateKey(new Date()) }), null, 2)}\n`, 'application/json');
  });
  el.querySelector('[data-import]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const res = C.validate(data);
      if (res.errors.length) throw new Error(`ไฟล์มีข้อผิดพลาด ${res.errors.length} ข้อ: ${res.errors[0]}`);
      Object.assign(session, { draft: data, source: 'file' });
      markDirty();
      toast(`นำเข้า ${data.competitions.length} รายการแล้ว`, { tone: 'success' });
      rerender();
    } catch (err) {
      toast(err.message || 'อ่านไฟล์ไม่ได้', { tone: 'error', duration: 8000 });
    }
  });
  const reset = el.querySelector('[data-reset]');
  if (reset) reset.addEventListener('click', () => {
    if (!confirm('ยกเลิกการแก้ไขทั้งหมดที่ยังไม่บันทึก?')) return;
    session.draft = clone(session.original);
    session.dirty = false; persist(); rerender();
  });

  el.querySelector('[data-save]').addEventListener('click', async (e) => {
    const c = readCfg();
    saveConfig(c);
    const btn = e.currentTarget;
    if (session.source !== 'github' && !confirm('ข้อมูลนี้ไม่ได้โหลดจาก GitHub โดยตรง การบันทึกจะเขียนทับไฟล์บน GitHub ทั้งไฟล์ ดำเนินการต่อหรือไม่?')) return;
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh', 'spin')}กำลังบันทึก…`;
    try {
      let sha = session.source === 'github' ? session.sha : null;
      if (!sha) {
        try { sha = (await fetchFile(c)).sha; } catch (err) { if (err.status !== 404) throw err; }
      }
      const data = clean({ ...session.draft, updated: C.dateKey(new Date()) });
      const msg = el.querySelector('[data-msg]').value.trim() || 'อัปเดตข้อมูลการแข่งขัน';
      const res = await saveFile(c, data, sha, msg);
      Object.assign(session, { draft: clone(data), original: clone(data), sha: res.sha, source: 'github', dirty: false });
      persist();
      setData(data);
      // อัปเดตไฟล์ปฏิทิน calendar.ics (สำหรับผู้ที่สมัครรับปฏิทิน) ให้ตรงกับข้อมูลล่าสุด
      const icsPath = c.path.replace(/[^/]*$/, '').replace(/data\/$/, '') + 'calendar.ics';
      try {
        const site = pagesUrl(c);
        const ics = C.buildICS(C.normalize(data).competitions, { siteUrl: site, name: data.title || 'ปฏิทินการแข่งขันหุ่นยนต์' });
        await saveTextFile(c, icsPath, ics, `อัปเดต calendar.ics (${msg})`);
      } catch (err) {
        toast(`บันทึกข้อมูลแล้ว แต่อัปเดต calendar.ics ไม่สำเร็จ: ${err.message}`, { tone: 'error', duration: 9000 });
      }
      toast(`บันทึกขึ้น GitHub แล้ว · <a href="${esc(res.commitUrl)}" target="_blank" rel="noopener">ดู commit</a> · เว็บจะอัปเดตใน 1–2 นาที`, { tone: 'success', html: true, duration: 9000 });
    } catch (err) {
      toast(err.message, { tone: 'error', duration: 9000 });
      btn.disabled = false;
      btn.innerHTML = `${icon('cloud')}บันทึกขึ้น GitHub`;
    }
  });
}
