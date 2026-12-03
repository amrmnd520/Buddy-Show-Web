// Team workspace (buddyshop.mn/team) — separate from the product admin.
// Staff sign in with their admin name and password and share:
//   brand   — a supplier: contact, terms, catalogue / order-sheet files
//   order   — a supplier order, from a staff suggestion to «arrived»
//   request — something a customer asked for that we do not have (who to call when it arrives)
//   post    — a planned social-media post on the calendar
//   note    — a short notice for the whole team
// Everything is one small D1 table of JSON documents plus a change log; files live in R2 under
// team/ and are only ever served to a signed-in member (never through the public /img/ route).

const KINDS = {
  brand: ['active'],
  order: ['suggested', 'approved', 'ordered', 'shipping', 'arrived', 'rejected'],
  request: ['new', 'ordered', 'arrived', 'notified', 'cancelled'],
  post: ['idea', 'ready', 'posted'],
  note: ['active'],
};
const MAX_DOC = 40 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
const FILE_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/csv': 'csv',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
let ready = false;

async function ensure(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS team_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL,
      created_by TEXT, created_at TEXT, updated_by TEXT, updated_at TEXT, deleted INTEGER DEFAULT 0)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS team_items_kind ON team_items(kind, deleted)'),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS team_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, ts TEXT NOT NULL, by TEXT, text TEXT)`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS team_log_item ON team_log(item_id)'),
  ]);
  ready = true;
}

// Owners approve or reject order suggestions and may delete anything. TEAM_OWNERS = "name,name".
export const owners = (env) => String(env.TEAM_OWNERS || 'amarmend').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const isOwner = (env, user) => owners(env).includes(String(user).toLowerCase());

const row = (r) => ({
  id: r.id, kind: r.kind, status: r.status, data: JSON.parse(r.data || '{}'),
  createdBy: r.created_by, createdAt: r.created_at, updatedBy: r.updated_by, updatedAt: r.updated_at,
});
const STATUS_MN = {
  suggested: 'Санал', approved: 'Батлагдсан', ordered: 'Захиалсан', shipping: 'Замд яваа', arrived: 'Ирсэн', rejected: 'Татгалзсан',
  new: 'Шинэ', notified: 'Үйлчлүүлэгчид хэлсэн', cancelled: 'Цуцалсан', idea: 'Санаа', ready: 'Бэлэн', posted: 'Нийтэлсэн', active: 'Идэвхтэй',
};

export async function teamAll(env, user) {
  await ensure(env);
  const [items, log] = await Promise.all([
    env.DB.prepare('SELECT * FROM team_items WHERE deleted = 0 ORDER BY id DESC LIMIT 3000').all(),
    env.DB.prepare('SELECT l.* FROM team_log l JOIN team_items i ON i.id = l.item_id WHERE i.deleted = 0 ORDER BY l.id DESC LIMIT 1500').all(),
  ]);
  return {
    user, owner: isOwner(env, user), owners: owners(env),
    items: (items.results || []).map(row),
    log: (log.results || []).map((l) => ({ id: l.id, item: l.item_id, ts: l.ts, by: l.by, text: l.text })),
  };
}

function clean(kind, body) {
  if (!KINDS[kind]) return [null, 'Төрөл буруу'];
  const data = body && typeof body.data === 'object' && body.data && !Array.isArray(body.data) ? body.data : null;
  if (!data) return [null, 'Мэдээлэл хоосон'];
  const text = JSON.stringify(data);
  if (text.length > MAX_DOC) return [null, 'Мэдээлэл хэт урт байна'];
  return [text, null];
}

