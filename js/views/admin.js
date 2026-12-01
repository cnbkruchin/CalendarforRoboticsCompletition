// หน้าจัดการข้อมูล: ผู้ดูแลเข้าสู่ระบบด้วย Firebase Authentication แล้วแก้ไขข้อมูลใน Firestore ได้ทันที (อัปเดตแบบเรียลไทม์)
import { state, SOURCE } from '../state.js';
import { icon } from '../icons.js';
import { esc, toast, download, empty, docHref } from '../ui.js';
import * as fb from '../firebase.js';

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


function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .replace(/[_\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}
function uniqueId(base, exceptId) {
  let id = base || `comp-${Date.now().toString(36)}`;
  const taken = (x) => state.list.some((c) => c.id === x && c.id !== exceptId);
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

/* ---------- เอกสาร PDF (กติกา · สนามแข่งขัน · กำหนดการ) ---------- */

// เลือกเฉพาะไฟล์ที่ไม่มีรายการอื่นอ้างถึง (เช่น รายการที่ทำสำเนามาใช้ไฟล์เดียวกัน)
function unreferenced(paths, exceptId) {
  const used = new Set();
  for (const c of state.list) if (c.id !== exceptId) for (const d of c.documents || []) if (d.path) used.add(d.path);
  return paths.filter((p) => p && !used.has(p));
}

function categoryOptions(names, current) {
  const opts = [['', 'ทั้งรายการ'], ...names.map((n) => [n, n])];
  if (current && !names.includes(current)) opts.push([current, `${current} (ไม่พบในรายการ)`]);
  return opts.map(([v, l]) => `<option value="${esc(v)}" ${v === (current || '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

function docRow(d = {}, catNames = []) {
  const uploaded = !!d.path;
  const type = C.DOC_TYPES[d.type] ? d.type : 'rules';
  return `<div class="doc-row" data-doc data-path="${esc(d.path || '')}" data-size="${esc(d.size || '')}">
    <div class="doc-fields">
      <select data-doc-field="type" aria-label="ประเภทเอกสาร">${C.DOC_ORDER.map((t) => `<option value="${t}" ${t === type ? 'selected' : ''}>${esc(C.DOC_TYPES[t].label)}</option>`).join('')}</select>
      <input type="text" data-doc-field="title" value="${esc(d.title || '')}" placeholder="ชื่อเอกสาร เช่น กติกาซูโม่ 3 กก." aria-label="ชื่อเอกสาร">
      <select data-doc-field="category" aria-label="ใช้กับประเภทการแข่งขัน">${categoryOptions(catNames, d.category)}</select>
      <input type="url" data-doc-field="url" value="${esc(d.url || '')}" placeholder="วางลิงก์ PDF (https://…)${fb.storageConfigured ? ' หรือกดอัปโหลด' : ''}" aria-label="ลิงก์ไฟล์ PDF" ${uploaded ? 'readonly' : ''}>
    </div>
    <div class="doc-acts">
      ${fb.storageConfigured ? `<label class="btn btn-sm doc-upload">${icon('upload')}<span data-upload-label>${uploaded ? 'เปลี่ยนไฟล์' : 'อัปโหลด PDF'}</span><input type="file" accept="application/pdf,.pdf" data-doc-file hidden></label>` : ''}
      <a class="icon-btn" data-doc-open href="${esc(d.url ? docHref(d) : '#')}" target="_blank" rel="noopener" aria-label="เปิดดูเอกสาร" ${d.url ? '' : 'hidden'}>${icon('external')}</a>
      <button type="button" class="icon-btn" data-doc-remove aria-label="ลบเอกสารนี้">${icon('trash')}</button>
    </div>
    <div class="doc-status" data-doc-status>${uploaded ? `${icon('check')} อัปโหลดแล้ว${d.size ? ` · ${esc(C.fmtBytes(d.size))}` : ''}` : ''}</div>
  </div>`;
}

function docsFieldset(c) {
  const names = (c.categories || []).map((x) => x.name).filter(Boolean);
  return `<fieldset><legend>${icon('paperclip')} เอกสาร PDF (กติกา · สนามแข่งขัน · กำหนดการ)</legend>
    <div class="doc-rows" data-docs>${(c.documents || []).map((d) => docRow(d, names)).join('')}</div>
    <div class="row" style="margin-top:10px">
      ${C.DOC_ORDER.map((t) => `<button type="button" class="btn btn-sm" data-doc-add="${t}">${icon('plus')}${esc(C.DOC_TYPES[t].short === 'เอกสาร' ? 'เอกสารอื่น ๆ' : C.DOC_TYPES[t].short)}</button>`).join('')}
    </div>
    <p class="hint" style="margin-top:8px">${fb.storageConfigured
      ? `อัปโหลดไฟล์ PDF ได้ครั้งละไม่เกิน ${C.fmtBytes(C.MAX_DOC_BYTES)} หรือวางลิงก์ PDF เช่นจาก Google Drive (ตั้งค่าการแชร์เป็น “ทุกคนที่มีลิงก์”) · เลือก “ใช้กับประเภท” เพื่อผูกกติกา/สนามกับประเภทการแข่งขันนั้น`
      : 'วางลิงก์ PDF เช่นจาก Google Drive (ตั้งค่าการแชร์เป็น “ทุกคนที่มีลิงก์”) หรือเว็บไซต์ผู้จัด'}</p>
  </fieldset>`;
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
      ${docsFieldset(c)}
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
  out.documents = [...form.querySelectorAll('[data-doc]')].map((row) => {
    const d = {};
    row.querySelectorAll('[data-doc-field]').forEach((i) => { if (i.value.trim()) d[i.dataset.docField] = i.value.trim(); });
    if (row.dataset.path) d.path = row.dataset.path;
    if (row.dataset.size) d.size = Number(row.dataset.size);
    return d;
  }).filter((d) => d.url);
  for (const k of ['venue', 'registration', 'contact', 'event']) {
    if (out[k] && typeof out[k] === 'object' && !Object.keys(out[k]).length) delete out[k];
  }
  if (out.status === 'confirmed') delete out.status;
  return out;
}


function openEditor(base, isNew, onSave) {
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', isNew ? 'เพิ่มรายการแข่งขัน' : 'แก้ไขรายการแข่งขัน');
  dlg.innerHTML = editorHtml(base, isNew);
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const submitBtn = form.querySelector('[type="submit"]');
  const originalPaths = new Set((base.documents || []).map((d) => d.path).filter(Boolean));
  const sessionUploads = new Set(); // ไฟล์ที่อัปโหลดระหว่างแก้ไขครั้งนี้
  let uploading = 0;
  let saved = false;
  const close = () => {
    // ปิดโดยไม่บันทึก → ลบไฟล์ที่เพิ่งอัปโหลดทิ้ง ไม่ให้ค้างในพื้นที่จัดเก็บ
    if (!saved && sessionUploads.size) fb.deleteFiles([...sessionUploads]);
    dlg.close(); dlg.remove();
  };
  const catNames = () => [...form.querySelectorAll('[data-cat] [data-cat-field="name"]')].map((i) => i.value.trim()).filter(Boolean);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!uploading) close(); });
  // รายชื่อประเภทการแข่งขันในตัวเลือกของเอกสาร อัปเดตตามที่พิมพ์ในฟอร์ม
  dlg.addEventListener('focusin', (e) => {
    const sel = e.target.closest('[data-doc-field="category"]');
    if (sel) sel.innerHTML = categoryOptions(catNames(), sel.value);
  });
  dlg.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-doc-field="url"]');
    if (!inp) return;
    const open = inp.closest('[data-doc]').querySelector('[data-doc-open]');
    open.hidden = !inp.value.trim();
    open.href = inp.value.trim() ? docHref({ url: inp.value.trim() }) : '#';
  });
  dlg.addEventListener('change', async (e) => {
    const inp = e.target.closest('[data-doc-file]');
    if (!inp) return;
    const file = inp.files[0];
    inp.value = '';
    if (!file) return;
    const row = inp.closest('[data-doc]');
    const status = row.querySelector('[data-doc-status]');
    const urlInput = row.querySelector('[data-doc-field="url"]');
    const titleInput = row.querySelector('[data-doc-field="title"]');
    const label = row.querySelector('[data-upload-label]');
    uploading++;
    submitBtn.disabled = true;
    row.classList.add('is-busy');
    status.innerHTML = '<div class="meter" role="progressbar" aria-label="กำลังอัปโหลด" aria-valuemin="0" aria-valuemax="100"><span style="width:0%"></span></div><span>กำลังอัปโหลด 0%</span>';
    try {
      const res = await fb.uploadPdf(file, {
        onProgress: (p) => {
          const pct = Math.round(p * 100);
          status.querySelector('.meter span').style.width = `${pct}%`;
          status.querySelector('.meter').setAttribute('aria-valuenow', String(pct));
          status.lastElementChild.textContent = `กำลังอัปโหลด ${pct}%`;
        },
      });
      // แทนที่ไฟล์ที่เพิ่งอัปโหลดในรอบนี้ → ลบไฟล์เก่าทิ้งเลย
      if (row.dataset.path && sessionUploads.has(row.dataset.path)) {
        fb.deleteFiles([row.dataset.path]);
        sessionUploads.delete(row.dataset.path);
      }
      sessionUploads.add(res.path);
      row.dataset.path = res.path;
      row.dataset.size = String(res.size);
      urlInput.value = res.url;
      urlInput.readOnly = true;
      if (!titleInput.value.trim()) titleInput.value = res.name.replace(/\.pdf$/i, '');
      if (label) label.textContent = 'เปลี่ยนไฟล์';
      const open = row.querySelector('[data-doc-open]');
      open.href = res.url; open.hidden = false;
      status.innerHTML = `${icon('check')} อัปโหลดแล้ว · ${esc(C.fmtBytes(res.size))}`;
    } catch (err) {
      status.innerHTML = `<span class="doc-error">${icon('alertCircle')} ${esc(fb.storageErrorText(err))}</span>`;
    } finally {
      uploading--;
      row.classList.remove('is-busy');
      if (!uploading) submitBtn.disabled = false;
    }
  });
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]') && !uploading) close();
    const addDoc = e.target.closest('[data-doc-add]');
    if (addDoc) {
      dlg.querySelector('[data-docs]').insertAdjacentHTML('beforeend', docRow({ type: addDoc.dataset.docAdd }, catNames()));
      dlg.querySelector('[data-docs] [data-doc]:last-child [data-doc-field="title"]').focus();
    }
    const rmDoc = e.target.closest('[data-doc-remove]');
    if (rmDoc) {
      const row = rmDoc.closest('[data-doc]');
      if (row.classList.contains('is-busy')) return;
      if (row.dataset.path && sessionUploads.has(row.dataset.path)) {
        fb.deleteFiles([row.dataset.path]);
        sessionUploads.delete(row.dataset.path);
      }
      row.remove();
    }
    if (e.target.closest('[data-cat-add]')) {
      dlg.querySelector('[data-cats]').insertAdjacentHTML('beforeend', catRow());
      dlg.querySelector('[data-cats] [data-cat]:last-child input').focus();
    }
    const rm = e.target.closest('[data-cat-remove]');
    if (rm) rm.closest('[data-cat]').remove();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const obj = clean(readEditor(form, base));
    if (!obj.id) obj.id = uniqueId(slugify(obj.nameEn || obj.name) || null, isNew ? null : base.id);
    if (uploading) return;
    const { errors, warnings } = C.validate({ competitions: [obj] });
    form.querySelectorAll('[data-doc]').forEach((row) => {
      const title = row.querySelector('[data-doc-field="title"]').value.trim();
      if (!row.querySelector('[data-doc-field="url"]').value.trim()) errors.push(`เอกสาร “${title || 'ไม่มีชื่อ'}” ยังไม่มีไฟล์หรือลิงก์ — อัปโหลดไฟล์ วางลิงก์ หรือกดลบแถวนี้`);
    });
    if (state.list.some((c) => c.id === obj.id && (isNew || c.id !== base.id))) errors.unshift('รหัส (id) นี้ถูกใช้แล้ว');
    const box = form.querySelector('[data-errors]');
    if (errors.length) {
      box.innerHTML = `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>กรุณาแก้ไขข้อมูล</strong><ul class="errors">${errors.map((x) => `<li>${esc(x.replace(/^#1 \([^)]*\): /, ''))}</li>`).join('')}</ul></div></div>`;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
      await onSave(obj);
      saved = true;
      // ไฟล์เดิมที่ถูกเอาออกจากรายการนี้ (และไม่มีรายการอื่นใช้) → ลบออกจากพื้นที่จัดเก็บ
      const kept = new Set((obj.documents || []).map((d) => d.path).filter(Boolean));
      fb.deleteFiles(unreferenced([...originalPaths].filter((p) => !kept.has(p)), base.id));
      close();
      toast(warnings.length ? `บันทึกแล้ว (มีคำเตือน ${warnings.length} ข้อ)` : 'บันทึกลงฐานข้อมูลแล้ว', { tone: 'success' });
    } catch (err) {
      submit.disabled = false;
      box.innerHTML = `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>บันทึกไม่สำเร็จ</strong><span>${esc(fb.authErrorText(err))}</span></div></div>`;
    }
  });
  dlg.showModal();
  form.querySelector('[name="name"]').focus();
}

/* ---------- สถานะการเข้าสู่ระบบ ---------- */

const session = { ready: false, listening: false, user: null, admin: false };

function rerenderIfHere() {
  if (/^#\/admin/.test(location.hash)) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

async function ensureAuthListener() {
  if (session.listening) return;
  session.listening = true;
  try {
    await fb.onAuth(async (user) => {
      session.user = user;
      session.admin = user ? await fb.isAdmin(user.uid) : false;
      session.ready = true;
      rerenderIfHere();
    });
  } catch (err) {
    session.listening = false;
    session.ready = true;
    session.error = err;
    rerenderIfHere();
  }
}

/* ---------- ส่วนต่าง ๆ ของหน้า ---------- */

function setupCard() {
  const host = location.hostname || 'โดเมนของคุณ';
  return `<section class="card" aria-labelledby="setup-t">
    <div class="card-head"><h2 id="setup-t">${icon('database')}เชื่อมต่อ Firebase</h2><span class="badge tone-warning">${icon('alert')}ยังไม่ได้ตั้งค่า</span></div>
    ${fb.configError ? `<div class="banner" style="--tone:var(--critical);margin-bottom:12px">${icon('alertCircle')}<div class="banner-body"><strong>ไฟล์ตั้งค่าผิดรูปแบบ</strong><span class="muted">${esc(fb.configError)}</span></div></div>` : ''}
    <p class="muted small" style="margin-bottom:12px">ตอนนี้แอปแสดงข้อมูลตัวอย่างจากไฟล์ <code>data/competitions.json</code> (อ่านอย่างเดียว) ทำตามขั้นตอนนี้เพื่อใช้ฐานข้อมูล Firebase จริง</p>
    <ol class="steps-howto">
      <li>สร้างโปรเจกต์ที่ <a href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase Console</a></li>
      <li><strong>Firestore Database</strong> → Create database → เลือก region <code>asia-southeast1</code> (สิงคโปร์) → Production mode</li>
      <li><strong>Authentication</strong> → Sign-in method → เปิด <em>Email/Password</em> (และ <em>Google</em> ถ้าต้องการ) → แท็บ Users → Add user สำหรับผู้ดูแล</li>
      <li><strong>Authentication → Settings → Authorized domains</strong> → เพิ่ม <code>${esc(host)}</code></li>
      <li><strong>Project settings</strong> → Your apps → เพิ่ม Web app → คัดลอกค่า <code>firebaseConfig</code> ไปใส่ในไฟล์ <code>js/firebase-config.js</code></li>
      <li>นำกฎความปลอดภัยจากไฟล์ <code>firestore.rules</code> ไปใช้ (Firestore → Rules → วาง → Publish หรือ <code>firebase deploy --only firestore:rules</code>)</li>
      <li>เปิดหน้านี้อีกครั้ง → เข้าสู่ระบบ → ทำตามคำแนะนำเพื่อเพิ่มตัวเองเป็นผู้ดูแล → นำเข้าข้อมูล</li>
    </ol>
  </section>`;
}

function authCard() {
  if (!session.ready) {
    return `<section class="card"><div class="empty">${icon('refresh', 'spin')}<strong>กำลังเชื่อมต่อ Firebase…</strong></div></section>`;
  }
  if (session.error) {
    return `<section class="card"><div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>เชื่อมต่อ Firebase ไม่ได้</strong><span>${esc(fb.authErrorText(session.error))}</span></div></div></section>`;
  }
  const u = session.user;
  if (!u) {
    return `<section class="card" aria-labelledby="auth-t">
      <div class="card-head"><h2 id="auth-t">${icon('lock')}เข้าสู่ระบบผู้ดูแล</h2></div>
      <form class="stack" data-login style="max-width:420px">
        <label class="field"><span>อีเมล</span><input type="email" name="email" autocomplete="username" required></label>
        <label class="field"><span>รหัสผ่าน</span><input type="password" name="password" autocomplete="current-password" required></label>
        <div class="row">
          <button class="btn btn-primary" type="submit">${icon('lock')}เข้าสู่ระบบ</button>
          <button class="btn btn-ghost btn-sm" type="button" data-reset-pw>ลืมรหัสผ่าน</button>
        </div>
        <div class="row" style="gap:12px"><span class="subtle small">หรือ</span>
          <button class="btn" type="button" data-google>${icon('globe')}เข้าสู่ระบบด้วย Google</button></div>
        <div data-auth-msg></div>
      </form>
      <p class="small subtle" style="margin-top:12px">ผู้ใช้ทั่วไปไม่ต้องเข้าสู่ระบบ — ดูข้อมูลและรับการแจ้งเตือนได้ทันที</p>
    </section>`;
  }
  return `<section class="card" aria-labelledby="auth-t">
    <div class="card-head"><h2 id="auth-t">${icon('users')}บัญชีผู้ใช้</h2>
      <button class="btn btn-sm" type="button" data-signout>ออกจากระบบ</button></div>
    <div class="split">
      <div style="min-width:0"><strong>${esc(u.email || u.displayName || 'ผู้ใช้')}</strong>
        <div class="small subtle">UID: <code>${esc(u.uid)}</code></div></div>
      ${session.admin ? `<span class="badge tone-good">${icon('check')}ผู้ดูแล</span>` : `<span class="badge tone-warning">${icon('alert')}ยังไม่มีสิทธิ์แก้ไข</span>`}
    </div>
    ${session.admin ? '' : `<div class="banner" style="--tone:var(--warning);margin-top:14px">${icon('info')}
      <div class="banner-body"><strong>เพิ่มบัญชีนี้เป็นผู้ดูแล</strong>
      <span class="muted">Firebase Console → Firestore Database → Start collection ชื่อ <code>admins</code> → Document ID = <code>${esc(u.uid)}</code> → เพิ่มฟิลด์ใดก็ได้ (เช่น <code>email</code>) → Save แล้วกลับมาหน้านี้</span></div>
      <button class="btn btn-sm" type="button" data-action="copy" data-text="${esc(u.uid)}">${icon('copy')}คัดลอก UID</button></div>`}
  </section>`;
}

function dataCard(now) {
  const d = state.data || { competitions: [] };
  const comps = state.list;
  const v = C.validate(d);
  return `<section class="card" aria-labelledby="ls-t">
    <div class="card-head"><h2 id="ls-t">${icon('list')}รายการแข่งขัน (${comps.length})</h2>
      <button class="btn btn-primary btn-sm" type="button" data-add>${icon('plus')}เพิ่มรายการ</button></div>
    <p class="small muted" style="margin:-6px 0 10px">บันทึกแล้วแสดงผลกับผู้ใช้ทุกคนทันที · ข้อมูลล่าสุด ${esc(d.updated ? C.fmtValue(d.updated) : '—')}${state.fromCache ? ' · <span class="dirty">ออฟไลน์ — การแก้ไขจะซิงก์เมื่อออนไลน์</span>' : ''}</p>
    <label class="check" style="margin-bottom:10px"><input type="checkbox" data-sample ${d.sample ? 'checked' : ''}>ทำเครื่องหมายว่าเป็น “ข้อมูลตัวอย่าง” (แสดงป้ายเตือนบนแดชบอร์ด)</label>
    ${v.errors.length ? `<div class="banner" style="--tone:var(--critical);margin-bottom:10px">${icon('alertCircle')}<div class="banner-body"><strong>พบข้อผิดพลาด ${v.errors.length} ข้อ</strong><ul class="errors">${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
    <div class="admin-list">${comps.length ? comps.map((c) => {
      const st = C.getStatus(c, now);
      return `<div class="admin-item">
        <div style="min-width:0"><strong>${esc(c.name)}</strong><small>${esc(C.fmtRange(C.timeline(c).start, C.timeline(c).end))} · ${esc(st.label)}${C.docsOf(c).length ? ` · PDF ${C.docsOf(c).length}` : ''} · <code>${esc(c.id)}</code></small></div>
        <div class="acts">
          <button class="icon-btn" type="button" data-edit="${esc(c.id)}" aria-label="แก้ไข ${esc(c.name)}">${icon('edit')}</button>
          <button class="icon-btn" type="button" data-dup="${esc(c.id)}" aria-label="ทำสำเนา ${esc(c.name)}">${icon('copy')}</button>
          <button class="icon-btn btn-danger" type="button" data-del="${esc(c.id)}" aria-label="ลบ ${esc(c.name)}">${icon('trash')}</button>
        </div></div>`;
    }).join('') : empty('ฐานข้อมูลยังว่าง', 'เพิ่มรายการใหม่ หรือนำเข้าข้อมูลตัวอย่าง/ไฟล์ JSON ด้านล่าง', 'database')}</div>
    ${v.warnings.length ? `<details style="margin-top:10px"><summary class="small muted">คำเตือน ${v.warnings.length} ข้อ (ไม่บังคับแก้)</summary><ul class="warnings">${v.warnings.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
  </section>`;
}

function transferCard(canWrite) {
  return `<section class="card" aria-labelledby="io-t">
    <div class="card-head"><h2 id="io-t">${icon('upload')}นำเข้า / สำรองข้อมูล</h2></div>
    <div class="stack">
      ${canWrite ? `<label class="check"><input type="checkbox" data-replace>แทนที่ทั้งหมด (ลบรายการในฐานข้อมูลที่ไม่มีในไฟล์)</label>
      <div class="row">
        <label class="btn" style="cursor:pointer">${icon('upload')}นำเข้าไฟล์ JSON<input type="file" accept="application/json,.json" data-import hidden></label>
        <button class="btn" type="button" data-import-sample>${icon('database')}นำเข้าข้อมูลตัวอย่าง</button>
      </div>` : ''}
      <div class="row"><button class="btn" type="button" data-export>${icon('download')}ดาวน์โหลดสำรองข้อมูล (JSON)</button></div>
      <p class="small subtle">ไฟล์ JSON ใช้รูปแบบเดียวกับ <code>data/competitions.json</code> (ดูโครงสร้างใน <code>data/schema.json</code>)</p>
    </div>
  </section>`;
}

/* ---------- หน้าหลัก ---------- */

export function renderAdmin(el) {
  const now = new Date();
  const configured = SOURCE === 'firebase';
  if (configured) ensureAuthListener();
  const canWrite = configured && session.admin;

  el.innerHTML = `<div class="page" style="max-width:980px">
    <header class="page-head"><div><p class="eyebrow">สำหรับผู้ดูแลข้อมูล</p><h1 tabindex="-1">จัดการข้อมูล</h1></div>
      ${configured ? `<span class="badge tone-good">${icon('database')}Firebase · ${esc(fb.projectId)}</span>` : ''}</header>
    ${configured ? authCard() : setupCard()}
    ${canWrite ? dataCard(now) : ''}
    ${transferCard(canWrite)}
  </div>`;

  const exportData = () => {
    const d = state.data || { competitions: [] };
    const { _source, ...rest } = d;
    const out = clean({ $schema: './schema.json', ...rest, competitions: d.competitions.map((c) => C.stripInternal(c)) });
    out.competitions = out.competitions || [];
    download(`robocal-backup-${C.dateKey(now)}.json`, `${JSON.stringify(out, null, 2)}\n`, 'application/json');
  };
  el.querySelector('[data-export]').addEventListener('click', exportData);

  // ----- เข้าสู่ระบบ -----
  const login = el.querySelector('[data-login]');
  if (login) {
    const msg = login.querySelector('[data-auth-msg]');
    const showErr = (err) => { msg.innerHTML = `<p class="small" style="color:var(--critical)">${esc(fb.authErrorText(err))}</p>`; };
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(login);
      const btn = login.querySelector('[type="submit"]');
      btn.disabled = true;
      try { await fb.signInEmail(String(f.get('email')).trim(), String(f.get('password'))); } catch (err) { showErr(err); btn.disabled = false; }
    });
    login.querySelector('[data-google]').addEventListener('click', async () => {
      try { await fb.signInGoogle(); } catch (err) { showErr(err); }
    });
    login.querySelector('[data-reset-pw]').addEventListener('click', async () => {
      const email = String(new FormData(login).get('email') || '').trim();
      if (!email) { msg.innerHTML = '<p class="small subtle">กรอกอีเมลก่อน แล้วกด “ลืมรหัสผ่าน” อีกครั้ง</p>'; return; }
      try { await fb.resetPassword(email); msg.innerHTML = '<p class="small subtle">ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลแล้ว</p>'; } catch (err) { showErr(err); }
    });
  }
  const signout = el.querySelector('[data-signout]');
  if (signout) signout.addEventListener('click', () => fb.signOutUser());

  if (!canWrite) return;

  // ----- แก้ไขข้อมูล -----
  const fail = (err) => toast(fb.authErrorText(err), { tone: 'error', duration: 8000 });
  el.querySelector('[data-add]').addEventListener('click', () => openEditor({}, true, (obj) => fb.saveCompetition(obj)));
  el.querySelector('[data-sample]').addEventListener('change', (e) => {
    fb.saveMeta({ sample: e.target.checked }).then(() => toast('บันทึกแล้ว', { tone: 'success' }), fail);
  });
  el.querySelector('.admin-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const find = (id) => state.list.find((c) => c.id === id);
    if (b.dataset.edit) {
      const c = clone(find(b.dataset.edit));
      openEditor(c, false, (obj) => fb.saveCompetition(obj, c.id));
    }
    if (b.dataset.dup) {
      const copy = clone(find(b.dataset.dup));
      copy.id = uniqueId(`${copy.id}-copy`, null);
      copy.name = `${copy.name} (สำเนา)`;
      openEditor(copy, true, (obj) => fb.saveCompetition(obj));
    }
    if (b.dataset.del) {
      const c = find(b.dataset.del);
      if (!c || !confirm(`ลบ “${c.name}” ออกจากฐานข้อมูล? (ผู้ใช้ทุกคนจะไม่เห็นรายการนี้อีก)`)) return;
      try {
        await fb.deleteCompetition(c.id);
        fb.deleteFiles(unreferenced((c.documents || []).map((d) => d.path), c.id));
        toast('ลบรายการแล้ว');
      } catch (err) { fail(err); }
    }
  });

  // ----- นำเข้า -----
  const doImport = async (data, label) => {
    const res = C.validate(data);
    if (res.errors.length) throw new Error(`ข้อมูลมีข้อผิดพลาด ${res.errors.length} ข้อ: ${res.errors[0]}`);
    const replace = el.querySelector('[data-replace]').checked;
    if (!confirm(`นำเข้า ${data.competitions.length} รายการจาก${label}${replace ? ' และลบรายการอื่นที่ไม่มีในไฟล์' : ''}?`)) return;
    const n = await fb.importData(data, { replace, existingIds: state.list.map((c) => c.id) });
    toast(`นำเข้า ${n} รายการแล้ว`, { tone: 'success' });
  };
  el.querySelector('[data-import]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await doImport(JSON.parse(await file.text()), 'ไฟล์'); } catch (err) { fail(err); }
  });
  el.querySelector('[data-import-sample]').addEventListener('click', async () => {
    try {
      const data = await (await fetch('data/competitions.json', { cache: 'no-cache' })).json();
      await doImport(data, 'ข้อมูลตัวอย่าง');
    } catch (err) { fail(err); }
  });
}
