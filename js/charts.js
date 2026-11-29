// กราฟแบบ HTML/CSS (คมชัดทุกขนาดจอ ตัวอักษรไม่ย่อตาม) พร้อม tooltip และมุมมองตาราง
import { esc } from './ui.js';

function niceMax(v) {
  if (v <= 4) return Math.max(1, v);
  const step = v <= 10 ? 2 : v <= 25 ? 5 : 10;
  return Math.ceil(v / step) * step;
}

/**
 * กราฟแท่งแนวตั้ง (หนึ่งชุดข้อมูล)
 * items: [{ label, sub, value, tip, href, now }]
 */
export function columnChart(items, { title, unit = 'รายการ' } = {}) {
  const maxV = Math.max(0, ...items.map((i) => i.value));
  const top = niceMax(maxV);
  const step = top <= 4 ? 1 : top / 4;
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  const maxIdx = items.findIndex((i) => i.value === maxV && maxV > 0);

  const grid = ticks.map((v) => `<span class="${v === 0 ? 'base' : ''}" style="bottom:${(v / top) * 100}%"><em>${v}</em></span>`).join('');
  const cols = items.map((it, idx) => {
    const h = top ? (it.value / top) * 100 : 0;
    const cap = idx === maxIdx ? `<span class="cap" style="bottom:${h}%">${it.value}</span>` : '';
    const tag = it.href ? 'a' : 'span';
    return `<${tag} class="cc-col ${it.now ? 'is-now' : ''}" ${it.href ? `href="${it.href}"` : 'tabindex="0"'}
      data-tip="${esc(it.tip)}" aria-label="${esc(it.tip)}">
      <span class="cc-bar" style="height:${h}%"></span>${cap}</${tag}>`;
  }).join('');
  const xs = items.map((it) => `<span class="${it.now ? 'is-now' : ''}">${esc(it.label)}${it.sub ? `<b>${esc(it.sub)}</b>` : ''}</span>`).join('');
  const rows = items.map((it) => `<tr><td>${esc(it.full || it.label)}</td><td class="num">${it.value}</td></tr>`).join('');

  return `<div class="colchart" role="group" aria-label="${esc(title || '')}">
      <div class="cc-plot"><div class="cc-grid">${grid}</div><div class="cc-cols">${cols}</div></div>
      <div class="cc-x" aria-hidden="true">${xs}</div>
    </div>
    <details class="table-view"><summary>ดูเป็นตาราง</summary>
      <div class="table-wrap"><table class="data"><thead><tr><th>เดือน</th><th class="num">จำนวน (${esc(unit)})</th></tr></thead><tbody>${rows}</tbody></table></div>
    </details>`;
}

/**
 * แถบแนวนอนเรียงลำดับ — สีตามชนิดการแข่งขัน (สีคงที่ต่อชนิด) พร้อมชื่อกำกับเสมอ
 * items: [{ label, slot, value, href }]
 */
export function barList(items, { title, unit = 'รายการ' } = {}) {
  const maxV = Math.max(1, ...items.map((i) => i.value));
  const lis = items.map((it) => `<li data-tip="${esc(`${it.label}: ${it.value} ${unit}`)}">
      <span class="bl-label"><i class="dot c-${it.slot}" aria-hidden="true"></i><span>${it.href ? `<a href="${it.href}">${esc(it.label)}</a>` : esc(it.label)}</span></span>
      <span class="bl-track" aria-hidden="true"><span class="bl-bar c-${it.slot}" style="width:${(it.value / maxV) * 100}%"></span></span>
      <span class="bl-val">${it.value}</span>
    </li>`).join('');
  return `<ul class="barlist" aria-label="${esc(title || '')}">${lis}</ul>`;
}