export async function teamCreate(env, user, body, notify) {
  await ensure(env);
  const kind = String((body && body.kind) || '');
  const [text, err] = clean(kind, body);
  if (err) return [400, { error: err }];
  let status = String(body.status || KINDS[kind][0]);
  if (!KINDS[kind].includes(status)) status = KINDS[kind][0];
  // a member's order always starts as a suggestion; only an owner can file it further along
  if (kind === 'order' && !isOwner(env, user)) status = 'suggested';
  const now = new Date().toISOString();
  const r = await env.DB.prepare('INSERT INTO team_items (kind, status, data, created_by, created_at, updated_by, updated_at) VALUES (?1,?2,?3,?4,?5,?4,?5)')
    .bind(kind, status, text, user, now).run();
  const id = r.meta.last_row_id;
  await env.DB.prepare('INSERT INTO team_log (item_id, ts, by, text) VALUES (?1,?2,?3,?4)').bind(id, now, user, 'Үүсгэсэн').run();
  const d = JSON.parse(text);
  if (notify && kind === 'order' && status === 'suggested') {
    const lines = (d.items || []).slice(0, 8).map((i) => `• ${i.name}${i.qty ? ' × ' + i.qty : ''}`).join('\n');
    await notify(env, `🧾 Захиалгын санал — ${user}\n${d.brand ? d.brand + ' · ' : ''}${d.title || ''}\n${lines}${d.reason ? '\nШалтгаан: ' + d.reason : ''}\nhttps://buddyshop.mn/team#orders`).catch(() => {});
  }
  if (notify && kind === 'request') {
    await notify(env, `🙋 Үйлчлүүлэгчийн хүсэлт — ${user}\n${d.item || ''}${d.qty ? ' × ' + d.qty : ''}${d.brand ? ' (' + d.brand + ')' : ''}\nhttps://buddyshop.mn/team#requests`).catch(() => {});
  }
  const saved = await env.DB.prepare('SELECT * FROM team_items WHERE id = ?1').bind(id).first();
  return [200, { ok: true, item: row(saved) }];
}

export async function teamUpdate(env, user, id, body, notify) {
  await ensure(env);
  const cur = await env.DB.prepare('SELECT * FROM team_items WHERE id = ?1 AND deleted = 0').bind(id).first();
  if (!cur) return [404, { error: 'Олдсонгүй' }];
  const owner = isOwner(env, user);
  let status = cur.status, text = cur.data;
  const notes = [];
  if (body && body.data !== undefined) {
    // a suggestion can be edited by its author until it is approved; after that, and for other people's, an owner
    if (cur.kind === 'order' && !owner && !(cur.created_by === user && cur.status === 'suggested')) return [403, { error: 'Энэ захиалгыг зөвхөн эзэмшигч засна' }];
    const [t, err] = clean(cur.kind, body);
    if (err) return [400, { error: err }];
    if (t !== text) { text = t; notes.push('Засварласан'); }
  }
  if (body && body.status !== undefined && body.status !== cur.status) {
    const s = String(body.status);
    if (!KINDS[cur.kind].includes(s)) return [400, { error: 'Төлөв буруу' }];
    if (cur.kind === 'order' && !owner) return [403, { error: 'Захиалгын төлөвийг зөвхөн эзэмшигч өөрчилнө' }];
    status = s; notes.push(`Төлөв: ${STATUS_MN[cur.status] || cur.status} → ${STATUS_MN[s] || s}`);
  }
  const comment = String((body && body.comment) || '').trim().slice(0, 1000);
  if (comment) notes.push('💬 ' + comment);
  if (!notes.length) return [200, { ok: true, item: row(cur) }];
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE team_items SET status = ?1, data = ?2, updated_by = ?3, updated_at = ?4 WHERE id = ?5').bind(status, text, user, now, id),
    ...notes.map((n) => env.DB.prepare('INSERT INTO team_log (item_id, ts, by, text) VALUES (?1,?2,?3,?4)').bind(id, now, user, n)),
  ]);
  if (notify && cur.kind === 'order' && status !== cur.status) {
    const d = JSON.parse(text);
    await notify(env, `📦 Захиалга #${id} ${d.brand ? d.brand + ' ' : ''}— ${STATUS_MN[status]} (${user})\nhttps://buddyshop.mn/team#orders`).catch(() => {});
  }
  const saved = await env.DB.prepare('SELECT * FROM team_items WHERE id = ?1').bind(id).first();
  return [200, { ok: true, item: row(saved) }];
}

