// หน้าจัดการข้อมูล: ผู้ดูแลหลายระดับ (เจ้าของระบบ / ผู้ดูแลระบบ / ผู้แก้ไขข้อมูล / ผู้ดูแลรายการ) แก้ไขข้อมูลใน Firestore ตามสิทธิ์
import { state, SOURCE } from '../state.js';
import { icon } from '../icons.js';
import { esc, toast, download, empty, docHref, siteUrl } from '../ui.js';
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

function field(label, name, c, { type = 'text', req = false, span = false, hint = '', placeholder = '', readonly = false } = {}) {
  return `<label class="field ${span ? 'span-2' : ''}"><span>${esc(label)}${req ? ' <span class="req">*</span>' : ''}</span>
    <input type="${type}" name="${name}" value="${esc(get(c, name) || '')}" ${req ? 'required' : ''} ${readonly ? 'readonly' : ''} placeholder="${esc(placeholder)}">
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

function editorHtml(c, isNew, opts = {}) {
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
        ${field('รหัส (ใช้ใน URL)', 'id', view, opts.lockId
          ? { readonly: true, hint: 'เปลี่ยนรหัสได้เฉพาะเจ้าของระบบ/ผู้ดูแลระบบ' }
          : { hint: 'a-z, 0-9 และ - · เว้นว่างเพื่อสร้างอัตโนมัติ', placeholder: 'เช่น siam-robo-2027' })}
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


function openEditor(base, isNew, onSave, opts = {}) {
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', isNew ? 'เพิ่มรายการแข่งขัน' : 'แก้ไขรายการแข่งขัน');
  dlg.innerHTML = editorHtml(base, isNew, opts);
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

/* ---------- ระดับผู้ดูแลและสิทธิ์ (ต้องตรงกับ firestore.rules / storage.rules) ---------- */

const ROLES = {
  owner:     { label: 'เจ้าของระบบ',   u: 'live',    icon: 'star',     desc: 'ทำได้ทุกอย่าง รวมถึงเพิ่ม เปลี่ยนระดับ และลบผู้ดูแลทุกระดับ' },
  admin:     { label: 'ผู้ดูแลระบบ',    u: 'info',    icon: 'settings', desc: 'จัดการข้อมูลทั้งหมด นำเข้าข้อมูล และจัดการผู้แก้ไข/ผู้ดูแลรายการ' },
  editor:    { label: 'ผู้แก้ไขข้อมูล',  u: 'plan',    icon: 'edit',     desc: 'เพิ่มและแก้ไขรายการแข่งขันทุกรายการ แนบเอกสาร PDF (ลบรายการไม่ได้)' },
  organizer: { label: 'ผู้ดูแลรายการ',  u: 'warning', icon: 'flag',     desc: 'แก้ไขเฉพาะรายการที่ได้รับมอบหมาย และแนบเอกสาร PDF ของรายการนั้น' },
};
const ROLE_ORDER = ['owner', 'admin', 'editor', 'organizer'];
const PERMS = [
  ['create', 'เพิ่มรายการแข่งขันใหม่', ['owner', 'admin', 'editor']],
  ['editAll', 'แก้ไขทุกรายการ', ['owner', 'admin', 'editor']],
  ['editAssigned', 'แก้ไขรายการที่ได้รับมอบหมาย', ['owner', 'admin', 'editor', 'organizer']],
  ['docs', 'แนบ/อัปโหลดเอกสาร PDF', ['owner', 'admin', 'editor', 'organizer']],
  ['delete', 'ลบรายการ และเปลี่ยนรหัสรายการ', ['owner', 'admin']],
  ['import', 'นำเข้าข้อมูล และตั้งค่าเว็บไซต์', ['owner', 'admin']],
  ['team', 'อนุมัติคำขอและจัดการผู้แก้ไข/ผู้ดูแลรายการ', ['owner', 'admin']],
  ['owners', 'จัดการเจ้าของระบบและผู้ดูแลระบบ', ['owner']],
];

const session = {
  ready: false, listening: false, user: null, profile: null, request: null, error: null,
  invite: null, inviteError: null, claiming: false,
  unsubs: [], team: null, teamUnsub: null, teamError: null, pendingRender: false,
};
const role = () => (session.profile && session.profile.active ? session.profile.role : '');
const can = (perm) => { const p = PERMS.find((x) => x[0] === perm); return !!p && p[2].includes(role()); };
const canEditComp = (c) => can('editAll') || (role() === 'organizer' && session.profile.competitions.includes(c.id));
const manageable = () => (role() === 'owner' ? ROLE_ORDER : role() === 'admin' ? ['editor', 'organizer'] : []);
const canManage = (p) => !!session.user && p.uid !== session.user.uid && manageable().includes(p.role);
const roleBadge = (r) => { const x = ROLES[r] || ROLES.editor; return `<span class="role-badge u-${x.u}">${icon(x.icon)}${esc(x.label)}</span>`; };
const initial = (p) => esc(((p && (p.name || p.email)) || '?').trim().charAt(0).toUpperCase());
const compName = (id) => { const c = state.list.find((x) => x.id === id); return c ? c.name : id; };
const fmtWhen = (ms) => { if (!ms) return ''; const d = new Date(ms); return `${C.fmtDate(d)} ${C.fmtTime(d)}`; };

/* ---------- สถานะการเข้าสู่ระบบ (เรียลไทม์) ---------- */

function rerenderIfHere() {
  if (!/^#\/admin/.test(location.hash)) return;
  const a = document.activeElement;
  // อย่าวาดหน้าใหม่ขณะผู้ใช้กำลังพิมพ์ — รอจนออกจากช่องกรอก
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && document.getElementById('view').contains(a)) {
    session.pendingRender = true;
    return;
  }
  session.pendingRender = false;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}
document.addEventListener('focusout', () => {
  if (session.pendingRender) setTimeout(rerenderIfHere, 50);
});

function stopTeam() {
  if (typeof session.teamUnsub === 'function') session.teamUnsub();
  session.teamUnsub = null;
  session.team = null;
}
function ensureTeam() {
  if (session.teamUnsub || !can('team')) return;
  session.teamUnsub = 'starting';
  fb.watchTeam((t) => { session.team = t; session.teamError = null; rerenderIfHere(); },
    (err) => { session.teamError = err; rerenderIfHere(); })
    .then((u) => { session.teamUnsub = u; })
    .catch((err) => { session.teamUnsub = null; session.teamError = err; });
}

async function ensureAuthListener() {
  if (session.listening) return;
  session.listening = true;
  try {
    await fb.onAuth((user) => {
      session.unsubs.forEach((u) => u());
      session.unsubs = [];
      stopTeam();
      session.user = user;
      session.profile = null;
      session.request = null;
      session.invite = null;
      session.inviteError = null;
      if (!user) { session.ready = true; rerenderIfHere(); return; }
      session.ready = false;
      let gotProfile = false, gotRequest = false;
      const settle = () => {
        if (!gotProfile || !gotRequest) return;
        const first = !session.ready;
        session.ready = true;
        if (!can('team')) stopTeam();
        if (first && !session.profile) checkInvite(); // มีคำเชิญด้วยอีเมลนี้ไหม
        rerenderIfHere();
      };
      fb.watchProfile(user.uid, (p) => { session.profile = p; gotProfile = true; settle(); }).then((u) => session.unsubs.push(u));
      fb.watchMyRequest(user.uid, (r) => { session.request = r; gotRequest = true; settle(); }).then((u) => session.unsubs.push(u));
      rerenderIfHere();
    });
  } catch (err) {
    session.listening = false;
    session.ready = true;
    session.error = err;
    rerenderIfHere();
  }
}

// รับสิทธิ์อัตโนมัติจากคำเชิญ (ถ้าอีเมลยืนยันแล้ว — บัญชี Google ยืนยันให้อยู่แล้ว)
async function checkInvite() {
  const u = session.user;
  if (!u || session.profile || !u.email) { session.invite = null; return; }
  session.invite = await fb.getMyInvite();
  if (session.invite && u.emailVerified && !session.claiming) {
    session.claiming = true;
    session.inviteError = null;
    try {
      const r = await fb.claimInvite();
      if (r) toast(`ได้รับสิทธิ์ “${(ROLES[r] || ROLES.editor).label}” แล้ว — ยินดีต้อนรับ`, { tone: 'success', duration: 6000 });
    } catch (err) {
      session.inviteError = err;
    } finally {
      session.claiming = false;
    }
  }
  rerenderIfHere();
}

/* ---------- ส่วนต่าง ๆ ของหน้า ---------- */

function loginCard() {
  return `<section class="card" aria-labelledby="auth-t">
    <div class="card-head"><h2 id="auth-t">${icon('lock')}เข้าสู่ระบบผู้ดูแล</h2>
      <div class="seg" role="group" aria-label="โหมด">
        <button type="button" data-mode="signin" aria-pressed="true">เข้าสู่ระบบ</button>
        <button type="button" data-mode="signup" aria-pressed="false">สร้างบัญชีใหม่</button>
      </div></div>
    <form class="stack" data-login style="max-width:440px" novalidate>
      <label class="field"><span>อีเมล</span><input type="email" name="email" autocomplete="username" required></label>
      <label class="field"><span>รหัสผ่าน</span><input type="password" name="password" autocomplete="current-password" required></label>
      <label class="field" data-signup-only hidden><span>ยืนยันรหัสผ่าน</span><input type="password" name="confirm" autocomplete="new-password"></label>
      <div class="row">
        <button class="btn btn-primary" type="submit" data-submit>${icon('lock')}<span>เข้าสู่ระบบ</span></button>
        <button class="btn btn-ghost btn-sm" type="button" data-reset-pw>ลืมรหัสผ่าน</button>
      </div>
      <div class="row" style="gap:12px"><span class="subtle small">หรือ</span>
        <button class="btn" type="button" data-google>${icon('globe')}เข้าสู่ระบบด้วย Google</button></div>
      <div data-auth-msg></div>
    </form>
    <p class="small subtle" style="margin-top:12px">ผู้ใช้ทั่วไปไม่ต้องเข้าสู่ระบบ · ครู/เจ้าหน้าที่ที่ต้องการช่วยดูแลข้อมูล สร้างบัญชีแล้วกด “ขอสิทธิ์ผู้ดูแล”</p>
  </section>`;
}

function accountCard() {
  const u = session.user;
  const p = session.profile;
  const r = role();
  const perms = r ? `<details class="perm-details"><summary>${icon('check')}สิทธิ์ของคุณในระดับนี้</summary>
      <ul class="perm-list">${PERMS.filter((x) => x[0] !== 'editAssigned' || r === 'organizer').map(([, label, roles]) => `<li class="${roles.includes(r) ? 'yes' : 'no'}">${icon(roles.includes(r) ? 'checkMark' : 'x')}${esc(label)}</li>`).join('')}</ul>
      ${r === 'organizer' ? `<p class="small muted">รายการที่ได้รับมอบหมาย (${p.competitions.length}): ${p.competitions.length ? p.competitions.map((id) => esc(compName(id))).join(', ') : 'ยังไม่มี — ติดต่อผู้ดูแลระบบ'}</p>` : ''}
    </details>` : '';
  return `<section class="card account ${r ? `u-${ROLES[r].u}` : ''}" aria-labelledby="acc-t">
    <div class="account-row">
      <span class="avatar" aria-hidden="true">${initial(p || { email: u.email })}</span>
      <div class="account-name"><strong id="acc-t">${esc((p && p.name) || u.displayName || u.email || 'ผู้ใช้')}</strong>
        <small>${esc(u.email || '')}</small></div>
      ${r ? roleBadge(r) : p && !p.active ? '<span class="role-badge u-overdue">' + icon('lock') + 'ถูกระงับ</span>' : '<span class="role-badge u-overdue">' + icon('users') + 'ผู้ใช้ทั่วไป</span>'}
      ${fb.hasPasswordLogin(u) ? `<button class="btn btn-sm btn-ghost" type="button" data-change-pw>${icon('lock')}เปลี่ยนรหัสผ่าน</button>` : ''}
      <button class="btn btn-sm" type="button" data-signout>ออกจากระบบ</button>
    </div>
    ${p && p.tempPassword ? `<div class="banner" style="--tone:var(--warning);margin-top:12px">${icon('alert')}
      <div class="banner-body"><strong>คุณกำลังใช้รหัสผ่านชั่วคราวที่ระบบสร้างให้</strong><span class="muted">ตั้งรหัสผ่านใหม่ที่จำได้เอง เพื่อความปลอดภัยของบัญชี</span></div>
      <button class="btn btn-primary btn-sm" type="button" data-change-pw>ตั้งรหัสผ่านใหม่</button></div>` : ''}
    ${perms}
  </section>`;
}

function requestCard() {
  const u = session.user;
  const p = session.profile;
  if (p && !p.active) {
    return `<section class="card"><div class="banner" style="--tone:var(--critical)">${icon('lock')}<div class="banner-body">
      <strong>บัญชีผู้ดูแลนี้ถูกระงับชั่วคราว</strong><span class="muted">ติดต่อเจ้าของระบบหรือผู้ดูแลระบบเพื่อเปิดใช้งานอีกครั้ง</span></div></div></section>`;
  }
  const inv = session.invite;
  if (inv) {
    const R = ROLES[inv.role] || ROLES.editor;
    if (u.emailVerified) {
      return `<section class="card" aria-labelledby="inv-t">
        <div class="card-head"><h2 id="inv-t">${icon('users')}คำเชิญเป็น “${esc(R.label)}”</h2>${roleBadge(inv.role)}</div>
        ${session.inviteError
          ? `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>รับสิทธิ์ไม่สำเร็จ</strong><span>${esc(fb.authErrorText(session.inviteError))}</span></div>
             <button class="btn btn-sm" type="button" data-claim>ลองอีกครั้ง</button></div>`
          : `<div class="empty">${icon('refresh', 'spin')}<strong>กำลังรับสิทธิ์…</strong></div>`}
      </section>`;
    }
    return `<section class="card u-info" aria-labelledby="inv-t" style="border-top:4px solid var(--u)">
      <div class="card-head"><h2 id="inv-t">${icon('mail')}คุณได้รับเชิญเป็น “${esc(R.label)}”</h2>${roleBadge(inv.role)}</div>
      <p class="muted">เชิญโดย ${esc(inv.invitedBy || 'ผู้ดูแลระบบ')} · ยืนยันว่าเป็นเจ้าของอีเมล <b>${esc(u.email)}</b> เพื่อรับสิทธิ์</p>
      <ol class="steps-howto" style="margin:12px 0">
        <li>กด “ส่งลิงก์ยืนยันอีเมล” แล้วเปิดอีเมล (ดูในกล่องจดหมายขยะด้วย)</li>
        <li>กดลิงก์ในอีเมล แล้วกลับมาที่หน้านี้ กด “ยืนยันแล้ว — รับสิทธิ์”</li>
      </ol>
      <div class="row">
        <button class="btn" type="button" data-send-verify>${icon('mail')}ส่งลิงก์ยืนยันอีเมล</button>
        <button class="btn btn-primary" type="button" data-verified>${icon('check')}ยืนยันแล้ว — รับสิทธิ์</button>
      </div>
      <p class="small subtle" style="margin-top:10px">หรือออกจากระบบ แล้วเข้าสู่ระบบด้วย Google ที่ใช้อีเมลเดียวกัน — ได้สิทธิ์ทันทีไม่ต้องยืนยัน</p>
    </section>`;
  }
  const r = session.request;
  if (r) {
    return `<section class="card" aria-labelledby="req-t">
      <div class="card-head"><h2 id="req-t">${icon('clock')}ส่งคำขอสิทธิ์ผู้ดูแลแล้ว</h2><span class="role-badge u-warning">${icon('hourglass')}รออนุมัติ</span></div>
      <p class="muted">ชื่อ: <b>${esc(r.name || '-')}</b>${r.message ? ` · ข้อความ: “${esc(r.message)}”` : ''}</p>
      <p class="small subtle" style="margin:6px 0 12px">เมื่อเจ้าของระบบหรือผู้ดูแลระบบอนุมัติ หน้านี้จะเปลี่ยนเป็นเครื่องมือจัดการข้อมูลให้อัตโนมัติ</p>
      <button class="btn btn-sm btn-ghost btn-danger" type="button" data-cancel-req>${icon('x')}ยกเลิกคำขอ</button>
    </section>`;
  }
  return `<section class="card" aria-labelledby="req-t">
    <div class="card-head"><h2 id="req-t">${icon('users')}ขอสิทธิ์ผู้ดูแล</h2></div>
    <p class="muted small" style="margin-bottom:12px">บัญชีนี้ยังไม่มีสิทธิ์แก้ไขข้อมูล ส่งคำขอให้เจ้าของระบบหรือผู้ดูแลระบบพิจารณากำหนดระดับสิทธิ์</p>
    <form class="stack" data-request style="max-width:520px">
      <label class="field"><span>ชื่อ–นามสกุล / ตำแหน่ง</span><input type="text" name="name" maxlength="100" required placeholder="เช่น ครูสมชาย ใจดี โรงเรียน…"></label>
      <label class="field"><span>รายละเอียดคำขอ (ไม่บังคับ)</span><textarea name="message" maxlength="500" placeholder="เช่น ขอดูแลรายการ ศึกหุ่นยนต์ล้านนา 2026"></textarea></label>
      <div class="row"><button class="btn btn-primary" type="submit">${icon('users')}ส่งคำขอสิทธิ์ผู้ดูแล</button></div>
      <div data-req-msg></div>
    </form>
    <p class="small subtle" style="margin-top:12px">หรือแจ้งอีเมล <b>${esc(u.email || '')}</b> ให้เจ้าของระบบ “เพิ่มผู้ดูแล → เชิญด้วยอีเมล” ก็ได้</p>
  </section>`;
}

function tabsNav(tab) {
  const pending = session.team ? session.team.requests.length : 0;
  const t = (key, label, extra = '') => `<a href="#/admin?tab=${key}" aria-pressed="${tab === key}">${label}${extra}</a>`;
  return `<nav class="seg admin-tabs" aria-label="ส่วนจัดการ">
    ${t('data', `${icon('list')} รายการแข่งขัน`)}
    ${can('team') ? t('team', `${icon('users')} ผู้ดูแลระบบ`, pending ? `<span class="tab-count">${pending}</span>` : '') : ''}
    ${t('io', `${icon('upload')} นำเข้า/สำรอง`)}
  </nav>`;
}

function dataCard(now) {
  const d = state.data || { competitions: [] };
  const comps = can('editAll') ? state.list : state.list.filter(canEditComp);
  const v = C.validate({ competitions: comps });
  return `<section class="card" aria-labelledby="ls-t">
    <div class="card-head"><h2 id="ls-t">${icon('list')}${can('editAll') ? 'รายการแข่งขัน' : 'รายการที่คุณดูแล'} (${comps.length})</h2>
      ${can('create') ? `<button class="btn btn-primary btn-sm" type="button" data-add>${icon('plus')}เพิ่มรายการ</button>` : ''}</div>
    <p class="small muted" style="margin:-6px 0 10px">บันทึกแล้วแสดงผลกับผู้ใช้ทุกคนทันที · ข้อมูลล่าสุด ${esc(d.updated ? C.fmtValue(d.updated) : '—')}${state.fromCache ? ' · <span class="dirty">ออฟไลน์ — การแก้ไขจะซิงก์เมื่อออนไลน์</span>' : ''}</p>
    ${can('import') ? `<label class="check" style="margin-bottom:10px"><input type="checkbox" data-sample ${d.sample ? 'checked' : ''}>ทำเครื่องหมายว่าเป็น “ข้อมูลตัวอย่าง” (แสดงป้ายเตือนบนแดชบอร์ด)</label>` : ''}
    ${v.errors.length ? `<div class="banner" style="--tone:var(--critical);margin-bottom:10px">${icon('alertCircle')}<div class="banner-body"><strong>พบข้อผิดพลาด ${v.errors.length} ข้อ</strong><ul class="errors">${v.errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
    <div class="admin-list">${comps.length ? comps.map((c) => {
      const st = C.getStatus(c, now);
      return `<div class="admin-item">
        <div style="min-width:0"><strong>${esc(c.name)}</strong>
          <small>${esc(C.fmtRange(C.timeline(c).start, C.timeline(c).end))} · ${esc(st.label)}${C.docsOf(c).length ? ` · PDF ${C.docsOf(c).length}` : ''} · <code>${esc(c.id)}</code></small>
          ${c._by ? `<small class="edited-by">${icon('edit')}แก้ไขล่าสุดโดย ${esc(c._by)}${c._at ? ` · ${esc(fmtWhen(c._at))}` : ''}</small>` : ''}</div>
        <div class="acts">
          ${canEditComp(c) ? `<button class="icon-btn" type="button" data-edit="${esc(c.id)}" aria-label="แก้ไข ${esc(c.name)}">${icon('edit')}</button>` : ''}
          ${can('create') ? `<button class="icon-btn" type="button" data-dup="${esc(c.id)}" aria-label="ทำสำเนา ${esc(c.name)}">${icon('copy')}</button>` : ''}
          ${can('delete') ? `<button class="icon-btn btn-danger" type="button" data-del="${esc(c.id)}" aria-label="ลบ ${esc(c.name)}">${icon('trash')}</button>` : ''}
        </div></div>`;
    }).join('') : role() === 'organizer'
      ? empty('ยังไม่ได้รับมอบหมายรายการ', 'ติดต่อผู้ดูแลระบบเพื่อกำหนดรายการที่คุณดูแล', 'flag')
      : empty('ฐานข้อมูลยังว่าง', can('import') ? 'เพิ่มรายการใหม่ หรือนำเข้าข้อมูลตัวอย่าง/ไฟล์ JSON ในแท็บ “นำเข้า/สำรอง”' : 'กด “เพิ่มรายการ” เพื่อเริ่มต้น', 'database')}</div>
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
      <p class="small subtle">ไฟล์ JSON ใช้รูปแบบเดียวกับ <code>data/competitions.json</code> (ดูโครงสร้างใน <code>data/schema.json</code>)${canWrite ? '' : ' · การนำเข้าข้อมูลทำได้เฉพาะเจ้าของระบบ/ผู้ดูแลระบบ'}</p>
    </div>
  </section>`;
}

// ตัวเลือกรายการแข่งขันที่มอบหมายให้ "ผู้ดูแลรายการ"
function compPicker(selected = []) {
  const sel = new Set(selected);
  return `<div class="comp-picker" data-picker>
    <input type="search" placeholder="ค้นหารายการ…" aria-label="ค้นหารายการแข่งขัน" data-picker-search>
    <div class="cp-list">${state.list.map((c) => `<label class="check" data-name="${esc(c.name.toLowerCase())}">
      <input type="checkbox" value="${esc(c.id)}" ${sel.has(c.id) ? 'checked' : ''}>${esc(c.name)}</label>`).join('') || '<p class="small subtle">ยังไม่มีรายการแข่งขัน</p>'}</div>
    <p class="small subtle" data-picker-count>เลือกแล้ว ${sel.size} รายการ</p>
  </div>`;
}
const roleOptions = (current, roles = manageable()) => roles.map((r) => `<option value="${r}" ${r === current ? 'selected' : ''}>${esc(ROLES[r].label)}</option>`).join('');

function teamPanel() {
  if (session.teamError) {
    return `<section class="card"><div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>โหลดรายชื่อผู้ดูแลไม่ได้</strong><span>${esc(fb.authErrorText(session.teamError))} — ตรวจว่าได้ Publish firestore.rules รุ่นล่าสุดแล้ว</span></div></div></section>`;
  }
  if (!session.team) return `<section class="card"><div class="empty">${icon('refresh', 'spin')}<strong>กำลังโหลดรายชื่อผู้ดูแล…</strong></div></section>`;
  const { staff, requests, invites } = session.team;
  const me = session.user.uid;
  const sorted = staff.slice().sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || (a.name || a.email).localeCompare(b.name || b.email, 'th'));
  const reqHtml = requests.length ? `<section class="card u-warning req-card" aria-labelledby="rq-t">
      <div class="card-head"><h2 id="rq-t">${icon('bell')}คำขอสิทธิ์ที่รออนุมัติ (${requests.length})</h2></div>
      <div class="stack">${requests.map((r) => `<div class="req-item" data-req="${esc(r.uid)}" data-email="${esc(r.email)}" data-name="${esc(r.name)}">
        <div class="req-who"><span class="avatar" aria-hidden="true">${initial(r)}</span>
          <div><strong>${esc(r.name || r.email)}</strong><small>${esc(r.email)}${r.requestedAt ? ` · ขอเมื่อ ${esc(fmtWhen(r.requestedAt))}` : ''}</small>
          ${r.message ? `<p class="req-msg">“${esc(r.message)}”</p>` : ''}</div></div>
        <div class="req-controls">
          <label class="field"><span>ระดับสิทธิ์</span><select data-req-role>${roleOptions(manageable().includes('editor') ? 'editor' : manageable()[0])}</select></label>
          <div data-req-picker hidden>${compPicker([])}</div>
          <div class="row"><button class="btn btn-primary btn-sm" type="button" data-approve>${icon('check')}อนุมัติ</button>
            <button class="btn btn-sm btn-ghost btn-danger" type="button" data-reject>${icon('x')}ปฏิเสธ</button></div>
        </div>
      </div>`).join('')}</div>
    </section>` : '';
  const staffHtml = `<section class="card" aria-labelledby="st-t">
    <div class="card-head"><h2 id="st-t">${icon('users')}ผู้ดูแลทั้งหมด (${staff.length})</h2></div>
    <div class="staff-list">${sorted.map((p) => `<div class="staff-item ${p.active ? '' : 'is-off'}">
      <span class="avatar u-${ROLES[p.role] ? ROLES[p.role].u : 'info'}" aria-hidden="true">${initial(p)}</span>
      <div class="staff-main">
        <strong>${esc(p.name || p.email || p.uid)}${p.uid === me ? ' <span class="you">(คุณ)</span>' : ''}</strong>
        <small>${esc(p.email || '')}${p.active ? '' : ' · <b class="off">ระงับการใช้งาน</b>'}</small>
        <small>${p.role === 'organizer' ? `ดูแล ${p.competitions.length} รายการ${p.competitions.length ? `: ${p.competitions.slice(0, 3).map((id) => esc(compName(id))).join(', ')}${p.competitions.length > 3 ? ' …' : ''}` : ''}` : esc(ROLES[p.role] ? ROLES[p.role].desc : '')}</small>
      </div>
      ${roleBadge(p.role)}
      <div class="acts">${canManage(p)
        ? `<button class="icon-btn" type="button" data-staff-edit="${esc(p.uid)}" aria-label="แก้ไขสิทธิ์ ${esc(p.email)}">${icon('edit')}</button>
           <button class="icon-btn btn-danger" type="button" data-staff-del="${esc(p.uid)}" aria-label="ลบ ${esc(p.email)} ออกจากผู้ดูแล">${icon('trash')}</button>`
        : `<span class="small subtle" title="${p.uid === me ? 'ไม่สามารถแก้ไขสิทธิ์ของตัวเองได้' : 'ต้องเป็นเจ้าของระบบจึงจัดการระดับนี้ได้'}">${icon('lock')}</span>`}</div>
    </div>`).join('')}</div>
  </section>`;
  const addHtml = `<section class="card add-staff" aria-labelledby="add-t">
    <div class="card-head"><h2 id="add-t">${icon('plus')}เพิ่มผู้ดูแล</h2></div>
    <p class="card-sub">กรอกอีเมลและเลือกระดับ — ระบบสร้างบัญชี (UID) ให้อัตโนมัติ ไม่ต้องคัดลอกรหัสใด ๆ</p>
    <form class="stack" data-add-staff novalidate>
      <div class="form-grid">
        <label class="field"><span>อีเมล <span class="req">*</span></span><input type="email" name="email" required autocomplete="off" placeholder="teacher@school.ac.th"></label>
        <label class="field"><span>ชื่อ–นามสกุล</span><input type="text" name="name" autocomplete="off" placeholder="เช่น ครูสมศรี ใจดี"></label>
        <label class="field"><span>ระดับสิทธิ์</span><select name="role" data-role-select>${roleOptions('editor')}</select></label>
      </div>
      <div data-role-picker hidden><p class="field" style="margin-bottom:6px"><span>รายการที่มอบหมายให้ดูแล</span></p>${compPicker([])}</div>
      <fieldset class="method"><legend>วิธีเพิ่ม</legend>
        <label class="radio-card"><input type="radio" name="method" value="create" checked>
          <span><strong>${icon('users')}สร้างบัญชีให้ พร้อมรหัสผ่านอัตโนมัติ <em>แนะนำ</em></strong>
          <small>ระบบสร้างบัญชีให้ทันที แล้วแสดงข้อความเข้าใช้งาน (อีเมล + รหัสผ่านชั่วคราว) ให้คัดลอกหรือแชร์ทาง LINE</small></span></label>
        <label class="radio-card"><input type="radio" name="method" value="invite">
          <span><strong>${icon('mail')}เชิญด้วยอีเมล</strong>
          <small>สำหรับผู้ที่ใช้บัญชี Google หรือมีบัญชีอยู่แล้ว — เมื่อเข้าสู่ระบบด้วยอีเมลนี้จะได้สิทธิ์ทันที</small></span></label>
      </fieldset>
      <div class="row"><button class="btn btn-primary" type="submit" data-add-submit>${icon('plus')}เพิ่มผู้ดูแล</button></div>
      <div data-add-msg></div>
    </form>
  </section>`;
  const invHtml = invites.length ? `<section class="card" aria-labelledby="iv-t">
    <div class="card-head"><h2 id="iv-t">${icon('mail')}คำเชิญที่รอเข้าสู่ระบบ (${invites.length})</h2></div>
    <div class="staff-list">${invites.map((v) => `<div class="staff-item">
      <span class="avatar u-${ROLES[v.role] ? ROLES[v.role].u : 'info'}" aria-hidden="true">${initial(v)}</span>
      <div class="staff-main"><strong>${esc(v.name || v.email)}</strong><small>${esc(v.email)} · เชิญโดย ${esc(v.invitedBy)}${v.createdAt ? ` · ${esc(fmtWhen(v.createdAt))}` : ''}</small>
        ${v.role === 'organizer' ? `<small>ดูแล ${v.competitions.length} รายการ</small>` : ''}</div>
      ${roleBadge(v.role)}
      <div class="acts">${manageable().includes(v.role)
        ? `<button class="icon-btn btn-danger" type="button" data-invite-cancel="${esc(v.email)}" aria-label="ยกเลิกคำเชิญ ${esc(v.email)}">${icon('x')}</button>` : icon('lock')}</div>
    </div>`).join('')}</div>
  </section>` : '';
  const matrix = `<section class="card" aria-labelledby="mx-t">
    <div class="card-head"><h2 id="mx-t">${icon('layers')}ระดับสิทธิ์ผู้ดูแล</h2></div>
    <div class="role-cards">${ROLE_ORDER.map((r) => `<div class="role-card u-${ROLES[r].u}">${roleBadge(r)}<p>${esc(ROLES[r].desc)}</p></div>`).join('')}</div>
    <div class="table-wrap"><table class="data role-matrix"><thead><tr><th>สิทธิ์</th>${ROLE_ORDER.map((r) => `<th class="num">${esc(ROLES[r].label)}</th>`).join('')}</tr></thead>
      <tbody>${PERMS.map(([, label, roles]) => `<tr><td>${esc(label)}</td>${ROLE_ORDER.map((r) => `<td class="num">${roles.includes(r) ? `<span class="yes">${icon('checkMark')}</span>` : '<span class="no">—</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  </section>`;
  return reqHtml + addHtml + staffHtml + invHtml + matrix;
}

// ข้อความเข้าใช้งานสำหรับส่งให้ผู้ดูแลคนใหม่ (LINE / อีเมล)
function accessMessage({ email, name, role, password }) {
  const R = ROLES[role] || ROLES.editor;
  const url = `${siteUrl()}#/admin`;
  return [
    `สวัสดีครับ/ค่ะ${name ? ` ${name}` : ''}`,
    `คุณได้รับสิทธิ์ “${R.label}” ในระบบ Cwk Calendar Robotics Competitions`,
    '',
    `เข้าใช้งาน: ${url}`,
    `อีเมล: ${email}`,
    password ? `รหัสผ่านชั่วคราว: ${password}` : 'เข้าสู่ระบบด้วยอีเมลนี้ (หรือบัญชี Google ของอีเมลนี้) แล้วจะได้รับสิทธิ์ทันที',
    '',
    password ? 'เข้าสู่ระบบแล้วกด “ตั้งรหัสผ่านใหม่” เพื่อเปลี่ยนเป็นรหัสผ่านของคุณเอง' : 'ถ้าสมัครด้วยอีเมล/รหัสผ่าน ระบบจะให้ยืนยันอีเมลก่อนหนึ่งครั้ง',
  ].join('\n');
}

function openResultDialog({ title, note, message }) {
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', title);
  dlg.style.maxWidth = '560px';
  dlg.innerHTML = `<div class="dialog-head"><h2>${icon('check')} ${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="dialog-body">
      ${note ? `<div class="banner" style="--tone:var(--warning)">${icon('info')}<div class="banner-body"><span>${esc(note)}</span></div></div>` : ''}
      <pre class="cred-box" data-msg>${esc(message)}</pre>
      <div class="row">
        <button class="btn btn-primary" type="button" data-copy>${icon('copy')}คัดลอกข้อความ</button>
        ${navigator.share ? `<button class="btn" type="button" data-share>${icon('share')}แชร์ (LINE / อีเมล)</button>` : ''}
      </div>
    </div>
    <div class="dialog-foot"><button type="button" class="btn" data-close>เสร็จสิ้น</button></div>`;
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', async (e) => {
    if (e.target.closest('[data-close]')) close();
    if (e.target.closest('[data-copy]')) {
      try { await navigator.clipboard.writeText(message); toast('คัดลอกแล้ว — วางในแชท LINE หรืออีเมลได้เลย', { tone: 'success' }); }
      catch (err) { const r = document.createRange(); r.selectNodeContents(dlg.querySelector('[data-msg]')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    }
    if (e.target.closest('[data-share]')) { try { await navigator.share({ title, text: message }); } catch (err) { /* ยกเลิก */ } }
  });
  dlg.showModal();
}

function openPasswordDialog() {
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', 'เปลี่ยนรหัสผ่าน');
  dlg.style.maxWidth = '460px';
  dlg.innerHTML = `<form method="dialog" novalidate>
    <div class="dialog-head"><h2>${icon('lock')} ตั้งรหัสผ่านใหม่</h2><button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="dialog-body">
      <label class="field"><span>รหัสผ่านปัจจุบัน (หรือรหัสผ่านชั่วคราว)</span><input type="password" name="current" autocomplete="current-password" required></label>
      <label class="field"><span>รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</span><input type="password" name="next" autocomplete="new-password" minlength="6" required></label>
      <label class="field"><span>ยืนยันรหัสผ่านใหม่</span><input type="password" name="confirm" autocomplete="new-password" required></label>
      <div data-errors></div>
    </div>
    <div class="dialog-foot"><button type="button" class="btn" data-close>ยกเลิก</button>
      <button type="submit" class="btn btn-primary">${icon('checkMark')}บันทึกรหัสผ่าน</button></div>
  </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => { dlg.close(); dlg.remove(); };
  const err = (m) => { form.querySelector('[data-errors]').innerHTML = `<p class="small" style="color:var(--critical)">${esc(m)}</p>`; };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const next = String(f.get('next') || '');
    if (next.length < 6) return err('รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร');
    if (next !== String(f.get('confirm') || '')) return err('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
    try {
      await fb.changePassword(String(f.get('current') || ''), next);
      close();
      toast('เปลี่ยนรหัสผ่านแล้ว', { tone: 'success' });
    } catch (ex) { err(fb.authErrorText(ex)); }
  });
  dlg.showModal();
  form.querySelector('[name=current]').focus();
}

function openStaffEditor(p) {
  const dlg = document.createElement('dialog');
  dlg.setAttribute('aria-label', 'แก้ไขสิทธิ์ผู้ดูแล');
  dlg.innerHTML = `<form method="dialog" novalidate>
    <div class="dialog-head"><h2>แก้ไขสิทธิ์ผู้ดูแล</h2><button type="button" class="icon-btn" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="dialog-body">
      <div class="form-grid">
        <label class="field"><span>ชื่อ</span><input type="text" name="name" value="${esc(p.name)}"></label>
        <label class="field"><span>อีเมล</span><input type="email" name="email" value="${esc(p.email)}"></label>
        <label class="field"><span>ระดับสิทธิ์</span><select name="role" data-role-select>${roleOptions(p.role)}</select></label>
        <label class="switch" style="border:0;padding-top:24px"><div><strong>เปิดใช้งาน</strong><small>ปิดเพื่อระงับสิทธิ์ชั่วคราว</small></div>
          <input type="checkbox" name="active" ${p.active ? 'checked' : ''}></label>
      </div>
      <div data-role-picker ${p.role === 'organizer' ? '' : 'hidden'}><p class="field" style="margin-bottom:6px"><span>รายการที่มอบหมายให้ดูแล</span></p>${compPicker(p.competitions)}</div>
      <p class="small subtle">UID: <code>${esc(p.uid)}</code></p>
      <div data-errors></div>
    </div>
    <div class="dialog-foot"><button type="button" class="btn" data-close>ยกเลิก</button>
      <button type="submit" class="btn btn-primary">${icon('checkMark')}บันทึก</button></div>
  </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form');
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  bindPickers(dlg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const data = {
      email: String(f.get('email') || '').trim(), name: String(f.get('name') || '').trim(),
      role: String(f.get('role')), active: !!f.get('active'), addedBy: p.addedBy,
      competitions: [...form.querySelectorAll('[data-picker] input[type=checkbox]:checked')].map((i) => i.value),
    };
    try {
      await fb.saveStaff(p.uid, data);
      close();
      toast('บันทึกสิทธิ์ผู้ดูแลแล้ว', { tone: 'success' });
    } catch (err) {
      form.querySelector('[data-errors]').innerHTML = `<div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>บันทึกไม่สำเร็จ</strong><span>${esc(fb.authErrorText(err))}</span></div></div>`;
    }
  });
  dlg.showModal();
}

// ตัวเลือกรายการ: ค้นหา/นับจำนวน · แสดงเมื่อเลือกระดับ "ผู้ดูแลรายการ"
function bindPickers(root) {
  root.addEventListener('input', (e) => {
    const s = e.target.closest('[data-picker-search]');
    if (!s) return;
    const q = s.value.trim().toLowerCase();
    s.closest('[data-picker]').querySelectorAll('.cp-list label').forEach((l) => { l.hidden = !!q && !l.dataset.name.includes(q); });
  });
  root.addEventListener('change', (e) => {
    const box = e.target.closest('[data-picker]');
    if (box && e.target.type === 'checkbox') box.querySelector('[data-picker-count]').textContent = `เลือกแล้ว ${box.querySelectorAll('input[type=checkbox]:checked').length} รายการ`;
    const sel = e.target.closest('[data-role-select], [data-req-role]');
    if (sel) {
      const scope = sel.closest('form, [data-req]') || root;
      const picker = scope.querySelector('[data-role-picker], [data-req-picker]');
      if (picker) picker.hidden = sel.value !== 'organizer';
    }
  });
}

/* ---------- หน้าหลัก ---------- */

export function renderAdmin(el, params) {
  const now = new Date();
  const configured = SOURCE === 'firebase';
  if (configured) ensureAuthListener();
  if (configured && session.ready && can('team')) ensureTeam();
  const staff = !!role();
  const tabs = ['data', 'io', ...(can('team') ? ['team'] : [])];
  const tab = tabs.includes(params && params.get('tab')) ? params.get('tab') : 'data';

  let body;
  if (!configured) body = setupCard() + transferCard(false);
  else if (session.error) body = `<section class="card"><div class="banner" style="--tone:var(--critical)">${icon('alertCircle')}<div class="banner-body"><strong>เชื่อมต่อ Firebase ไม่ได้</strong><span>${esc(fb.authErrorText(session.error))}</span></div></div></section>`;
  else if (!session.ready) body = `<section class="card"><div class="empty">${icon('refresh', 'spin')}<strong>กำลังเชื่อมต่อ Firebase…</strong></div></section>`;
  else if (!session.user) body = loginCard();
  else if (!staff) body = accountCard() + requestCard();
  else body = accountCard() + tabsNav(tab) + (tab === 'team' ? teamPanel() : tab === 'io' ? transferCard(can('import')) : dataCard(now));

  el.innerHTML = `<div class="page admin-page" style="max-width:1040px">
    <header class="page-head"><div><p class="eyebrow">สำหรับผู้ดูแลข้อมูล</p><h1 tabindex="-1">จัดการข้อมูล</h1></div>
      ${configured ? `<span class="badge tone-good">${icon('database')}Firebase · ${esc(fb.projectId)}</span>` : ''}</header>
    ${body}
  </div>`;

  // ----- สำรองข้อมูล -----
  const exp = el.querySelector('[data-export]');
  if (exp) exp.addEventListener('click', () => {
    const d = state.data || { competitions: [] };
    const { _source, ...rest } = d;
    const out = clean({ $schema: './schema.json', ...rest, competitions: d.competitions.map((c) => C.stripInternal(c)) });
    out.competitions = out.competitions || [];
    download(`cwk-calendar-backup-${C.dateKey(now)}.json`, `${JSON.stringify(out, null, 2)}\n`, 'application/json');
  });

  // ----- เข้าสู่ระบบ / สร้างบัญชี -----
  const login = el.querySelector('[data-login]');
  if (login) {
    let mode = 'signin';
    const msg = login.querySelector('[data-auth-msg]');
    const showErr = (err) => { msg.innerHTML = `<p class="small" style="color:var(--critical)">${esc(fb.authErrorText(err))}</p>`; };
    el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.mode;
      el.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      login.querySelector('[data-signup-only]').hidden = mode !== 'signup';
      login.querySelector('[data-submit] span').textContent = mode === 'signup' ? 'สร้างบัญชี' : 'เข้าสู่ระบบ';
      login.querySelector('[name=password]').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
      login.querySelector('[data-reset-pw]').hidden = mode === 'signup';
      msg.innerHTML = '';
    }));
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(login);
      const email = String(f.get('email') || '').trim();
      const password = String(f.get('password') || '');
      if (mode === 'signup' && password !== String(f.get('confirm') || '')) { msg.innerHTML = '<p class="small" style="color:var(--critical)">รหัสผ่านทั้งสองช่องไม่ตรงกัน</p>'; return; }
      const btn = login.querySelector('[data-submit]');
      btn.disabled = true;
      try {
        if (mode === 'signup') await fb.signUpEmail(email, password);
        else await fb.signInEmail(email, password);
      } catch (err) { showErr(err); btn.disabled = false; }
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

  // ----- ขอสิทธิ์ผู้ดูแล -----
  const reqForm = el.querySelector('[data-request]');
  if (reqForm) reqForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(reqForm);
    const name = String(f.get('name') || '').trim();
    if (!name) { reqForm.querySelector('[data-req-msg]').innerHTML = '<p class="small" style="color:var(--critical)">กรุณากรอกชื่อ</p>'; return; }
    try {
      await fb.requestAccess({ name, message: String(f.get('message') || '').trim() });
      toast('ส่งคำขอแล้ว — รอการอนุมัติ', { tone: 'success' });
    } catch (err) { reqForm.querySelector('[data-req-msg]').innerHTML = `<p class="small" style="color:var(--critical)">${esc(fb.authErrorText(err))}</p>`; }
  });
  const cancelReq = el.querySelector('[data-cancel-req]');
  if (cancelReq) cancelReq.addEventListener('click', () => fb.cancelRequest().catch((err) => toast(fb.authErrorText(err), { tone: 'error' })));

  el.querySelectorAll('[data-change-pw]').forEach((b) => b.addEventListener('click', openPasswordDialog));
  const sendVerify = el.querySelector('[data-send-verify]');
  if (sendVerify) sendVerify.addEventListener('click', async () => {
    try { await fb.sendVerification(); toast('ส่งลิงก์ยืนยันไปที่อีเมลแล้ว', { tone: 'success', duration: 6000 }); }
    catch (err) { toast(fb.authErrorText(err), { tone: 'error' }); }
  });
  const verified = el.querySelector('[data-verified]');
  if (verified) verified.addEventListener('click', async () => {
    try {
      const u = await fb.refreshUser();
      if (!u.emailVerified) { toast('ยังไม่ได้ยืนยันอีเมล — เปิดลิงก์ในอีเมลก่อน แล้วกดอีกครั้ง', { tone: 'error', duration: 6000 }); return; }
      session.user = u;
      checkInvite();
    } catch (err) { toast(fb.authErrorText(err), { tone: 'error' }); }
  });
  const claimAgain = el.querySelector('[data-claim]');
  if (claimAgain) claimAgain.addEventListener('click', () => { session.inviteError = null; checkInvite(); });

  if (!staff) return;
  const fail = (err) => toast(fb.authErrorText(err), { tone: 'error', duration: 8000 });

  // ----- จัดการผู้ดูแล -----
  if (tab === 'team') {
    bindPickers(el);
    el.addEventListener('click', async (e) => {
      const item = e.target.closest('[data-req]');
      if (item && e.target.closest('[data-approve]')) {
        const r = item.querySelector('[data-req-role]').value;
        const comps = [...item.querySelectorAll('[data-picker] input:checked')].map((i) => i.value);
        if (r === 'organizer' && !comps.length && !confirm('ยังไม่ได้เลือกรายการที่มอบหมาย อนุมัติต่อหรือไม่?')) return;
        try {
          await fb.approveRequest(item.dataset.req, { email: item.dataset.email, name: item.dataset.name, role: r, competitions: comps, active: true });
          toast(`อนุมัติ ${item.dataset.email} เป็น “${ROLES[r].label}” แล้ว`, { tone: 'success' });
        } catch (err) { fail(err); }
      }
      if (item && e.target.closest('[data-reject]')) {
        if (!confirm(`ปฏิเสธคำขอของ ${item.dataset.email}?`)) return;
        try { await fb.rejectRequest(item.dataset.req); toast('ปฏิเสธคำขอแล้ว'); } catch (err) { fail(err); }
      }
      const ed = e.target.closest('[data-staff-edit]');
      if (ed) {
        const p = session.team && session.team.staff.find((x) => x.uid === ed.dataset.staffEdit);
        if (p) openStaffEditor(p);
      }
      const ci = e.target.closest('[data-invite-cancel]');
      if (ci) {
        if (!confirm(`ยกเลิกคำเชิญของ ${ci.dataset.inviteCancel}?`)) return;
        try { await fb.cancelInvite(ci.dataset.inviteCancel); toast('ยกเลิกคำเชิญแล้ว'); } catch (err) { fail(err); }
      }
      const del = e.target.closest('[data-staff-del]');
      if (del) {
        const p = session.team && session.team.staff.find((x) => x.uid === del.dataset.staffDel);
        if (!p || !confirm(`ลบ ${p.name || p.email} ออกจากผู้ดูแล? (บัญชีผู้ใช้ยังอยู่ แต่จะไม่มีสิทธิ์แก้ไขข้อมูล)`)) return;
        try { await fb.removeStaff(p.uid); toast('ลบออกจากผู้ดูแลแล้ว'); } catch (err) { fail(err); }
      }
    });
    const addForm = el.querySelector('[data-add-staff]');
    if (addForm) addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(addForm);
      const msg = addForm.querySelector('[data-add-msg]');
      const showErr = (m) => { msg.innerHTML = `<p class="small" style="color:var(--critical)">${esc(m)}</p>`; };
      const email = String(f.get('email') || '').trim().toLowerCase();
      const name = String(f.get('name') || '').trim();
      const roleV = String(f.get('role'));
      const method = String(f.get('method') || 'create');
      const competitions = roleV === 'organizer' ? [...addForm.querySelectorAll('[data-picker] input:checked')].map((i) => i.value) : [];
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showErr('กรุณากรอกอีเมลให้ถูกต้อง');
      const team = session.team || { staff: [], invites: [] };
      if (team.staff.some((x) => (x.email || '').toLowerCase() === email)) return showErr('อีเมลนี้เป็นผู้ดูแลอยู่แล้ว — แก้ไขสิทธิ์ได้ในรายชื่อด้านล่าง');
      if (roleV === 'organizer' && !competitions.length && !confirm('ยังไม่ได้เลือกรายการที่มอบหมาย เพิ่มต่อหรือไม่?')) return;
      const btn = addForm.querySelector('[data-add-submit]');
      btn.disabled = true;
      msg.innerHTML = '';
      const done = () => { addForm.reset(); addForm.querySelector('[data-role-picker]').hidden = true; };
      try {
        if (method === 'invite') {
          await fb.createInvite({ email, name, role: roleV, competitions });
          done();
          openResultDialog({ title: 'ส่งคำเชิญแล้ว', message: accessMessage({ email, name, role: roleV }) });
        } else {
          try {
            const { password } = await fb.createStaffAccount({ email, name, role: roleV, competitions });
            done();
            openResultDialog({
              title: 'สร้างบัญชีผู้ดูแลแล้ว',
              note: 'รหัสผ่านนี้แสดงเพียงครั้งเดียว — คัดลอกหรือแชร์ข้อความด้านล่างให้ผู้ดูแลคนใหม่ก่อนปิดหน้าต่าง',
              message: accessMessage({ email, name, role: roleV, password }),
            });
          } catch (err) {
            if (err.code !== 'auth/email-already-in-use') throw err;
            // มีบัญชีอยู่แล้ว (เช่น เคยสมัครเอง/ใช้ Google) → เปลี่ยนเป็นคำเชิญให้อัตโนมัติ
            await fb.createInvite({ email, name, role: roleV, competitions });
            done();
            openResultDialog({
              title: 'อีเมลนี้มีบัญชีอยู่แล้ว — ส่งคำเชิญแทน',
              note: 'ผู้ใช้เข้าสู่ระบบด้วยบัญชีเดิมของอีเมลนี้ แล้วจะได้สิทธิ์ทันที',
              message: accessMessage({ email, name, role: roleV }),
            });
          }
        }
      } catch (err) {
        showErr(fb.authErrorText(err));
      } finally {
        btn.disabled = false;
      }
    });
    return;
  }

  // ----- แก้ไขข้อมูลการแข่งขัน -----
  const add = el.querySelector('[data-add]');
  if (add) add.addEventListener('click', () => openEditor({}, true, (obj) => fb.saveCompetition(obj)));
  const sample = el.querySelector('[data-sample]');
  if (sample) sample.addEventListener('change', (e) => {
    fb.saveMeta({ sample: e.target.checked }).then(() => toast('บันทึกแล้ว', { tone: 'success' }), fail);
  });
  const listEl = el.querySelector('.admin-list');
  if (listEl) listEl.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const find = (id) => state.list.find((c) => c.id === id);
    if (b.dataset.edit) {
      const c = clone(find(b.dataset.edit));
      openEditor(c, false, (obj) => fb.saveCompetition(obj, c.id), { lockId: !can('delete') });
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
  if (!can('import')) return;
  const doImport = async (data, label) => {
    const res = C.validate(data);
    if (res.errors.length) throw new Error(`ข้อมูลมีข้อผิดพลาด ${res.errors.length} ข้อ: ${res.errors[0]}`);
    const replace = el.querySelector('[data-replace]').checked;
    if (!confirm(`นำเข้า ${data.competitions.length} รายการจาก${label}${replace ? ' และลบรายการอื่นที่ไม่มีในไฟล์' : ''}?`)) return;
    const n = await fb.importData(data, { replace, existingIds: state.list.map((c) => c.id) });
    toast(`นำเข้า ${n} รายการแล้ว`, { tone: 'success' });
  };
  const imp = el.querySelector('[data-import]');
  if (imp) imp.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await doImport(JSON.parse(await file.text()), 'ไฟล์'); } catch (err) { fail(err); }
  });
  const impSample = el.querySelector('[data-import-sample]');
  if (impSample) impSample.addEventListener('click', async () => {
    try {
      const data = await (await fetch('data/competitions.json', { cache: 'no-cache' })).json();
      await doImport(data, 'ข้อมูลตัวอย่าง');
    } catch (err) { fail(err); }
  });
}
