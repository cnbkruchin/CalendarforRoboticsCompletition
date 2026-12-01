/*!
 * Cwk Calendar Robotics Competitions — core: ตรรกะกลางที่ใช้ร่วมกันระหว่าง หน้าเว็บ / Service Worker / สคริปต์ Node
 * (เป็น classic script เพื่อให้ Service Worker โหลดผ่าน importScripts ได้ในทุกเบราว์เซอร์)
 * ผลลัพธ์อยู่ที่ globalThis.RoboCore
 */
(function (root) {
  'use strict';

  const DAY = 86400000;

  /* ---------- ค่าคงที่ ---------- */

  // ลำดับ slot สีถูกตรวจสอบแล้วว่าปลอดภัยสำหรับผู้ที่มีภาวะตาบอดสี (ห้ามสลับลำดับ)
  const CATEGORY_TYPES = {
    line:   { label: 'เดินตามเส้น',        en: 'Line Tracing',       slot: 1 },
    sumo:   { label: 'ซูโม่หุ่นยนต์',       en: 'Robot Sumo',         slot: 2 },
    soccer: { label: 'ฟุตบอลหุ่นยนต์',     en: 'Robot Soccer',       slot: 3 },
    rescue: { label: 'กู้ภัย',             en: 'Rescue',             slot: 4 },
    ai:     { label: 'AI & Coding',       en: 'AI & Coding',        slot: 5 },
    lego:   { label: 'LEGO / RoboMission', en: 'LEGO / RoboMission', slot: 6 },
    drone:  { label: 'โดรน',              en: 'Drone',              slot: 7 },
    maze:   { label: 'เขาวงกต',            en: 'Maze / Micromouse',  slot: 8 },
    other:  { label: 'อื่น ๆ',             en: 'Other',              slot: 0 },
  };
  const CATEGORY_ORDER = ['line', 'sumo', 'soccer', 'rescue', 'ai', 'lego', 'drone', 'maze', 'other'];

  // ประเภทเอกสารแนบ (PDF) ของแต่ละรายการแข่งขัน — เรียงตามลำดับที่แสดงผล
  const DOC_TYPES = {
    rules:    { label: 'กติกาการแข่งขัน', short: 'กติกา' },
    field:    { label: 'สนามแข่งขัน',     short: 'สนามแข่งขัน' },
    schedule: { label: 'กำหนดการแข่งขัน', short: 'กำหนดการ' },
    other:    { label: 'เอกสารอื่น ๆ',     short: 'เอกสาร' },
  };
  const DOC_ORDER = ['rules', 'field', 'schedule', 'other'];
  const MAX_DOC_BYTES = 20 * 1024 * 1024; // 20 MB

  // ลิงก์เอกสารอาจเป็น URL เต็ม หรือพาธในเว็บไซต์ (เช่น docs/rules.pdf)
  function docUrl(url, siteUrl) {
    if (!url) return '';
    if (/^https?:\/\//i.test(url)) return url;
    try { return siteUrl ? new URL(url, siteUrl).href : url; } catch (e) { return url; }
  }
  function docsOf(c) {
    return (Array.isArray(c.documents) ? c.documents : [])
      .filter((d) => d && d.url)
      .slice()
      .sort((a, b) => DOC_ORDER.indexOf(DOC_TYPES[a.type] ? a.type : 'other') - DOC_ORDER.indexOf(DOC_TYPES[b.type] ? b.type : 'other'));
  }
  function fmtBytes(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }

  const LEVELS = {
    local: 'ระดับจังหวัด',
    regional: 'ระดับภูมิภาค',
    national: 'ระดับประเทศ',
    international: 'ระดับนานาชาติ',
  };

  const REGIONS = [
    'กรุงเทพฯ และปริมณฑล', 'ภาคกลาง', 'ภาคเหนือ', 'ภาคตะวันออกเฉียงเหนือ',
    'ภาคตะวันออก', 'ภาคตะวันตก', 'ภาคใต้', 'ออนไลน์', 'ต่างประเทศ',
  ];

  const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
    'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const TH_DAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

  const STATUS = {
    soon:      { label: 'รอเปิดรับสมัคร',   tone: 'info' },
    open:      { label: 'เปิดรับสมัคร',     tone: 'good' },
    closing:   { label: 'ใกล้ปิดรับสมัคร',  tone: 'warning' },
    closed:    { label: 'ปิดรับสมัครแล้ว',  tone: 'neutral' },
    upcoming:  { label: 'รอวันแข่งขัน',     tone: 'info' },
    ongoing:   { label: 'กำลังแข่งขัน',     tone: 'live' },
    finished:  { label: 'จบการแข่งขันแล้ว', tone: 'muted' },
    cancelled: { label: 'ยกเลิก',          tone: 'critical' },
  };

  const DEFAULT_SETTINGS = {
    enabled: false,        // เปิดการแจ้งเตือนบนอุปกรณ์
    scope: 'all',          // 'all' | 'followed'
    leadDays: [7, 3, 1, 0],// แจ้งเตือนล่วงหน้ากี่วัน
    notifyOpen: true,      // แจ้งเมื่อเปิดรับสมัคร
    overdue: true,         // แจ้งเมื่อเลยกำหนดรับสมัคร
    push: false,           // true = อุปกรณ์นี้รับ push จากเซิร์ฟเวอร์ (Firebase Cloud Messaging)
  };

  /* ---------- วันที่ ---------- */

  // รับ "YYYY-MM-DD" หรือ "YYYY-MM-DDTHH:mm" ตีความเป็นเวลาท้องถิ่นของอุปกรณ์
  function parseDate(value, endOfDay) {
    if (!value) return null;
    if (value instanceof Date) return new Date(value.getTime());
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(value));
    if (!m) return null;
    const y = +m[1], mo = +m[2] - 1, d = +m[3];
    if (m[4] != null) return new Date(y, mo, d, +m[4], +m[5], 0, 0);
    return endOfDay ? new Date(y, mo, d, 23, 59, 59, 999) : new Date(y, mo, d);
  }
  const hasTime = (v) => /[T ]\d{2}:\d{2}/.test(v || '');
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  // จำนวน "วันตามปฏิทิน" จาก a ไป b (b - a)
  const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);
  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

  /* ---------- การแสดงผลวันที่ภาษาไทย (พ.ศ.) ---------- */

  const beYear = (d) => d.getFullYear() + 543;
  function fmtDate(d, opts) {
    if (!d) return '—';
    opts = opts || {};
    const day = opts.weekday ? `วัน${TH_DAYS[d.getDay()]}ที่ ` : '';
    const month = opts.long ? TH_MONTHS[d.getMonth()] : TH_MONTHS_SHORT[d.getMonth()];
    const year = opts.noYear ? '' : ` ${beYear(d)}`;
    return `${day}${d.getDate()} ${month}${year}`;
  }
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())} น.`;
  const fmtMonth = (d) => `${TH_MONTHS[d.getMonth()]} ${beYear(d)}`;
  function fmtValue(value, endOfDay) {
    const d = parseDate(value, endOfDay);
    if (!d) return '—';
    return hasTime(value) ? `${fmtDate(d)} · ${fmtTime(d)}` : fmtDate(d);
  }
  function fmtRange(a, b) {
    if (!a) return '—';
    if (!b || daysBetween(a, b) === 0) return fmtDate(a);
    if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
      return `${a.getDate()}–${b.getDate()} ${TH_MONTHS_SHORT[a.getMonth()]} ${beYear(a)}`;
    }
    if (a.getFullYear() === b.getFullYear()) {
      return `${fmtDate(a, { noYear: true })} – ${fmtDate(b)}`;
    }
    return `${fmtDate(a)} – ${fmtDate(b)}`;
  }
  function relDays(n) {
    if (n === 0) return 'วันนี้';
    if (n === 1) return 'พรุ่งนี้';
    if (n === -1) return 'เมื่อวาน';
    return n > 0 ? `อีก ${n} วัน` : `${-n} วันที่แล้ว`;
  }

  /* ---------- สถานะรายการแข่งขัน ---------- */

  function timeline(c) {
    const r = c.registration || {};
    const ev = c.event || {};
    const start = parseDate(ev.start);
    return {
      regOpen: parseDate(r.open),
      regClose: parseDate(r.close, true),
      start,
      end: parseDate(ev.end || ev.start, true),
    };
  }

  function getStatus(c, now) {
    now = now || new Date();
    const t = timeline(c);
    let key, days = null;
    if (c.status === 'cancelled') key = 'cancelled';
    else if (t.end && now > t.end) key = 'finished';
    else if (t.start && now >= t.start) key = 'ongoing';
    else if (t.regOpen && now < t.regOpen) { key = 'soon'; days = daysBetween(now, t.regOpen); }
    else if (t.regClose && now <= t.regClose) {
      days = daysBetween(now, t.regClose);
      key = days <= 7 ? 'closing' : 'open';
    } else if (t.regClose) key = 'closed';
    else key = 'upcoming';
    if (key === 'upcoming' || key === 'closed') days = t.start ? daysBetween(now, t.start) : null;
    return Object.assign({ key, days }, STATUS[key]);
  }

  // สัดส่วนช่วงเวลารับสมัครที่ผ่านไปแล้ว (0..1) — ใช้วาดแถบความคืบหน้า
  function registrationProgress(c, now) {
    now = now || new Date();
    const t = timeline(c);
    if (!t.regOpen || !t.regClose) return null;
    const total = t.regClose - t.regOpen;
    if (total <= 0) return null;
    return Math.min(1, Math.max(0, (now - t.regOpen) / total));
  }

  // กำหนดการถัดไปของรายการ (เปิดรับ / ปิดรับ / วันแข่ง)
  function nextMilestone(c, now) {
    now = now || new Date();
    if (c.status === 'cancelled') return null;
    const t = timeline(c);
    const list = [];
    if (t.regOpen && now < t.regOpen) list.push({ kind: 'reg-open', date: t.regOpen });
    if (t.regClose && now <= t.regClose && (!t.regOpen || now >= t.regOpen)) list.push({ kind: 'reg-close', date: t.regClose });
    if (t.start && now < t.start) list.push({ kind: 'event', date: t.start });
    if (!list.length) return null;
    list.sort((a, b) => a.date - b.date);
    const m = list[0];
    m.days = daysBetween(now, m.date);
    return m;
  }

  const MILESTONE_LABEL = { 'reg-open': 'เปิดรับสมัคร', 'reg-close': 'ปิดรับสมัคร', event: 'วันแข่งขัน' };

  /* ---------- การแจ้งเตือน ---------- */

  const LEVEL_RANK = { critical: 0, serious: 1, warning: 2, live: 3, overdue: 4, info: 5 };

  function alertTitle(kind, d) {
    switch (kind) {
      case 'reg-close':
        return d === 0 ? 'ปิดรับสมัครวันนี้' : d === 1 ? 'ปิดรับสมัครพรุ่งนี้' : `อีก ${d} วันปิดรับสมัคร`;
      case 'reg-closed':
        return d === -1 ? 'ปิดรับสมัครไปเมื่อวาน' : d === 0 ? 'ปิดรับสมัครแล้ว' : `เลยกำหนดรับสมัครมา ${-d} วัน`;
      case 'reg-open':
        return d === 0 ? 'เปิดรับสมัครวันนี้' : d === 1 ? 'เปิดรับสมัครพรุ่งนี้' : `อีก ${d} วันเปิดรับสมัคร`;
      case 'event':
        return d === 0 ? 'แข่งขันวันนี้' : d === 1 ? 'แข่งขันพรุ่งนี้' : `อีก ${d} วันถึงวันแข่งขัน`;
      case 'ongoing':
        return 'กำลังแข่งขันอยู่ขณะนี้';
      default:
        return '';
    }
  }

  /**
   * คำนวณรายการแจ้งเตือนจากข้อมูลทั้งหมด ณ เวลาปัจจุบัน
   * window: จำนวนวันล่วงหน้าที่จะแสดง (ค่าเริ่มต้น 14)
   */
  function computeAlerts(list, now, opts) {
    now = now || new Date();
    opts = opts || {};
    const win = opts.window != null ? opts.window : 14;
    const out = [];
    for (const c of list || []) {
      if (c.status === 'cancelled') continue;
      const t = timeline(c);
      if (t.end && now > t.end) continue; // จบแล้ว
      const push = (kind, level, date, d) => out.push({
        id: `${c.id}|${kind}`, kind, level, date, days: d, comp: c, title: alertTitle(kind, d),
      });

      if (t.start && now >= t.start) { push('ongoing', 'live', t.start, 0); continue; }

      if (t.regOpen && now < t.regOpen) {
        const d = daysBetween(now, t.regOpen);
        if (d <= Math.min(win, 7)) push('reg-open', 'info', t.regOpen, d);
      }
      if (t.regClose) {
        const d = daysBetween(now, t.regClose);
        const isOpen = now <= t.regClose && (!t.regOpen || now >= t.regOpen);
        if (isOpen && d <= win) {
          push('reg-close', d <= 1 ? 'critical' : d <= 3 ? 'serious' : d <= 7 ? 'warning' : 'info', t.regClose, d);
        } else if (now > t.regClose && d >= -win) {
          push('reg-closed', 'overdue', t.regClose, d);
        }
      }
      if (t.start) {
        const d = daysBetween(now, t.start);
        if (d >= 0 && d <= win) push('event', d <= 1 ? 'serious' : d <= 7 ? 'warning' : 'info', t.start, d);
      }
    }
    out.sort((a, b) => (LEVEL_RANK[a.level] - LEVEL_RANK[b.level]) || (a.date - b.date));
    return out;
  }

  // คืนค่า "ขั้น" ของการแจ้งเตือนเพื่อกันการแจ้งซ้ำ หรือ null หากยังไม่ถึงเวลาแจ้ง
  function notifyStep(alert, settings) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings);
    if (alert.kind === 'reg-closed') return s.overdue && alert.days >= -3 ? 'overdue' : null;
    if (alert.kind === 'ongoing') return 'live';
    if (alert.kind === 'reg-open' && !s.notifyOpen) return null;
    const leads = (s.leadDays || []).slice().sort((a, b) => a - b);
    for (const lead of leads) if (alert.days <= lead) return `d${lead}`;
    return null;
  }

  /* ---------- พื้นที่เก็บข้อมูลบนอุปกรณ์ (IndexedDB, ใช้ได้ทั้งหน้าเว็บและ SW) ---------- */

  const kv = (() => {
    const memory = new Map();
    let dbp = null;
    function db() {
      if (!dbp) {
        dbp = new Promise((resolve, reject) => {
          const req = indexedDB.open('robocal', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('kv');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        dbp.catch(() => {});
      }
      return dbp;
    }
    async function run(mode, fn) {
      const d = await db();
      return new Promise((resolve, reject) => {
        const tx = d.transaction('kv', mode);
        const req = fn(tx.objectStore('kv'));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
      });
    }
    return {
      async get(key) {
        try { return await run('readonly', (s) => s.get(key)); } catch (e) { return memory.get(key); }
      },
      async set(key, value) {
        memory.set(key, value);
        try { await run('readwrite', (s) => s.put(value, key)); } catch (e) { /* ใช้ memory แทน */ }
      },
    };
  })();

  /**
   * วางแผนการแจ้งเตือน (ฟังก์ชันบริสุทธิ์ — ใช้ร่วมกันทั้งในเครื่องผู้ใช้และเซิร์ฟเวอร์ส่ง push)
   * คืนค่า { items: [{ key, title, url, options }], log: ประวัติที่อัปเดตแล้ว, count }
   */
  function planNotifications(competitions, opts) {
    opts = opts || {};
    const now = opts.now || new Date();
    const settings = Object.assign({}, DEFAULT_SETTINGS, opts.settings);
    const followed = new Set(opts.followed || []);
    const log = Object.assign({}, opts.log);
    const max = opts.max || 4;
    const leads = Array.isArray(settings.leadDays) && settings.leadDays.length ? settings.leadDays : DEFAULT_SETTINGS.leadDays;
    const alerts = computeAlerts(competitions, now, { window: Math.max(14, ...leads) });
    const due = [];
    for (const a of alerts) {
      if (settings.scope === 'followed' && !followed.has(a.comp.id)) continue;
      const step = notifyStep(a, settings);
      if (!step) continue;
      const key = `${a.comp.id}|${a.kind}|${step}`;
      if (log[key]) continue;
      due.push({ a, key });
    }
    const items = due.slice(0, max).map(({ a, key }) => {
      const v = a.comp.venue || {};
      const url = `./#/event/${encodeURIComponent(a.comp.id)}`;
      return {
        key,
        url,
        title: `${a.title} · ${a.comp.name}`,
        options: {
          body: `${MILESTONE_LABEL[a.kind] || 'กำหนดการ'}: ${fmtDate(a.date, { weekday: true })}` +
            ((a.kind === 'reg-close' || a.kind === 'reg-closed') && hasTime(a.comp.registration && a.comp.registration.close) ? ` เวลา ${fmtTime(a.date)}` : '') +
            (v.name ? `\n📍 ${v.name}${v.province ? ', ' + v.province : ''}` : ''),
          tag: key,
          data: { url },
          icon: './icons/icon-192.png',
          badge: './icons/badge-96.png',
          requireInteraction: a.level === 'critical',
        },
      };
    });
    if (due.length > max) {
      items.push({
        key: 'robocal-summary',
        url: './#/alerts',
        title: `มีการแจ้งเตือนอีก ${due.length - max} รายการ`,
        options: {
          body: 'แตะเพื่อดูรายการแจ้งเตือนทั้งหมด',
          tag: 'robocal-summary',
          data: { url: './#/alerts' },
          icon: './icons/icon-192.png',
          badge: './icons/badge-96.png',
        },
      });
    }
    for (const { key } of due) log[key] = now.getTime();
    // ล้างประวัติที่เก่ากว่า 120 วัน
    const cutoff = now.getTime() - 120 * DAY;
    for (const k of Object.keys(log)) if (log[k] < cutoff) delete log[k];
    return { items, log, count: due.length };
  }

  /**
   * ตรวจและแสดงการแจ้งเตือนบนอุปกรณ์ (เรียกจากหน้าเว็บหรือ Service Worker)
   * หากอุปกรณ์นี้รับ push จากเซิร์ฟเวอร์อยู่แล้ว (settings.push) จะไม่แจ้งซ้ำในเครื่อง
   * show(title, options) => Promise
   */
  async function runNotificationCheck(competitions, show, now) {
    now = now || new Date();
    const settings = Object.assign({}, DEFAULT_SETTINGS, await kv.get('settings'));
    if (!settings.enabled || settings.push) return 0;
    const plan = planNotifications(competitions, {
      settings, now,
      followed: (await kv.get('followed')) || [],
      log: (await kv.get('notified')) || {},
    });
    for (const it of plan.items) await show(it.title, it.options);
    await kv.set('notified', plan.log);
    return plan.count;
  }

  /* ---------- อ่าน Firestore ผ่าน REST API (ใช้ใน Service Worker และสคริปต์ Node — ไม่ต้องโหลด SDK) ---------- */

  function fromFsValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
    if ('mapValue' in v) return fromFsFields(v.mapValue.fields || {});
    if ('referenceValue' in v) return v.referenceValue;
    return null;
  }
  function fromFsFields(fields) {
    const o = {};
    for (const k of Object.keys(fields || {})) o[k] = fromFsValue(fields[k]);
    return o;
  }
  // ตัดฟิลด์ที่ระบบใช้ภายใน (เวลาแก้ไข ผู้แก้ไข) ออกจากข้อมูลที่แสดงผล
  function stripInternal(o) {
    const out = Object.assign({}, o);
    delete out.updatedAt; delete out.updatedBy;
    // ฟิลด์ที่ขึ้นต้นด้วย _ ใช้แสดงผลในแอปเท่านั้น (เช่น ผู้แก้ไขล่าสุด) ไม่บันทึกลงฐานข้อมูล
    for (const k of Object.keys(out)) if (k.charAt(0) === '_') delete out[k];
    return out;
  }

  /**
   * ดึงข้อมูลทั้งหมดจาก Firestore (collection "competitions" + เอกสาร "meta/site")
   * cfg: { projectId, apiKey, emulator }
   */
  async function fetchFirestore(cfg, fetchImpl) {
    const f = fetchImpl || fetch;
    const host = cfg.emulator ? `http://${typeof cfg.emulator === 'object' && cfg.emulator.firestore ? cfg.emulator.firestore : '127.0.0.1:8085'}` : 'https://firestore.googleapis.com';
    const root = `${host}/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`;
    const key = cfg.apiKey && !cfg.emulator ? `key=${encodeURIComponent(cfg.apiKey)}` : '';
    const competitions = [];
    let pageToken = '';
    do {
      const qs = [key, 'pageSize=300', pageToken && `pageToken=${encodeURIComponent(pageToken)}`].filter(Boolean).join('&');
      const res = await f(`${root}/competitions?${qs}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Firestore HTTP ${res.status}`);
      const json = await res.json();
      for (const d of json.documents || []) {
        competitions.push(Object.assign(stripInternal(fromFsFields(d.fields)), { id: d.name.split('/').pop() }));
      }
      pageToken = json.nextPageToken || '';
    } while (pageToken);
    let meta = {};
    const mres = await f(`${root}/meta/site${key ? `?${key}` : ''}`, { cache: 'no-store' });
    if (mres.ok) meta = stripInternal(fromFsFields((await mres.json()).fields));
    return Object.assign({}, meta, { competitions });
  }

  /* ---------- ไฟล์ปฏิทิน iCalendar (.ics) ---------- */

  const icsEscape = (s) => String(s == null ? '' : s)
    .replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const utf8len = (ch) => { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; };
  function icsFold(line) {
    const parts = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const b = utf8len(ch);
      if (bytes + b > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; bytes = 0; }
      cur += ch; bytes += b;
    }
    parts.push(cur);
    return parts.join('\r\n ');
  }
  const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const icsLocal = (d) => `${icsDate(d)}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const icsStamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  function alarm(trigger, text) {
    return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
  }

  function describe(c, siteUrl) {
    const lines = [];
    if (c.organizer) lines.push(`ผู้จัด: ${c.organizer}`);
    if (c.registration && c.registration.close) {
      lines.push(`รับสมัคร: ${fmtValue(c.registration.open)} – ${fmtValue(c.registration.close, true)}`);
    }
    if (c.categories && c.categories.length) {
      lines.push('ประเภทการแข่งขัน:');
      for (const cat of c.categories) lines.push(`• ${cat.name}${cat.level ? ' (' + cat.level + ')' : ''}`);
    }
    if (c.fee) lines.push(`ค่าสมัคร: ${c.fee}`);
    if (c.website) lines.push(`เว็บไซต์: ${c.website}`);
    for (const d of docsOf(c)) {
      const t = DOC_TYPES[d.type] || DOC_TYPES.other;
      lines.push(`${t.short}${d.category ? ` (${d.category})` : ''}: ${docUrl(d.url, siteUrl)}`);
    }
    if (siteUrl) lines.push(`รายละเอียด: ${siteUrl}#/event/${encodeURIComponent(c.id)}`);
    return lines.join('\n');
  }

  function icsEventsFor(c, opts) {
    opts = opts || {};
    const stamp = icsStamp(opts.now || new Date());
    const t = timeline(c);
    const v = c.venue || {};
    const location = [v.name, v.address, v.province].filter(Boolean).join(', ');
    const desc = describe(c, opts.siteUrl);
    const url = c.website || (opts.siteUrl ? `${opts.siteUrl}#/event/${encodeURIComponent(c.id)}` : '');
    const status = c.status === 'cancelled' ? 'CANCELLED' : c.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED';
    const ev = [];
    const base = (uid, summary) => [
      'BEGIN:VEVENT', `UID:${uid}@robocal`, `DTSTAMP:${stamp}`, `SUMMARY:${icsEscape(summary)}`,
      `DESCRIPTION:${icsEscape(desc)}`, location ? `LOCATION:${icsEscape(location)}` : null,
      url ? `URL:${url}` : null, `STATUS:${status}`, 'TRANSP:TRANSPARENT',
    ];
    const allDay = (start, endExclusive) => [`DTSTART;VALUE=DATE:${icsDate(start)}`, `DTEND;VALUE=DATE:${icsDate(endExclusive)}`];

    if (t.start) {
      ev.push(...base(`${c.id}-event`, `🏆 แข่งขัน: ${c.name}`),
        ...(hasTime(c.event.start)
          ? [`DTSTART:${icsLocal(t.start)}`, `DTEND:${icsLocal(c.event.end && hasTime(c.event.end) ? t.end : new Date(t.start.getTime() + 8 * 3600000))}`]
          : allDay(t.start, addDays(startOfDay(t.end), 1))),
        ...alarm('-P6DT15H', `อีก 7 วันแข่งขัน ${c.name}`),
        ...alarm('-PT15H', `พรุ่งนี้แข่งขัน ${c.name}`),
        'END:VEVENT');
    }
    if (t.regClose) {
      const timed = hasTime(c.registration.close);
      ev.push(...base(`${c.id}-reg-close`, `⏰ ปิดรับสมัคร: ${c.name}`),
        ...(timed
          ? [`DTSTART:${icsLocal(t.regClose)}`, 'DURATION:PT30M',
            ...alarm('-P7D', `อีก 7 วันปิดรับสมัคร ${c.name}`),
            ...alarm('-P3D', `อีก 3 วันปิดรับสมัคร ${c.name}`),
            ...alarm('-P1D', `พรุ่งนี้ปิดรับสมัคร ${c.name}`),
            ...alarm('-PT2H', `อีก 2 ชั่วโมงปิดรับสมัคร ${c.name}`)]
          : [...allDay(t.regClose, addDays(startOfDay(t.regClose), 1)),
            ...alarm('-P6DT15H', `อีก 7 วันปิดรับสมัคร ${c.name}`),
            ...alarm('-P2DT15H', `อีก 3 วันปิดรับสมัคร ${c.name}`),
            ...alarm('-PT15H', `พรุ่งนี้ปิดรับสมัคร ${c.name}`),
            ...alarm('PT9H', `วันนี้วันสุดท้ายของการรับสมัคร ${c.name}`)]),
        'END:VEVENT');
    }
    if (t.regOpen) {
      ev.push(...base(`${c.id}-reg-open`, `📝 เปิดรับสมัคร: ${c.name}`),
        ...allDay(t.regOpen, addDays(startOfDay(t.regOpen), 1)),
        ...alarm('PT9H', `วันนี้เปิดรับสมัคร ${c.name}`),
        'END:VEVENT');
    }
    return ev.filter(Boolean);
  }

  function buildICS(list, opts) {
    opts = opts || {};
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Cwk Calendar//Robotics Competitions//TH',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEscape(opts.name || 'Cwk Calendar Robotics Competitions')}`,
      'X-WR-TIMEZONE:Asia/Bangkok', 'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H',
    ];
    for (const c of list || []) lines.push(...icsEventsFor(c, opts));
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  function googleCalendarUrl(c, siteUrl) {
    const t = timeline(c);
    if (!t.start) return null;
    const v = c.venue || {};
    const p = new URLSearchParams({
      action: 'TEMPLATE',
      text: `แข่งขัน: ${c.name}`,
      dates: `${icsDate(t.start)}/${icsDate(addDays(startOfDay(t.end), 1))}`,
      details: describe(c, siteUrl),
      location: [v.name, v.province].filter(Boolean).join(', '),
    });
    return `https://calendar.google.com/calendar/render?${p.toString()}`;
  }

  function mapUrl(venue) {
    if (!venue) return null;
    if (venue.mapUrl) return venue.mapUrl;
    const q = [venue.name, venue.address, venue.province].filter(Boolean).join(' ');
    return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
  }

  /* ---------- ตรวจความถูกต้องของข้อมูล ---------- */

  const DATE_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/;
  function validate(data) {
    const errors = [], warnings = [];
    if (!data || !Array.isArray(data.competitions)) {
      errors.push('ต้องมีฟิลด์ "competitions" เป็น array');
      return { errors, warnings };
    }
    const ids = new Set();
    data.competitions.forEach((c, i) => {
      const where = `#${i + 1} (${c && c.id ? c.id : 'ไม่มี id'})`;
      if (!c || typeof c !== 'object') { errors.push(`${where}: ต้องเป็น object`); return; }
      if (!c.id || !/^[a-z0-9][a-z0-9-]*$/.test(c.id)) errors.push(`${where}: id ต้องเป็นตัวพิมพ์เล็ก a-z, 0-9 และ - เท่านั้น`);
      else if (ids.has(c.id)) errors.push(`${where}: id ซ้ำ`);
      ids.add(c.id);
      if (!c.name) errors.push(`${where}: ต้องมีชื่อรายการ (name)`);
      if (!c.event || !c.event.start) errors.push(`${where}: ต้องมีวันแข่งขัน (event.start)`);
      const dates = [
        ['registration.open', c.registration && c.registration.open],
        ['registration.close', c.registration && c.registration.close],
        ['event.start', c.event && c.event.start],
        ['event.end', c.event && c.event.end],
      ];
      for (const [name, val] of dates) if (val && !DATE_RE.test(val)) errors.push(`${where}: ${name} ต้องอยู่ในรูปแบบ YYYY-MM-DD`);
      const t = timeline(c);
      if (t.regOpen && t.regClose && t.regOpen > t.regClose) errors.push(`${where}: วันเปิดรับสมัครอยู่หลังวันปิดรับสมัคร`);
      if (t.start && t.end && t.start > t.end) errors.push(`${where}: วันเริ่มแข่งอยู่หลังวันสิ้นสุด`);
      if (t.regClose && t.start && t.regClose > t.end) warnings.push(`${where}: ปิดรับสมัครหลังวันแข่งขันสิ้นสุด`);
      if (!c.venue || !c.venue.name) warnings.push(`${where}: ไม่ได้ระบุสถานที่ (venue.name)`);
      if (!Array.isArray(c.categories) || !c.categories.length) warnings.push(`${where}: ไม่ได้ระบุประเภทการแข่งขัน`);
      for (const cat of c.categories || []) {
        if (!cat.name) errors.push(`${where}: ประเภทการแข่งขันต้องมีชื่อ`);
        if (cat.type && !CATEGORY_TYPES[cat.type]) errors.push(`${where}: ไม่รู้จักชนิด "${cat.type}" (ใช้ได้: ${CATEGORY_ORDER.join(', ')})`);
      }
      if (c.documents != null && !Array.isArray(c.documents)) errors.push(`${where}: documents ต้องเป็น array`);
      if (Array.isArray(c.documents) && c.documents.length > 30) errors.push(`${where}: แนบเอกสารได้ไม่เกิน 30 ไฟล์`);
      for (const d of Array.isArray(c.documents) ? c.documents : []) {
        if (!d || !d.url) { errors.push(`${where}: เอกสารแนบต้องมีลิงก์ (url)`); continue; }
        if (/^\s*(javascript|data):/i.test(d.url)) errors.push(`${where}: ลิงก์เอกสารไม่ปลอดภัย`);
        else if (!/^https?:\/\//i.test(d.url) && /^[a-z][a-z0-9+.-]*:/i.test(d.url)) errors.push(`${where}: ลิงก์เอกสารต้องขึ้นต้นด้วย https:// (${d.title || d.url})`);
        if (d.type && !DOC_TYPES[d.type]) errors.push(`${where}: ไม่รู้จักประเภทเอกสาร "${d.type}" (ใช้ได้: ${DOC_ORDER.join(', ')})`);
        if (!d.title) warnings.push(`${where}: เอกสารแนบควรมีชื่อ`);
        if (d.category && !(c.categories || []).some((x) => x.name === d.category)) warnings.push(`${where}: เอกสาร "${d.title || d.url}" อ้างถึงประเภท "${d.category}" ที่ไม่มีในรายการ`);
      }
      if (c.level && !LEVELS[c.level]) errors.push(`${where}: level ต้องเป็น ${Object.keys(LEVELS).join(' / ')}`);
      if (c.status && !['confirmed', 'tentative', 'cancelled'].includes(c.status)) errors.push(`${where}: status ต้องเป็น confirmed / tentative / cancelled`);
    });
    return { errors, warnings };
  }

  function normalize(data) {
    const list = (data && Array.isArray(data.competitions) ? data.competitions : [])
      .filter((c) => c && c.id && c.name && c.event && c.event.start)
      .map((c) => Object.assign({ categories: [], venue: {}, registration: {}, tags: [], documents: [] }, c));
    list.sort((a, b) => (parseDate(a.event.start) - parseDate(b.event.start)) || a.name.localeCompare(b.name, 'th'));
    return Object.assign({}, data, { competitions: list });
  }

  root.RoboCore = {
    DAY, CATEGORY_TYPES, CATEGORY_ORDER, LEVELS, REGIONS, STATUS, DEFAULT_SETTINGS,
    DOC_TYPES, DOC_ORDER, MAX_DOC_BYTES, docUrl, docsOf, fmtBytes,
    TH_MONTHS, TH_MONTHS_SHORT, TH_DAYS, TH_DAYS_SHORT, MILESTONE_LABEL,
    parseDate, hasTime, startOfDay, addDays, daysBetween, dateKey, monthKey,
    fmtDate, fmtTime, fmtMonth, fmtValue, fmtRange, relDays, beYear,
    timeline, getStatus, registrationProgress, nextMilestone,
    computeAlerts, notifyStep, planNotifications, runNotificationCheck, kv,
    fromFsFields, stripInternal, fetchFirestore,
    buildICS, googleCalendarUrl, mapUrl, validate, normalize,
  };
})(typeof self !== 'undefined' ? self : globalThis);