export async function teamDelete(env, user, id) {
  await ensure(env);
  const cur = await env.DB.prepare('SELECT * FROM team_items WHERE id = ?1 AND deleted = 0').bind(id).first();
  if (!cur) return [404, { error: 'Олдсонгүй' }];
  const own = cur.created_by === user && (cur.kind !== 'order' || cur.status === 'suggested') && cur.kind !== 'brand';
  if (!isOwner(env, user) && !own) return [403, { error: 'Зөвхөн эзэмшигч устгана' }];
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE team_items SET deleted = 1, updated_by = ?1, updated_at = ?2 WHERE id = ?3').bind(user, now, id),
    env.DB.prepare('INSERT INTO team_log (item_id, ts, by, text) VALUES (?1,?2,?3,?4)').bind(id, now, user, 'Устгасан'),
  ]);
  return [200, { ok: true }];
}

// ---------- files (catalogues, order sheets, post pictures) ----------
export async function teamUpload(request, env, user, url) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = FILE_TYPES[type];
  if (!ext) return [415, { error: 'PDF, Excel, Word, CSV эсвэл зураг оруулна уу' }];
  const body = await request.arrayBuffer();
  if (!body.byteLength) return [400, { error: 'Файл хоосон байна' }];
  if (body.byteLength > MAX_FILE) return [413, { error: 'Файл 25MB-аас их байна' }];
  const name = cleanName(url.searchParams.get('name'));
  const key = `team/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  await env.IMAGES.put(key, body, { httpMetadata: { contentType: type }, customMetadata: { by: user, name: encodeURIComponent(name) } });
  return [200, { ok: true, file: { key, name, size: body.byteLength, type, by: user, at: new Date().toISOString() } }];
}

// Big files (catalogues are often 50–300 MB) go up in pieces: a Worker request body is capped at
// 100 MB, so the page cuts the file into 10 MB parts and R2 joins them (multipart upload).
const MAX_BIG = 600 * 1024 * 1024;
const KEY_RE = /^team\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/;
const cleanName = (n) => String(n || 'file').replace(/[\\/\u0000-\u001f]/g, ' ').trim().slice(0, 120) || 'file';

export async function teamUploadStart(env, user, body) {
  const type = String((body && body.type) || '').toLowerCase(), ext = FILE_TYPES[type];
  if (!ext) return [415, { error: 'PDF, Excel, Word, CSV эсвэл зураг оруулна уу' }];
  const size = Number(body.size) || 0;
  if (size <= 0) return [400, { error: 'Файл хоосон байна' }];
  if (size > MAX_BIG) return [413, { error: 'Файл 600MB-аас их байна' }];
  const name = cleanName(body.name);
  const key = `team/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  const mp = await env.IMAGES.createMultipartUpload(key, { httpMetadata: { contentType: type }, customMetadata: { by: user, name: encodeURIComponent(name) } });
  return [200, { ok: true, key, uploadId: mp.uploadId, partSize: 10 * 1024 * 1024 }];
}
export async function teamUploadPart(request, env, url) {
  const key = url.searchParams.get('key'), uploadId = url.searchParams.get('uploadId'), n = Number(url.searchParams.get('part'));
  if (!KEY_RE.test(String(key)) || !uploadId || !(n >= 1 && n <= 1000)) return [400, { error: 'Хүсэлт буруу' }];
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > 30 * 1024 * 1024) return [400, { error: 'Хэсгийн хэмжээ буруу' }];
  const part = await env.IMAGES.resumeMultipartUpload(key, uploadId).uploadPart(n, body);
  return [200, { ok: true, part: { partNumber: part.partNumber, etag: part.etag } }];
}
export async function teamUploadDone(env, user, body) {
  const key = String((body && body.key) || ''), parts = Array.isArray(body.parts) ? body.parts : [];
  if (!KEY_RE.test(key) || !body.uploadId || !parts.length) return [400, { error: 'Хүсэлт буруу' }];
  const obj = await env.IMAGES.resumeMultipartUpload(key, String(body.uploadId))
    .complete(parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) })).sort((a, b) => a.partNumber - b.partNumber));
  return [200, { ok: true, file: { key, name: cleanName(body.name), size: obj.size, type: String(body.type || ''), by: user, at: new Date().toISOString() } }];
}

