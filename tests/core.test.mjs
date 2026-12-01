// ทดสอบตรรกะหลัก: node --test tests/   (ตั้ง TZ=Asia/Bangkok ผ่าน npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import C from '../scripts/load-core.mjs';

const comp = (over = {}) => ({
  id: 'x', name: 'Test Cup',
  registration: { open: '2026-11-01', close: '2026-12-02' },
  event: { start: '2026-12-19', end: '2026-12-20' },
  categories: [{ name: 'Sumo', type: 'sumo' }],
  ...over,
});
const at = (s) => C.parseDate(s);

test('parseDate: วันที่ล้วนและวันที่พร้อมเวลา', () => {
  assert.equal(C.parseDate('2026-12-02').getHours(), 0);
  assert.equal(C.parseDate('2026-12-02', true).getHours(), 23);
  const t = C.parseDate('2026-11-30T17:00');
  assert.equal(t.getHours(), 17);
  assert.equal(C.parseDate('bad'), null);
});

test('fmtDate ใช้ปี พ.ศ. และเดือนไทย', () => {
  assert.equal(C.fmtDate(at('2026-12-19')), '19 ธ.ค. 2569');
  assert.equal(C.fmtRange(at('2026-12-19'), at('2026-12-20')), '19–20 ธ.ค. 2569');
  assert.equal(C.fmtRange(at('2027-01-30'), at('2027-02-01')), '30 ม.ค. – 1 ก.พ. 2570');
});

test('getStatus ครอบคลุมทุกช่วงเวลา', () => {
  const c = comp();
  assert.equal(C.getStatus(c, at('2026-10-20')).key, 'soon');
  assert.equal(C.getStatus(c, at('2026-11-10')).key, 'open');
  const closing = C.getStatus(c, at('2026-11-29'));
  assert.equal(closing.key, 'closing');
  assert.equal(closing.days, 3);
  assert.equal(C.getStatus(c, C.parseDate('2026-12-02T23:30')).key, 'closing'); // ยังไม่หมดวัน
  assert.equal(C.getStatus(c, at('2026-12-03')).key, 'closed');
  assert.equal(C.getStatus(c, C.parseDate('2026-12-20T12:00')).key, 'ongoing');
  assert.equal(C.getStatus(c, at('2026-12-21')).key, 'finished');
  assert.equal(C.getStatus(comp({ status: 'cancelled' }), at('2026-11-10')).key, 'cancelled');
  assert.equal(C.getStatus(comp({ registration: {} }), at('2026-11-10')).key, 'upcoming');
});

test('เวลาปิดรับสมัครที่ระบุชั่วโมง', () => {
  const c = comp({ registration: { open: '2026-11-01', close: '2026-11-30T17:00' } });
  assert.equal(C.getStatus(c, C.parseDate('2026-11-30T16:59')).key, 'closing');
  assert.equal(C.getStatus(c, C.parseDate('2026-11-30T17:01')).key, 'closed');
});

test('computeAlerts: ใกล้ปิดรับ, เลยกำหนด, วันแข่ง', () => {
  const now = at('2026-11-29');
  const list = [
    comp({ id: 'a' }),
    comp({ id: 'b', registration: { open: '2026-10-01', close: '2026-11-27' }, event: { start: '2026-12-05' } }),
    comp({ id: 'c', registration: { close: '2026-11-30' } }),
    comp({ id: 'd', status: 'cancelled' }),
  ];
  const alerts = C.computeAlerts(list, now);
  const find = (id, kind) => alerts.find((x) => x.comp.id === id && x.kind === kind);
  assert.equal(find('a', 'reg-close').level, 'serious');
  assert.equal(find('a', 'reg-close').days, 3);
  assert.equal(find('b', 'reg-closed').level, 'overdue');
  assert.equal(find('b', 'event').days, 6);
  assert.equal(find('c', 'reg-close').level, 'critical');
  assert.equal(find('c', 'reg-close').title, 'ปิดรับสมัครพรุ่งนี้');
  assert.ok(!alerts.some((x) => x.comp.id === 'd'));
  assert.equal(alerts[0].level, 'critical'); // เรียงตามความเร่งด่วน
});

