/**
 * Order collection for the shop. Runs free on Google Apps Script and saves orders to a Google Sheet.
 *
 * Setup (see README.md, section "Receive orders"):
 *  1. Create a Google Sheet. Open Extensions > Apps Script and paste this file.
 *  2. Project Settings > Script properties > add ADMIN_KEY with a long secret you choose.
 *  3. Deploy > New deployment > type Web app. Execute as: Me. Who has access: Anyone.
 *  4. Copy the web app URL into the admin panel under Site and contacts > Order collection URL.
 *
 * Email receipts (optional, free):
 *  - Every new order is emailed to you as a receipt. By default it goes to the Google account that owns this script.
 *    To use another address, add a script property OWNER_EMAIL.
 *  - To also email the customer their receipt (when they typed an email), add a script property CUSTOMER_COPY with the value yes.
 *  - Google limits free accounts to about 100 emails a day. If the limit is reached, orders are still saved to the Sheet.
 *  - The first time you deploy, Google asks you to allow sending email. Approve it.
 */
var SHEET_NAME = 'Orders';
var HEADERS = ['ref', 'time', 'name', 'phone', 'email', 'address', 'city', 'province', 'payment', 'subtotal', 'delivery', 'total', 'items', 'notes', 'status', 'text'];

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) { sh = ss.insertSheet(SHEET_NAME); sh.appendRow(HEADERS); sh.setFrozenRows(1); }
  return sh;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function key_() { return PropertiesService.getScriptProperties().getProperty('ADMIN_KEY'); }

// A customer places an order (no key needed) or the admin changes a status (key needed).
function doPost(e) {
  var d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'bad request' }); }
  var sh = sheet_();
  if (d.action === 'new') {
    var items = (d.items || []).map(function (i) { return i.qty + ' x ' + i.name; }).join(', ');
    sh.appendRow([d.ref, d.time, d.name, "'" + d.phone, d.email, d.address, d.city, d.province, d.payment, d.subtotal, d.delivery, d.total, items, d.notes, 'New', d.text]);
    try { emailReceipt_(d); } catch (err) { /* the order is already saved; ignore email problems */ }
    return json_({ ok: true });
  }
  if (d.action === 'status') {
    if (!key_() || d.key !== key_()) return json_({ error: 'unauthorized' });
    var rows = sh.getDataRange().getValues();
    for (var r = 1; r < rows.length; r++) {
      if (String(rows[r][0]) === String(d.ref)) { sh.getRange(r + 1, HEADERS.indexOf('status') + 1).setValue(d.status); return json_({ ok: true }); }
    }
    return json_({ error: 'order not found' });
  }
  return json_({ error: 'unknown action' });
}

// The admin panel reads all orders (key needed).
function doGet(e) {
  if (!key_() || !e.parameter || e.parameter.key !== key_()) return json_({ error: 'unauthorized' });
  var rows = sheet_().getDataRange().getValues(), out = [];
  for (var r = 1; r < rows.length; r++) {
    var o = {}; for (var c = 0; c < HEADERS.length; c++) o[HEADERS[c]] = rows[r][c];
    out.push(o);
  }
  return json_({ orders: out });
}

function esc_(v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

// Builds the cream paper receipt as email HTML (inline styles only, so it works in Gmail).
function receiptHtml_(d, forCustomer) {
  var cur = d.currency || 'Rs', brand = esc_((d.brand || 'Shop').toUpperCase());
  var td = 'padding:3px 0;font-family:Courier New,monospace;font-size:13px;color:#1d1a14;';
  var rows = (d.items || []).map(function (i) {
    return '<tr><td style="' + td + 'text-transform:uppercase;font-weight:bold">' + esc_(i.qty) + ' x ' + esc_(i.name) + '</td><td style="' + td + 'text-align:right;white-space:nowrap">' + cur + ' ' + (Number(i.price) * Number(i.qty)) + '</td></tr>';
  }).join('');
  var line = '<tr><td colspan="2" style="border-top:2px dashed #8c867a;font-size:1px;line-height:1px">&nbsp;</td></tr>';
  function r2(a, b, bold) { return '<tr><td style="' + td + (bold ? 'font-weight:bold;font-size:16px;' : '') + '">' + a + '</td><td style="' + td + 'text-align:right;white-space:nowrap;' + (bold ? 'font-weight:bold;font-size:16px;' : '') + '">' + b + '</td></tr>'; }
  var cust = '<b>' + esc_(d.name) + '</b><br>' + esc_(d.phone) + '<br>' + esc_([d.address, d.city, d.province].filter(String).join(', ')) + (d.email ? '<br>' + esc_(d.email) : '') + (d.notes ? '<br><i>Note: ' + esc_(d.notes) + '</i>' : '');
  return '<div style="background:#e9e4d6;padding:20px 8px"><table role="presentation" width="340" style="max-width:100%;margin:0 auto;background:#F7F2E6;border-collapse:collapse" cellpadding="0"><tr><td style="padding:20px 18px">' +
    '<div style="text-align:center;font-family:Courier New,monospace;color:#1d1a14"><div style="font-weight:bold;letter-spacing:3px;font-size:15px">' + brand + '</div><div style="font-size:13px">Order ' + esc_(d.ref) + '</div><div style="font-size:12px;opacity:.8">' + esc_(new Date(d.time || new Date()).toUTCString()) + '</div></div>' +
    '<table role="presentation" width="100%" style="border-collapse:collapse;margin-top:10px">' + line + rows + line +
    r2('Subtotal', cur + ' ' + d.subtotal) + r2('Delivery', Number(d.delivery) ? cur + ' ' + d.delivery : 'Free') + r2('TOTAL', cur + ' ' + d.total, true) + line + r2('Payment', esc_(d.payment)) + '</table>' +
    '<div style="font-family:Courier New,monospace;font-size:13px;color:#1d1a14;margin-top:10px;line-height:1.5">' + cust + '</div>' +
    '<div style="text-align:center;font-family:Courier New,monospace;font-size:13px;color:#1d1a14;margin-top:14px">' + (forCustomer ? 'Thank you for your order. We will contact you to confirm.' : 'Thank you') + '</div>' +
    '</td></tr></table></div>';
}

function emailReceipt_(d) {
  var props = PropertiesService.getScriptProperties();
  var owner = props.getProperty('OWNER_EMAIL') || Session.getEffectiveUser().getEmail();
  var brand = d.brand || 'Shop';
  if (owner) MailApp.sendEmail({ to: owner, subject: 'New order ' + d.ref + ' - ' + d.currency + ' ' + d.total, htmlBody: receiptHtml_(d, false), body: d.text || '', name: brand + ' orders' });
  var mail = String(d.email || '').trim();
  if (props.getProperty('CUSTOMER_COPY') === 'yes' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
    MailApp.sendEmail({ to: mail, subject: 'Your ' + brand + ' order ' + d.ref, htmlBody: receiptHtml_(d, true), body: d.text || '', name: brand });
  }
}
