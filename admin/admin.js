/* Admin panel. Edits data/products.json and data/site.json and publishes them to GitHub through the Contents API. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var U = AroStage.util, clamp = U.clamp;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var BASE = '../';

  var S = { site: {}, products: [], origSite: '', origProducts: '', shas: { site: null, products: null }, sel: 0, cfg: { owner: '', repo: '', branch: 'main', token: '' }, connected: false, tab: 'products' };
  var CFG_KEY = 'shop-admin-cfg-v1';

  /* ---------- small helpers ---------- */
  function banner(msg, kind) { var b = $('banner'); if (!msg) { b.hidden = true; return; } b.textContent = msg; b.className = 'banner' + (kind ? ' ' + kind : ''); b.hidden = false; if (kind === 'good') { clearTimeout(banner.t); banner.t = setTimeout(function () { b.hidden = true; }, 9000); } }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'product'; }
  function uniqueId(base) { var id = base, n = 2; while (S.products.some(function (p) { return p.id === id; })) { id = base + '-' + (n++); } return id; }
  function clean(p) { var o = {}; for (var k in p) if (k[0] !== '_') o[k] = p[k]; if (!(+o.salePrice > 0 && +o.salePrice < +o.price)) delete o.salePrice;
    if (Array.isArray(o.sizes)) o.sizes = o.sizes.filter(function (z) { return String(z.weight || '').trim(); }).map(function (z) { var q = { weight: String(z.weight).trim(), price: +z.price || 0 }; if (+z.salePrice > 0 && +z.salePrice < q.price) q.salePrice = +z.salePrice; return q; });
    return o; }
  function ensureSizes(p) {
    if (!Array.isArray(p.sizes) || !p.sizes.length) p.sizes = [{ weight: p.weight || '50g', price: +p.price || 0, salePrice: +p.salePrice || 0 }];
    syncFirst(p);
  }
  function syncFirst(p) { var z = p.sizes[0]; p.weight = z.weight; p.price = +z.price || 0; if (+z.salePrice > 0) p.salePrice = +z.salePrice; else delete p.salePrice; }
  function cleanProducts() { return S.products.map(clean); }
  function pendingImages() { return S.products.some(function (p) { return p._labelData || p._photoData; }); }
  function isDirty() { return JSON.stringify({ products: cleanProducts() }) !== S.origProducts || JSON.stringify(S.site) !== S.origSite || pendingImages(); }
  function updateDirty() { var d = isDirty(); $('publish').disabled = !d; $('publish').textContent = d ? 'Publish changes' : 'No changes'; }
  window.addEventListener('beforeunload', function (e) { if (isDirty()) { e.preventDefault(); e.returnValue = ''; } });
  function cur() { return S.products[S.sel] || null; }
  function loadImg(src, cb) { var im = new Image(); im.onload = function () { cb(im); }; im.onerror = function () { cb(null); }; im.src = src; }

  /* ---------- GitHub API ---------- */
  function cfgReady() { return !!(S.cfg.owner && S.cfg.repo && S.cfg.token); }
  function gh(path, opt) {
    opt = opt || {};
    return fetch('https://api.github.com' + path, { method: opt.method || 'GET', headers: { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + S.cfg.token, 'X-GitHub-Api-Version': '2022-11-28' }, body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok) { var e = new Error((j && j.message) || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j; }); });
  }
  function repoPath(p) { return '/repos/' + encodeURIComponent(S.cfg.owner) + '/' + encodeURIComponent(S.cfg.repo) + '/contents/' + p.split('/').map(encodeURIComponent).join('/'); }
  function decodeB64(b) { var bin = atob(String(b).replace(/\n/g, '')), bytes = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
  function encodeText(s) { var b = new TextEncoder().encode(s), bin = ''; for (var i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(bin); }
  function ghGet(path) { return gh(repoPath(path) + '?ref=' + encodeURIComponent(S.cfg.branch)).then(function (j) { return { sha: j.sha, text: decodeB64(j.content) }; }, function (e) { if (e.status === 404) return null; throw e; }); }
  function ghPut(path, b64, msg, sha) { var body = { message: msg, content: b64, branch: S.cfg.branch }; if (sha) body.sha = sha; return gh(repoPath(path), { method: 'PUT', body: body }); }

  /* ---------- load data ---------- */
  function setData(site, products, shas) {
    S.site = site || {}; S.products = (products || []).map(function (p) { return p; }); S.products.forEach(ensureSizes);
    if (!Array.isArray(S.site.payments)) S.site.payments = JSON.parse(JSON.stringify(DEFAULT_PAYMENTS));
    if (typeof S.site.waTemplate !== 'string') S.site.waTemplate = DEFAULT_WA;
    S.origSite = JSON.stringify(S.site); S.origProducts = JSON.stringify({ products: cleanProducts() });
    if (shas) S.shas = shas;
    $('adminBrand').textContent = (S.site.brand || 'Shop') + ' admin';
    S.products.forEach(function (p) { if (p.labelImage) loadImg(BASE + p.labelImage, function (im) { p._img = im; if (cur() === p) schedulePreview(); }); if (p.photoImage) loadImg(BASE + p.photoImage, function (im) { p._photo = im; if (cur() === p) schedulePreview(); }); });
    S.sel = clamp(S.sel, 0, Math.max(0, S.products.length - 1));
    renderList(); renderEditor(); renderSite(); renderOrdersIntro(); updateDirty(); if (typeof renderPreview === 'function') renderPreview(true);
  }
  function loadRelative() {
    return Promise.all([fetch(BASE + 'data/site.json?v=' + Date.now()).then(function (r) { return r.json(); }), fetch(BASE + 'data/products.json?v=' + Date.now()).then(function (r) { return r.json(); })])
      .then(function (res) { setData(res[0], res[1].products, { site: null, products: null }); });
  }
  function loadFromGitHub() {
    return Promise.all([ghGet('data/site.json'), ghGet('data/products.json')]).then(function (res) {
      if (!res[0] || !res[1]) throw new Error('data/site.json or data/products.json was not found in the repository.');
      setData(JSON.parse(res[0].text), JSON.parse(res[1].text).products, { site: res[0].sha, products: res[1].sha });
    });
  }

  /* ---------- tabs ---------- */
  function showTab(t) {
    S.tab = t;
    ['products', 'site', 'orders', 'connect'].forEach(function (k) { $('p-' + k).hidden = k !== t; var b = $('t-' + k); b.setAttribute('aria-selected', k === t ? 'true' : 'false'); b.tabIndex = k === t ? 0 : -1; });
    if (t === 'products' && stage) stage.resize();
  }
  document.querySelector('.tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
  document.querySelector('.tabs').addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    var order = ['products', 'site', 'orders', 'connect'], i = order.indexOf(S.tab); i = (i + (e.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length; showTab(order[i]); $('t-' + order[i]).focus();
  });

  /* ---------- product list ---------- */
  var delArm = null;
  function renderList() {
    var h = '';
    S.products.forEach(function (p, i) {
      h += '<div class="pitem' + (i === S.sel ? ' sel' : '') + '"><span class="dotc" style="background:' + esc(p.page) + '"></span><button class="sel-btn" type="button" data-sel="' + i + '"><span class="nm">' + esc(p.name || 'Untitled') + (p.visible === false ? '<span class="badge">Hidden</span>' : '') + '</span><span class="meta">' + (+p.salePrice > 0 && +p.salePrice < +p.price ? '<s>' + esc(p.price) + '</s> ' + esc((S.site.currency || 'Rs') + ' ' + p.salePrice) : esc((S.site.currency || 'Rs') + ' ' + p.price)) + ((p.sizes || []).length > 1 ? ' (' + p.sizes.length + ' sizes)' : '') + ' \u00b7 ' + (p.pack === 'jar' ? 'Jar' : 'Pouch') + '</span></button><span class="acts">' +
        '<button type="button" data-up="' + i + '" aria-label="Move ' + esc(p.name) + ' up"' + (i === 0 ? ' disabled' : '') + '>\u2191</button><button type="button" data-down="' + i + '" aria-label="Move ' + esc(p.name) + ' down"' + (i === S.products.length - 1 ? ' disabled' : '') + '>\u2193</button>' +
        '<button class="del" type="button" data-del="' + i + '" aria-label="Delete ' + esc(p.name) + '">' + (delArm === i ? 'Confirm' : 'Delete') + '</button></span></div>';
    });
    $('plist').innerHTML = h || '<p class="muted">No products yet.</p>';
  }
  $('plist').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.sel != null) { S.sel = +b.dataset.sel; delArm = null; renderList(); renderEditor(); renderPreview(true); return; }
    if (b.dataset.up != null || b.dataset.down != null) {
      var i = +(b.dataset.up != null ? b.dataset.up : b.dataset.down), j = b.dataset.up != null ? i - 1 : i + 1; if (j < 0 || j >= S.products.length) return;
      var t = S.products[i]; S.products[i] = S.products[j]; S.products[j] = t; if (S.sel === i) S.sel = j; else if (S.sel === j) S.sel = i; renderList(); updateDirty();
      var nb = document.querySelector('[data-' + (b.dataset.up != null ? 'up' : 'down') + '="' + j + '"]'); if (nb && !nb.disabled) nb.focus(); return;
    }
    if (b.dataset.del != null) {
      var d = +b.dataset.del;
      if (delArm === d) { S.products.splice(d, 1); delArm = null; S.sel = clamp(S.sel, 0, Math.max(0, S.products.length - 1)); renderList(); renderEditor(); renderPreview(true); updateDirty(); }
      else { delArm = d; renderList(); clearTimeout(renderList.t); renderList.t = setTimeout(function () { delArm = null; renderList(); }, 4000); var nb2 = document.querySelector('[data-del="' + d + '"]'); if (nb2) nb2.focus(); }
    }
  });
  $('addProd').addEventListener('click', function () {
    var name = 'New product';
    S.products.push({ id: uniqueId(slug(name)), name: name, urdu: '', sub: '', desc: '', tag: '', weight: '50g', price: 250, sizes: [{ weight: '50g', price: 250, salePrice: 0 }], pack: 'pouch', page: '#7A1F1A', label: '#141210', acc: '#CDA95D', inside: '#8F1A12', grain: 'fine', art: 'none', burst: 'none', labelImage: '', photoImage: '', visible: true });
    S.sel = S.products.length - 1; renderList(); renderEditor(); renderPreview(true); updateDirty(); showTab('products'); $('pf-name').focus(); $('pf-name').select();
  });

  /* ---------- product editor ---------- */
  var BURST_LABELS = { none: 'None', chilli: 'Red chillies', crushed: 'Chilli flakes and seeds', turmeric: 'Turmeric roots', chaat: 'Lemon, mint and cumin', garam: 'Cinnamon, star anise, cloves', dhania: 'Coriander leaves and seeds' };
  var ART_LABELS = { none: 'None', chilli: 'Chillies', crushed: 'Chilli flakes', turmeric: 'Turmeric roots', chaat: 'Lemon and mint', garam: 'Whole spices', dhania: 'Coriander' };
  function saleHint(p) {
    var s = +p.salePrice, r = +p.price;
    if (!s) return 'Leave empty for no discount. When filled in, the website shows the normal price with a line through it, and charges the discount price.';
    if (!(r > 0) || s >= r) return 'The discount price must be lower than the normal price, so it is not shown yet.';
    return 'Shown as ' + esc(S.site.currency || 'Rs') + ' ' + r + ' crossed out, then ' + esc(S.site.currency || 'Rs') + ' ' + s + ' (' + Math.round((1 - s / r) * 100) + '% off).';
  }
  function sizesBlock(p) {
    var cur = esc(S.site.currency || 'Rs'), l = p.sizes || [];
    return '<fieldset class="sizesBox"><legend>Sizes and prices</legend><p class="hint" style="margin-top:0">Customers pick one of these sizes on the website. The first size is the default, and its weight is printed on the pack. Add a discount price to show the normal price crossed out.</p>' +
      l.map(function (z, i) {
        var dup = l.some(function (o, j) { return j !== i && String(o.weight).trim() && String(o.weight).trim() === String(z.weight).trim(); });
        return '<div class="payrow"><div class="grid">' +
          '<div class="f"><label for="sz-w-' + i + '">Weight' + (i === 0 ? ' (default)' : '') + '</label><input id="sz-w-' + i + '" data-sz="' + i + '" data-f="weight" value="' + esc(z.weight) + '" maxlength="12" placeholder="100g" autocomplete="off"></div>' +
          '<div class="f"><label for="sz-p-' + i + '">Price (' + cur + ')</label><input id="sz-p-' + i + '" data-sz="' + i + '" data-f="price" type="number" min="0" step="1" inputmode="numeric" value="' + esc(z.price) + '"></div>' +
          '<div class="f"><label for="sz-s-' + i + '">Discount price (' + cur + ', optional)</label><input id="sz-s-' + i + '" data-sz="' + i + '" data-f="salePrice" type="number" min="0" step="1" inputmode="numeric" value="' + (+z.salePrice > 0 ? esc(z.salePrice) : '') + '" placeholder="No discount"></div></div>' +
          '<p class="hint" id="sh-' + i + '" aria-live="polite">' + (dup ? 'Two sizes have the same weight. Give each size its own weight.' : saleHint(z)) + '</p>' +
          '<div class="row" style="margin-top:6px"><button class="btn small" type="button" data-szrm="' + i + '"' + (l.length < 2 ? ' disabled' : '') + '>Remove this size</button></div></div>';
      }).join('') + '<button class="btn small" type="button" id="addSize">Add a size</button></fieldset>';
  }
  function inp(id, k, val, extra) { return '<input id="pf-' + id + '" data-k="' + k + '" value="' + esc(val) + '" ' + (extra || '') + '>'; }
  function fld(label, id, html) { return '<div class="f"><label for="pf-' + id + '">' + label + '</label>' + html + '</div>'; }
  function sel(id, k, val, opts, labels) { return '<select id="pf-' + id + '" data-k="' + k + '">' + opts.map(function (o) { return '<option value="' + esc(o) + '"' + (o === val ? ' selected' : '') + '>' + esc(labels[o] || o) + '</option>'; }).join('') + '</select>'; }
  function upHTML(p, key, label, hint) {
    var data = key === 'labelImage' ? p._labelData : p._photoData, has = data || p[key], src = data || (p[key] ? BASE + p[key] : '');
    return '<div class="up"><span class="lab">' + label + '</span><div class="upRow">' + (has ? '<img class="thumb" alt="Current ' + esc(label.toLowerCase()) + '" src="' + esc(src) + '">' : '') +
      '<label class="btn small" for="pf-up-' + key + '">' + (has ? 'Replace picture' : 'Upload picture') + '</label><input class="sr" type="file" accept="image/*" id="pf-up-' + key + '" data-up="' + key + '">' +
      (has ? '<button class="btn small quiet" type="button" data-clearimg="' + key + '">Remove</button>' : '') + '</div><p class="hint" style="margin:0">' + hint + '</p></div>';
  }
  function renderEditor() {
    var p = cur(), f = $('pform'); if (!p) { f.innerHTML = '<p class="muted">Add a product to start.</p>'; return; }
    var jar = p.pack === 'jar', tags = []; S.products.forEach(function (q) { if (q.tag && tags.indexOf(q.tag) < 0) tags.push(q.tag); });
    f.innerHTML =
      '<fieldset><legend>Product</legend><div class="grid">' + fld('Name', 'name', inp('name', 'name', p.name, 'maxlength="40" autocomplete="off"')) + fld('Name in Urdu (optional)', 'urdu', inp('urdu', 'urdu', p.urdu, 'dir="rtl" lang="ur" maxlength="40" autocomplete="off"')) +
      fld('Flavour line (on the pack)', 'sub', inp('sub', 'sub', p.sub, 'maxlength="40" autocomplete="off"')) + fld('Category', 'tag', inp('tag', 'tag', p.tag, 'maxlength="24" list="taglist" autocomplete="off"') + '<datalist id="taglist">' + tags.map(function (t) { return '<option value="' + esc(t) + '">'; }).join('') + '</datalist>') +
      '</div>' + sizesBlock(p) +
      '<div class="f" style="margin-top:12px"><label for="pf-desc">Description</label><textarea id="pf-desc" data-k="desc" maxlength="200">' + esc(p.desc) + '</textarea></div>' +
      '<label class="chk"><input type="checkbox" id="pf-visible" data-k="visible"' + (p.visible !== false ? ' checked' : '') + '> Show on the website</label></fieldset>' +
      '<fieldset><legend>Pack designer</legend><div class="lab" id="packLab">Pack type</div><div class="seg" role="group" aria-labelledby="packLab"><button type="button" data-seg="pack" data-v="pouch" aria-pressed="' + (!jar) + '">Stand-up pouch</button><button type="button" data-seg="pack" data-v="jar" aria-pressed="' + jar + '">Glass jar</button></div>' +
      '<div class="grid" style="margin-top:12px">' + fld('Page colour', 'page', inp('page', 'page', p.page, 'type="color"')) + fld(jar ? 'Label colour' : 'Pouch colour', 'label', inp('label', 'label', p.label, 'type="color"')) + fld('Text and design colour', 'acc', inp('acc', 'acc', p.acc, 'type="color"')) + fld(jar ? 'Contents colour' : 'Powder colour in window', 'inside', inp('inside', 'inside', p.inside, 'type="color"')) + '</div>' +
      (jar ? '' : '<div class="grid" style="margin-top:12px">' + fld('Powder texture', 'grain', sel('grain', 'grain', p.grain || 'fine', ['fine', 'coarse'], { fine: 'Fine powder', coarse: 'Coarse flakes' })) + fld('Line-art on the pouch', 'art', sel('art', 'art', p.art || 'none', AroStage.ART_KEYS, ART_LABELS)) + '</div>') +
      '<div class="grid" style="margin-top:12px">' + fld('Ingredients that burst out on the website', 'burst', sel('burst', 'burst', p.burst || 'none', AroStage.BURST_KEYS, BURST_LABELS)) + '</div>' +
      upHTML(p, 'labelImage', jar ? 'Label picture' : 'Front design picture', jar ? 'A wide label works best, about 4:3. It covers the front of the jar. Without one, a label is drawn from your text.' : 'A portrait picture works best, about 2:3. It covers the whole front of the pouch. Without one, a design is drawn from your text.') +
      (jar ? upHTML(p, 'photoImage', 'Contents photo (optional)', 'A close-up photo of the product. Without one, the jar is filled with generated pieces.') : '') + '</fieldset>';
  }
  function afterEdit() { renderList(); schedulePreview(); updateDirty(); }
  $('pform').addEventListener('input', function (e) {
    var t = e.target, p = cur();
    if (p && t.dataset.sz != null) { var z = p.sizes[+t.dataset.sz], f = t.dataset.f; z[f] = f === 'weight' ? t.value : (parseFloat(t.value) || 0); syncFirst(p); var l2 = p.sizes; l2.forEach(function (zz, ii) { var h = $('sh-' + ii); if (h) { var d2 = l2.some(function (o, j) { return j !== ii && String(o.weight).trim() && String(o.weight).trim() === String(zz.weight).trim(); }); h.innerHTML = d2 ? 'Two sizes have the same weight. Give each size its own weight.' : saleHint(zz); } }); afterEdit(); return; }
    if (!p || !t.dataset.k) return;
    var k = t.dataset.k; p[k] = t.type === 'checkbox' ? t.checked : (t.type === 'number' ? (parseFloat(t.value) || 0) : t.value);
    if (k === 'price' || k === 'salePrice') { var sh = $('saleHint'); if (sh) sh.innerHTML = saleHint(p); }
    afterEdit();
  });
  $('pform').addEventListener('change', function (e) {
    var t = e.target, p = cur(); if (!p) return;
    if (t.dataset.k && t.tagName === 'SELECT') { p[t.dataset.k] = t.value; afterEdit(); if (t.dataset.k === 'burst') renderPreview(true); }
    if (t.dataset.up) handleUpload(t, p);
  });
  $('pform').addEventListener('click', function (e) {
    var p = cur(), b = e.target.closest('button'); if (!b || !p) return;
    if (b.id === 'addSize') { var last = p.sizes[p.sizes.length - 1]; p.sizes.push({ weight: '', price: last ? Math.round((+last.price || 0) * 1.8) : 0, salePrice: 0 }); renderEditor(); afterEdit(); var ws = document.querySelectorAll('[data-sz][data-f="weight"]'); if (ws.length) ws[ws.length - 1].focus(); return; }
    if (b.dataset.szrm != null) { if (p.sizes.length > 1) { p.sizes.splice(+b.dataset.szrm, 1); syncFirst(p); renderEditor(); afterEdit(); } return; }
    if (b.dataset.seg) { p[b.dataset.seg] = b.dataset.v; renderEditor(); afterEdit(); }
    if (b.dataset.clearimg) { var k = b.dataset.clearimg; if (k === 'labelImage') { p.labelImage = ''; p._labelData = null; p._img = null; } else { p.photoImage = ''; p._photoData = null; p._photo = null; } renderEditor(); afterEdit(); }
  });
  function handleUpload(input, p) {
    var f = input.files && input.files[0], key = input.dataset.up; if (!f) return;
    if (f.size > 15 * 1024 * 1024) { banner('That picture is over 15 MB. Choose a smaller file.', 'bad'); return; }
    var u = URL.createObjectURL(f), im = new Image();
    im.onload = function () {
      var s = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s);
      var x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      var data = c.toDataURL('image/jpeg', .88); URL.revokeObjectURL(u);
      loadImg(data, function (img) { if (key === 'labelImage') { p._labelData = data; p._img = img; } else { p._photoData = data; p._photo = img; } banner(''); renderEditor(); afterEdit(); });
    };
    im.onerror = function () { URL.revokeObjectURL(u); banner('That file could not be read as a picture. Use a JPG, PNG or WebP file.', 'bad'); };
    im.src = u;
  }

  /* ---------- live preview ---------- */
  var stage = null, drag = { on: false, x: 0, y: 0, rx: 0, ry: 0 }, pvT = 0, bTime = 0, last = performance.now();
  try { stage = AroStage.createStage($('pvCanvas'), $('pv')); } catch (e) { $('pv').classList.add('nogl'); }
  (function () {
    var cv = $('pvCanvas');
    cv.addEventListener('pointerdown', function (e) { drag.on = true; drag.x = e.clientX; drag.y = e.clientY; try { cv.setPointerCapture(e.pointerId); } catch (_) { } });
    cv.addEventListener('pointermove', function (e) { if (!drag.on) return; drag.ry += (e.clientX - drag.x) * .01; drag.rx = clamp(drag.rx + (e.clientY - drag.y) * .005, -.5, .5); drag.x = e.clientX; drag.y = e.clientY; });
    function up() { drag.on = false; } cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  })();
  function schedulePreview() { clearTimeout(pvT); pvT = setTimeout(function () { renderPreview(false); }, 140); }
  function renderPreview(withBurst) {
    var p = cur(); if (!p) return;
    var b = AroStage.bake(p, S.site); $('pv').style.setProperty('--pg', U.hex(p.page));
    if (stage) { stage.setProducts([p], [b], !withBurst); stage.setIndex(0, p.page, withBurst ? true : undefined); if (!withBurst) { /* keep current burst */ } }
    else $('pvImg').src = b.main.toDataURL('image/jpeg', .7);
  }
  $('replay').addEventListener('click', function () { var p = cur(); if (!p || !stage) return; stage.setIndex(0, p.page, false); setTimeout(function () { stage.setIndex(0, p.page, true); }, 350); });
  $('dlPng').addEventListener('click', function () {
    var p = cur(); if (!p) return; var b = AroStage.bake(p, S.site);
    b.main.toBlob(function (blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (p.id || 'pack') + '-' + (p.pack === 'jar' ? 'jar-label' : 'pouch-front') + '.png'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000); }, 'image/png');
  });
  function loop(now) {
    requestAnimationFrame(loop); var dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!stage || document.hidden || S.tab !== 'products') return;
    if (!drag.on) { drag.ry *= .94; drag.rx *= .94; } bTime += dt;
    stage.draw(now / 1000, dt, { rotY: (reduce ? 0 : Math.sin(bTime * .7) * .45) + drag.ry, rotX: drag.rx, lift: 0, px: 0, vel: 0 });
  }
  if (window.ResizeObserver && stage) new ResizeObserver(function () { stage.resize(); }).observe($('pv'));

  /* ---------- message templates and payment options ---------- */
  var DEFAULT_PAYMENTS = [{ name: 'Cash on delivery', desc: 'Pay when your order arrives.', note: 'Please keep {total} ready for the rider.', enabled: true }, { name: 'Bank transfer', desc: 'We send our account details after you place the order.', note: 'Please pay {total} to our bank account and send the screenshot here.', enabled: true }];
  var DEFAULT_WA = '*{brand}*\nOrder {ref}\n{date}\n------------------------\n{items}\n------------------------\nSubtotal: {subtotal}\nDelivery: {delivery}\n*TOTAL: {total}*\n------------------------\nPayment: {payment}\n\nName: {name}\nPhone: {phone}\nAddress: {address}\nEmail: {email}\nNotes: {notes}';
  var PH = [['total', 'Total'], ['ref', 'Order number'], ['name', 'Customer name'], ['phone', 'Phone'], ['address', 'Address'], ['items', 'Items'], ['subtotal', 'Subtotal'], ['delivery', 'Delivery'], ['payment', 'Payment method'], ['paymentNote', 'Payment note'], ['date', 'Date'], ['brand', 'Brand'], ['email', 'Email'], ['notes', 'Customer notes']];
  function fillTpl(tpl, v) {
    return String(tpl).split('\n').map(function (line) {
      var empty = false, out = line.replace(/\{(\w+)\}/g, function (m, k) { if (!Object.prototype.hasOwnProperty.call(v, k)) return m; if (v[k] === '' || v[k] == null) { empty = true; return ''; } return v[k]; });
      return empty ? null : out;
    }).filter(function (l) { return l !== null; }).join('\n');
  }
  function unknownPh(tpl) { var bad = [], m, re = /\{(\w+)\}/g; while ((m = re.exec(tpl))) { if (!PH.some(function (x) { return x[0] === m[1]; }) && bad.indexOf(m[0]) < 0) bad.push(m[0]); } return bad; }
  function sampleVars() {
    var cur = S.site.currency || 'Rs';
    return { brand: S.site.brand || 'Shop', ref: 'AN-261225-1234', date: new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }), items: '2 \u00d7 Chilli Powder (50g) - ' + cur + ' 400\n1 \u00d7 Garam Masala (50g) - ' + cur + ' 320', subtotal: cur + ' 720', delivery: cur + ' 200', total: cur + ' 920', payment: ((S.site.payments || [])[0] || {}).name || 'Cash on delivery', name: 'Ali Khan', phone: '03001234567', address: 'House 12 University Road, Peshawar, Khyber Pakhtunkhwa', email: '', notes: '' };
  }
  function waPhone(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('00') === 0) d = d.slice(2); else if (d.charAt(0) === '0') d = '92' + d.slice(1); return d; }
  function updatePreviews() {
    var v = sampleVars(), pw = $('waPrev'); if (!pw) return;
    (S.site.payments || []).forEach(function (o, i) { var el = $('pp-' + i), n = fillTpl(o.note || '', v); if (el) el.textContent = n ? 'WhatsApp message to the customer: ' + n : 'No payment note.'; });
    var sel = (S.site.payments || [])[0]; v.paymentNote = sel ? fillTpl(sel.note || '', v) : '';
    pw.textContent = fillTpl(S.site.waTemplate || '', v) || '(empty: the standard message is used)';
    var bad = unknownPh(S.site.waTemplate || ''); (S.site.payments || []).forEach(function (o) { unknownPh(o.note || '').forEach(function (b) { if (bad.indexOf(b) < 0) bad.push(b); }); });
    $('waWarn').textContent = bad.length ? 'Not a known placeholder: ' + bad.join(', ') + '. It will be sent exactly as typed.' : '';
  }
  function phChips() { return '<div class="chips" role="group" aria-label="Insert a placeholder at the cursor">' + PH.map(function (x) { return '<button class="chipbtn" type="button" data-ph="{' + x[0] + '}" title="' + esc(x[1]) + '">{' + x[0] + '}</button>'; }).join('') + '</div>'; }
  function payFieldset() {
    var list = S.site.payments || [];
    return '<fieldset><legend>Payment options</legend><p class="hint" style="margin-top:0">These appear at checkout. The payment note is a message you send to the customer on WhatsApp only: it is not shown on the website. Open an order in the Orders tab and press Message customer on WhatsApp. Use placeholders such as {total} and {ref}, which are replaced with the real order details.</p>' +
      list.map(function (o, i) {
        return '<div class="payrow"><div class="grid"><div class="f"><label for="pay-n-' + i + '">Name</label><input id="pay-n-' + i + '" data-pay="' + i + '" data-f="name" value="' + esc(o.name) + '" maxlength="40" autocomplete="off"></div>' +
          '<div class="f"><label for="pay-d-' + i + '">Short line shown at checkout</label><input id="pay-d-' + i + '" data-pay="' + i + '" data-f="desc" value="' + esc(o.desc) + '" maxlength="120" autocomplete="off"></div></div>' +
          '<div class="f" style="margin-top:12px"><label for="pay-t-' + i + '">Payment note (WhatsApp message to the customer)</label><textarea id="pay-t-' + i + '" data-pay="' + i + '" data-f="note" data-ta="1" maxlength="500">' + esc(o.note) + '</textarea></div>' +
          '<p class="hint" id="pp-' + i + '"></p>' +
          '<div class="row" style="margin-top:8px;align-items:center;flex-wrap:wrap"><label class="chk"><input type="checkbox" data-payen="' + i + '"' + (o.enabled !== false ? ' checked' : '') + '> Show at checkout</label>' +
          '<button class="btn small" type="button" data-paymv="' + i + ':-1" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>\u2191</button><button class="btn small" type="button" data-paymv="' + i + ':1" aria-label="Move down"' + (i === list.length - 1 ? ' disabled' : '') + '>\u2193</button>' +
          '<button class="btn small" type="button" data-payrm="' + i + '">Remove</button></div></div>';
      }).join('') + '<button class="btn small" id="addPay" type="button">Add payment option</button>' + phChips() + '</fieldset>';
  }
  function waFieldset() {
    return '<fieldset><legend>WhatsApp order message</legend><p class="hint" style="margin-top:0">This is the message that opens in WhatsApp when a customer taps Send order on WhatsApp. A line is left out when its placeholder is empty, such as Email or Notes. Wrap words in *stars* to make them bold in WhatsApp.</p>' +
      '<div class="f"><label for="s-waTemplate">Message</label><textarea id="s-waTemplate" data-wat="1" data-ta="1" rows="10" maxlength="1500">' + esc(S.site.waTemplate || '') + '</textarea></div>' + phChips() +
      '<p class="err" id="waWarn" role="status"></p><div class="f"><span class="lab">Preview with a sample order</span><pre class="waprev" id="waPrev"></pre></div>' +
      '<button class="btn small" id="resetWa" type="button">Reset to the standard message</button></fieldset>';
  }
  var lastTA = null;
  document.addEventListener('focusin', function (e) { if (e.target.dataset && e.target.dataset.ta) lastTA = e.target; });

  /* ---------- site and contacts ---------- */
  function getPath(o, path) { return path.split('.').reduce(function (a, k) { return a == null ? '' : a[k]; }, o); }
  function setPath(o, path, v) { var ks = path.split('.'), t = o; for (var i = 0; i < ks.length - 1; i++) { if (t[ks[i]] == null || typeof t[ks[i]] !== 'object') t[ks[i]] = {}; t = t[ks[i]]; } t[ks[ks.length - 1]] = v; }
  function sf(label, path, type, extra) { var id = 's-' + path.replace(/\./g, '-'), v = getPath(S.site, path); return '<div class="f"><label for="' + id + '">' + label + '</label><input id="' + id + '" data-s="' + path + '" type="' + (type || 'text') + '" value="' + esc(v) + '" ' + (extra || '') + ' autocomplete="off"></div>'; }
  function renderSite() {
    var st = S.site.story || {}, pil = (st.pillars || []);
    $('sform').innerHTML =
      '<h2>Site and contacts</h2><fieldset><legend>Brand</legend><div class="grid">' + sf('Brand name', 'brand') + sf('Tagline', 'tagline') + '</div><label class="chk"><input type="checkbox" data-sc="showLogoLeaves"' + (S.site.showLogoLeaves !== false ? ' checked' : '') + '> Show the leaf logo mark</label></fieldset>' +
      '<fieldset><legend>Shop</legend><div class="grid">' + sf('Currency label', 'currency') + sf('Delivery fee', 'delivery', 'number', 'min="0" step="1"') + sf('Free delivery above (0 for never)', 'freeOver', 'number', 'min="0" step="1"') + '</div>' +
      '<div class="grid" style="margin-top:12px">' + sf('Shop section label', 'shop.eyebrow') + sf('Shop section title', 'shop.title') + '</div></fieldset>' +
      '<fieldset><legend>Contacts and orders</legend><div class="grid">' + sf('WhatsApp number (digits with country code)', 'whatsapp', 'tel') + sf('Email', 'email', 'email') + sf('Address', 'address') + '</div>' +
      '<div class="f" style="margin-top:12px"><label for="s-orderEndpoint">Order collection URL (Google Apps Script web app)</label><input id="s-orderEndpoint" data-s="orderEndpoint" type="url" value="' + esc(S.site.orderEndpoint || '') + '" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="off"><p class="hint">Leave empty to send orders by WhatsApp only. See the README for the 5-minute setup.</p></div></fieldset>' +
      payFieldset() + waFieldset() +
      '<fieldset><legend>Pouch artwork</legend><div class="grid">' + sf('Seal text (use | for a line break)', 'sealText') + '</div><label class="chk"><input type="checkbox" data-sc="showSeal"' + (S.site.showSeal !== false ? ' checked' : '') + '> Show the seal on pouches</label></fieldset>' +
      '<fieldset><legend>Words that light up while scrolling</legend><div class="f"><label for="s-manifesto">Text</label><textarea id="s-manifesto" data-s="manifesto" maxlength="400">' + esc(S.site.manifesto || '') + '</textarea></div>' +
      '<div class="f"><label for="s-gold">Words to highlight in gold (separate with commas)</label><input id="s-gold" data-gold="1" value="' + esc((S.site.manifestoGold || []).join(', ')) + '" autocomplete="off"></div></fieldset>' +
      '<fieldset><legend>Story section</legend><div class="grid">' + sf('Small label', 'story.eyebrow') + sf('Title', 'story.title') + '</div><div class="f" style="margin-top:12px"><label for="s-story-text">Text</label><textarea id="s-story-text" data-s="story.text" maxlength="400">' + esc(st.text || '') + '</textarea></div>' +
      '<h3>Highlights</h3>' + pil.map(function (q, i) { return '<div class="prow"><div><div class="f"><label for="pil-t-' + i + '">Title</label><input id="pil-t-' + i + '" data-pil="' + i + '" data-f="title" value="' + esc(q.title) + '"></div><div class="f" style="margin:0"><label for="pil-x-' + i + '">Text</label><input id="pil-x-' + i + '" data-pil="' + i + '" data-f="text" value="' + esc(q.text) + '"></div></div><button class="btn small danger" type="button" data-rmpil="' + i + '" aria-label="Remove highlight ' + (i + 1) + '">Remove</button></div>'; }).join('') +
      '<button class="btn small" id="addPil" type="button">Add highlight</button></fieldset>' +
      '<fieldset><legend>Contact section and footer</legend><div class="grid">' + sf('Small label', 'contact.eyebrow') + sf('Title', 'contact.title') + sf('Footer text', 'footer') + '</div></fieldset>';
    updatePreviews();
  }
  $('sform').addEventListener('input', function (e) {
    var t = e.target;
    if (t.dataset.s) { setPath(S.site, t.dataset.s, t.type === 'number' ? (parseFloat(t.value) || 0) : t.value); if (t.dataset.s === 'brand') $('adminBrand').textContent = (t.value || 'Shop') + ' admin'; }
    else if (t.dataset.gold) S.site.manifestoGold = t.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    else if (t.dataset.pil != null) { S.site.story.pillars[+t.dataset.pil][t.dataset.f] = t.value; }
    else if (t.dataset.pay != null) { S.site.payments[+t.dataset.pay][t.dataset.f] = t.value; updatePreviews(); }
    else if (t.dataset.wat) { S.site.waTemplate = t.value; updatePreviews(); }
    schedulePreview(); updateDirty();
  });
  $('sform').addEventListener('change', function (e) { var t = e.target; if (t.dataset.sc) { S.site[t.dataset.sc] = t.checked; schedulePreview(); updateDirty(); } else if (t.dataset.payen != null) { S.site.payments[+t.dataset.payen].enabled = t.checked; updateDirty(); } });
  $('sform').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return; S.site.story = S.site.story || {}; S.site.story.pillars = S.site.story.pillars || [];
    if (b.id === 'addPil') { S.site.story.pillars.push({ title: 'New highlight', text: '' }); renderSite(); updateDirty(); var all = document.querySelectorAll('[data-pil][data-f="title"]'); if (all.length) all[all.length - 1].focus(); }
    if (b.id === 'addPay') { S.site.payments.push({ name: 'New option', desc: '', note: '', enabled: true }); renderSite(); updateDirty(); var pn = document.querySelectorAll('[data-pay][data-f="name"]'); if (pn.length) pn[pn.length - 1].focus(); }
    if (b.dataset.payrm != null) { S.site.payments.splice(+b.dataset.payrm, 1); renderSite(); updateDirty(); }
    if (b.dataset.paymv != null) { var pr = b.dataset.paymv.split(':'), i0 = +pr[0], i1 = i0 + +pr[1], L0 = S.site.payments; if (i1 >= 0 && i1 < L0.length) { var tmp = L0[i0]; L0[i0] = L0[i1]; L0[i1] = tmp; renderSite(); updateDirty(); } }
    if (b.id === 'resetWa') { S.site.waTemplate = DEFAULT_WA; renderSite(); updateDirty(); }
    if (b.dataset.ph) { var ta = lastTA && document.body.contains(lastTA) ? lastTA : $('s-waTemplate'), s0 = ta.selectionStart == null ? ta.value.length : ta.selectionStart, e0 = ta.selectionEnd == null ? s0 : ta.selectionEnd; ta.value = ta.value.slice(0, s0) + b.dataset.ph + ta.value.slice(e0); ta.focus(); ta.setSelectionRange(s0 + b.dataset.ph.length, s0 + b.dataset.ph.length); ta.dispatchEvent(new Event('input', { bubbles: true })); }
    if (b.dataset.rmpil != null) { S.site.story.pillars.splice(+b.dataset.rmpil, 1); renderSite(); updateDirty(); }
  });

  /* ---------- orders ---------- */
  function renderOrdersIntro() {
    var ep = (S.site.orderEndpoint || '').trim();
    $('ordersIntro').textContent = ep ? 'Orders placed on the website are saved to your Google Sheet. Enter your admin key and load them here.' : 'No order collection URL is set yet. Until then, orders go to WhatsApp only. Set one under "Site and contacts" using the steps in the README.';
    $('loadOrders').disabled = !ep;
    try { $('orderKey').value = localStorage.getItem('shop-admin-orderkey') || ''; } catch (e) { }
  }
  var STATUSES = ['New', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled'];
  function receiptHtml(o) {
    var cur = S.site.currency || 'Rs', lines = String(o.text || '').split('\n'), items = [], i, m;
    for (i = 0; i < lines.length; i++) { m = lines[i].match(/^(\d+)\s*[\u00d7x]\s*(.+?)\s+-\s+(.+)$/); if (m) items.push({ q: m[1], n: m[2], p: m[3] }); }
    function row(a, b, cls) { return '<div class="rrow' + (cls ? ' ' + cls : '') + '"><span>' + esc(a) + '</span><span>' + esc(b) + '</span></div>'; }
    var when = o.time ? new Date(o.time).toLocaleString() : '';
    var h = '<div class="receipt" data-ref="' + esc(o.ref) + '"><div class="rbrand">' + esc((S.site.brand || 'Shop').toUpperCase()) + '</div><div class="rcen">Order ' + esc(o.ref) + '</div><div class="rcen">' + esc(when) + '</div><hr>';
    if (items.length) h += items.map(function (t) { return '<div class="ritem"><b>' + esc(t.q + ' \u00d7 ' + t.n) + '</b><span>' + esc(t.p) + '</span></div>'; }).join('');
    else h += '<pre class="rraw">' + esc(o.text || '') + '</pre>';
    h += '<hr>' + row('Subtotal', o.subtotal !== '' && o.subtotal != null ? cur + ' ' + o.subtotal : '') + row('Delivery', Number(o.delivery) ? cur + ' ' + o.delivery : 'Free') + row('TOTAL', cur + ' ' + o.total, 'rtot') + '<hr>' +
      row('Payment', o.payment || '') + '<div class="rcust"><b>' + esc(o.name || '') + '</b><br>' + esc(String(o.phone || '').replace(/^'/, '')) + '<br>' + esc([o.address, o.city, o.province].filter(Boolean).join(', ')) + (o.email ? '<br>' + esc(o.email) : '') + (o.notes ? '<br><i>Note: ' + esc(o.notes) + '</i>' : '') + '</div><hr><div class="rcen">Thank you</div></div>';
    return h;
  }
  function replyLink(o) {
    var ph = waPhone(String(o.phone || '').replace(/^'/, '')); if (ph.length < 8) return '';
    var cur = S.site.currency || 'Rs', lines = String(o.text || '').split('\n').filter(function (l) { return /^(\d+)\s*[\u00d7x]\s*(.+?)\s+-\s+(.+)$/.test(l); });
    var v = { brand: S.site.brand || '', ref: o.ref, date: o.time ? new Date(o.time).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : '', items: lines.join('\n'), subtotal: o.subtotal !== '' && o.subtotal != null ? cur + ' ' + o.subtotal : '', delivery: Number(o.delivery) ? cur + ' ' + o.delivery : 'Free', total: cur + ' ' + o.total, payment: o.payment || '', name: o.name || '', phone: String(o.phone || '').replace(/^'/, ''), address: [o.address, o.city, o.province].filter(Boolean).join(', '), email: o.email || '', notes: o.notes || '' };
    var opt = (S.site.payments || []).filter(function (x) { return x.name === o.payment; })[0], msg = opt ? fillTpl(opt.note || '', v) : '';
    if (msg) msg = 'Hello ' + (o.name || '') + ', thank you for your order ' + o.ref + '.\n' + msg;
    return '<a class="btn" target="_blank" rel="noopener" href="https://wa.me/' + ph + (msg ? '?text=' + encodeURIComponent(msg) : '') + '">Message customer on WhatsApp</a>';
  }
  function renderOrders(list) {
    if (!list.length) { $('orders').innerHTML = '<p class="muted">No orders yet.</p>'; return; }
    $('orders').innerHTML = list.slice().reverse().map(function (o, i) {
      return '<details class="order"><summary><span class="ref">' + esc(o.ref) + '</span><span>' + esc(o.name) + '</span><span class="muted">' + esc(o.time ? new Date(o.time).toLocaleString() : '') + '</span><span>' + esc((S.site.currency || 'Rs') + ' ' + o.total) + '</span><span class="badge">' + esc(o.status || 'New') + '</span></summary>' + receiptHtml(o) +
        '<div class="row"><label class="lab" for="st-' + i + '">Status</label><select id="st-' + i + '" data-ref="' + esc(o.ref) + '">' + STATUSES.map(function (s) { return '<option' + (s === (o.status || 'New') ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select><button class="btn printRcpt" type="button">Print receipt</button>' + replyLink(o) + '</div></details>';
    }).join('');
  }
  $('orders').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.printRcpt') : null; if (!b) return;
    var r = b.closest('details').querySelector('.receipt'); document.querySelectorAll('.receipt.printMe').forEach(function (x) { x.classList.remove('printMe'); });
    r.classList.add('printMe'); document.body.classList.add('printingReceipt'); window.print();
    setTimeout(function () { document.body.classList.remove('printingReceipt'); r.classList.remove('printMe'); }, 500);
  });
  $('orderKey').addEventListener('input', function () { try { localStorage.setItem('shop-admin-orderkey', $('orderKey').value); } catch (e) { } });
  $('loadOrders').addEventListener('click', function () {
    var ep = (S.site.orderEndpoint || '').trim(), key = $('orderKey').value.trim(); $('ordersErr').textContent = '';
    if (!ep) return; if (!key) { $('ordersErr').textContent = 'Enter your admin key first.'; return; }
    fetch(ep + (ep.indexOf('?') > -1 ? '&' : '?') + 'key=' + encodeURIComponent(key)).then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); renderOrders(j.orders || []); }).catch(function (e) { $('ordersErr').textContent = 'Could not load orders: ' + e.message; });
  });
  $('orders').addEventListener('change', function (e) {
    var t = e.target; if (!t.dataset.ref) return; var ep = (S.site.orderEndpoint || '').trim();
    fetch(ep, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'status', key: $('orderKey').value.trim(), ref: t.dataset.ref, status: t.value }) }).then(function (r) { return r.json(); }).then(function (j) { if (j.error) throw new Error(j.error); banner('Status saved: ' + t.dataset.ref + ' is now ' + t.value + '.', 'good'); }).catch(function (e2) { banner('Could not save the status: ' + e2.message, 'bad'); });
  });

  /* ---------- connection ---------- */
  function guessRepo() {
    var h = location.hostname, m = h.match(/^(.+)\.github\.io$/);
    if (m) return { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || (m[1] + '.github.io') };
    return { owner: '', repo: '' };
  }
  function loadCfg() {
    var g = guessRepo(); S.cfg.owner = g.owner; S.cfg.repo = g.repo;
    try { var c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); if (c) { S.cfg.owner = c.owner || S.cfg.owner; S.cfg.repo = c.repo || S.cfg.repo; S.cfg.branch = c.branch || 'main'; S.cfg.token = c.token || ''; $('cRemember').checked = !!c.token; } } catch (e) { }
    try { var t = sessionStorage.getItem(CFG_KEY + '-token'); if (t) S.cfg.token = t; } catch (e) { }
    $('cOwner').value = S.cfg.owner; $('cRepo').value = S.cfg.repo; $('cBranch').value = S.cfg.branch; $('cToken').value = S.cfg.token;
  }
  function saveCfg(remember) {
    try { localStorage.setItem(CFG_KEY, JSON.stringify({ owner: S.cfg.owner, repo: S.cfg.repo, branch: S.cfg.branch, token: remember ? S.cfg.token : '' })); if (remember) sessionStorage.removeItem(CFG_KEY + '-token'); else sessionStorage.setItem(CFG_KEY + '-token', S.cfg.token); } catch (e) { }
  }
  function chip() { var c = $('connChip'); c.textContent = S.connected ? 'Connected: ' + S.cfg.owner + '/' + S.cfg.repo : 'Not connected'; c.classList.toggle('on', S.connected); }
  $('connChip').addEventListener('click', function () { showTab('connect'); });
  function connect(silent) {
    S.cfg.owner = $('cOwner').value.trim(); S.cfg.repo = $('cRepo').value.trim(); S.cfg.branch = $('cBranch').value.trim() || 'main'; S.cfg.token = $('cToken').value.trim(); $('cErr').textContent = '';
    if (!cfgReady()) { $('cErr').textContent = 'Fill in the user, repository and token.'; return Promise.resolve(false); }
    return gh('/repos/' + encodeURIComponent(S.cfg.owner) + '/' + encodeURIComponent(S.cfg.repo)).then(function (repo) {
      if (repo.permissions && repo.permissions.push === false) throw new Error('This token can read the repository but cannot write to it. Give it "Contents: Read and write".');
      S.connected = true; saveCfg($('cRemember').checked); chip();
      if (isDirty()) { banner('Connected. Your unsaved edits were kept. Publish when ready.', 'good'); return true; }
      return loadFromGitHub().then(function () { banner('Connected to ' + S.cfg.owner + '/' + S.cfg.repo + ' and loaded the latest data.', 'good'); return true; });
    }).catch(function (e) { S.connected = false; chip(); $('cErr').textContent = e.status === 401 ? 'GitHub did not accept this token.' : e.status === 404 ? 'Repository not found, or the token has no access to it.' : e.message; if (!silent) showTab('connect'); return false; });
  }
  $('cSave').addEventListener('click', function () { connect(false).then(function (ok) { if (ok) showTab('products'); }); });
  $('cForget').addEventListener('click', function () { S.connected = false; S.cfg.token = ''; $('cToken').value = ''; try { localStorage.removeItem(CFG_KEY); sessionStorage.removeItem(CFG_KEY + '-token'); } catch (e) { } chip(); banner('Disconnected. The token was removed from this browser.', 'good'); });

  /* ---------- publish ---------- */
  function b64FromDataUrl(d) { return d.split(',')[1]; }
  function publish() {
    if (!isDirty()) return;
    if (!S.connected) { banner('Connect to GitHub first, then press Publish changes.', 'bad'); showTab('connect'); return; }
    var btn = $('publish'); btn.disabled = true; btn.textContent = 'Publishing...'; banner('Publishing to GitHub...');
    var stamp = Date.now().toString(36), chain = Promise.resolve();
    S.products.forEach(function (p) {
      if (p._labelData) chain = chain.then(function () { var path = 'assets/products/' + p.id + '-label-' + stamp + '.jpg'; return ghPut(path, b64FromDataUrl(p._labelData), 'Admin: upload ' + p.id + ' label picture').then(function () { p.labelImage = path; p._labelData = null; }); });
      if (p._photoData) chain = chain.then(function () { var path = 'assets/products/' + p.id + '-photo-' + stamp + '.jpg'; return ghPut(path, b64FromDataUrl(p._photoData), 'Admin: upload ' + p.id + ' contents photo').then(function () { p.photoImage = path; p._photoData = null; }); });
    });
    var productsText = null;
    chain = chain.then(function () { productsText = JSON.stringify({ products: cleanProducts() }, null, 2) + '\n'; if (JSON.stringify({ products: cleanProducts() }) === S.origProducts) return null; return ghGet('data/products.json').then(function (cur2) { if (cur2 && S.shas.products && cur2.sha !== S.shas.products) { var e = new Error('The products changed on GitHub after you opened this page. Reload the page to get the latest version, then repeat your edit.'); e.conflict = true; throw e; } return ghPut('data/products.json', encodeText(productsText), 'Admin: update products', cur2 && cur2.sha); }).then(function (res) { if (res && res.content) S.shas.products = res.content.sha; }); });
    chain = chain.then(function () { if (JSON.stringify(S.site) === S.origSite) return null; var txt = JSON.stringify(S.site, null, 2) + '\n'; return ghGet('data/site.json').then(function (cur3) { if (cur3 && S.shas.site && cur3.sha !== S.shas.site) { var e = new Error('The site settings changed on GitHub after you opened this page. Reload the page to get the latest version, then repeat your edit.'); e.conflict = true; throw e; } return ghPut('data/site.json', encodeText(txt), 'Admin: update site settings', cur3 && cur3.sha); }).then(function (res) { if (res && res.content) S.shas.site = res.content.sha; }); });
    chain.then(function () {
      S.origSite = JSON.stringify(S.site); S.origProducts = JSON.stringify({ products: cleanProducts() }); renderEditor(); renderList(); updateDirty();
      banner('Published. GitHub Pages usually shows the change on the website within one to two minutes.', 'good');
    }).catch(function (e) { banner('Publishing stopped: ' + e.message, 'bad'); updateDirty(); });
  }
  $('publish').addEventListener('click', publish);

  /* ---------- start ---------- */
  loadCfg(); chip();
  loadRelative().catch(function (e) { banner('Could not load the site data: ' + e.message, 'bad'); }).then(function () {
    renderPreview(true);
    if (S.cfg.token && S.cfg.owner && S.cfg.repo) connect(true);
    else banner('You are viewing the live data. Connect to GitHub (top right) to publish changes.');
  });
  requestAnimationFrame(loop);
  if (document.fonts && document.fonts.load) { Promise.all([document.fonts.load('400 100px Anton'), document.fonts.load('400 40px Marcellus'), document.fonts.load('700 40px Cabin'), document.fonts.load('500 30px "DM Sans"')]).then(function () { renderPreview(false); }, function () { }); }
})();