test('notifyStep: เลือกขั้นการแจ้งเตือนที่เล็กที่สุดที่ผ่านมาแล้ว', () => {
  const s = { leadDays: [7, 3, 1, 0] };
  assert.equal(C.notifyStep({ kind: 'reg-close', days: 2 }, s), 'd3');
  assert.equal(C.notifyStep({ kind: 'reg-close', days: 0 }, s), 'd0');
  assert.equal(C.notifyStep({ kind: 'reg-close', days: 10 }, s), null);
  assert.equal(C.notifyStep({ kind: 'reg-closed', days: -1 }, s), 'overdue');
  assert.equal(C.notifyStep({ kind: 'reg-closed', days: -5 }, s), null);
  assert.equal(C.notifyStep({ kind: 'reg-open', days: 0 }, { ...s, notifyOpen: false }), null);
});

test('runNotificationCheck ไม่แจ้งซ้ำ', async () => {
  await C.kv.set('settings', { enabled: true, scope: 'all', leadDays: [7, 3, 1, 0] });
  await C.kv.set('notified', {});
  const shown = [];
  const show = async (title) => { shown.push(title); };
  const list = [comp({ id: 'a' })];
  const n1 = await C.runNotificationCheck(list, show, at('2026-11-29'));
  const n2 = await C.runNotificationCheck(list, show, C.parseDate('2026-11-29T18:00'));
  assert.equal(n1, 1);
  assert.equal(n2, 0);
  assert.match(shown[0], /อีก 3 วันปิดรับสมัคร · Test Cup/);
  const n3 = await C.runNotificationCheck(list, show, at('2026-12-01')); // ขั้นถัดไป (1 วัน)
  assert.equal(n3, 1);
});

test('buildICS: มี VEVENT, VALARM, พับบรรทัดตาม 75 ไบต์', () => {
  const ics = C.buildICS([comp()], { now: new Date(Date.UTC(2026, 10, 29)) });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
  assert.match(ics, /DTSTART;VALUE=DATE:20261219/);
  assert.match(ics, /DTEND;VALUE=DATE:20261221/);
  assert.match(ics, /BEGIN:VALARM/);
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `บรรทัดยาวเกิน: ${line}`);
});

test('validate: ไฟล์ข้อมูลจริงผ่าน และจับข้อผิดพลาดได้', () => {
  const data = JSON.parse(readFileSync(new URL('../data/competitions.json', import.meta.url)));
  assert.deepEqual(C.validate(data).errors, []);
  const bad = C.validate({ competitions: [{ id: 'Bad ID', name: '', event: {}, registration: { open: '2026-12-10', close: '2026-12-01' } }] });
  assert.ok(bad.errors.length >= 3);
});

test('planNotifications: ฟังก์ชันบริสุทธิ์ที่ใช้ร่วมกับเซิร์ฟเวอร์', () => {
  const list = [comp({ id: 'a' }), comp({ id: 'b', registration: { close: '2026-11-30' } })];
  const now = at('2026-11-29');
  const all = C.planNotifications(list, { settings: { leadDays: [7, 3, 1, 0] }, now });
  assert.equal(all.count, 2);
  assert.match(all.items[0].title, /ปิดรับสมัครพรุ่งนี้/);
  assert.equal(all.items[0].url, './#/event/b');
  assert.ok(all.log['b|reg-close|d1']);
  const again = C.planNotifications(list, { settings: { leadDays: [7, 3, 1, 0] }, log: all.log, now });
  assert.equal(again.count, 0);
  const fav = C.planNotifications(list, { settings: { scope: 'followed' }, followed: ['a'], now });
  assert.deepEqual(fav.items.map((i) => i.key), ['a|reg-close|d3']);
  const many = Array.from({ length: 6 }, (_, i) => comp({ id: `m${i}`, registration: { close: '2026-11-30' } }));
  const capped = C.planNotifications(many, { now });
  assert.equal(capped.items.length, 5); // 4 รายการ + สรุป
  assert.match(capped.items[4].title, /อีก 2 รายการ/);
});

