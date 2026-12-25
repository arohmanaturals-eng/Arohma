/*
 * stage.js - shared by the website and the admin panel.
 *   AroStage.bake(product, site)   -> { pack, main, inside }  canvases for the pack artwork
 *   AroStage.createStage(canvas, host) -> 3D stage (stand-up pouch, glass jar, ingredient burst)
 * Requires three.js (r128) to be loaded first.
 */
(function (g) {
  'use strict';

  /* ---------- helpers ---------- */
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function hex(v, d) { return /^#[0-9a-f]{6}$/i.test(v || '') ? v : (d || '#888888'); }
  function lum(h) { h = hex(h); return 0.2126 * parseInt(h.substr(1, 2), 16) / 255 + 0.7152 * parseInt(h.substr(3, 2), 16) / 255 + 0.0722 * parseInt(h.substr(5, 2), 16) / 255; }
  function mix(a, b, t) { a = hex(a); b = hex(b); var o = '#'; for (var i = 1; i < 7; i += 2) { var x = parseInt(a.substr(i, 2), 16), y = parseInt(b.substr(i, 2), 16), v = Math.round(x + (y - x) * t); o += (v < 16 ? '0' : '') + v.toString(16); } return o; }
  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hash(s) { s = String(s); var h = 7; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
  function mkCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function cover(c, im, x, y, w, h) {
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height;
    var s = Math.max(w / iw, h / ih), dw = iw * s, dh = ih * s;
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.drawImage(im, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); c.restore();
  }
  function ls(c, px) { try { c.letterSpacing = px + 'px'; } catch (e) { } }
  function fitFont(c, txt, maxW, start, f, wt, sp) {
    var s = start;
    for (;;) { c.font = wt + ' ' + s + 'px ' + f; ls(c, sp); if (c.measureText(txt).width <= maxW || s <= 18) break; s -= 2; }
    return s;
  }
  function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function splitName(name) {
    var w = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return ['Product'];
    if (w.length < 2) return [w[0]];
    var h = Math.ceil(w.length / 2);
    return [w.slice(0, h).join(' '), w.slice(h).join(' ')];
  }

  var ACC = '#CDA95D';
  function gset(c, lw) { c.strokeStyle = ACC; c.fillStyle = ACC; c.lineWidth = lw || 4; c.lineJoin = 'round'; c.lineCap = 'round'; }

  /* ---------- line-art library for pouch fronts ---------- */
  function leafPath(c, len, w) { c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(w, -len * .3, w, -len * .8, 0, -len); c.bezierCurveTo(-w, -len * .8, -w, -len * .3, 0, 0); }
  function leafFill(c, x, y, len, w, ang, vein) { c.save(); c.translate(x, y); c.rotate(ang); c.fillStyle = ACC; leafPath(c, len, w); c.fill(); c.strokeStyle = vein; c.lineWidth = 3; c.beginPath(); c.moveTo(0, -len * .08); c.lineTo(0, -len * .85); c.stroke(); c.restore(); }
  function leafLine(c, x, y, len, w, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); leafPath(c, len, w); c.stroke(); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -len * .92); c.stroke(); for (var k = 1; k <= 3; k++) { var yy = -len * (.2 + k * .2); c.beginPath(); c.moveTo(0, yy); c.lineTo(w * .55, yy - len * .1); c.moveTo(0, yy); c.lineTo(-w * .55, yy - len * .1); c.stroke(); } c.restore(); }
  function pepper(c, x, y, len, ang, flip) {
    c.save(); c.translate(x, y); c.rotate(ang); if (flip) c.scale(-1, 1); gset(c, 4);
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(len * .28, len * .05, len * .32, len * .5, len * .1, len * .95);
    c.bezierCurveTo(len * .02, len * 1.02, -len * .04, len * .98, -len * .05, len * .9); c.bezierCurveTo(-len * .2, len * .5, -len * .22, len * .1, 0, 0); c.stroke();
    c.beginPath(); c.moveTo(-len * .12, len * .04); c.quadraticCurveTo(-len * .02, -len * .04, len * .14, len * .02); c.stroke();
    c.beginPath(); c.moveTo(len * .01, 0); c.quadraticCurveTo(len * .02, -len * .12, len * .14, -len * .2); c.stroke();
    c.beginPath(); c.moveTo(len * .1, len * .15); c.quadraticCurveTo(len * .16, len * .5, len * .07, len * .8); c.stroke();
    c.restore();
  }
  function root(c, x, y, len, w, ang) {
    c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); var hl = len / 2, hw = w / 2;
    c.beginPath(); c.moveTo(-hl + hw, -hw); c.lineTo(hl - hw, -hw); c.arc(hl - hw, 0, hw, -Math.PI / 2, Math.PI / 2); c.lineTo(-hl + hw, hw); c.arc(-hl + hw, 0, hw, Math.PI / 2, Math.PI * 1.5); c.closePath(); c.stroke();
    for (var k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(k * len * .2, -hw); c.quadraticCurveTo(k * len * .2 + hw * .5, 0, k * len * .2, hw); c.stroke(); }
    c.beginPath(); c.arc(hl * .25, -hw - hw * .2, hw * .45, Math.PI, 0); c.stroke();
    c.restore();
  }
  function slice(c, x, y, rx, ry, ang, segs) {
    c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4);
    c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, 6.283); c.stroke();
    c.beginPath(); c.ellipse(0, 0, rx * .78, ry * .78, 0, 0, 6.283); c.stroke();
    if (!segs) { c.beginPath(); c.ellipse(0, 0, rx * .45, ry * .45, 0, 0, 6.283); c.stroke(); }
    for (var k = 0; k < segs; k++) { var a = k / segs * 6.283; c.beginPath(); c.moveTo(Math.cos(a) * rx * .12, Math.sin(a) * ry * .12); c.lineTo(Math.cos(a) * rx * .78, Math.sin(a) * ry * .78); c.stroke(); }
    c.restore();
  }
  function seed(c, x, y, r, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 3); c.beginPath(); c.ellipse(0, 0, r, r * 1.5, 0, 0, 6.283); c.stroke(); c.beginPath(); c.moveTo(0, -r * 1.2); c.lineTo(0, r * 1.2); c.stroke(); c.restore(); }
  function flake(c, x, y, s, ang, r) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 3); c.beginPath(); for (var k = 0; k < 6; k++) { var a = k / 6 * 6.283, d = s * (.6 + r() * .6), px = Math.cos(a) * d * 1.3, py = Math.sin(a) * d * .8; if (k) c.lineTo(px, py); else c.moveTo(px, py); } c.closePath(); c.stroke(); c.restore(); }
  function star(c, x, y, R, r, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); c.beginPath(); for (var k = 0; k < 16; k++) { var a = k * Math.PI / 8, d = k % 2 ? r : R, px = Math.cos(a) * d, py = Math.sin(a) * d; if (k) c.lineTo(px, py); else c.moveTo(px, py); } c.closePath(); c.stroke(); c.beginPath(); c.arc(0, 0, r * .45, 0, 6.283); c.stroke(); c.restore(); }
  function stick(c, x, y, len, w, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); var hl = len / 2, hw = w / 2; c.beginPath(); c.moveTo(-hl, -hw); c.lineTo(hl, -hw); c.moveTo(-hl, hw); c.lineTo(hl, hw); c.stroke(); c.beginPath(); c.ellipse(hl, 0, hw * .55, hw, 0, 0, 6.283); c.stroke(); c.beginPath(); c.ellipse(hl, 0, hw * .25, hw * .5, 0, 0, 6.283); c.stroke(); c.beginPath(); c.arc(-hl, 0, hw, Math.PI / 2, Math.PI * 1.5); c.stroke(); c.restore(); }
  function clove(c, x, y, len, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); c.beginPath(); c.moveTo(0, 0); c.lineTo(len * .12, len * .62); c.lineTo(-len * .12, len * .62); c.closePath(); c.stroke(); c.beginPath(); c.arc(0, -len * .06, len * .14, 0, 6.283); c.stroke(); c.beginPath(); c.moveTo(-len * .2, len * .02); c.lineTo(len * .2, len * .02); c.stroke(); c.restore(); }
  function cori(c, x, y, len, ang) { c.save(); c.translate(x, y); c.rotate(ang); gset(c, 4); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -len * .6); c.stroke(); [-.9, 0, .9].forEach(function (a) { c.save(); c.translate(0, -len * .6); c.rotate(a); leafLine(c, 0, 0, len * .4, len * .16, 0); c.restore(); }); c.restore(); }
  function scatter(c, x0, y0, w, h, count, sd, fn) { var r = rng(sd); for (var k = 0; k < count; k++) { fn(c, x0 + r() * w, y0 + r() * h, r); } }
  var ART = {
    chilli: function (c) { pepper(c, 150, 590, 370, .28, false); pepper(c, 255, 625, 320, 0, false); pepper(c, 830, 690, 270, .12, true); slice(c, 880, 955, 50, 36, .3, 6); slice(c, 200, 1420, 64, 46, -.2, 6); seed(c, 300, 1400, 9, .4); seed(c, 330, 1440, 9, -.3); seed(c, 360, 1395, 9, .8); pepper(c, 520, 1345, 170, 1.25, false); },
    crushed: function (c) { pepper(c, 160, 600, 360, .22, false); scatter(c, 110, 930, 210, 80, 6, 3, function (c, x, y, r) { flake(c, x, y, 26, r() * 3, r); }); scatter(c, 730, 670, 220, 330, 12, 5, function (c, x, y, r) { flake(c, x, y, 30, r() * 3, r); }); scatter(c, 110, 1350, 400, 170, 12, 9, function (c, x, y, r) { flake(c, x, y, 26, r() * 3, r); }); pepper(c, 540, 1350, 150, 1.2, false); },
    turmeric: function (c) { root(c, 215, 700, 330, 92, -1.15); root(c, 165, 860, 300, 84, -.65); root(c, 245, 990, 230, 70, -.2); root(c, 830, 780, 250, 76, .95); slice(c, 860, 960, 52, 44, 0, 0); root(c, 300, 1430, 300, 74, -.1); slice(c, 520, 1430, 50, 42, 0, 0); },
    chaat: function (c) { slice(c, 190, 650, 82, 82, 0, 8); leafLine(c, 150, 960, 190, 62, -.35); leafLine(c, 250, 980, 170, 56, .45); leafLine(c, 800, 780, 210, 66, .4); scatter(c, 740, 860, 190, 140, 8, 4, function (c, x, y, r) { seed(c, x, y, 9, r() * 3); }); scatter(c, 110, 1360, 320, 150, 9, 2, function (c, x, y, r) { seed(c, x, y, 9, r() * 3); }); leafLine(c, 500, 1500, 150, 50, 1.1); },
    garam: function (c) { stick(c, 190, 640, 300, 44, -1.25); stick(c, 255, 690, 280, 40, -1.1); star(c, 175, 930, 72, 34, .2); star(c, 830, 700, 62, 30, -.1); clove(c, 800, 800, 120, .5); clove(c, 880, 860, 110, -.4); star(c, 860, 990, 40, 19, .3); leafLine(c, 170, 1400, 130, 40, 1.2); leafLine(c, 260, 1440, 130, 40, 1.55); leafLine(c, 350, 1410, 130, 40, 1.9); star(c, 480, 1430, 46, 22, .1); },
    dhania: function (c) { cori(c, 200, 980, 380, -.12); cori(c, 130, 960, 260, -.45); scatter(c, 740, 680, 190, 330, 12, 6, function (c, x, y, r) { seed(c, x, y, 10, r() * 3); }); cori(c, 260, 1500, 180, 1.3); scatter(c, 120, 1360, 200, 120, 7, 8, function (c, x, y, r) { seed(c, x, y, 9, r() * 3); }); }
  };
  var ART_KEYS = ['none', 'chilli', 'crushed', 'turmeric', 'chaat', 'garam', 'dhania'];


  /* ---------- baking: pouch front ---------- */
  function drawWindow(c, p) {
    var wx = 97, wy = 1024, ww = 827, wh = 270, r = rng(hash(p.id) + 3), ins = hex(p.inside, '#8F1A12');
    var coarse = p.grain === 'coarse', size = coarse ? 5 : 2, n = coarse ? 2600 : 9000;
    var dots = [mix(ins, '#ffffff', .2), mix(ins, '#000000', .35), mix(ins, '#ffffff', .08), mix(ins, '#000000', .15)];
    c.save(); rr(c, wx, wy, ww, wh, 16); c.clip();
    c.fillStyle = ins; c.fillRect(wx, wy, ww, wh);
    for (var k = 0; k < n; k++) {
      c.fillStyle = dots[Math.floor(r() * dots.length)]; c.globalAlpha = .55 + r() * .4;
      c.beginPath(); c.ellipse(wx + r() * ww, wy + r() * wh, size * (.5 + r()), size * (.4 + r() * .6), r() * 3.14, 0, 6.283); c.fill();
    }
    c.globalAlpha = 1;
    var gg = c.createLinearGradient(0, wy, 0, wy + wh); gg.addColorStop(0, 'rgba(0,0,0,.4)'); gg.addColorStop(.45, 'rgba(0,0,0,0)'); gg.addColorStop(1, 'rgba(255,255,255,.08)');
    c.fillStyle = gg; c.fillRect(wx, wy, ww, wh);
    c.fillStyle = 'rgba(255,255,255,.07)'; c.beginPath(); c.moveTo(wx + ww * .55, wy); c.lineTo(wx + ww * .75, wy); c.lineTo(wx + ww * .45, wy + wh); c.lineTo(wx + ww * .25, wy + wh); c.closePath(); c.fill();
    c.restore();
    gset(c, 7); rr(c, wx, wy, ww, wh, 16); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 2; rr(c, wx + 8, wy + 8, ww - 16, wh - 16, 10); c.stroke();
  }
  function drawSeal(c, cx, cy, R, text) {
    gset(c, 4); c.beginPath(); var m = 26, steps = m * 8;
    for (var k = 0; k <= steps; k++) { var a = k / steps * 6.283, d = R + Math.sin(a * m) * 6, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; if (k) c.lineTo(x, y); else c.moveTo(x, y); }
    c.closePath(); c.stroke(); c.beginPath(); c.arc(cx, cy, R - 18, 0, 6.283); c.stroke();
    var parts = String(text || '100%|PURE').split('|');
    c.fillStyle = ACC; c.textAlign = 'center'; c.font = '700 50px Cabin,sans-serif'; ls(c, 1);
    if (parts.length > 1) { c.fillText(parts[0], cx, cy - 4); c.fillText(parts[1], cx, cy + 48); } else { c.fillText(parts[0], cx, cy + 16); }
    ls(c, 0);
  }
  function bakePouch(p, site) {
    var TW = 1024, TH = 1632, cv = mkCanvas(TW, TH), c = cv.getContext('2d');
    var body = hex(p.label, '#141210'), dark = lum(body) < .55;
    ACC = hex(p.acc, '#CDA95D');
    var grad = c.createLinearGradient(0, 0, TW, TH); grad.addColorStop(0, mix(body, '#ffffff', dark ? .05 : 0)); grad.addColorStop(1, mix(body, '#000000', dark ? .3 : .08));
    c.fillStyle = grad; c.fillRect(0, 0, TW, TH);
    if (p._img) { cover(c, p._img, 0, 0, TW, TH); return cv; }
    var lineA = dark ? 'rgba(255,255,255,' : 'rgba(0,0,0,';
    c.fillStyle = lineA + '.045)'; for (var y = 8; y < 176; y += 9) c.fillRect(0, y, TW, 2);
    c.fillStyle = lineA + '.14)'; c.fillRect(0, 190, TW, 3); c.fillRect(0, 214, TW, 3);
    c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(0, 193, TW, 21); c.fillStyle = lineA + '.05)'; c.fillRect(0, 196, TW, 2);
    if (p.art && ART[p.art]) ART[p.art](c);
    drawWindow(c, p);
    var leafVein = body;
    if (!site || site.showLogoLeaves !== false) { leafFill(c, 735, 405, 120, 46, -.45, leafVein); leafFill(c, 735, 405, 142, 50, .6, leafVein); leafFill(c, 735, 405, 110, 44, 1.45, leafVein); }
    var words = String((site && site.brand) || 'Brand').trim().split(/\s+/), big = words[0], small = words.slice(1).join(' ').toLowerCase();
    c.fillStyle = ACC; c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    fitFont(c, big, 500, 150, 'Marcellus,Georgia,serif', 400, 4); c.fillText(big, small ? 213 : 150, 480);
    if (small) { c.textAlign = 'right'; c.font = '400 62px Marcellus,Georgia,serif'; ls(c, 14); c.fillText(small, 728, 548); }
    var L = splitName(p.name), sz = 128;
    L.forEach(function (t) { var z = fitFont(c, t.toUpperCase(), 440, 128, 'Cabin,sans-serif', 700, 2); if (z < sz) sz = z; });
    c.font = '700 ' + sz + 'px Cabin,sans-serif'; ls(c, 2); c.fillStyle = ACC; c.textAlign = 'center';
    var b1 = 748 - sz * .05; L.forEach(function (t, i) { c.fillText(t.toUpperCase(), 512, b1 + i * sz * 1.06); });
    var tg = String(p.sub || ''); fitFont(c, tg, 440, 40, 'Cabin,sans-serif', 400, 1); c.fillText(tg, 512, L.length > 1 ? 905 : 905 - sz * .55);
    ls(c, 0);
    if (!site || site.showSeal !== false) drawSeal(c, 802, 1445, 105, site && site.sealText);
    c.fillStyle = ACC; c.textAlign = 'left'; c.font = '400 38px Cabin,sans-serif'; ls(c, 1);
    c.fillText(p.weight ? 'Net Wt. ' + p.weight : '', 100, 1580); ls(c, 0);
    return cv;
  }

  /* ---------- baking: jar label and contents ---------- */
  function bakeJarLabel(p, site) {
    var cv = mkCanvas(2048, 512), c = cv.getContext('2d'), body = hex(p.label, '#3A2A22');
    c.fillStyle = body; c.fillRect(0, 0, 2048, 512);
    var px = 674, pw = 700;
    if (p._img) { cover(c, p._img, px, 0, pw, 512); }
    else {
      var dark = lum(body) < .55, ink = dark ? '#F4ECDD' : '#17120D', acc = hex(p.acc, dark ? '#DDBB6C' : '#7A5A1E');
      var brand = String((site && site.brand) || 'Brand').toUpperCase();
      c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillStyle = ink;
      fitFont(c, brand, 600, 64, 'Marcellus,Georgia,serif', 400, 6); c.fillText(brand, 1024, 92); ls(c, 0);
      c.fillStyle = acc; c.font = '500 24px "DM Sans",sans-serif'; ls(c, 3); c.fillText(String((site && site.tagline) || '').slice(0, 40), 1024, 136); ls(c, 0);
      c.fillRect(884, 164, 280, 3);
      var L = splitName(p.name), sz = 120;
      L.forEach(function (t) { var z = fitFont(c, t.toUpperCase(), 620, 120, 'Marcellus,Georgia,serif', 400, 2); if (z < sz) sz = z; });
      c.font = '400 ' + sz + 'px Marcellus,Georgia,serif'; ls(c, 2); c.fillStyle = ink;
      var yy = L.length > 1 ? 256 : 300; L.forEach(function (t, i) { c.fillText(t.toUpperCase(), 1024, yy + i * sz); });
      ls(c, 0); c.fillStyle = acc; c.font = '500 28px "DM Sans",sans-serif'; c.fillText(String(p.sub || '').slice(0, 44), 1024, yy + (L.length - 1) * sz + 56);
      c.font = '500 26px "DM Sans",sans-serif'; c.fillText(p.weight || '', 1024, 462);
    }
    c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(px - 6, 0, 6, 512); c.fillRect(px + pw, 0, 6, 512);
    return cv;
  }
  function bakeJarInside(p) {
    var cv = mkCanvas(1024, 512), c = cv.getContext('2d'), ins = hex(p.inside, '#4B2415');
    if (p._photo) { cover(c, p._photo, 0, 0, 1024, 512); return cv; }
    c.fillStyle = mix(ins, '#000000', .45); c.fillRect(0, 0, 1024, 512); var r = rng(hash(p.id) + 31);
    for (var k = 0; k < 460; k++) {
      var x = r() * 1024, y = r() * 512, rad = 24 + r() * 22, col = mix(ins, r() < .55 ? '#000000' : '#ffffff', r() * .3);
      for (var dx = -1024; dx <= 1024; dx += 1024) {
        var gr = c.createRadialGradient(x + dx - rad * .3, y - rad * .35, rad * .1, x + dx, y, rad); gr.addColorStop(0, mix(col, '#ffffff', .35)); gr.addColorStop(.6, col); gr.addColorStop(1, mix(col, '#000000', .5));
        c.fillStyle = gr; c.beginPath(); c.ellipse(x + dx, y, rad * (1 + r() * .15), rad * .82, r() * 3, 0, 6.283); c.fill();
      }
    }
    return cv;
  }
  function bake(p, site) {
    if (p.pack === 'jar') return { pack: 'jar', main: bakeJarLabel(p, site), inside: bakeJarInside(p) };
    return { pack: 'pouch', main: bakePouch(p, site) };
  }

  /* ---------- ingredient burst specs ---------- */
  var BURSTS = {
    none: [],
    chilli: [['chili', 9]],
    crushed: [['flake', 24], ['seed', 10], ['chili', 2]],
    turmeric: [['root', 5], ['slice', 3]],
    chaat: [['lemon', 3], ['mint', 6], ['cumin', 14]],
    garam: [['cinn', 4], ['star', 4], ['clove', 8], ['pod', 6]],
    dhania: [['cori', 6], ['cseed', 16]]
  };
  var BURST_KEYS = Object.keys(BURSTS);
  var SC = { chili: [1, 1.45], flake: [.8, 1.6], seed: [.8, 1.3], root: [1, 1.5], slice: [1, 1.5], lemon: [1, 1.5], mint: [1, 1.6], cumin: [1.2, 2], cinn: [1, 1.5], star: [1, 1.6], clove: [1.2, 2], pod: [1, 1.6], cori: [1, 1.5], cseed: [1.2, 2] };

  /* ---------- 3D stage ---------- */
  function createStage(canvas, host) {
    var THREE = g.THREE;
    var reduce = g.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(g.devicePixelRatio || 1, 2)); renderer.outputEncoding = THREE.sRGBEncoding;
    var scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, .1, 60);
    scene.add(new THREE.AmbientLight(0xffffff, .8));
    var key = new THREE.DirectionalLight(0xfff0d8, 1.2); key.position.set(2.5, 3, 4); scene.add(key);
    var rim = new THREE.PointLight(0xffffff, 1.5, 14); rim.position.set(-3, 1.5, -2.5); scene.add(rim);
    var fill = new THREE.PointLight(0xffe2b0, .8, 12); fill.position.set(3, -1.5, 3); scene.add(fill);
    var maxA = renderer.capabilities.getMaxAnisotropy();
    var rig = new THREE.Group(); scene.add(rig);

    /* pouch */
    var PW = 1.6, PH = 2.55, PR = .14, pg = new THREE.PlaneGeometry(PW, PH, 48, 96), pp = pg.attributes.position;
    for (var k = 0; k < pp.count; k++) {
      var ox = pp.getX(k), oy = pp.getY(k), u = ox / (PW / 2), v = oy / (PH / 2), hw = PW / 2, dy = Math.abs(oy) - (PH / 2 - PR);
      if (dy > 0) hw = PW / 2 - PR + Math.sqrt(Math.max(0, PR * PR - dy * dy));
      pp.setX(k, ox * hw / (PW / 2));
      pp.setZ(k, (.05 + .33 * sstep(.86, .35, v)) * Math.sqrt(Math.max(0, 1 - u * u)) * sstep(-1, -.82, v) * (1 - sstep(.93, 1, v)));
    }
    pg.computeVertexNormals();
    var pouchMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: .5, metalness: .12, clearcoat: .25, clearcoatRoughness: .5 });
    var pouch = new THREE.Group(), pf = new THREE.Mesh(pg, pouchMat), pbMat = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: .55, metalness: .12 }), pb = new THREE.Mesh(pg, pbMat);
    pb.rotation.y = Math.PI; pouch.add(pf); pouch.add(pb); rig.add(pouch);

    /* jar */
    var V = function (x, y) { return new THREE.Vector2(x, y); };
    var glassGeo = new THREE.LatheGeometry([V(0, -1.02), V(.5, -1.02), V(.6, -.98), V(.63, -.9), V(.63, .62), V(.6, .78), V(.52, .9), V(.5, .98), V(.5, 1.1), V(.53, 1.12), V(.53, 1.16), V(0, 1.16)], 64);
    var glassMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .2, roughness: .04, metalness: 0, clearcoat: 1, clearcoatRoughness: .05, side: THREE.DoubleSide, depthWrite: false });
    var inGeo = new THREE.LatheGeometry([V(0, -.97), V(.54, -.97), V(.58, -.9), V(.585, .5), V(.55, .66), V(.3, .72), V(0, .74)], 64);
    var inMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .35, metalness: .05 });
    var labGeo = new THREE.CylinderGeometry(.64, .64, .95, 96, 1, true);
    var labMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, metalness: 0, side: THREE.DoubleSide });
    var capGeo = new THREE.CylinderGeometry(.56, .58, .42, 96, 1), cp = capGeo.attributes.position;
    for (var q = 0; q < cp.count; q++) { var cx = cp.getX(q), cz = cp.getZ(q), a = Math.atan2(cx, cz), f = 1 + .012 * Math.sin(a * 60); cp.setX(q, cx * f); cp.setZ(q, cz * f); }
    capGeo.computeVertexNormals();
    var capMat = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0c, roughness: .28, metalness: .1, clearcoat: 1, clearcoatRoughness: .2 });
    var jar = new THREE.Group(), gl = new THREE.Mesh(glassGeo, glassMat), ins = new THREE.Mesh(inGeo, inMat), lab = new THREE.Mesh(labGeo, labMat), cap = new THREE.Mesh(capGeo, capMat);
    lab.position.y = -.12; cap.position.y = 1.37; gl.renderOrder = 3;
    jar.add(ins); jar.add(lab); jar.add(cap); jar.add(gl); jar.position.y = -.28; rig.add(jar); jar.visible = false;

    /* dust */
    var dc = mkCanvas(64, 64), dx = dc.getContext('2d'), gr = dx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.6, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); dx.fillStyle = gr; dx.fillRect(0, 0, 64, 64);
    var dotTex = new THREE.CanvasTexture(dc), N = 240, dpos = new Float32Array(N * 3), dsp = new Float32Array(N);
    for (var i = 0; i < N; i++) { dpos[i * 3] = (Math.random() - .5) * 10; dpos[i * 3 + 1] = (Math.random() - .5) * 9; dpos[i * 3 + 2] = (Math.random() - .5) * 5; dsp[i] = .08 + Math.random() * .2; }
    var dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    var dm = new THREE.PointsMaterial({ size: .07, map: dotTex, transparent: true, opacity: .7, depthWrite: false, color: 0xffffff }); scene.add(new THREE.Points(dg, dm));

    /* ingredient burst */
    var burstGroup = new THREE.Group(); scene.add(burstGroup);
    function std(col, rough) { return new THREE.MeshStandardMaterial({ color: col, roughness: rough, metalness: 0, side: THREE.DoubleSide }); }
    function noisy(geo, amt) { var p = geo.attributes.position; for (var q2 = 0; q2 < p.count; q2++) { var x = p.getX(q2), y = p.getY(q2), z = p.getZ(q2), f2 = 1 + amt * Math.sin(x * 37 + y * 23) * Math.cos(z * 29 + x * 11); p.setXYZ(q2, x * f2, y * f2, z * f2); } geo.computeVertexNormals(); return geo; }
    function leafG(len, wd) { var sh = new THREE.Shape(); sh.moveTo(0, 0); sh.bezierCurveTo(wd, len * .25, wd, len * .75, 0, len); sh.bezierCurveTo(-wd, len * .75, -wd, len * .25, 0, 0); var ge = new THREE.ShapeGeometry(sh, 10); ge.translate(0, -len / 2, 0); return ge; }
    function chiliGeo() {
      var curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, .32, 0), new THREE.Vector3(.04, .16, .02), new THREE.Vector3(.1, -.02, 0), new THREE.Vector3(.1, -.2, -.02), new THREE.Vector3(.02, -.34, 0)]);
      var T = 28, R = 10, ge = new THREE.TubeGeometry(curve, T, .07, R, false), pos = ge.attributes.position;
      for (var i2 = 0; i2 <= T; i2++) {
        var t = i2 / T, c = curve.getPointAt(t), f3 = t < .1 ? .55 + t * 4.5 : Math.pow(1 - t, .7) * 1.05 + .02;
        for (var j = 0; j <= R; j++) { var ix = i2 * (R + 1) + j; pos.setXYZ(ix, c.x + (pos.getX(ix) - c.x) * f3, c.y + (pos.getY(ix) - c.y) * f3, c.z + (pos.getZ(ix) - c.z) * f3); }
      }
      ge.computeVertexNormals(); return ge;
    }
    function starGeo() { var sh = new THREE.Shape(); for (var q3 = 0; q3 < 16; q3++) { var a2 = q3 * Math.PI / 8, d = q3 % 2 ? .06 : .13, x = Math.cos(a2) * d, y = Math.sin(a2) * d; if (q3) sh.lineTo(x, y); else sh.moveTo(x, y); } sh.closePath(); var ge = new THREE.ExtrudeGeometry(sh, { depth: .03, bevelEnabled: false }); ge.translate(0, 0, -.015); return ge; }
    var MT = {
      chili: new THREE.MeshPhysicalMaterial({ color: 0xD8231A, roughness: .3, clearcoat: .8, clearcoatRoughness: .2 }),
      chili2: new THREE.MeshPhysicalMaterial({ color: 0xB5170F, roughness: .35, clearcoat: .7, clearcoatRoughness: .25 }),
      green: std(0x3F7D26, .6), fl: [std(0xD9481E, .6), std(0xB3301A, .6), std(0xF0702A, .55)], seedPale: std(0xF0D9A0, .6),
      rootSide: std(0xB9700A, .85), rootCut: std(0xF2A91A, .7), rind: std(0xE8D23A, .6), pulp: std(0xF7EA9A, .7), mint: std(0x4C8F2A, .65), cumin: std(0x7A5A2B, .7),
      cinn: std(0x8A4B22, .9), star: std(0x6B3A1E, .7), clove: std(0x3A1F10, .7), card: std(0x9CB36A, .65), cori: std(0x5B9A3A, .65), cseed: std(0xC9A765, .7)
    };
    var G = {
      chili: chiliGeo(), cap: new THREE.CylinderGeometry(.05, .065, .07, 10), stem: new THREE.CylinderGeometry(.012, .018, .14, 6),
      flake: noisy(new THREE.IcosahedronGeometry(.07, 0), .4), seed: new THREE.SphereGeometry(.02, 8, 6), root: noisy(new THREE.SphereGeometry(.1, 20, 14), .28),
      slice: new THREE.CylinderGeometry(.12, .12, .03, 24), lemon: new THREE.CylinderGeometry(.15, .15, .025, 28), leaf: leafG(.32, .13),
      cinn: noisy(new THREE.CylinderGeometry(.035, .035, .5, 14, 6), .12), star: starGeo(), cl: new THREE.ConeGeometry(.02, .15, 8), clh: new THREE.SphereGeometry(.035, 10, 8),
      pod: new THREE.SphereGeometry(.05, 12, 10), cs: new THREE.SphereGeometry(.035, 10, 8)
    };
    function mesh(ge, m) { return new THREE.Mesh(ge, m); }
    function grp(m) { var gg = new THREE.Group(); gg.add(m); return gg; }
    var MK = {
      chili: function (r) { var gg = new THREE.Group(); gg.add(mesh(G.chili, r() < .5 ? MT.chili : MT.chili2)); var c = mesh(G.cap, MT.green); c.position.y = .335; gg.add(c); var st = mesh(G.stem, MT.green); st.position.set(.03, .41, 0); st.rotation.z = -.35; gg.add(st); return gg; },
      flake: function (r) { var m = mesh(G.flake, MT.fl[Math.floor(r() * 3)]); m.scale.set(1.6, .5, 1.1); return grp(m); },
      seed: function () { var m = mesh(G.seed, MT.seedPale); m.scale.set(1, .6, 1.4); return grp(m); },
      root: function () { var gg = new THREE.Group(), m = mesh(G.root, MT.rootSide); m.scale.set(1, 2.7, 1); gg.add(m); var a3 = mesh(G.root, MT.rootSide); a3.scale.set(.6, 1.2, .6); a3.position.set(.08, .1, 0); gg.add(a3); var b = mesh(G.root, MT.rootSide); b.scale.set(.5, 1, .5); b.position.set(-.07, -.12, .04); gg.add(b); return gg; },
      slice: function () { return grp(mesh(G.slice, [MT.rootSide, MT.rootCut, MT.rootCut])); },
      lemon: function () { return grp(mesh(G.lemon, [MT.rind, MT.pulp, MT.pulp])); },
      mint: function () { return grp(mesh(G.leaf, MT.mint)); },
      cumin: function () { var m = mesh(G.seed, MT.cumin); m.scale.set(1.5, .7, .7); return grp(m); },
      cinn: function () { return grp(mesh(G.cinn, MT.cinn)); },
      star: function () { return grp(mesh(G.star, MT.star)); },
      clove: function () { var gg = new THREE.Group(), b = mesh(G.cl, MT.clove); b.rotation.x = Math.PI; b.position.y = -.07; gg.add(b); var h = mesh(G.clh, MT.clove); h.position.y = .06; gg.add(h); return gg; },
      pod: function () { var m = mesh(G.pod, MT.card); m.scale.set(1, 1.7, 1); return grp(m); },
      cori: function () { var gg = new THREE.Group(), st = mesh(G.stem, MT.cori); st.position.y = -.1; st.scale.y = 1.4; gg.add(st);[-.8, 0, .8].forEach(function (a4) { var l = mesh(G.leaf, MT.cori); l.scale.set(.9, .9, .9); l.position.set(-Math.sin(a4) * .1, .08 + Math.cos(a4) * .1, 0); l.rotation.z = a4; gg.add(l); }); return gg; },
      cseed: function () { var m = mesh(G.cs, MT.cseed); m.scale.set(1, 1.1, 1); return grp(m); }
    };
    var sets = [], unit = 1, curIdx = 0, baseY = 0, dustCol = new THREE.Color(0xffffff), list = [], bk = [], texs = [];
    function makeSet(key, si) {
      var spec = BURSTS[key] || [], arr = [], r = rng(100 + si * 17);
      spec.forEach(function (sp) {
        var rg = SC[sp[0]];
        for (var q4 = 0; q4 < sp[1]; q4++) {
          var o = MK[sp[0]](r); o.visible = false; burstGroup.add(o);
          var behind = r() > .65, side = r() < .5 ? -1 : 1;
          var it = { o: o, sc: rg[0] + (rg[1] - rg[0]) * r(), k: 0, v: 0, target: 0, pending: 0, wait: 0, dr: r(), ph: r() * 6.28, sx: (r() - .5) * 2.4, sy: (r() - .5) * 2.4, sz: (r() - .5) * 1.6, nx: 0, ny: 0, nz: 0, hx: 0, hy: 0, hz: 0 };
          if (behind) { it.nz = -.6 - r() * 1.4; it.nx = (r() - .5) * 1.5; it.ny = Math.abs(it.nx) < .45 ? (.5 + .35 * r()) : (-.35 + 1.1 * r()); }
          else { it.nx = side * (.62 + .36 * r()); it.ny = -.4 + 1.2 * r(); it.nz = -.2 + .9 * r(); }
          o.rotation.set(r() * 6.28, r() * 6.28, r() * 6.28);
          arr.push(it);
        }
      });
      return arr;
    }
    function layout(a, z) {
      var hh = Math.tan(17.5 * Math.PI / 180) * z, hw = hh * a; unit = clamp(hw / 1.7, .7, 1.15);
      sets.forEach(function (arr) { arr.forEach(function (it) { it.hx = it.nx * hw; it.hy = it.ny * hh; it.hz = it.nz; }); });
    }
    function clearBurst() { while (burstGroup.children.length) burstGroup.remove(burstGroup.children[0]); sets = []; }
    function activate(idx) { sets.forEach(function (arr, si) { arr.forEach(function (it) { it.pending = si === idx ? 1 : 0; it.wait = si === idx ? .12 + it.dr * .28 : it.dr * .1; }); }); }
    function updateBurst(dt, time, vel, px) {
      var boost = 1 + Math.min(3, Math.abs(vel) * 2); burstGroup.position.x = -(px || 0) * .3;
      sets.forEach(function (arr) {
        arr.forEach(function (it) {
          var o = it.o;
          if (it.wait > 0) { it.wait -= dt; if (it.wait <= 0) it.target = it.pending; }
          if (reduce) { it.k = it.target; it.v = 0; }
          else { var damp = it.target ? 8.5 : 15, acc = (it.target - it.k) * 70 - it.v * damp; it.v += acc * dt; it.k += it.v * dt; }
          var kk = Math.max(it.k, 0);
          if (kk < .01 && it.target === 0) { o.visible = false; return; }
          o.visible = kk > .01;
          o.position.set(it.hx * kk, it.hy * kk + (reduce ? 0 : Math.sin(time * .9 + it.ph) * .06 * Math.min(kk, 1)), -.6 + (it.hz + .6) * kk);
          var sc = unit * it.sc * kk; o.scale.set(sc, sc, sc);
          if (!reduce) { var spin = dt * (.5 + Math.max(0, 1 - kk) * 5) * boost; o.rotation.x += it.sx * spin; o.rotation.y += it.sy * spin; o.rotation.z += it.sz * spin; }
        });
      });
    }

    function disposeTex() { texs.forEach(function (t) { if (t.main) t.main.dispose(); if (t.inside) t.inside.dispose(); }); texs = []; }
    function applyIdx(i) {
      curIdx = clamp(i, 0, Math.max(0, texs.length - 1)); var t = texs[curIdx], b = bk[curIdx]; if (!t) return;
      var isJar = b.pack === 'jar'; pouch.visible = !isJar; jar.visible = isJar;
      if (isJar) { labMat.map = t.main; labMat.needsUpdate = true; inMat.map = t.inside || null; inMat.needsUpdate = true; }
      else { pouchMat.map = t.main; pouchMat.needsUpdate = true; pbMat.color.set(hex(list[curIdx] && list[curIdx].label, '#141210')); }
    }
    var lastA = 1, lastZ = 7;
    function resize() {
      var w = canvas.clientWidth || host.clientWidth || 600, h = canvas.clientHeight || host.clientHeight || 600; if (!w || !h) return;
      renderer.setSize(w, h, false); var a = w / h; camera.aspect = a; lastA = a; lastZ = Math.max(7, 4.3 / a); baseY = a < 1 ? .15 : 0;
      /* Portrait phones: fit the pouch into the space between the top bar and the caption block, so the text never covers it. */
      var cap = host && host.querySelector ? host.querySelector('.cap') : null;
      if (a < 1 && cap) {
        var capH = cap.offsetHeight, topPad = 70, u = (h - capH - topPad) / h;
        if (u > .25) { lastZ = Math.max(lastZ, 2.6 / (.82 * u * .6306)); var c = (topPad + (h - capH)) / 2 / h; baseY = Math.max(baseY, (.5 - c) * .6306 * lastZ); }
      }
      camera.position.set(0, 0, lastZ); burstGroup.position.y = baseY; camera.updateProjectionMatrix(); layout(a, lastZ);
    }
    resize();
    try { var capEl = host && host.querySelector ? host.querySelector('.cap') : null; if (capEl && g.ResizeObserver) new g.ResizeObserver(function () { resize(); }).observe(capEl); } catch (e) { }
    return {
      resize: resize,
      setProducts: function (products, baked, keepBurst) {
        disposeTex(); if (!keepBurst) clearBurst(); list = products; bk = baked;
        baked.forEach(function (b) {
          var t = { main: new THREE.CanvasTexture(b.main) }; t.main.encoding = THREE.sRGBEncoding; t.main.anisotropy = maxA;
          if (b.pack === 'jar') { t.main.wrapS = THREE.RepeatWrapping; t.main.offset.x = .5; var s2 = new THREE.CanvasTexture(b.inside); s2.encoding = THREE.sRGBEncoding; s2.wrapS = s2.wrapT = THREE.RepeatWrapping; s2.repeat.set(3, 1.4); t.inside = s2; }
          texs.push(t);
        });
        if (!keepBurst) sets = products.map(function (p, si) { return makeSet(p.burst || 'none', si); });
        layout(lastA, lastZ); applyIdx(curIdx);
      },
      setIndex: function (i, page, withBurst) {
        applyIdx(i); if (page) { dustCol.set(mix(page, '#ffffff', .55)); rim.color.set(mix(page, '#ffffff', .5)); }
        activate(withBurst === false ? -1 : i);
      },
      draw: function (time, dt, o) {
        rig.rotation.y = o.rotY || 0; rig.rotation.x = o.rotX || 0; rig.rotation.z = (o.lift || 0) * .1;
        rig.position.y = baseY + (reduce ? 0 : Math.sin(time * 1.2) * .05) + (o.lift || 0) * .25; rig.scale.setScalar(1 + (o.lift || 0) * .08);
        for (var i3 = 0; i3 < N; i3++) { var y = dpos[i3 * 3 + 1] + dsp[i3] * dt * (reduce ? 0 : 1); if (y > 4.6) y = -4.6; dpos[i3 * 3 + 1] = y; }
        dg.attributes.position.needsUpdate = true; dm.color.lerp(dustCol, .06);
        updateBurst(dt, time, o.vel || 0, o.px || 0);
        renderer.render(scene, camera);
      }
    };
  }

  g.AroStage = { bake: bake, createStage: createStage, BURST_KEYS: BURST_KEYS, ART_KEYS: ART_KEYS, util: { clamp: clamp, sstep: sstep, lum: lum, mix: mix, hex: hex, rng: rng, hash: hash } };
})(window);