// A member asks for a link (signed, good for 20 minutes) and the browser opens it directly, so a
// 300 MB catalogue streams into the PDF viewer instead of being loaded into the page first.
const te = new TextEncoder();
async function sign(env, text) {
  const k = await crypto.subtle.importKey('raw', te.encode(env.TOKEN_SECRET || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function teamFileLink(env, key, origin) {
  if (!KEY_RE.test(String(key || '')) || !env.TOKEN_SECRET) return [400, { error: 'Файл буруу' }];
  if (!(await env.IMAGES.head(key))) return [404, { error: 'Файл олдсонгүй' }];
  const e = Date.now() + 20 * 60e3;
  return [200, { url: `${origin}/team-file/${key}?e=${e}&s=${await sign(env, `teamfile:${key}:${e}`)}` }];
}
export async function teamFilePublic(request, env, key, url) {
  const e = Number(url.searchParams.get('e')), s = String(url.searchParams.get('s') || '');
  if (!KEY_RE.test(String(key || '')) || !env.TOKEN_SECRET || !(e > Date.now())) return null;
  const want = await sign(env, `teamfile:${key}:${e}`);
  if (s.length !== want.length) return null;
  let diff = 0; for (let i = 0; i < s.length; i++) diff |= s.charCodeAt(i) ^ want.charCodeAt(i);
  if (diff) return null;
  return teamFile(env, key, request);
}

export async function teamFile(env, key, request) {
  if (!KEY_RE.test(String(key || ''))) return null;
  const ranged = !!(request && request.headers.get('range'));
  const obj = await env.IMAGES.get(key, ranged ? { range: request.headers } : undefined);
  if (!obj) return null;
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  let name = 'file';
  try { name = decodeURIComponent((obj.customMetadata && obj.customMetadata.name) || 'file'); } catch { /* keep default */ }
  headers.set('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
  headers.set('cache-control', 'private, no-store');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('accept-ranges', 'bytes');
  if (ranged && obj.range && obj.range.length != null) {
    const off = obj.range.offset || 0;
    headers.set('content-range', `bytes ${off}-${off + obj.range.length - 1}/${obj.size}`);
    headers.set('content-length', String(obj.range.length));
    return new Response(obj.body, { status: 206, headers });
  }
  headers.set('content-length', String(obj.size));
  return new Response(obj.body, { headers });
}

// ---------- running low: sold in the last 90 days and (nearly) out ----------
// Built from the daily best-seller file, so something that sits at 0 and has not sold for months
// is not listed — only what customers are actually buying.
export async function teamLow(env, getTop) {
  const top = await getTop(env);
  const items = (top.items || [])
    .filter((g) => g.sold > 0 && g.qty <= Math.max(1, Math.round(g.sold / 6)))   // under ~two weeks of sales left
    .map((g) => ({ name: g.name, codes: g.codes, categ: g.categ, sold: g.sold, qty: g.qty, price: g.price }))
    .sort((a, b) => (a.qty === 0) === (b.qty === 0) ? b.sold - a.sold : (a.qty === 0 ? -1 : 1))
    .slice(0, 200);
  return { updatedAt: top.updatedAt, days: top.days || 90, items };
}
