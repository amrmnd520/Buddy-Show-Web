/* Buddy Shop team workspace — buddyshop.mn/team (server: buddy-shop-api/src/team.js).
   Members sign in with their admin name and password. Sections:
   home · brands (catalogue, order sheet, orders) · supplier orders · running low (from the ERP) ·
   customer requests · social-media calendar. Every item is a JSON document on the server. */
(() => {
  const API = String(window.BUDDY_API || '').replace(/\/+$/, '');
  const TOKEN_KEY = 'buddyshop_api_token';           // the same sign-in as the admin page
  const app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } };
  const S = { user: '', owner: false, items: [], log: [], low: null, view: 'home', filter: {}, month: null };

  const ST = {
    suggested: 'Санал', approved: 'Батлагдсан', ordered: 'Захиалсан', shipping: 'Замд яваа', arrived: 'Ирсэн', rejected: 'Татгалзсан',
    new: 'Шинэ', notified: 'Хэлсэн', cancelled: 'Цуцалсан', idea: 'Санаа', ready: 'Бэлэн', posted: 'Нийтэлсэн',
  };
  const ORDER_FLOW = ['suggested', 'approved', 'ordered', 'shipping', 'arrived'];
  const REQ_FLOW = ['new', 'ordered', 'arrived', 'notified'];
  const FILE_KIND = { catalogue: 'Каталог', sheet: 'Захиалгын маягт', price: 'Үнийн жагсаалт', other: 'Бусад' };
  const NAV = [['home', '⌂', 'Тойм'], ['brands', '🏷', 'Брэнд'], ['orders', '📦', 'Захиалга'], ['low', '📉', 'Дуусаж буй'], ['requests', '🙋', 'Хүсэлт'], ['social', '📅', 'Сошиал']];

  const of = kind => S.items.filter(i => i.kind === kind);
  const byId = id => S.items.find(i => i.id === Number(id));
  const pill = s => `<span class="pill ${esc(s)}">${esc(ST[s] || s)}</span>`;
  const day = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? esc(iso) : d.toLocaleDateString('mn-MN', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' }); };
  const when = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('mn-MN', { timeZone: 'Asia/Ulaanbaatar', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const brandNames = () => [...new Set([...of('brand').map(b => b.data.name), ...(window.BUDDY_CATALOG || []).map(p => p.brand)].filter(Boolean))].sort((a, b) => a.localeCompare(b));

  function toast(text, bad) { const m = document.createElement('div'); m.className = 'msg' + (bad ? ' bad' : ''); m.textContent = text; document.body.appendChild(m); setTimeout(() => m.remove(), bad ? 4500 : 2200); }

  async function api(path, opts = {}) {
    const res = await fetch(API + path, { ...opts, headers: { authorization: 'Bearer ' + token(), ...(opts.body && !(opts.body instanceof Blob) ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) } });
    if (res.status === 401) { try { localStorage.removeItem(TOKEN_KEY); } catch (e) {} loginView(); throw new Error('Дахин нэвтэрнэ үү'); }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error === 'Not found' ? 'Сервер шинэчлэгдээгүй байна (worker deploy хийх хэрэгтэй)' : (d.error || res.status));
    return d;
  }
  const upsert = item => { const i = S.items.findIndex(x => x.id === item.id); if (i < 0) S.items.unshift(item); else S.items[i] = item; };
  async function create(kind, data, status) { const d = await api('/api/team/items', { method: 'POST', body: JSON.stringify({ kind, data, status }) }); upsert(d.item); S.log.unshift({ item: d.item.id, ts: d.item.createdAt, by: S.user, text: 'Үүсгэсэн' }); return d.item; }
  async function update(id, patch) { const d = await api('/api/team/items/' + id, { method: 'PUT', body: JSON.stringify(patch) }); upsert(d.item); await reloadQuiet(); return d.item; }
  async function remove(id) { await api('/api/team/items/' + id, { method: 'DELETE' }); S.items = S.items.filter(i => i.id !== id); }
  async function reloadQuiet() { try { const d = await api('/api/team'); Object.assign(S, { user: d.user, owner: d.owner, items: d.items, log: d.log }); } catch (e) {} }
  const run = async (fn, okText) => { try { await fn(); if (okText) toast(okText); render(); } catch (e) { toast(e.message, true); } };

  /* ---------- sign in ---------- */
  function loginView(error) {
    app.innerHTML = `<form class="login" id="login"><img src="assets/logo-mark.png" alt=""><h1>Buddy Shop — Баг</h1><p>Admin-ы нэр, нууц үгээрээ нэвтэрнэ</p>
      <label class="f" for="lu">Нэр</label><input id="lu" type="text" autocomplete="username" autocapitalize="none" required>
      <label class="f" for="lp">Нууц үг</label><input id="lp" type="password" autocomplete="current-password" required>
      <div class="err" role="alert">${esc(error || '')}</div><button class="btn" style="width:100%;margin-top:6px">Нэвтрэх</button></form>`;
    document.getElementById('login').onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
      try {
        const res = await fetch(API + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: lu.value, password: lp.value }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || 'Нэвтэрч чадсангүй');
        localStorage.setItem(TOKEN_KEY, d.token); start();
      } catch (err) { loginView(err.message); }
    };
  }

  /* ---------- dialogs ---------- */
  let dlg;
  function modal(title, body, actions) {
    if (!dlg) { dlg = document.createElement('dialog'); document.body.appendChild(dlg); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); }
    dlg.innerHTML = `<div class="dh"><h2>${esc(title)}</h2><button data-close aria-label="Хаах">✕</button></div><div class="db">${body}</div>${actions ? `<div class="df">${actions}</div>` : ''}`;
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
    return dlg;
  }
  const field = (k, label, v, type = 'text', extra = '') => `<label class="f" for="f-${k}">${esc(label)}</label>` + (type === 'textarea'
    ? `<textarea id="f-${k}" data-k="${k}" ${extra}>${esc(v || '')}</textarea>`
    : `<input id="f-${k}" data-k="${k}" type="${type}" value="${esc(v == null ? '' : v)}" ${extra}>`);
  const select = (k, label, v, options) => `<label class="f" for="f-${k}">${esc(label)}</label><select id="f-${k}" data-k="${k}">${options.map(o => { const [val, text] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${String(val) === String(v == null ? '' : v) ? 'selected' : ''}>${esc(text)}</option>`; }).join('')}</select>`;
  const read = root => { const o = {}; root.querySelectorAll('[data-k]').forEach(el => { o[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value.trim(); }); return o; };
  const brandField = v => `<label class="f" for="f-brand">Брэнд</label><input id="f-brand" data-k="brand" type="text" list="dl-brands" value="${esc(v || '')}" placeholder="Жишээ нь: Norfin"><datalist id="dl-brands">${brandNames().map(b => `<option value="${esc(b)}">`).join('')}</datalist>`;
  const logOf = id => { const l = S.log.filter(x => x.item === id).slice(0, 30); return l.length ? `<div class="log">${l.map(x => `<div><b>${esc(x.by || '')}</b> · ${when(x.ts)} — ${esc(x.text)}</div>`).join('')}</div>` : ''; };

  /* ---------- files ---------- */
  async function openFile(f) {
    const w = window.open('', '_blank');           // opened now, while the click is still «fresh» for the browser
    try {
      const d = await api('/api/team/link?key=' + encodeURIComponent(f.key));   // signed link, 20 minutes
      if (w) w.location = d.url; else location.href = d.url;
    } catch (e) { if (w) w.close(); toast(e.message, true); }
  }
  function pickFile(accept) {
    return new Promise(resolve => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '.pdf,.xlsx,.xls,.docx,.csv,image/*'; i.onchange = () => resolve(i.files[0] || null); i.click(); });
  }
  const TYPE_BY_EXT = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', csv: 'text/csv', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
  let progress = null;
  function showProgress(text) {
    if (text == null) { if (progress) progress.remove(); progress = null; return; }
    if (!progress) { progress = document.createElement('div'); progress.className = 'msg'; document.body.appendChild(progress); }
    progress.textContent = text;
  }
  // small files go in one request; big ones (catalogues) in 10 MB parts, each retried if the connection drops
  async function uploadFile(file) {
    const type = file.type || TYPE_BY_EXT[(file.name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
    if (file.size > 600 * 1048576) throw new Error('Файл 600MB-аас их байна');
    try {
      if (file.size <= 8 * 1048576) {
        showProgress('Илгээж байна…');
        const d = await api('/api/team/files?name=' + encodeURIComponent(file.name), { method: 'POST', body: file, headers: { 'content-type': type } });
        return d.file;
      }
      const st = await api('/api/team/files/start', { method: 'POST', body: JSON.stringify({ name: file.name, type, size: file.size }) });
      const n = Math.ceil(file.size / st.partSize), parts = [];
      for (let i = 0; i < n; i++) {
        showProgress(`Илгээж байна… ${Math.round(i / n * 100)}% (${size(file.size)})`);
        const chunk = file.slice(i * st.partSize, Math.min(file.size, (i + 1) * st.partSize));
        let err;
        for (let attempt = 0; attempt < 4; attempt++) {
          try { const d = await api(`/api/team/files/part?key=${encodeURIComponent(st.key)}&uploadId=${encodeURIComponent(st.uploadId)}&part=${i + 1}`, { method: 'PUT', body: chunk, headers: { 'content-type': 'application/octet-stream' } }); parts.push(d.part); err = null; break; }
          catch (e) { err = e; await new Promise(r => setTimeout(r, 1500 * (attempt + 1))); }
        }
        if (err) throw new Error('Илгээлт тасарлаа: ' + err.message);
      }
      showProgress('Хадгалж байна…');
      const d = await api('/api/team/files/done', { method: 'POST', body: JSON.stringify({ key: st.key, uploadId: st.uploadId, parts, name: file.name, type }) });
      return d.file;
    } finally { showProgress(null); }
  }

  /* ---------- shell ---------- */
  const counts = () => ({
    orders: of('order').filter(o => o.status === 'suggested').length,
    requests: of('request').filter(r => r.status === 'new' || r.status === 'arrived').length,
  });
  function shell(inner) {
    const c = counts();
    const btn = ([k, icon, label], bottom) => `<button data-nav="${k}" class="${S.view === k || (S.view === 'brand' && k === 'brands') ? 'on' : ''}">${bottom ? `<i>${icon}</i>` : `<span>${icon}</span>`}${label}${c[k] ? `<span class="n">${c[k]}</span>` : ''}</button>`;
    app.innerHTML = `<header class="top"><img src="assets/logo-mark.png" alt=""><div class="name">BUDDY SHOP<small>БАГИЙН ХЭСЭГ</small></div><span class="sp"></span>
      <a class="shop" href="/">Дэлгүүр ↗</a><span class="who">${esc(S.user)}${S.owner ? ' · эзэмшигч' : ''}</span><button data-out>Гарах</button></header>
      <div class="shell"><nav class="side">${NAV.map(n => btn(n)).join('')}</nav><main>${inner}</main></div>
      <nav class="bottom">${NAV.map(n => btn(n, true)).join('')}</nav>`;
  }
  function go(view, extra) { S.view = view; Object.assign(S, extra || {}); history.replaceState(null, '', '#' + (view === 'brand' ? 'brands' : view)); render(); window.scrollTo(0, 0); }

  /* ---------- home ---------- */
  function homeView() {
    const o = of('order'), r = of('request'), p = of('post'), t = today();
    const week = new Date(Date.now() + 8 * 3600e3 + 7 * 864e5).toISOString().slice(0, 10);
    const stat = (n, label, view, f) => `<div class="stat" data-go="${view}" data-f="${f || ''}"><b>${n}</b><span>${label}</span></div>`;
    const notes = of('note');
    const recent = S.log.slice(0, 14).map(l => { const it = byId(l.item); if (!it) return ''; const name = it.data.title || it.data.name || it.data.item || it.data.text || ''; return `<div><b>${esc(l.by || '')}</b> · ${when(l.ts)} — ${esc({ brand: 'Брэнд', order: 'Захиалга', request: 'Хүсэлт', post: 'Пост', note: 'Зарлал' }[it.kind])} «${esc(String(name).slice(0, 50))}»: ${esc(l.text)}</div>`; }).join('');
    return `<div class="head"><h1>Сайн байна уу, ${esc(S.user)}</h1><span class="sp"></span><button class="btn" data-new="order">+ Захиалгын санал</button><button class="btn ghost" data-new="request">+ Үйлчлүүлэгчийн хүсэлт</button></div>
      <div class="stats">${stat(o.filter(x => x.status === 'suggested').length, 'Хүлээгдэж буй санал', 'orders', 'suggested')}${stat(o.filter(x => ['approved', 'ordered', 'shipping'].includes(x.status)).length, 'Явагдаж буй захиалга', 'orders', 'open')}${stat(r.filter(x => !['notified', 'cancelled'].includes(x.status)).length, 'Нээлттэй хүсэлт', 'requests', '')}${stat(p.filter(x => x.status !== 'posted' && x.data.date >= t && x.data.date <= week).length, 'Энэ 7 хоногийн пост', 'social', '')}${stat(S.low ? S.low.items.length : '…', 'Дуусаж буй бараа', 'low', '')}</div>
      <div class="head"><h2 style="font-size:17px">Зарлал</h2><span class="sp"></span><button class="btn small ghost" data-new="note">+ Зарлал</button></div>
      ${notes.length ? notes.map(n => `<div class="note"><p>${esc(n.data.text)}</p><div class="meta">${esc(n.createdBy)} · ${when(n.createdAt)}${S.owner || n.createdBy === S.user ? ` · <a href="#" data-del="${n.id}">устгах</a>` : ''}</div></div>`).join('') : '<div class="empty">Одоогоор зарлал алга.</div>'}
      <h2 style="font-size:17px;margin:22px 0 4px">Сүүлийн өөрчлөлт</h2><div class="card"><div class="log" style="border:0;margin:0;padding:0">${recent || '<div>Одоогоор бичлэг алга.</div>'}</div></div>`;
  }

  /* ---------- brands ---------- */
  function brandsView() {
    const list = of('brand').sort((a, b) => a.data.name.localeCompare(b.data.name));
    const have = new Set(list.map(b => b.data.name.toLowerCase()));
    const others = brandNames().filter(n => !have.has(n.toLowerCase()) && n !== 'Бусад');
    const card = b => { const f = b.data.files || [], n = of('order').filter(o => (o.data.brand || '').toLowerCase() === b.data.name.toLowerCase() && !['arrived', 'rejected'].includes(o.status)).length;
      return `<div class="card click" data-brand="${b.id}"><h3>${esc(b.data.name)}</h3><div class="meta" style="margin:6px 0 10px">${esc(b.data.contact || 'Холбоо барих хүн бүртгээгүй')}</div><div class="row"><span class="pill">📄 ${f.length} файл</span>${n ? `<span class="pill ordered">📦 ${n} захиалга</span>` : ''}</div></div>`; };
    return `<div class="head"><h1>Брэнд</h1><span class="sp"></span><button class="btn" data-new="brand">+ Брэнд нэмэх</button></div>
      <p class="sub">Брэнд бүрийн каталог, захиалгын маягт, нийлүүлэгчийн мэдээлэл, захиалгууд.</p>
      ${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '<div class="empty">Брэнд нэмээгүй байна. Доорх сайтын брэндүүдээс сонгож эхлээрэй.</div>'}
      ${others.length ? `<h2 style="font-size:15px;margin:24px 0 10px;color:var(--muted)">Сайт дээрх бусад брэнд — дарж нээнэ</h2><div class="chips">${others.map(n => `<button data-addbrand="${esc(n)}">+ ${esc(n)}</button>`).join('')}</div>` : ''}`;
  }
  function brandView() {
    const b = byId(S.brandId); if (!b) return brandsView();
    const d = b.data, files = d.files || [];
    const orders = of('order').filter(o => (o.data.brand || '').toLowerCase() === d.name.toLowerCase());
    const info = [['Холбоо барих хүн', d.contact], ['Имэйл', d.email], ['Утас / WhatsApp', d.phone], ['Захиалгын доод хэмжээ', d.minOrder], ['Хүргэлтийн хугацаа', d.leadTime], ['Төлбөрийн нөхцөл', d.terms], ['Вэбсайт / B2B', d.site]].filter(x => x[1]);
    const group = k => { const l = files.filter(f => (f.kind || 'other') === k); return `<div class="card"><div class="row" style="margin-bottom:10px"><h3>${FILE_KIND[k]}</h3><span style="flex:1"></span><button class="btn small ghost" data-upload="${k}">+ Файл</button></div><div class="files">${l.length ? l.map(f => `<button class="file" data-file="${esc(f.key)}">📄 <span><b>${esc(f.name)}</b><br><span class="meta">${size(f.size)} · ${esc(f.by || '')} · ${day(f.at)}</span></span>${S.owner || f.by === S.user ? `<span class="x" data-rmfile="${esc(f.key)}" title="Устгах">✕</span>` : ''}</button>`).join('') : '<div class="meta">Файл алга.</div>'}</div></div>`; };
    return `<div class="head"><button class="btn small ghost" data-nav="brands">← Брэнд</button><h1>${esc(d.name)}</h1><span class="sp"></span><button class="btn" data-new="order" data-brandname="${esc(d.name)}">+ Захиалгын санал</button><button class="btn ghost" data-edit="${b.id}">Засах</button></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));margin-bottom:14px">
        <div class="card"><h3 style="margin-bottom:10px">Нийлүүлэгчийн мэдээлэл</h3>${info.length ? info.map(([k, v]) => `<div style="margin-bottom:7px"><div class="meta">${k}</div><div>${esc(v)}</div></div>`).join('') : '<div class="meta">Мэдээлэл оруулаагүй. «Засах» дарж нэмнэ.</div>'}${d.notes ? `<div class="meta" style="margin-top:8px">Тэмдэглэл</div><div style="white-space:pre-wrap">${esc(d.notes)}</div>` : ''}</div>
        ${group('catalogue')}${group('sheet')}${group('price')}${group('other')}</div>
      <h2 style="font-size:17px;margin:20px 0 10px">Захиалгууд</h2>${orders.length ? orderTable(orders) : '<div class="empty">Энэ брэндээс захиалга алга.</div>'}`;
  }

  /* ---------- supplier orders ---------- */
  const qtySum = o => (o.data.items || []).reduce((n, i) => n + (Number(i.qty) || 0), 0);
  function orderTable(list) {
    return `<div class="tablewrap"><table><thead><tr><th>#</th><th>Захиалга</th><th>Брэнд</th><th class="num">Тоо</th><th>Төлөв</th><th>Ирэх</th><th>Хэн</th></tr></thead><tbody>${list.map(o => `<tr data-order="${o.id}" style="cursor:pointer"><td>${o.id}</td><td><b>${esc(o.data.title || (o.data.items || []).map(i => i.name).slice(0, 2).join(', ') || '—')}</b><div class="meta">${(o.data.items || []).length} мөр</div></td><td>${esc(o.data.brand || '')}</td><td class="num">${qtySum(o) || ''}</td><td>${pill(o.status)}</td><td>${day(o.data.eta)}</td><td>${esc(o.createdBy || '')}<div class="meta">${day(o.createdAt)}</div></td></tr>`).join('')}</tbody></table></div>`;
  }
  function ordersView() {
    const f = S.filter.orders || 'open', all = of('order');
    const pass = o => f === 'all' ? true : f === 'open' ? !['arrived', 'rejected'].includes(o.status) : o.status === f;
    const chip = (k, t) => `<button data-of="${k}" class="${f === k ? 'on' : ''}">${t}${k !== 'all' && k !== 'open' ? ` (${all.filter(o => o.status === k).length})` : ''}</button>`;
    const list = all.filter(pass);
    return `<div class="head"><h1>Захиалга</h1><span class="sp"></span><button class="btn" data-new="order">+ Захиалгын санал</button></div>
      <p class="sub">Нийлүүлэгчээс авах бараа: санал → батлагдсан → захиалсан → замд яваа → ирсэн.</p>
      <div class="chips">${chip('open', 'Нээлттэй')}${ORDER_FLOW.map(s => chip(s, ST[s])).join('')}${chip('rejected', ST.rejected)}${chip('all', 'Бүгд')}</div>
      ${list.length ? orderTable(list) : '<div class="empty">Энэ төлөвт захиалга алга.</div>'}`;
  }
  const lineRow = (i = {}) => `<div class="line"><input type="text" data-l="name" list="dl-prod" placeholder="Барааны нэр эсвэл код" value="${esc(i.name || '')}"><input type="number" data-l="qty" min="0" placeholder="Тоо" value="${esc(i.qty || '')}"><button type="button" data-rmline aria-label="Мөр хасах">✕</button></div>`;
  function orderForm(o, preset = {}) {
    const d = o ? o.data : preset, items = (d.items && d.items.length ? d.items : [{}]);
    const names = [...new Set([...(window.BUDDY_CATALOG || []).map(p => p.name), ...((S.low && S.low.items) || []).map(i => i.name)])].slice(0, 1500);
    const m = modal(o ? `Захиалга #${o.id} засах` : 'Захиалгын санал', `${brandField(d.brand)}${field('title', 'Гарчиг', d.title, 'text', 'placeholder="Жишээ нь: Өвлийн бээлий нэмж авах"')}
      <label class="f">Бараанууд</label><div class="lines">${items.map(lineRow).join('')}</div><button type="button" class="btn small ghost" data-addline>+ Мөр нэмэх</button>
      <datalist id="dl-prod">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      ${field('reason', 'Яагаад хэрэгтэй вэ', d.reason, 'textarea', 'placeholder="Дууссан, үйлчлүүлэгч асуусан, улирлын бараа гэх мэт"')}
      ${S.owner ? `<div class="two"><div>${field('eta', 'Ирэх огноо (таамаг)', d.eta, 'date')}</div><div>${field('ref', 'Нийлүүлэгчийн захиалгын №', d.ref)}</div></div>` : ''}`,
      `<button class="btn ghost" data-close2>Болих</button><button class="btn" data-save>${o ? 'Хадгалах' : 'Илгээх'}</button>`);
    m.querySelector('[data-close2]').onclick = () => m.close();
    m.querySelector('[data-addline]').onclick = () => { m.querySelector('.lines').insertAdjacentHTML('beforeend', lineRow()); m.querySelector('.lines .line:last-child input').focus(); };
    m.querySelector('.lines').onclick = e => { const b = e.target.closest('[data-rmline]'); if (b) { if (m.querySelectorAll('.line').length > 1) b.closest('.line').remove(); else b.closest('.line').querySelectorAll('input').forEach(i => { i.value = ''; }); } };
    m.querySelector('[data-save]').onclick = () => run(async () => {
      const v = read(m);
      const lines = [...m.querySelectorAll('.line')].map(l => ({ name: l.querySelector('[data-l=name]').value.trim(), qty: Number(l.querySelector('[data-l=qty]').value) || 0 })).filter(l => l.name);
      if (!lines.length) throw new Error('Дор хаяж нэг бараа бичнэ үү');
      const data = { ...(o ? o.data : {}), ...v, items: lines };
      if (!data.title) data.title = lines.slice(0, 2).map(l => l.name).join(', ').slice(0, 80);
      if (o) await update(o.id, { data }); else await create('order', data);
      m.close();
    }, o ? 'Хадгаллаа' : 'Санал илгээгдлээ');
  }
  function orderDetail(id) {
    const o = byId(id); if (!o) return; const d = o.data, i = ORDER_FLOW.indexOf(o.status);
    const linked = of('request').filter(r => Number(r.data.orderId) === o.id);
    const canEdit = S.owner || (o.createdBy === S.user && o.status === 'suggested');
    const nextBtns = !S.owner ? '' : o.status === 'suggested' ? `<button class="btn" data-st="approved">Батлах</button><button class="btn bad" data-st="rejected">Татгалзах</button>`
      : o.status === 'rejected' ? `<button class="btn ghost" data-st="suggested">Дахин нээх</button>`
      : i >= 0 && i < ORDER_FLOW.length - 1 ? `<button class="btn" data-st="${ORDER_FLOW[i + 1]}">→ ${ST[ORDER_FLOW[i + 1]]}</button>${i > 0 ? `<button class="btn ghost" data-st="${ORDER_FLOW[i - 1]}">← Буцаах</button>` : ''}` : '';
    const m = modal(`Захиалга #${o.id}`, `<div class="row" style="margin-top:12px">${pill(o.status)}<b>${esc(d.brand || '')}</b><span class="meta">${esc(o.createdBy || '')} · ${day(o.createdAt)}</span></div>
      <h3 style="margin:10px 0 0">${esc(d.title || '')}</h3>
      ${o.status !== 'rejected' ? `<div class="steps">${ORDER_FLOW.map((s, k) => `<span class="${k <= i ? 'on' : ''}" title="${ST[s]}"></span>`).join('')}</div>` : ''}
      <table><thead><tr><th>Бараа</th><th class="num">Тоо</th></tr></thead><tbody>${(d.items || []).map(l => `<tr><td>${esc(l.name)}</td><td class="num">${l.qty || ''}</td></tr>`).join('')}</tbody></table>
      ${d.reason ? `<label class="f">Шалтгаан</label><div style="white-space:pre-wrap">${esc(d.reason)}</div>` : ''}
      ${d.eta || d.ref ? `<div class="row" style="margin-top:10px">${d.eta ? `<span class="pill">Ирэх: ${day(d.eta)}</span>` : ''}${d.ref ? `<span class="pill">№ ${esc(d.ref)}</span>` : ''}</div>` : ''}
      ${linked.length ? `<label class="f">Холбоотой үйлчлүүлэгчийн хүсэлт</label>${linked.map(r => `<div class="meta">🙋 ${esc(r.data.customer || '')} ${esc(r.data.phone || '')} — ${esc(r.data.item || '')} ${pill(r.status)}</div>`).join('')}` : ''}
      <label class="f" for="cm">Тэмдэглэл нэмэх</label><div class="row"><input id="cm" type="text" placeholder="Жишээ нь: Tracking дугаар, өөрчлөлт" style="flex:1"><button class="btn small" data-comment>Нэмэх</button></div>
      ${logOf(o.id)}`,
      `${canEdit ? `<button class="btn bad" data-delete>Устгах</button><button class="btn ghost" data-editorder>Засах</button>` : ''}<span style="flex:1"></span>${nextBtns}`);
    m.querySelectorAll('[data-st]').forEach(b => { b.onclick = () => run(async () => { await update(o.id, { status: b.dataset.st }); orderDetail(o.id); }, 'Төлөв шинэчлэгдлээ'); });
    m.querySelector('[data-comment]').onclick = () => run(async () => { const t = m.querySelector('#cm').value.trim(); if (!t) return; await update(o.id, { comment: t }); orderDetail(o.id); });
    const de = m.querySelector('[data-delete]'); if (de) de.onclick = () => { if (confirm('Энэ захиалгыг устгах уу?')) run(async () => { await remove(o.id); m.close(); }, 'Устгалаа'); };
    const ed = m.querySelector('[data-editorder]'); if (ed) ed.onclick = () => orderForm(o);
  }

  /* ---------- running low ---------- */
  function lowView() {
    if (!S.low) return `<div class="head"><h1>Дуусаж буй бараа</h1></div><div class="empty">ERP-ээс уншиж байна…</div>`;
    const q = (S.filter.low || '').toLowerCase();
    const list = S.low.items.filter(i => !q || (i.name + ' ' + i.codes.join(' ') + ' ' + i.categ).toLowerCase().includes(q));
    return `<div class="head"><h1>Дуусаж буй бараа</h1><span class="sp"></span><button class="btn" data-lowsuggest>Сонгосноос санал үүсгэх</button></div>
      <p class="sub">Сүүлийн ${S.low.days} хоногт зарагдсан ч үлдэгдэл нь дууссан эсвэл цөөрсөн бараа (ERP, ${S.low.updatedAt ? when(S.low.updatedAt) : '—'}). Удаан зарагдаагүй бараа энд гарахгүй.</p>
      <input type="search" id="lowq" placeholder="Нэр, код, ангиллаар хайх…" value="${esc(S.filter.low || '')}" style="margin-bottom:12px">
      ${list.length ? `<div class="tablewrap"><table><thead><tr><th></th><th>Бараа</th><th>Ангилал</th><th class="num">${S.low.days} хоногт зарагдсан</th><th class="num">Үлдэгдэл</th></tr></thead><tbody>${list.map((i, k) => `<tr><td><input type="checkbox" data-low="${esc(i.name)}" data-sold="${i.sold}" aria-label="Сонгох"></td><td><b>${esc(i.name)}</b><div class="meta">${esc(i.codes.slice(0, 4).join(', '))}${i.codes.length > 4 ? ' …' : ''}</div></td><td>${esc(i.categ || '')}</td><td class="num">${i.sold}</td><td class="num">${i.qty === 0 ? '<span class="pill rejected">Дууссан</span>' : `<span class="pill suggested">${i.qty}</span>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Тохирох бараа алга.</div>'}`;
  }

  /* ---------- customer requests ---------- */
  function requestsView() {
    const f = S.filter.requests || 'open', all = of('request');
    const pass = r => f === 'all' ? true : f === 'open' ? !['notified', 'cancelled'].includes(r.status) : r.status === f;
    const chip = (k, t) => `<button data-rf="${k}" class="${f === k ? 'on' : ''}">${t}</button>`;
    const list = all.filter(pass);
    return `<div class="head"><h1>Үйлчлүүлэгчийн хүсэлт</h1><span class="sp"></span><button class="btn" data-new="request">+ Хүсэлт бүртгэх</button></div>
      <p class="sub">Дэлгүүрт байхгүй бараа асуусан үйлчлүүлэгч. Бараа ирэхэд хэнд хэлэхээ эндээс харна.</p>
      <div class="chips">${chip('open', 'Нээлттэй')}${REQ_FLOW.map(s => chip(s, ST[s])).join('')}${chip('cancelled', ST.cancelled)}${chip('all', 'Бүгд')}</div>
      ${list.length ? `<div class="grid">${list.map(r => { const d = r.data, o = d.orderId && byId(d.orderId); return `<div class="card click" data-request="${r.id}"><div class="row">${pill(r.status)}<span class="meta">${day(r.createdAt)} · ${esc(r.createdBy || '')}</span></div><h3 style="margin:8px 0 4px">${esc(d.item || '')}${d.qty ? ` × ${esc(d.qty)}` : ''}</h3><div>${esc(d.customer || '')} ${d.phone ? `· <a href="tel:${esc(d.phone)}" data-stop>${esc(d.phone)}</a>` : ''}</div><div class="meta">${esc(d.brand || '')}${o ? ` · Захиалга #${o.id} (${ST[o.status]})` : ''}</div></div>`; }).join('')}</div>` : '<div class="empty">Хүсэлт алга.</div>'}`;
  }
  function requestForm(r) {
    const d = r ? r.data : {};
    const open = of('order').filter(o => !['arrived', 'rejected'].includes(o.status) || o.id === Number(d.orderId));
    const m = modal(r ? 'Хүсэлт' : 'Үйлчлүүлэгчийн хүсэлт бүртгэх', `${r ? `<div class="row" style="margin-top:12px">${pill(r.status)}<span class="meta">${esc(r.createdBy || '')} · ${day(r.createdAt)}</span></div>` : ''}
      ${field('item', 'Ямар бараа', d.item, 'text', 'list="dl-prod2" required')}<datalist id="dl-prod2">${(window.BUDDY_CATALOG || []).slice(0, 1500).map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
      <div class="two"><div>${brandField(d.brand)}</div><div>${field('qty', 'Тоо / хэмжээ', d.qty, 'text', 'placeholder="1, XL"')}</div></div>
      <div class="two"><div>${field('customer', 'Үйлчлүүлэгчийн нэр', d.customer)}</div><div>${field('phone', 'Утас', d.phone, 'tel')}</div></div>
      ${select('orderId', 'Холбогдох захиалга', d.orderId || '', [['', '— Холбоогүй —'], ...open.map(o => [o.id, `#${o.id} ${o.data.brand || ''} — ${o.data.title || ''} (${ST[o.status]})`])])}
      ${field('note', 'Тэмдэглэл', d.note, 'textarea')}
      ${r ? `<label class="f">Төлөв</label><div class="chips">${[...REQ_FLOW, 'cancelled'].map(s => `<button data-rst="${s}" class="${r.status === s ? 'on' : ''}">${ST[s]}</button>`).join('')}</div>${logOf(r.id)}` : ''}`,
      `${r && (S.owner || r.createdBy === S.user) ? '<button class="btn bad" data-delete>Устгах</button>' : ''}<span style="flex:1"></span><button class="btn ghost" data-close2>Болих</button><button class="btn" data-save>Хадгалах</button>`);
    m.querySelector('[data-close2]').onclick = () => m.close();
    m.querySelectorAll('[data-rst]').forEach(b => { b.onclick = () => run(async () => { await update(r.id, { status: b.dataset.rst }); requestForm(byId(r.id)); }, 'Төлөв шинэчлэгдлээ'); });
    const de = m.querySelector('[data-delete]'); if (de) de.onclick = () => { if (confirm('Устгах уу?')) run(async () => { await remove(r.id); m.close(); }, 'Устгалаа'); };
    m.querySelector('[data-save]').onclick = () => run(async () => {
      const v = read(m); if (!v.item) throw new Error('Барааны нэр бичнэ үү');
      v.orderId = v.orderId ? Number(v.orderId) : '';
      if (r) await update(r.id, { data: { ...r.data, ...v } }); else await create('request', v);
      m.close();
    }, 'Хадгаллаа');
  }

  /* ---------- social calendar ---------- */
  const PLATFORMS = ['Facebook', 'Instagram', 'TikTok'];
  function socialView() {
    const base = S.month || today().slice(0, 7), [y, mo] = base.split('-').map(Number);
    const first = new Date(Date.UTC(y, mo - 1, 1)), startDow = (first.getUTCDay() + 6) % 7;          // Monday first
    const cells = []; for (let i = 0; i < 42; i++) { const d = new Date(Date.UTC(y, mo - 1, 1 - startDow + i)); cells.push(d.toISOString().slice(0, 10)); }
    const posts = of('post'), t = today();
    const shift = n => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
    const ideas = posts.filter(p => !p.data.date);
    const rows = cells.slice(0, cells[35].slice(0, 7) === base ? 42 : 35);
    return `<div class="head"><h1>Сошиал календарь</h1><span class="sp"></span><button class="btn" data-new="post">+ Пост төлөвлөх</button></div>
      <div class="row" style="margin-bottom:12px"><button class="btn small ghost" data-month="${shift(-1)}">←</button><b style="min-width:120px;text-align:center">${y} оны ${mo}-р сар</b><button class="btn small ghost" data-month="${shift(1)}">→</button><button class="btn small ghost" data-month="${t.slice(0, 7)}">Өнөөдөр</button></div>
      <div class="cal">${['Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя', 'Ня'].map(d => `<div class="dow">${d}</div>`).join('')}${rows.map(c => `<div class="day ${c.slice(0, 7) !== base ? 'out' : ''} ${c === t ? 'today' : ''}" data-day="${c}"><div class="d">${Number(c.slice(8))}</div>${posts.filter(p => p.data.date === c).map(p => `<button class="ev ${p.status}" data-post="${p.id}">${esc(p.data.title || p.data.product || 'Пост')}</button>`).join('')}</div>`).join('')}</div>
      <h2 style="font-size:17px;margin:22px 0 10px">Огноогүй санаанууд</h2>${ideas.length ? `<div class="grid">${ideas.map(p => `<div class="card click" data-post="${p.id}"><div class="row">${pill(p.status)}<span class="meta">${esc(p.createdBy || '')}</span></div><h3 style="margin-top:8px">${esc(p.data.title || p.data.product || 'Пост')}</h3><div class="meta">${esc((p.data.caption || '').slice(0, 90))}</div></div>`).join('')}</div>` : '<div class="empty">Огноо тавиагүй санаа алга.</div>'}`;
  }
  function postForm(p, preset = {}) {
    const d = p ? p.data : preset, pl = d.platforms || ['Facebook', 'Instagram'];
    const m = modal(p ? 'Пост' : 'Пост төлөвлөх', `<div class="two"><div>${field('date', 'Огноо', d.date, 'date')}</div><div>${select('status', 'Төлөв', p ? p.status : 'idea', [['idea', ST.idea], ['ready', ST.ready], ['posted', ST.posted]])}</div></div>
      ${field('title', 'Гарчиг / сэдэв', d.title, 'text', 'placeholder="Жишээ нь: Norfin Element 2+ танилцуулга"')}
      ${field('product', 'Бараа', d.product, 'text', 'list="dl-prod3" placeholder="Сайтын бараанаас сонгох эсвэл бичих"')}<datalist id="dl-prod3">${(window.BUDDY_CATALOG || []).slice(0, 1500).map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>
      <label class="f">Суваг</label><div class="row">${PLATFORMS.map(x => `<label class="row" style="gap:6px"><input type="checkbox" data-pl="${x}" ${pl.includes(x) ? 'checked' : ''}> ${x}</label>`).join('')}</div>
      ${field('caption', 'Бичвэр (caption)', d.caption, 'textarea', 'style="min-height:120px"')}
      <div class="two"><div>${field('assignee', 'Хариуцах хүн', d.assignee, 'text', 'placeholder="Нэр"')}</div><div>${field('link', 'Нийтэлсэн холбоос', d.link, 'text', 'placeholder="https://…"')}</div></div>
      <label class="f">Зураг / видео файл</label><div class="files" id="pf">${(d.files || []).map(f => `<button type="button" class="file" data-file="${esc(f.key)}">🖼 <span><b>${esc(f.name)}</b> <span class="meta">${size(f.size)}</span></span><span class="x" data-rmpf="${esc(f.key)}">✕</span></button>`).join('')}</div><button type="button" class="btn small ghost" data-addpf>+ Зураг нэмэх</button>
      ${p ? logOf(p.id) : ''}`,
      `${p && (S.owner || p.createdBy === S.user) ? '<button class="btn bad" data-delete>Устгах</button>' : ''}<span style="flex:1"></span><button class="btn ghost" data-close2>Болих</button><button class="btn" data-save>Хадгалах</button>`);
    let files = [...(d.files || [])];
    const filesByKey = k => files.find(f => f.key === k);
    m.querySelector('[data-close2]').onclick = () => m.close();
    m.querySelector('[data-addpf]').onclick = async () => { const f = await pickFile('image/*'); if (!f) return; try { const up = await uploadFile(f); files.push(up); m.querySelector('#pf').insertAdjacentHTML('beforeend', `<button type="button" class="file" data-file="${esc(up.key)}">🖼 <span><b>${esc(up.name)}</b> <span class="meta">${size(up.size)}</span></span><span class="x" data-rmpf="${esc(up.key)}">✕</span></button>`); } catch (e) { toast(e.message, true); } };
    m.querySelector('#pf').onclick = e => { const x = e.target.closest('[data-rmpf]'); if (x) { e.stopPropagation(); files = files.filter(f => f.key !== x.dataset.rmpf); x.closest('.file').remove(); return; } const b = e.target.closest('[data-file]'); if (b) { e.stopPropagation(); const f = filesByKey(b.dataset.file); if (f) openFile(f); } };
    const de = m.querySelector('[data-delete]'); if (de) de.onclick = () => { if (confirm('Устгах уу?')) run(async () => { await remove(p.id); m.close(); }, 'Устгалаа'); };
    m.querySelector('[data-save]').onclick = () => run(async () => {
      const v = read(m), status = v.status; delete v.status;
      v.platforms = [...m.querySelectorAll('[data-pl]')].filter(c => c.checked).map(c => c.dataset.pl); v.files = files;
      if (!v.title && !v.product && !v.caption) throw new Error('Гарчиг, бараа эсвэл бичвэрийн аль нэгийг бичнэ үү');
      if (p) await update(p.id, { data: { ...p.data, ...v }, status }); else await create('post', v, status);
      m.close();
    }, 'Хадгаллаа');
  }

  /* ---------- brand form, notes ---------- */
  function brandForm(b, name) {
    const d = b ? b.data : { name: name || '' };
    const m = modal(b ? d.name : 'Брэнд нэмэх', `${field('name', 'Брэндийн нэр', d.name, 'text', 'required')}
      <div class="two"><div>${field('contact', 'Холбоо барих хүн', d.contact)}</div><div>${field('email', 'Имэйл', d.email, 'email')}</div></div>
      <div class="two"><div>${field('phone', 'Утас / WhatsApp', d.phone, 'tel')}</div><div>${field('site', 'Вэбсайт / B2B хаяг', d.site)}</div></div>
      <div class="two"><div>${field('minOrder', 'Захиалгын доод хэмжээ', d.minOrder)}</div><div>${field('leadTime', 'Хүргэлтийн хугацаа', d.leadTime)}</div></div>
      ${field('terms', 'Төлбөрийн нөхцөл', d.terms)}${field('notes', 'Тэмдэглэл', d.notes, 'textarea')}`,
      `${b && S.owner ? '<button class="btn bad" data-delete>Устгах</button>' : ''}<span style="flex:1"></span><button class="btn ghost" data-close2>Болих</button><button class="btn" data-save>Хадгалах</button>`);
    m.querySelector('[data-close2]').onclick = () => m.close();
    const de = m.querySelector('[data-delete]'); if (de) de.onclick = () => { if (confirm('Брэндийг файлуудтай нь устгах уу?')) run(async () => { await remove(b.id); m.close(); S.view = 'brands'; }, 'Устгалаа'); };
    m.querySelector('[data-save]').onclick = () => run(async () => {
      const v = read(m); if (!v.name) throw new Error('Нэр бичнэ үү');
      if (!b && of('brand').some(x => x.data.name.toLowerCase() === v.name.toLowerCase())) throw new Error('Энэ брэнд аль хэдийн байна');
      const it = b ? await update(b.id, { data: { ...b.data, ...v } }) : await create('brand', { ...v, files: [] });
      m.close(); S.view = 'brand'; S.brandId = it.id;
    }, 'Хадгаллаа');
  }
  function noteForm() {
    const m = modal('Зарлал', field('text', 'Багт үлдээх мэдэгдэл', '', 'textarea', 'style="min-height:120px"'), '<button class="btn ghost" data-close2>Болих</button><button class="btn" data-save>Нийтлэх</button>');
    m.querySelector('[data-close2]').onclick = () => m.close();
    m.querySelector('[data-save]').onclick = () => run(async () => { const v = read(m); if (!v.text) throw new Error('Бичвэр хоосон байна'); await create('note', v); m.close(); }, 'Нийтэллээ');
  }

  /* ---------- render + events ---------- */
  const VIEWS = { home: homeView, brands: brandsView, brand: brandView, orders: ordersView, low: lowView, requests: requestsView, social: socialView };
  function render() { const keep = document.activeElement && document.activeElement.id === 'lowq'; shell((VIEWS[S.view] || homeView)()); if (keep) { const i = document.getElementById('lowq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }

  app.addEventListener('input', e => { if (e.target.id === 'lowq') { S.filter.low = e.target.value; render(); } });
  app.addEventListener('click', e => {
    const t = e.target, q = sel => t.closest(sel);
    if (q('[data-stop]')) return;
    let el;
    if ((el = q('[data-out]'))) { try { localStorage.removeItem(TOKEN_KEY); } catch (err) {} return loginView(); }
    if ((el = q('[data-nav]'))) return go(el.dataset.nav);
    if ((el = q('[data-go]'))) { if (el.dataset.f) S.filter[el.dataset.go] = el.dataset.f; return go(el.dataset.go); }
    if ((el = q('[data-del]'))) { e.preventDefault(); if (confirm('Зарлалыг устгах уу?')) run(() => remove(Number(el.dataset.del)), 'Устгалаа'); return; }
    if ((el = q('[data-new]'))) { const k = el.dataset.new; return k === 'order' ? orderForm(null, { brand: el.dataset.brandname || '' }) : k === 'request' ? requestForm() : k === 'post' ? postForm() : k === 'brand' ? brandForm() : noteForm(); }
    if ((el = q('[data-addbrand]'))) return run(async () => { const it = await create('brand', { name: el.dataset.addbrand, files: [] }); S.view = 'brand'; S.brandId = it.id; });
    if ((el = q('[data-rmfile]'))) { e.stopPropagation(); const b = byId(S.brandId); if (b && confirm('Файлыг устгах уу?')) run(() => update(b.id, { data: { ...b.data, files: (b.data.files || []).filter(f => f.key !== el.dataset.rmfile) }, comment: 'Файл хассан' }), 'Устгалаа'); return; }
    if ((el = q('[data-file]'))) { const b = byId(S.brandId), f = b && (b.data.files || []).find(x => x.key === el.dataset.file); if (f) openFile(f); return; }
    if ((el = q('[data-upload]'))) return (async () => { const b = byId(S.brandId), f = await pickFile(); if (!b || !f) return; run(async () => { const up = await uploadFile(f); up.kind = el.dataset.upload; await update(b.id, { data: { ...b.data, files: [...(b.data.files || []), up] }, comment: `Файл нэмсэн: ${up.name}` }); }, 'Файл нэмэгдлээ'); })();
    if ((el = q('[data-edit]'))) return brandForm(byId(el.dataset.edit));
    if ((el = q('[data-brand]'))) return go('brand', { brandId: Number(el.dataset.brand) });
    if ((el = q('[data-order]'))) return orderDetail(Number(el.dataset.order));
    if ((el = q('[data-of]'))) { S.filter.orders = el.dataset.of; return render(); }
    if ((el = q('[data-rf]'))) { S.filter.requests = el.dataset.rf; return render(); }
    if ((el = q('[data-request]'))) return requestForm(byId(el.dataset.request));
    if ((el = q('[data-post]'))) { e.stopPropagation(); return postForm(byId(el.dataset.post)); }
    if ((el = q('[data-month]'))) { S.month = el.dataset.month; return render(); }
    if ((el = q('[data-day]'))) return postForm(null, { date: el.dataset.day });
    if ((el = q('[data-lowsuggest]'))) { const picked = [...app.querySelectorAll('[data-low]:checked')].map(c => ({ name: c.dataset.low, qty: Math.max(1, Math.round(Number(c.dataset.sold) / 3)) })); if (!picked.length) return toast('Эхлээд бараа сонгоно уу', true); return orderForm(null, { items: picked, reason: 'Дуусаж буй бараа (ERP)' }); }
  });

  async function start() {
    if (!token()) return loginView();
    app.innerHTML = '<div class="empty" style="margin:20vh auto;max-width:300px">Ачаалж байна…</div>';
    try {
      const d = await api('/api/team');
      Object.assign(S, { user: d.user, owner: d.owner, items: d.items, log: d.log });
      const h = location.hash.slice(1); if (VIEWS[h] && h !== 'brand') S.view = h;
      render();
      api('/api/team/low').then(l => { S.low = l; if (S.view === 'low' || S.view === 'home') render(); }).catch(() => { S.low = { items: [], days: 90 }; });
    } catch (e) { if (token()) app.innerHTML = `<div class="empty" style="margin:20vh auto;max-width:420px">${esc(e.message)}</div>`; }
  }
  window.addEventListener('focus', () => { if (token() && S.user && !(dlg && dlg.open)) reloadQuiet().then(() => { if (!(dlg && dlg.open)) render(); }); });
  start();
})();
