/* Public website. Reads data/site.json and data/products.json, so everything is edited from /admin/. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var U = AroStage.util, clamp = U.clamp, sstep = U.sstep, lum = U.lum, hex = U.hex, mix = U.mix, rng = U.rng;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function splitName(name) { var w = String(name || '').trim().split(/\s+/).filter(Boolean); if (w.length < 2) return [w[0] || '', '']; var h = Math.ceil(w.length / 2); return [w.slice(0, h).join(' '), w.slice(h).join(' ')]; }

  var SITE = {}, PRODUCTS = [], baked = [], three = null, shown = -1;
  var CART_KEY = 'shop-cart-v2', cart = {}, locked = false, lastFocus = null;

  function getJSON(url) { return fetch(url + '?v=' + Date.now()).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }); }
  Promise.all([getJSON('data/site.json'), getJSON('data/products.json')]).then(function (res) {
    SITE = res[0] || {}; PRODUCTS = ((res[1] && res[1].products) || []).filter(function (p) { return p.visible !== false; });
    start();
  }).catch(function (e) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:90px 24px;color:#F3E6CC">The shop could not load its data (' + esc(e.message) + ').</p>');
  });

  function ink(p) { return lum(p.page) > .6 ? '#1b1409' : '#FFF1E0'; }
  function onSale(p) { return +p.salePrice > 0 && +p.salePrice < +p.price; }
  function eff(p) { return onSale(p) ? +p.salePrice : +p.price; }
  var DEFAULT_PAYMENTS = [{ name: 'Cash on delivery', desc: 'Pay when your order arrives.', note: '', enabled: true }, { name: 'Bank transfer', desc: 'We send our account details after you place the order.', note: '', enabled: true }];
  var DEFAULT_WA = '*{brand}*\nOrder {ref}\n{date}\n------------------------\n{items}\n------------------------\nSubtotal: {subtotal}\nDelivery: {delivery}\n*TOTAL: {total}*\n------------------------\nPayment: {payment}\n\nName: {name}\nPhone: {phone}\nAddress: {address}\nEmail: {email}\nNotes: {notes}';
  /* Fills {placeholders}. A line is dropped when one of its placeholders is empty. Unknown placeholders stay as typed. */
  function fillTpl(tpl, v) {
    return String(tpl).split('\n').map(function (line) {
      var empty = false, out = line.replace(/\{(\w+)\}/g, function (m, k) { if (!Object.prototype.hasOwnProperty.call(v, k)) return m; if (v[k] === '' || v[k] == null) { empty = true; return ''; } return v[k]; });
      return empty ? null : out;
    }).filter(function (l) { return l !== null; }).join('\n');
  }
  function payOptions() { var l = Array.isArray(SITE.payments) ? SITE.payments : DEFAULT_PAYMENTS; return l.filter(function (o) { return o && o.enabled !== false && String(o.name || '').trim(); }); }
  function renderPayments() {
    var box = $('payList'), opts = payOptions(); box.textContent = ''; $('payBox').hidden = !opts.length;
    opts.forEach(function (o, i) {
      var lab = document.createElement('label'); lab.className = 'pay'; var inp = document.createElement('input'); inp.type = 'radio'; inp.name = 'pay'; inp.value = o.name; if (i === 0) inp.checked = true;
      var wrap = document.createElement('span'), b = document.createElement('b'), d = document.createElement('span'); b.textContent = o.name; d.textContent = o.desc || ''; wrap.append(b, d); lab.append(inp, wrap); box.append(lab);
    });
  }
  function money(v) { return (SITE.currency || 'Rs') + ' ' + Math.round(v).toLocaleString('en-US'); }
  function pid(i) { return PRODUCTS[i].id; }
  /* A product can have several sizes. A cart line is keyed 'productId@weight', and byId() returns that size as a product-like object. */
  function sizesOf(p) { var l = Array.isArray(p.sizes) ? p.sizes.filter(function (z) { return z && String(z.weight || '').trim() && z.price !== '' && +z.price >= 0; }) : []; return l.length ? l : [{ weight: p.weight || '', price: p.price, salePrice: p.salePrice }]; }
  var SEL = {};
  function variant(p, w, strict) {
    var l = sizesOf(p), z = null; for (var i = 0; i < l.length; i++) if (l[i].weight === w) { z = l[i]; break; }
    if (!z) { if (strict) return null; z = l[0]; }
    return Object.assign({}, p, { baseId: p.id, id: p.id + '@' + z.weight, weight: z.weight, price: +z.price, salePrice: z.salePrice });
  }
  function selVariant(p) { return variant(p, SEL[p.id]); }
  function byId(id) {
    var s = String(id), at = s.indexOf('@'), pid = at < 0 ? s : s.slice(0, at), w = at < 0 ? undefined : s.slice(at + 1);
    for (var i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i].id === pid) return variant(PRODUCTS[i], w, at >= 0);
    return null;
  }

  /* ---------- artwork ---------- */
  function bakeOne(p) { return AroStage.bake(p, SITE); }
  function rebakeAll() { baked = PRODUCTS.map(bakeOne); if (three) three.setProducts(PRODUCTS, baked); refreshThumbs(); updateFallback(); if (shown >= 0 && three) three.setIndex(shown, PRODUCTS[shown].page, true); }
  function loadImage(src, cb) { var im = new Image(); im.onload = function () { cb(im); }; im.onerror = function () { }; im.src = src; }
  function loadArtwork() {
    PRODUCTS.forEach(function (p) {
      if (p.labelImage) loadImage(p.labelImage, function (im) { p._img = im; rebakeAll(); });
      if (p.photoImage) loadImage(p.photoImage, function (im) { p._photo = im; rebakeAll(); });
    });
  }
  function thumbFor(i) {
    var b = baked[i], p = PRODUCTS[i], c = document.createElement('canvas'); c.width = 240; c.height = 382; var x = c.getContext('2d');
    if (b.pack === 'pouch') { x.drawImage(b.main, 0, 0, 240, 382); }
    else {
      x.fillStyle = mix(p.page, '#000000', .35); x.fillRect(0, 0, 240, 382);
      var gx = 40, gw = 160;
      x.fillStyle = '#111'; x.beginPath(); x.roundRect ? x.roundRect(gx + 8, 40, gw - 16, 50, 8) : x.rect(gx + 8, 40, gw - 16, 50); x.fill();
      x.save(); x.beginPath(); x.roundRect ? x.roundRect(gx, 92, gw, 262, 26) : x.rect(gx, 92, gw, 262); x.clip(); x.drawImage(b.inside, 0, 0, 1024, 512, gx, 92, gw, 262); x.restore();
      x.drawImage(b.main, 674, 0, 700, 512, gx - 4, 150, gw + 8, 118);
      x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 2; x.beginPath(); x.roundRect ? x.roundRect(gx, 92, gw, 262, 26) : x.rect(gx, 92, gw, 262); x.stroke();
    }
    return c.toDataURL('image/jpeg', .85);
  }
  var cardImgs = [];
  function refreshThumbs() { cardImgs.forEach(function (im, i) { if (baked[i]) im.src = thumbFor(i); }); renderCart(); }
  function updateFallback() { if (shown >= 0 && baked[shown]) $('fallback').src = baked[shown].main.toDataURL('image/jpeg', .7); }

  /* ---------- page text ---------- */
  function fillText() {
    var brand = SITE.brand || 'Brand', first = brand.split(/\s+/)[0];
    document.title = brand + (SITE.tagline ? ' | ' + SITE.tagline : '');
    $('brandTop').textContent = brand;
    document.querySelector('.logoLeaves').style.display = SITE.showLogoLeaves === false ? 'none' : '';
    $('h1').textContent = brand + (SITE.tagline ? ': ' + SITE.tagline : '');
    var sh = SITE.shop || {}; $('shopEyebrow').textContent = sh.eyebrow || 'The range'; $('shopTitle').textContent = sh.title || 'Our products';
    var st = SITE.story || {}; $('stEyebrow').textContent = st.eyebrow || ''; $('stTitle').textContent = st.title || ''; $('stText').textContent = st.text || '';
    $('pillars').innerHTML = (st.pillars || []).map(function (q) { return '<article class="pillar"><h3>' + esc(q.title) + '</h3><p>' + esc(q.text) + '</p></article>'; }).join('');
    $('story').hidden = !(st.title || st.text);
    var ct = SITE.contact || {}; $('ctEyebrow').textContent = ct.eyebrow || 'Get in touch'; $('ctTitle').textContent = ct.title || 'Talk to us';
    var d = (SITE.whatsapp || '').replace(/\D/g, '');
    $('cWa').innerHTML = d.length >= 7 ? '<a href="https://wa.me/' + d + '" target="_blank" rel="noopener">+' + d + '</a>' : 'Coming soon';
    $('cMail').innerHTML = SITE.email ? '<a href="mailto:' + esc(SITE.email) + '">' + esc(SITE.email) + '</a>' : 'Coming soon';
    $('cAddr').textContent = SITE.address || 'Coming soon';
    $('mark').textContent = first; $('mark').setAttribute('aria-label', brand);
    $('footBrand').textContent = brand + (SITE.tagline ? ' \u00b7 ' + SITE.tagline : ''); $('footNote').textContent = SITE.footer || '';
  }

  /* ---------- hero ---------- */
  var hero, stage, giant, gSpans, dotsEl, dots = [], smoothT = 0, last = performance.now(), hint;
  function goTo(k) {
    var n = PRODUCTS.length; k = clamp(k, 0, n - 1);
    var top = hero.getBoundingClientRect().top + window.scrollY, total = hero.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (n > 1 ? total * k / (n - 1) : 0) + 1, behavior: reduce ? 'auto' : 'smooth' });
  }
  function setWorld(i) {
    var s = PRODUCTS[i]; shown = i;
    stage.style.setProperty('--world', hex(s.page)); stage.style.setProperty('--ink', ink(s));
    var nm = splitName(s.name); gSpans[0].textContent = nm[0]; gSpans[1].textContent = nm[1];
    giant.classList.remove('in'); void giant.offsetWidth; giant.classList.add('in');
    $('count').textContent = 'No. ' + (i + 1) + ' of ' + PRODUCTS.length + ' \u00b7 ' + s.name;
    $('blurb').textContent = s.desc || s.sub || '';
    dots.forEach(function (d, k) { d.setAttribute('aria-current', k === i ? 'true' : 'false'); });
    updateFallback(); updateHeroAdd();
    if (three) three.setIndex(i, s.page, true);
  }
  function buildHero() {
    var n = PRODUCTS.length;
    hero.style.height = 'calc(100svh + ' + Math.max(1, n - 1) * 80 + 'svh)';
    dotsEl.innerHTML = ''; dots = [];
    PRODUCTS.forEach(function (s, i) { var b = document.createElement('button'); b.type = 'button'; b.className = 'dot'; b.setAttribute('aria-label', s.name); b.addEventListener('click', function () { goTo(i); }); dotsEl.appendChild(b); dots.push(b); });
    $('prev').hidden = $('next').hidden = dotsEl.hidden = n < 2;
  }

  /* ---------- shop: cards, cart, receipt, checkout ---------- */
  var cardsEl, filtersEl;
  function saveCart() { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) { } }
  function loadCart() { try { var raw = JSON.parse(localStorage.getItem(CART_KEY) || '{}'); for (var k in raw) { var q = Math.floor(+raw[k]), v = byId(k); if (v && q > 0) cart[v.id] = Math.min(20, (cart[v.id] || 0) + q); } } catch (e) { } }
  function qty(id) { return cart[id] || 0; }
  function totals() { var sub = 0, cnt = 0; for (var k in cart) { var p = byId(k); if (!p) continue; sub += eff(p) * cart[k]; cnt += cart[k]; } var del = cnt ? (sub >= (SITE.freeOver || 0) && SITE.freeOver ? 0 : (SITE.delivery || 0)) : 0; return { sub: sub, cnt: cnt, del: del, total: sub + del }; }
  var toastT = 0;
  function toast(t) { var el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove('on'); }, 1800); }
  function stepHTML(id) {
    var q = qty(id), p = byId(id);
    if (!q) return '<button class="add" type="button" data-add="' + esc(id) + '">Add to cart</button>';
    return '<div class="step"><button type="button" data-d="-1" data-i="' + esc(id) + '" aria-label="Remove one ' + esc(p.name) + '">−</button><output>' + q + '</output><button type="button" data-d="1" data-i="' + esc(id) + '" aria-label="Add one ' + esc(p.name) + '">+</button></div>';
  }
  function change(id, d) {
    var q = clamp(qty(id) + d, 0, 20); if (q) cart[id] = q; else delete cart[id]; saveCart(); refresh();
    if (!$('drawer').hidden) printPaper(true);
    if (d > 0 && $('drawer').hidden) toast(byId(id).name + ' added to your cart');
  }
  function handleStep(e) {
    var add = e.target.closest('[data-add]'), st = e.target.closest('[data-d]');
    if (add) { change(add.dataset.add, 1); return; }
    if (st) { change(st.dataset.i, +st.dataset.d); }
  }
  function keepFocus(fn) {
    var ae = document.activeElement, host = ae && ae.closest && ae.closest('#cards,#dItems'), want = null;
    if (host && ae.dataset) { var id = ae.dataset.i || ae.dataset.add; if (id) want = { h: host.id, i: id, d: ae.dataset.d || '1' }; }
    fn();
    if (want) {
      var list = document.querySelectorAll('#' + want.h + ' [data-i]'), el = null;
      for (var k = 0; k < list.length; k++) { if (list[k].dataset.i === want.i && list[k].dataset.d === want.d) el = list[k]; }
      if (!el) for (var m = 0; m < list.length; m++) { if (list[m].dataset.i === want.i) { el = list[m]; break; } }
      if (el) el.focus();
    }
  }
  function buildCards() {
    cardsEl.innerHTML = ''; cardImgs = [];
    PRODUCTS.forEach(function (s, i) {
      var a = document.createElement('article'); a.className = 'card'; a.dataset.tag = s.tag || ''; a.style.setProperty('--w', hex(s.page)); a.style.setProperty('--i', ink(s));
      var img = document.createElement('img'); img.alt = s.name + (s.weight ? ' ' + s.weight : '') + (s.pack === 'jar' ? ' jar' : ' pouch'); img.width = 104; cardImgs.push(img);
      var d = document.createElement('div');
      d.innerHTML = '<h3></h3><p class="ur" lang="ur" dir="rtl"></p><p class="desc"></p><div class="row"><span class="tag"></span><span class="price"></span></div><div class="buy" data-buy="' + esc(s.id) + '"></div>';
      d.querySelector('h3').textContent = s.name; var ur = d.querySelector('.ur'); if (s.urdu) ur.textContent = s.urdu; else ur.remove();
      d.querySelector('.desc').textContent = s.desc || s.sub || '';
      var priceEl = d.querySelector('.price'), tagEl = d.querySelector('.tag'), buyEl = d.querySelector('.buy'), zs = sizesOf(s), szEl = null;
      if (zs.length > 1) {
        szEl = document.createElement('div'); szEl.className = 'sizes'; szEl.setAttribute('role', 'group'); szEl.setAttribute('aria-label', 'Choose a size');
        zs.forEach(function (z) { var sb = document.createElement('button'); sb.type = 'button'; sb.className = 'sz'; sb.dataset.size = z.weight; sb.textContent = z.weight; szEl.appendChild(sb); });
        d.insertBefore(szEl, d.querySelector('.row'));
      }
      (function (s, i, img, priceEl, tagEl, buyEl, szEl) {
        function paint() {
          var v = selVariant(s); tagEl.textContent = [s.tag, szEl ? '' : v.weight].filter(Boolean).join(' \u00b7 '); buyEl.dataset.buy = v.id; img.alt = s.name + (v.weight ? ' ' + v.weight : '') + (s.pack === 'jar' ? ' jar' : ' pouch');
          priceEl.textContent = '';
          if (onSale(v)) { var was = document.createElement('s'); was.className = 'was'; was.textContent = money(v.price); var now = document.createElement('span'); now.className = 'now'; now.textContent = money(v.salePrice); var off = document.createElement('span'); off.className = 'off'; off.textContent = Math.round((1 - v.salePrice / v.price) * 100) + '% off'; priceEl.append(was, ' ', now, ' ', off); priceEl.setAttribute('aria-label', 'Now ' + money(v.salePrice) + ', was ' + money(v.price)); }
          else { priceEl.removeAttribute('aria-label'); priceEl.textContent = money(v.price); }
          if (szEl) [].forEach.call(szEl.children, function (b) { b.setAttribute('aria-pressed', b.dataset.size === v.weight ? 'true' : 'false'); });
        }
        paint();
        if (szEl) szEl.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; SEL[s.id] = b.dataset.size; paint(); renderCart(); if (shown === i) updateHeroAdd(); });
      })(s, i, img, priceEl, tagEl, buyEl, szEl);
      a.appendChild(img); a.appendChild(d); cardsEl.appendChild(a);
    });
    var tags = []; PRODUCTS.forEach(function (p) { if (p.tag && tags.indexOf(p.tag) < 0) tags.push(p.tag); });
    filtersEl.innerHTML = ''; filtersEl.hidden = tags.length < 2;
    ['Everything'].concat(tags).forEach(function (f, i) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'filter'; b.textContent = f; b.dataset.f = f; b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      b.addEventListener('click', function () { setFilter(f); }); filtersEl.appendChild(b);
    });
  }
  function setFilter(f) {
    [].forEach.call(filtersEl.children, function (b) { b.setAttribute('aria-pressed', b.dataset.f === f ? 'true' : 'false'); });
    [].forEach.call(cardsEl.children, function (c) { c.hidden = !(f === 'Everything' || c.dataset.tag === f); });
  }
  function sumHTML(t) {
    var fo = SITE.freeOver || 0;
    return '<div class="sumrow"><span>Subtotal</span><span>' + money(t.sub) + '</span></div><div class="sumrow"><span>Delivery</span><span>' + (t.cnt ? (t.del ? money(t.del) : 'Free') : '-') + '</span></div>' +
      (t.cnt && t.del && fo ? '<div class="sumrow"><span>Free delivery over ' + money(fo) + '</span><span></span></div>' : '') +
      '<div class="sumrow t"><span>Total</span><span>' + money(t.total) + '</span></div>';
  }
  function paperExtras(t) {
    var d = new Date(); $('pDate').textContent = d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) + ' \u00b7 ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    var r = rng(Math.round(t.sub) * 7 + t.cnt * 131 + 1), st = [], x = 0;
    while (x < 99) { var w = .5 + Math.floor(r() * 3) * .5, g = .5 + Math.floor(r() * 2) * .5; st.push('#1d1a14 ' + x + '% ' + (x + w) + '%', 'transparent ' + (x + w) + '% ' + (x + w + g) + '%'); x += w + g; }
    $('barcode').style.backgroundImage = t.cnt ? 'linear-gradient(90deg,' + st.join(',') + ')' : 'none';
  }
  var printT = 0;
  function printPaper(fast) {
    var p = $('paper'), pr = $('printer'); p.classList.remove('printing', 'fast', 'tear'); pr.classList.remove('on'); void p.offsetWidth;
    if (reduce) return;
    p.classList.add('printing'); if (fast) p.classList.add('fast'); pr.classList.add('on');
    clearTimeout(printT); printT = setTimeout(function () { p.classList.remove('printing', 'fast'); pr.classList.remove('on'); }, fast ? 520 : 1150);
  }
  function renderCart() {
    var t = totals();
    keepFocus(function () {
      [].forEach.call(document.querySelectorAll('[data-buy]'), function (el) { el.innerHTML = stepHTML(el.dataset.buy); });
      var h = '';
      for (var k in cart) { var p = byId(k); if (!p) continue; var q = cart[k]; h += '<div class="ditem"><div class="r1"><span class="dn">' + esc(p.name) + (p.weight ? ' (' + esc(p.weight) + ')' : '') + '</span><span class="dl">' + money(eff(p) * q) + '</span></div><div class="r2"><span class="dp">' + q + ' x ' + (onSale(p) ? '<s>' + money(p.price) + '</s> ' : '') + money(eff(p)) + '</span>' + stepHTML(k) + '</div></div>'; }
      $('dItems').innerHTML = h || '<div class="empty">NO ITEMS YET.<br><button class="ghost" type="button" id="dBrowse">Browse products</button></div>';
    });
    $('dSum').innerHTML = t.cnt ? sumHTML(t) : ''; paperExtras(t);
    $('toCheckout').disabled = !t.cnt; $('cartBtn').textContent = 'Cart \u00b7 ' + t.cnt;
    if (!$('checkout').hidden) renderSum();
  }
  function refresh() { renderCart(); updateHeroAdd(); }
  function updateHeroAdd() { var b = $('heroAdd'); if (!b || shown < 0 || !PRODUCTS[shown]) return; b.textContent = 'Add to cart \u00b7 ' + money(eff(selVariant(PRODUCTS[shown]))); }

  function focusables(root) { return [].filter.call(root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex="0"]'), function (el) { return el.offsetParent !== null || el === document.activeElement; }); }
  function trap(root, e) {
    if (e.key !== 'Tab') return; var f = focusables(root); if (!f.length) return; var first = f[0], lastEl = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); } else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
  }
  function lock() { locked = !$('drawer').hidden || !$('checkout').hidden; document.body.style.overflow = locked ? 'hidden' : ''; }
  function openDrawer() { lastFocus = document.activeElement; $('toast').classList.remove('on'); $('drawer').hidden = false; $('scrim').hidden = false; lock(); renderCart(); printPaper(false); $('dClose').focus(); }
  function closeDrawer(silent) { $('drawer').hidden = true; $('scrim').hidden = true; lock(); if (!silent && lastFocus && lastFocus.focus) lastFocus.focus(); }

  function renderSum() {
    var t = totals(), h = '<h3>Your order</h3>';
    for (var k in cart) { var p = byId(k); if (p) h += '<div class="line"><span>' + cart[k] + ' \u00d7 ' + esc(p.name) + (p.weight ? ' (' + esc(p.weight) + ')' : '') + '</span><span>' + money(eff(p) * cart[k]) + '</span></div>'; }
    if (!t.cnt) h += '<div class="empty">Your cart is empty.</div>';
    h += sumHTML(t) + '<button class="ghost" id="coEdit" type="button" style="margin-top:12px;width:100%">Change items</button>';
    $('coSum').innerHTML = h; $('coSubmit').disabled = !t.cnt;
  }
  function showCheckout() {
    if (!$('checkout').hidden) return; if (!$('drawer').hidden) closeDrawer(true);
    $('toast').classList.remove('on'); $('checkout').hidden = false; $('coMain').hidden = false; $('coDone').hidden = true; $('coErr').textContent = ''; lock(); renderSum(); $('checkout').scrollTop = 0; $('coTitle').focus();
  }
  function hideCheckout() { if ($('checkout').hidden) return; $('checkout').hidden = true; lock(); $('cartBtn').focus(); }
  function hideCheckoutHash() { if (location.hash === '#checkout') { location.hash = ''; } else hideCheckout(); }
  function route() { if (location.hash === '#checkout') showCheckout(); else hideCheckout(); }
  function field(id, ok, msg) { var el = $(id), er = $(id + '-e'); el.setAttribute('aria-invalid', ok ? 'false' : 'true'); if (er) er.textContent = ok ? '' : msg; return ok; }
  var lastOrder = '';
  function submitOrder(e) {
    e.preventDefault(); var t = totals(); if (!t.cnt) { $('coErr').textContent = 'Your cart is empty. Add a product first.'; return; }
    var name = $('coName').value.trim(), phone = $('coPhone').value.replace(/[^\d+]/g, ''), addr = $('coAddr').value.trim(), city = $('coCity').value.trim();
    var ok = [field('coName', name.length >= 2, 'Enter your full name.'), field('coPhone', phone.replace(/\D/g, '').length >= 10, 'Enter a mobile number with at least 10 digits.'), field('coAddr', addr.length >= 8, 'Enter your street address.'), field('coCity', city.length >= 2, 'Enter your city.')];
    if (ok.indexOf(false) > -1) { $('coErr').textContent = 'Please fix the highlighted fields.'; $(['coName', 'coPhone', 'coAddr', 'coCity'][ok.indexOf(false)]).focus(); return; }
    $('coErr').textContent = '';
    var ref = 'AN-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000)), pay = (document.querySelector('input[name="pay"]:checked') || {}).value || '', L = [], items = [];
    var DIV = '------------------------', when = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
    L.push((SITE.brand || 'Shop').toUpperCase(), 'Order ' + ref, when, DIV);
    for (var k in cart) { var p = byId(k); if (!p) continue; L.push(cart[k] + ' \u00d7 ' + p.name + (p.weight ? ' (' + p.weight + ')' : '') + ' - ' + money(eff(p) * cart[k])); items.push({ id: p.id, name: p.name, qty: cart[k], price: eff(p) }); }
    L.push(DIV, 'Subtotal: ' + money(t.sub), 'Delivery: ' + (t.del ? money(t.del) : 'Free'), 'TOTAL: ' + money(t.total), DIV, 'Payment: ' + pay, '', 'Name: ' + name, 'Phone: ' + $('coPhone').value.trim(), 'Address: ' + addr + ', ' + city + ', ' + $('coProv').value);
    if ($('coEmail').value.trim()) L.push('Email: ' + $('coEmail').value.trim()); if ($('coNotes').value.trim()) L.push('Notes: ' + $('coNotes').value.trim());
    lastOrder = L.join('\n');
    var opt = payOptions().filter(function (o) { return o.name === pay; })[0] || {}, addrFull = addr + ', ' + city + ', ' + $('coProv').value;
    var vars = { brand: SITE.brand || '', ref: ref, date: when, items: items.map(function (i) { return i.qty + ' \u00d7 ' + i.name + (byId(i.id).weight ? ' (' + byId(i.id).weight + ')' : '') + ' - ' + money(i.price * i.qty); }).join('\n'), subtotal: money(t.sub), delivery: t.del ? money(t.del) : 'Free', total: money(t.total), payment: pay, name: name, phone: $('coPhone').value.trim(), address: addrFull, email: $('coEmail').value.trim(), notes: $('coNotes').value.trim() };
    var payNote = fillTpl(opt.note || '', vars); vars.paymentNote = payNote;
    var waText = fillTpl((SITE.waTemplate || '').trim() ? SITE.waTemplate : DEFAULT_WA, vars);
    var d = (SITE.whatsapp || '').replace(/\D/g, ''), wa = $('doneWa'), endpoint = (SITE.orderEndpoint || '').trim();
    $('doneMsg').textContent = 'Thank you, ' + name + '. Your order details are ready.'; $('doneText').textContent = lastOrder;
    if (d.length >= 7) { wa.href = 'https://wa.me/' + d + '?text=' + encodeURIComponent(waText); wa.hidden = false; } else wa.hidden = true;
    if (endpoint) {
      $('doneNote').textContent = 'Sending your order...';
      var payload = { action: 'new', brand: SITE.brand || '', currency: SITE.currency || 'Rs', ref: ref, time: new Date().toISOString(), name: name, phone: $('coPhone').value.trim(), email: $('coEmail').value.trim(), address: addr, city: city, province: $('coProv').value, notes: $('coNotes').value.trim(), payment: pay, subtotal: t.sub, delivery: t.del, total: t.total, items: items, text: lastOrder };
      fetch(endpoint, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) }).then(function () { $('doneNote').textContent = 'Your order has been placed. Reference ' + ref + '. We will contact you to confirm.'; }, function () { $('doneNote').textContent = 'We could not send your order automatically.' + (d.length >= 7 ? ' Please use the WhatsApp button to send it.' : ' Please copy the details and send them to us.'); });
    } else if (d.length >= 7) $('doneNote').textContent = 'Tap the button to send your order to us on WhatsApp.';
    else $('doneNote').textContent = 'Nothing has been sent yet. Please copy the details and send them to us.';
    cart = {}; saveCart(); refresh();
    $('coMain').hidden = true; $('coDone').hidden = false; $('checkout').scrollTop = 0; $('doneTitle').focus();
  }
  function wireShop() {
    cardsEl.addEventListener('click', handleStep); $('dItems').addEventListener('click', handleStep);
    $('dItems').addEventListener('click', function (e) { if (e.target.id === 'dBrowse') { closeDrawer(); $('menu').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); } });
    $('heroAdd').addEventListener('click', function () { if (PRODUCTS[shown]) change(selVariant(PRODUCTS[shown]).id, 1); });
    $('cartBtn').addEventListener('click', openDrawer);
    $('dClose').addEventListener('click', function () { closeDrawer(); }); $('scrim').addEventListener('click', function () { closeDrawer(); });
    $('drawer').addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); trap($('drawer'), e); });
    $('toCheckout').addEventListener('click', function () {
      if (!totals().cnt) return;
      function go() { $('paper').classList.remove('tear'); if (location.hash === '#checkout') showCheckout(); else location.hash = 'checkout'; }
      if (reduce) { go(); return; }
      var p = $('paper'); p.classList.remove('printing', 'fast'); void p.offsetWidth; p.classList.add('tear'); $('printer').classList.remove('on'); setTimeout(go, 520);
    });
    $('coSum').addEventListener('click', function (e) { if (e.target.id === 'coEdit') { hideCheckoutHash(); openDrawer(); } });
    window.addEventListener('hashchange', route);
    $('coBack').addEventListener('click', hideCheckoutHash);
    $('checkout').addEventListener('keydown', function (e) { if (e.key === 'Escape') hideCheckoutHash(); trap($('checkout'), e); });
    ['coName', 'coPhone', 'coAddr', 'coCity'].forEach(function (id) { $(id).addEventListener('input', function () { this.setAttribute('aria-invalid', 'false'); var er = $(id + '-e'); if (er) er.textContent = ''; $('coErr').textContent = ''; }); });
    $('coForm').addEventListener('submit', submitOrder);
    $('doneCopy').addEventListener('click', function () {
      var b = $('doneCopy'); function fb() { var r = document.createRange(); r.selectNodeContents($('doneText')); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
      try { navigator.clipboard.writeText(lastOrder).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy order details'; }, 1500); }, fb); } catch (e) { fb(); }
    });
    $('doneBack').addEventListener('click', function () { cart = {}; saveCart(); refresh(); $('coForm').reset(); hideCheckoutHash(); });
    $('prev').addEventListener('click', function () { goTo(shown - 1); }); $('next').addEventListener('click', function () { goTo(shown + 1); });
  }

  /* ---------- manifesto and footer ---------- */
  var manEl, wEls = [], lastLit = -1, meltMap, foot, lastMelt = -1;
  function buildManifesto() {
    var t = SITE.manifesto || '', gold = {}; (SITE.manifestoGold || []).forEach(function (w) { gold[String(w).toLowerCase()] = 1; });
    manEl.hidden = !t; var el = $('manText'); el.textContent = ''; wEls = [];
    t.trim().split(/\s+/).filter(Boolean).forEach(function (w, i, arr) {
      var s = document.createElement('span'); s.className = 'w' + (gold[w.toLowerCase().replace(/[^a-z]/g, '')] ? ' g' : ''); s.textContent = w; el.appendChild(s); wEls.push(s); if (i < arr.length - 1) el.appendChild(document.createTextNode(' '));
    });
    lastLit = -1;
  }
  function manifesto() {
    if (manEl.hidden) return; var r = manEl.getBoundingClientRect(); if (r.bottom < 0 || r.top > window.innerHeight * 2) return;
    var p = clamp(-r.top / (r.height - window.innerHeight), 0, 1), lit = Math.max(4, Math.round(p * 1.15 * wEls.length)); if (lit === lastLit) return; lastLit = lit;
    wEls.forEach(function (w, i) { w.classList.toggle('on', i < lit); });
  }
  function melt() {
    var r = foot.getBoundingClientRect(), vh = window.innerHeight; if (r.top > vh || r.bottom < 0) return;
    var p = clamp((vh - r.top) / (r.height * .9), 0, 1), sc = reduce ? 0 : Math.round(p * 70); if (sc === lastMelt) return; lastMelt = sc; meltMap.setAttribute('scale', String(sc));
  }

  /* ---------- main loop ---------- */
  var pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', function (e) { pointer.tx = e.clientX / innerWidth - .5; pointer.ty = e.clientY / innerHeight - .5; }, { passive: true });
  function frame(now) {
    requestAnimationFrame(frame);
    if (locked) { last = now; return; }
    var dt = Math.min(.05, (now - last) / 1000); last = now;
    var n = PRODUCTS.length, r = hero.getBoundingClientRect(), vh = window.innerHeight;
    var prog = clamp(-r.top / Math.max(1, hero.offsetHeight - vh), 0, 1), target = n > 1 ? prog * (n - 1) : 0, prev = smoothT;
    smoothT += (target - smoothT) * (reduce ? 1 : .1); if (Math.abs(target - smoothT) < .0008) smoothT = target;
    var idx = clamp(Math.round(smoothT), 0, n - 1); if (idx !== shown) setWorld(idx);
    if (three && r.bottom > 0 && r.top < vh) {
      pointer.x += (pointer.tx - pointer.x) * .06; pointer.y += (pointer.ty - pointer.y) * .06;
      var frac = n > 1 ? smoothT - Math.floor(smoothT + 1e-6) : prog; if (frac < 0) frac = 0; var e = sstep(.2, .8, frac), lift = Math.sin(frac * Math.PI);
      three.draw(now / 1000, dt, { rotY: (reduce ? 0 : Math.PI * 2 * e) + pointer.x * .5, rotX: pointer.y * .2, lift: reduce ? 0 : lift, vel: clamp((smoothT - prev) * dt * 900, -3, 3), px: pointer.x });
    }
    hint.classList.toggle('off', window.scrollY > 40);
    manifesto(); melt();
  }

  function start() {
    hero = $('hero'); stage = $('stage'); giant = $('giant'); gSpans = giant.querySelectorAll('span'); dotsEl = $('dots'); hint = $('hint');
    cardsEl = $('cards'); filtersEl = $('filters'); manEl = $('man'); foot = $('foot'); meltMap = $('meltMap');
    renderPayments(); fillText();
    if (!PRODUCTS.length) { hero.hidden = true; $('menu').hidden = true; manEl.hidden = true; }
    loadCart(); buildHero(); buildCards(); buildManifesto(); wireShop();
    baked = PRODUCTS.map(bakeOne);
    try { three = AroStage.createStage($('gl'), stage); three.setProducts(PRODUCTS, baked); } catch (e) { stage.classList.add('nogl'); }
    if (window.ResizeObserver && three) new ResizeObserver(function () { three.resize(); }).observe(stage);
    window.addEventListener('resize', function () { if (three) three.resize(); });
    refreshThumbs(); setFilter('Everything'); if (PRODUCTS.length) setWorld(0); refresh(); route(); loadArtwork();
    requestAnimationFrame(frame);
    if (document.fonts && document.fonts.load) {
      Promise.all([document.fonts.load('400 100px Anton'), document.fonts.load('400 40px Marcellus'), document.fonts.load('700 40px Cabin'), document.fonts.load('500 30px "DM Sans"')]).then(rebakeAll, function () { });
    }
  }
})();