test('runNotificationCheck ไม่แจ้งในเครื่องเมื่อรับ push จากเซิร์ฟเวอร์', async () => {
  await C.kv.set('settings', { enabled: true, push: true });
  await C.kv.set('notified', {});
  let shown = 0;
  const n = await C.runNotificationCheck([comp({ id: 'p' })], async () => { shown++; }, at('2026-11-29'));
  assert.equal(n, 0);
  assert.equal(shown, 0);
});

test('fromFsFields แปลงข้อมูล Firestore REST เป็น object ปกติ', () => {
  const fields = {
    name: { stringValue: 'Cup' },
    sample: { booleanValue: true },
    n: { integerValue: '3' },
    event: { mapValue: { fields: { start: { stringValue: '2026-12-19' } } } },
    categories: { arrayValue: { values: [{ mapValue: { fields: { name: { stringValue: 'Sumo' }, type: { stringValue: 'sumo' } } } }] } },
    empty: { arrayValue: {} },
    updatedAt: { timestampValue: '2026-11-30T01:00:00Z' },
  };
  const o = C.stripInternal(C.fromFsFields(fields));
  assert.deepEqual(o, { name: 'Cup', sample: true, n: 3, event: { start: '2026-12-19' }, categories: [{ name: 'Sumo', type: 'sumo' }], empty: [] });
});

test('เอกสารแนบ: ตรวจความถูกต้อง เรียงลำดับ และแปลงลิงก์', () => {
  const ok = C.validate({ competitions: [comp({ documents: [
    { type: 'schedule', title: 'กำหนดการ', url: 'https://example.com/s.pdf' },
    { type: 'rules', title: 'กติกา', url: 'docs/rules.pdf', category: 'Sumo' },
  ] })] });
  assert.deepEqual(ok.errors, []);
  const bad = C.validate({ competitions: [comp({ documents: [
    { type: 'rules', title: 'ไม่มีลิงก์' },
    { type: 'nope', url: 'https://x/a.pdf' },
    { type: 'rules', url: 'javascript:alert(1)' },
    { type: 'field', url: 'ftp://x/a.pdf' },
  ] })] });
  assert.equal(bad.errors.length, 4);
  const warn = C.validate({ competitions: [comp({ documents: [{ type: 'rules', title: 'x', url: 'https://x/a.pdf', category: 'ไม่มีประเภทนี้' }] })] });
  assert.equal(warn.errors.length, 0);
  assert.ok(warn.warnings.some((w) => w.includes('ไม่มีในรายการ')));

  const c = comp({ documents: [{ type: 'other', url: 'https://x/o.pdf' }, { type: 'schedule', url: 'https://x/s.pdf' }, { type: 'rules', url: 'https://x/r.pdf' }, { title: 'no url' }] });
  assert.deepEqual(C.docsOf(c).map((d) => d.type), ['rules', 'schedule', 'other']);
  assert.equal(C.docUrl('docs/a.pdf', 'https://u.github.io/repo/'), 'https://u.github.io/repo/docs/a.pdf');
  assert.equal(C.docUrl('https://drive.google.com/file/d/x/view', 'https://u.github.io/repo/'), 'https://drive.google.com/file/d/x/view');
  assert.equal(C.fmtBytes(63849), '62 KB');
  assert.equal(C.fmtBytes(5 * 1024 * 1024), '5.0 MB');
});

test('ไฟล์ปฏิทิน .ics มีลิงก์เอกสารในรายละเอียด', () => {
  const ics = C.buildICS([comp({ documents: [{ type: 'rules', title: 'กติกา', url: 'docs/r.pdf', category: 'Sumo' }] })], { siteUrl: 'https://u.github.io/repo/' })
    .replace(/\r\n /g, '');
  assert.match(ics, /กติกา \(Sumo\): https:\/\/u\.github\.io\/repo\/docs\/r\.pdf/);
});
