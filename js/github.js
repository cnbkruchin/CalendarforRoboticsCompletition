// เชื่อมต่อ GitHub Contents API เพื่ออ่าน/บันทึกไฟล์ข้อมูลใน repository
const API = 'https://api.github.com';
const CFG_KEY = 'robocal.github';
const TOKEN_KEY = 'robocal.github.token';

// ค่าเริ่มต้น: เดาจาก URL ของ GitHub Pages (https://<owner>.github.io/<repo>/)
export function defaultConfig() {
  // ค่าเริ่มต้นของโปรเจกต์นี้ (แก้ได้ในหน้า "จัดการข้อมูล")
  const cfg = { owner: 'cnbkruchin', repo: 'CalendarforRoboticsCompletition', branch: '', path: 'data/competitions.json' };
  const host = location.hostname;
  if (host.endsWith('.github.io')) {
    cfg.owner = host.replace('.github.io', '');
    const seg = location.pathname.split('/').filter(Boolean)[0];
    cfg.repo = seg && !seg.includes('.') ? seg : `${cfg.owner}.github.io`;
  }
  return cfg;
}

export function loadConfig() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch (e) { /* ignore */ }
  const cfg = { ...defaultConfig(), ...saved };
  let token = '';
  try { token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { /* ignore */ }
  let remember = false;
  try { remember = !!localStorage.getItem(TOKEN_KEY); } catch (e) { /* ignore */ }
  return { ...cfg, token, remember };
}

export function saveConfig({ owner, repo, branch, path, token, remember }) {
  try {
    localStorage.setItem(CFG_KEY, JSON.stringify({ owner, repo, branch, path }));
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
    if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  } catch (e) { /* ignore */ }
}

export function forgetToken() {
  try { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
}

function b64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function utf8ToB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function call(cfg, method, url, body) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' });
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok) {
    const msg = {
      401: 'โทเค็นไม่ถูกต้องหรือหมดอายุ',
      403: 'โทเค็นไม่มีสิทธิ์ (ต้องการสิทธิ์ Contents: Read and write) หรือถูกจำกัดอัตราการเรียกใช้',
      404: 'ไม่พบ repository / branch / ไฟล์ — ตรวจสอบชื่อ หรือสิทธิ์การเข้าถึงของโทเค็น',
      409: 'ไฟล์บน GitHub ถูกแก้ไขโดยผู้อื่นหลังจากที่คุณโหลด — โปรดโหลดข้อมูลใหม่แล้วแก้ไขอีกครั้ง',
      422: 'ข้อมูลที่ส่งไม่ถูกต้อง (อาจเป็นเพราะ branch ไม่ถูกต้อง)',
    }[res.status] || `เกิดข้อผิดพลาด (HTTP ${res.status})`;
    const err = new Error(`${msg}${json && json.message ? ` — ${json.message}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

const contentsUrl = (cfg) => `${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${cfg.path.split('/').map(encodeURIComponent).join('/')}`;

export async function fetchFile(cfg) {
  const json = await call(cfg, 'GET', `${contentsUrl(cfg)}${cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : ''}`);
  let text;
  if (json.content) text = b64ToUtf8(json.content);
  else if (json.download_url) text = await (await fetch(json.download_url, { cache: 'no-store' })).text();
  else throw new Error('อ่านไฟล์ไม่ได้');
  return { sha: json.sha, data: JSON.parse(text), htmlUrl: json.html_url };
}

export async function saveFile(cfg, data, sha, message) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const body = { message, content: utf8ToB64(text) };
  if (cfg.branch) body.branch = cfg.branch; // ว่าง = default branch ของ repository
  if (sha) body.sha = sha;
  const json = await call(cfg, 'PUT', contentsUrl(cfg), body);
  return { sha: json.content.sha, commitUrl: json.commit.html_url };
}

// เขียนไฟล์ข้อความอื่น (เช่น calendar.ics) — ดึง sha ล่าสุดก่อนเขียนทับ
export async function saveTextFile(cfg, path, text, message) {
  const target = { ...cfg, path };
  let sha;
  try {
    const cur = await call(target, 'GET', `${contentsUrl(target)}${cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : ''}`);
    sha = cur.sha;
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  const body = { message, content: utf8ToB64(text) };
  if (cfg.branch) body.branch = cfg.branch;
  if (sha) body.sha = sha;
  await call(target, 'PUT', contentsUrl(target), body);
}

// URL ของเว็บบน GitHub Pages (ใช้ใส่ลิงก์ในไฟล์ปฏิทิน)
export function pagesUrl(cfg) {
  if (location.hostname.endsWith('.github.io')) return location.href.split('#')[0].replace(/index\.html$/, '');
  const owner = cfg.owner.toLowerCase();
  return cfg.repo.toLowerCase() === `${owner}.github.io` ? `https://${owner}.github.io/` : `https://${owner}.github.io/${cfg.repo}/`;
}
