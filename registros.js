// YENAVI Truck Trip Log — Records para FMCSA: archivo de mantenimiento por camión (49 CFR 396.3) y registro de accidentes (49 CFR 390.15).
// index.html (admin): Mantenimiento → "Archivo FMCSA por camión" (identificación, programa preventivo, imprimir) y página "Accidentes" (registro + Accident Register imprimible).
// driver.html: página "Report accident" (el driver lo reporta en el momento con GPS y fotos; la oficina lo completa).
// Se guarda en Firestore: accidents/<id> (un documento por accidente) y data/maintSchedule (programa preventivo).
(function(){
  'use strict';
  if (window.__yreg) return; window.__yreg = true;

  var IS_DRIVER_PAGE = /driver\.html/i.test(location.pathname);
  function $(id){ return document.getElementById(id); }
  function fb(){ try { return (typeof fbReady !== 'undefined' && fbReady && typeof db !== 'undefined' && db) ? db : null; } catch(e){ return null; } }
  function user(){ try { return (typeof currentUser !== 'undefined') ? currentUser : null; } catch(e){ return null; } }
  function esc(x){ return String(x == null ? '' : x).replace(/[&<>"']/g, function(c){ return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function trucks(){ try { return loadTrucks() || []; } catch(e){ return []; } }
  function maint(){ try { return loadMaintenance() || []; } catch(e){ return []; } }
  function users(){ try { return getUsers() || []; } catch(e){ return []; } }
  function company(){ try { return loadCompany() || {}; } catch(e){ return {}; } }
  function iso(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function today(){ return iso(new Date()); }
  function fd(d){ if (!d) return ''; var p = String(d).slice(0, 10).split('-'); return p.length === 3 ? p[1] + '/' + p[2] + '/' + p[0] : d; }
  function num(v){ var n = parseFloat(String(v == null ? '' : v).replace(/[,$\s]/g, '')); return isNaN(n) ? 0 : n; }
  function clean(o){ return JSON.parse(JSON.stringify(o)); }
  function nameOfUser(u){ return u.firstName && u.lastName ? u.firstName + ' ' + u.lastName : (u.name || u.username); }
  function coName(){ return company().name || 'YENAVI FREIGHT LLC'; }
  function coDot(){ return company().dot || '6498343'; }
  function coMc(){ return company().mc || ''; }
  function addMonths(dateStr, m){ var d = new Date(dateStr + 'T12:00:00'); d.setMonth(d.getMonth() + m); return iso(d); }
  function daysTo(dateStr){ return Math.round((Date.parse(dateStr + 'T12:00:00') - Date.parse(today() + 'T12:00:00')) / 864e5); }
  function inUse(t){ try { return typeof audSt !== 'function' || audSt('trucks', t.id) !== 'fuera'; } catch(e){ return true; } }
  function toast(msg, color){
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;bottom:calc(var(--bn-h,0px) + 24px);right:16px;left:16px;max-width:420px;margin-left:auto;z-index:9999;background:' + (color || '#16A34A') + ';color:#fff;padding:12px 18px;border-radius:12px;font-size:13px;font-weight:700;box-shadow:0 4px 16px rgba(0,0,0,.15);';
    el.textContent = msg; document.body.appendChild(el); setTimeout(function(){ el.remove(); }, 3000);
  }
  function printHtml(title, body){
    var w = window.open('', '_blank');
    if (!w){ alert('El navegador bloqueó la ventana para imprimir. Permite ventanas emergentes para esta página.'); return; }
    w.document.write(docHtml(title, body, true)); w.document.close();
  }
  // Convierte el documento en un PDF (Blob) con html2pdf, en un iframe escondido
  async function pdfFromBody(title, body){
    var fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;left:-10000px;top:0;width:816px;height:1056px;border:0;'; document.body.appendChild(fr);
    try {
      var doc = fr.contentDocument; doc.open(); doc.write(docHtml(title, body, false)); doc.close();
      await new Promise(function(ok, ko){ var sc = doc.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js'; sc.onload = function(){ ok(); }; sc.onerror = function(){ ko(new Error('no se pudo cargar el generador de PDF')); }; doc.head.appendChild(sc); });
      await new Promise(function(r){ setTimeout(r, 400); });
      return await fr.contentWindow.html2pdf().set({ margin: 28, image: { type: 'jpeg', quality: 0.92 }, html2canvas: { scale: 2, windowWidth: 700, scrollX: 0, scrollY: 0, x: 0, y: 0, backgroundColor: '#ffffff' }, jsPDF: { unit: 'pt', format: 'letter' }, pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.sig'] } }).from(doc.getElementById('pdfroot')).outputPdf('blob');
    } finally { fr.remove(); }
  }
  function blobToDataUrl(b){ return new Promise(function(ok, ko){ var r = new FileReader(); r.onload = function(){ ok(r.result); }; r.onerror = ko; r.readAsDataURL(b); }); }
  async function shareOrDownload(blob, name){
    var file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })){ try { await navigator.share({ files: [file], title: name }); return; } catch(e){ if (e && e.name === 'AbortError') return; } }
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  function docHtml(title, body, withPrint){
    var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + esc(title) + '</title><style>' +
      'body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:28px;font-size:12px;}h1{font-size:18px;margin:0;}h2{font-size:13px;margin:18px 0 6px;padding-bottom:3px;border-bottom:2px solid #0E1B3D;text-transform:uppercase;letter-spacing:.4px;}' +
      'table{width:100%;border-collapse:collapse;}th,td{border:1px solid #999;padding:5px 6px;text-align:left;vertical-align:top;}th{background:#E8ECF4;font-size:11px;}' +
      '.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #0E1B3D;padding-bottom:8px;margin-bottom:10px;}.small{font-size:10.5px;color:#444;}.r{text-align:right;}' +
      '.sig{margin-top:34px;display:flex;gap:40px;}.sig div{flex:1;border-top:1px solid #111;padding-top:4px;font-size:11px;}@media print{body{margin:14mm;}button{display:none;}}' +
      '</style></head><body' + (withPrint ? '' : ' style="margin:0;"') + '>' + (withPrint ? body : '<div id="pdfroot" style="width:700px;padding:0;margin:0;">' + body + '</div>') + (withPrint ? '<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script>' : '') + '</body></html>';
    return html;
  }
  function coHeader(title, sub){
    var co = company();
    return '<div class="hd"><div>' + (co.logo ? '<img src="' + co.logo + '" style="height:46px;vertical-align:middle;margin-right:8px;">' : '') +
      '<b style="font-size:16px;">' + esc(coName()) + '</b><div class="small">USDOT ' + esc(coDot()) + (coMc() ? ' · MC ' + esc(coMc()) : '') + (co.address ? ' · ' + esc(co.address) : '') + '</div></div>' +
      '<div class="r"><h1>' + esc(title) + '</h1><div class="small">' + sub + '</div></div></div>';
  }

  // =====================================================================
  // 0) MI FIRMA DIGITAL (admin): se dibuja una vez y se usa en los documentos de la app
  //    Firestore: signatures/<username> = {name, title, png, updatedAt}
  // =====================================================================
  var _sig = null, _sigUser = null, _sigPad = null;
  async function sigGet(force){
    var u = user(); if (!u || !u.username) return null;
    if (!force && _sigUser === u.username && _sig !== null) return _sig || null;
    var key = 'trucklog_sig_' + u.username, v = null;
    try { v = JSON.parse(localStorage.getItem(key) || 'null'); } catch(e){}
    var d = fb();
    if (d){ try { var s = await d.collection('signatures').doc(u.username).get(); v = s.exists ? s.data() : null; try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch(e){} } catch(e){} }
    _sig = v && v.png ? v : false; _sigUser = u.username; return _sig || null;
  }
  function sigNow(){ var u = user(); return (u && _sigUser === u.username && _sig) ? _sig : null; }
  window.sigGet = sigGet;
  // Bloque de firma para documentos impresos (HTML). Si no hay firma guardada, deja la línea en blanco.
  function sigBlockHtml(label){
    var s = sigNow();
    if (!s) return '<div class="sig"><div>' + esc(label) + ' (name / title)</div><div>Signature</div><div>Date</div></div>';
    return '<div style="margin-top:26px;display:flex;gap:40px;align-items:flex-end;"><div style="flex:2;"><img src="' + s.png + '" style="height:54px;max-width:240px;object-fit:contain;display:block;">' +
      '<div style="border-top:1px solid #111;padding-top:4px;font-size:11px;">' + esc(label) + ': <b>' + esc(s.name || '') + '</b>' + (s.title ? ', ' + esc(s.title) : '') + '</div></div>' +
      '<div style="flex:1;"><div style="font-size:12px;padding-bottom:4px;">' + fd(today()) + '</div><div style="border-top:1px solid #111;padding-top:4px;font-size:11px;">Date</div></div></div>';
  }
  // Para los vouchers / settlements de index.html ("Authorized by")
  window.sigAuthHtml = function(){
    var s = sigNow();
    if (!s) return '<div class="sig-name">Administrator</div>';
    return '<img src="' + s.png + '" style="height:46px;max-width:200px;object-fit:contain;display:block;margin:-40px 0 2px;"><div class="sig-name">' + esc(s.name || 'Administrator') + '</div>' + (s.title ? '<div style="font-size:11px;color:#555;">' + esc(s.title) + '</div>' : '');
  };
  function padMount(cv){
    var r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    cv.width = Math.round(r.width * k); cv.height = Math.round(r.height * k);
    var ctx = cv.getContext('2d'); ctx.scale(k, k); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0F172A';
    var pad = { cv: cv, ctx: ctx, has: false }, drawing = false, last = null;
    var pt = function(e){ var b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    cv.addEventListener('pointerdown', function(e){ drawing = true; last = pt(e); try { cv.setPointerCapture(e.pointerId); } catch(_){} e.preventDefault(); });
    cv.addEventListener('pointermove', function(e){ if (!drawing) return; var p = pt(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; pad.has = true; e.preventDefault(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(ev){ cv.addEventListener(ev, function(){ drawing = false; }); });
    pad.clear = function(){ ctx.clearRect(0, 0, cv.width, cv.height); pad.has = false; };
    // PNG sin fondo, recortado a la firma
    pad.png = function(){
      var W = cv.width, H = cv.height, data = ctx.getImageData(0, 0, W, H).data, x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3] > 20){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 <= x0) return null; var m = 8 * k; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
      var w = x1 - x0, h = y1 - y0, sc = Math.min(1, 420 / w), o = document.createElement('canvas'); o.width = Math.round(w * sc); o.height = Math.round(h * sc);
      o.getContext('2d').drawImage(cv, x0, y0, w, h, 0, 0, o.width, o.height); return o.toDataURL('image/png');
    };
    return pad;
  }
  // Estilos de firma escrita (letra cursiva de Google Fonts)
  var SIG_FONTS = [['Great Vibes', 64], ['Dancing Script', 56], ['Allura', 66], ['Sacramento', 66], ['Mr Dafoe', 64]];
  var _sigMode = 'type', _sigFont = 0;
  function sigFontsLoad(){
    if (!document.getElementById('sig-fonts-css')){
      var l = document.createElement('link'); l.id = 'sig-fonts-css'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?' + SIG_FONTS.map(function(f){ return 'family=' + f[0].replace(/ /g, '+'); }).join('&') + '&display=swap';
      document.head.appendChild(l);
    }
    return Promise.all(SIG_FONTS.map(function(f){ return document.fonts && document.fonts.load ? document.fonts.load(f[1] + 'px "' + f[0] + '"', 'Leonardo Juarez').catch(function(){}) : null; }));
  }
  // Firma escrita → PNG sin fondo, recortado
  function typedPng(text, fi){
    var f = SIG_FONTS[fi] || SIG_FONTS[0], c = document.createElement('canvas'), x = c.getContext('2d'), px = f[1] * 2;
    x.font = px + 'px "' + f[0] + '"'; var w = Math.ceil(x.measureText(text).width) + px, h = Math.ceil(px * 1.7);
    c.width = w; c.height = h; x.font = px + 'px "' + f[0] + '"'; x.fillStyle = '#0F172A'; x.textBaseline = 'middle'; x.fillText(text, px / 2, h / 2);
    var d = x.getImageData(0, 0, w, h).data, x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (var yy = 0; yy < h; yy++) for (var xx = 0; xx < w; xx++) if (d[(yy * w + xx) * 4 + 3] > 20){ if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
    if (x1 <= x0) return null; var m = 10; x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w, x1 + m); y1 = Math.min(h, y1 + m);
    var ww = x1 - x0, hh = y1 - y0, sc = Math.min(1, 520 / ww), o = document.createElement('canvas'); o.width = Math.round(ww * sc); o.height = Math.round(hh * sc);
    o.getContext('2d').drawImage(c, x0, y0, ww, hh, 0, 0, o.width, o.height); return o.toDataURL('image/png');
  }
  window.sigRender = async function(){
    var box = $('sig-card'); if (!box) return;
    var u = user(); if (!u || u.role !== 'admin'){ box.innerHTML = ''; box.style.display = 'none'; return; }
    box.style.display = '';
    var s = await sigGet(true);
    var defName = (s && s.name) || (u.firstName && u.lastName ? u.firstName + ' ' + u.lastName : (u.name && !/^admin/i.test(u.name) ? u.name : ''));
    if (s && s.mode === 'type'){ _sigMode = 'type'; _sigFont = s.font || 0; }
    var tab = function(m, l){ return '<button class="btn-sm" onclick="sigMode(\'' + m + '\')" style="' + (_sigMode === m ? 'background:var(--accent);color:#fff;border:none;' : '') + '">' + l + '</button>'; };
    box.innerHTML = '<div class="card"><div class="card-title">✍️ Mi firma digital</div>' +
      '<div style="font-size:12px;color:var(--text3);line-height:1.45;margin-bottom:8px;">Créala una vez. La app la pone sola en la certificación del registro de accidentes, el archivo FMCSA de cada camión, los reportes de accidente y en "Authorized by" de los vouchers de drivers y dispatcher. Cada administrador tiene la suya.</div>' +
      (s ? '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#fff;border:1px solid var(--border);border-radius:10px;padding:10px;"><img src="' + s.png + '" style="height:60px;max-width:260px;object-fit:contain;"><div style="font-size:12.5px;color:#111;"><b>' + esc(s.name || '') + '</b>' + (s.title ? '<br>' + esc(s.title) : '') + '<div style="font-size:11px;color:#64748B;">Guardada ' + fd(s.date || String(s.updatedAt || '').slice(0, 10)) + '</div></div></div>' : '<div style="font-size:12.5px;color:#B45309;font-weight:700;">Todavía no tienes firma guardada.</div>') +
      '<div id="sig-edit" style="display:' + (s ? 'none' : 'block') + ';margin-top:10px;">' +
      '<div class="g2"><div class="field"><label>Nombre y apellido</label><input id="sig-name" value="' + esc(defName) + '" placeholder="Ej. Leonardo Juarez" oninput="sigTypedPreview()"/></div><div class="field"><label>Cargo</label><input id="sig-title" value="' + esc((s && s.title) || 'Owner / Safety Manager') + '"/></div></div>' +
      '<div style="display:flex;gap:6px;margin:8px 0;">' + tab('type', '🔤 Con mi nombre') + tab('draw', '✍️ Dibujarla') + '</div>' +
      '<div id="sig-type-box" style="display:' + (_sigMode === 'type' ? 'block' : 'none') + ';"><div style="font-size:11px;font-weight:700;color:var(--text3);margin-bottom:4px;">ESCOGE UN ESTILO</div><div id="sig-styles" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;"></div></div>' +
      '<div id="sig-draw-box" style="display:' + (_sigMode === 'draw' ? 'block' : 'none') + ';"><label style="display:block;font-size:11px;font-weight:700;color:var(--text3);">FIRMA CON EL DEDO O EL MOUSE</label><canvas id="sig-pad" style="width:100%;max-width:520px;height:160px;border:2px solid #94A3B8;border-radius:12px;background:#fff;touch-action:none;display:block;"></canvas><button class="btn-sm" style="margin-top:6px;" onclick="sigPadClear()">Borrar</button></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;"><button class="btn-sm" style="background:var(--accent);color:#fff;border:none;" onclick="sigSave(this)">Guardar firma</button>' + (s ? '<button class="btn-sm" onclick="sigRender()">Cancelar</button>' : '') + '</div></div>' +
      (s ? '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;"><button class="btn-sm" onclick="sigEdit()">✏️ Cambiar firma</button><button class="btn-sm btn-red-sm" onclick="sigDelete()">Quitar</button></div>' : '') + '</div>';
    _sigPad = null;
    if (!s) sigEdit();
  };
  window.sigTypedPreview = function(){
    var b = $('sig-styles'); if (!b) return; var n = (($('sig-name') || {}).value || '').trim() || 'Nombre Apellido';
    b.innerHTML = SIG_FONTS.map(function(f, i){ return '<button type="button" onclick="sigPickFont(' + i + ')" style="background:#fff;border:2px solid ' + (i === _sigFont ? '#16A34A' : '#CBD5E1') + ';border-radius:12px;padding:10px 8px;cursor:pointer;color:#0F172A;font-family:\'' + f[0] + '\',cursive;font-size:' + Math.round(f[1] * 0.55) + 'px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(n) + '</button>'; }).join('');
  };
  window.sigPickFont = function(i){ _sigFont = i; sigTypedPreview(); };
  window.sigMode = function(m){
    _sigMode = m; var t = $('sig-type-box'), d = $('sig-draw-box'); if (!t) return;
    t.style.display = m === 'type' ? 'block' : 'none'; d.style.display = m === 'draw' ? 'block' : 'none';
    var tabs = t.parentNode.querySelectorAll('button[onclick^="sigMode"]'); [].forEach.call(tabs, function(bt){ var on = bt.getAttribute('onclick').indexOf("'" + m + "'") >= 0; bt.style.background = on ? 'var(--accent)' : ''; bt.style.color = on ? '#fff' : ''; bt.style.border = on ? 'none' : ''; });
    if (m === 'draw' && !_sigPad) setTimeout(function(){ var cv = $('sig-pad'); if (cv) _sigPad = padMount(cv); }, 30);
    if (m === 'type') sigTypedPreview();
  };
  window.sigEdit = function(){ var e = $('sig-edit'); if (!e) return; e.style.display = 'block'; sigTypedPreview(); sigFontsLoad().then(sigTypedPreview); if (_sigMode === 'draw') setTimeout(function(){ var cv = $('sig-pad'); if (cv) _sigPad = padMount(cv); }, 30); };
  window.sigPadClear = function(){ if (_sigPad) _sigPad.clear(); };
  window.sigSave = async function(btn){
    var u = user(); if (!u) return;
    var name = ($('sig-name').value || '').trim(), title = ($('sig-title').value || '').trim();
    if (!name || name.split(/\s+/).length < 2){ alert('Escribe tu nombre y apellido.'); return; }
    var png = null;
    if (_sigMode === 'type'){ await sigFontsLoad(); png = typedPng(name, _sigFont); }
    else { if (!_sigPad || !_sigPad.has){ alert('Firma en el cuadro blanco.'); return; } png = _sigPad.png(); }
    if (!png){ alert('No se pudo crear la firma. Intenta otra vez.'); return; }
    var rec = { name: name, title: title, png: png, mode: _sigMode, font: _sigMode === 'type' ? _sigFont : null, updatedAt: new Date().toISOString(), date: today() };
    var d = fb(); if (!d){ alert('Necesitas internet para guardar la firma.'); return; }
    if (btn){ btn.disabled = true; btn.textContent = 'Guardando…'; }
    try { await d.collection('signatures').doc(u.username).set(rec); _sig = rec; _sigUser = u.username; try { localStorage.setItem('trucklog_sig_' + u.username, JSON.stringify(rec)); } catch(e){} toast('✓ Firma guardada'); sigRender(); }
    catch(e){ alert('No se pudo guardar: ' + (e.message || e)); if (btn){ btn.disabled = false; btn.textContent = 'Guardar firma'; } }
  };
  window.sigDelete = async function(){
    var u = user(); if (!u || !confirm('¿Quitar tu firma guardada? Los documentos ya firmados no cambian.')) return;
    var d = fb(); if (!d) return;
    try { await d.collection('signatures').doc(u.username).delete(); _sig = false; try { localStorage.removeItem('trucklog_sig_' + u.username); } catch(e){} sigRender(); } catch(e){ alert('No se pudo quitar: ' + (e.message || e)); }
  };

  // =====================================================================
  // 1) ARCHIVO DE MANTENIMIENTO POR CAMIÓN (49 CFR 396.3)
  // =====================================================================
  var SCHED_KEY = 'trucklog_maint_schedule';
  var SCHED_DEFAULT = [
    { id: 'oil',    name: 'Cambio de aceite y filtro',        en: 'Engine oil & filter change',       kw: 'aceite|oil',                               mi: 10000, mo: 0 },
    { id: 'grease', name: 'Engrase de chasis',                en: 'Chassis lubrication (grease)',     kw: 'engrase|grease|lubric',                    mi: 10000, mo: 0 },
    { id: 'fuelf',  name: 'Filtro de combustible',            en: 'Fuel filter',                      kw: 'filtro de combustible|fuel filter|filtro diesel|filtros', mi: 20000, mo: 0 },
    { id: 'airf',   name: 'Filtro de aire',                   en: 'Air filter',                       kw: 'filtro de aire|air filter|filtros',        mi: 30000, mo: 0 },
    { id: 'brakes', name: 'Revisión de frenos',               en: 'Brake inspection / adjustment',    kw: 'freno|brake',                              mi: 25000, mo: 6 },
    { id: 'tires',  name: 'Revisión / rotación de llantas',   en: 'Tire inspection / rotation',       kw: 'llanta|neum|tire|rotaci',                  mi: 25000, mo: 6 },
    { id: 'cool',   name: 'Refrigerante / radiador',          en: 'Coolant system service',           kw: 'refrigerante|radiador|coolant|anticongel', mi: 0,     mo: 12 },
    { id: 'annual', name: 'Inspección anual DOT',             en: 'Annual DOT periodic inspection (396.17)', kw: 'inspecci[oó]n (anual|dot)|inspecci[oó]n dot|annual|periodic', mi: 0, mo: 12 }
  ];
  function schedLoad(){ try { var s = JSON.parse(localStorage.getItem(SCHED_KEY)); if (Array.isArray(s) && s.length) return s; } catch(e){} return SCHED_DEFAULT.slice(); }
  function schedSave(list){
    try { localStorage.setItem(SCHED_KEY, JSON.stringify(list)); } catch(e){}
    var d = fb(); if (d) d.collection('data').doc('maintSchedule').set(clean({ items: list, updatedAt: new Date().toISOString() })).catch(function(){});
  }
  var _schedSynced = false;
  async function schedSync(){
    if (_schedSynced) return false; var d = fb(); if (!d) return false; _schedSynced = true;
    try { var s = await d.collection('data').doc('maintSchedule').get(); if (s.exists && Array.isArray((s.data() || {}).items) && s.data().items.length){ localStorage.setItem(SCHED_KEY, JSON.stringify(s.data().items)); return true; } } catch(e){}
    return false;
  }
  // Documentos del camión (para la fecha de la inspección anual que se subió en Documentos)
  var _tdocs = {}, _tdocsAt = 0;
  async function truckDocsSync(){
    var d = fb(); if (!d || Date.now() - _tdocsAt < 120000) return false; _tdocsAt = Date.now();
    var ch = false;
    for (var t of trucks()){ try { var s = await d.collection('docs').doc('truck_' + t.id).get(); var it = s.exists ? ((s.data() || {}).items || {}) : {}; var nv = JSON.stringify(it.annual || null); if (JSON.stringify(_tdocs[t.id] || null) !== nv){ _tdocs[t.id] = it.annual || null; ch = true; } } catch(e){} }
    return ch;
  }

  function lastDone(t, item){
    var re; try { re = new RegExp(item.kw, 'i'); } catch(e){ re = /$^/; }
    var recs = maint().filter(function(m){ return String(m.truckId) === String(t.id) && re.test((m.category || '') + ' ' + (m.description || '')); })
      .sort(function(a, b){ return (b.date || '').localeCompare(a.date || '') || (num(b.mileage) - num(a.mileage)); });
    return recs[0] || null;
  }
  function dueInfo(t, item){
    var L = lastDone(t, item), cur = num(t.mileage), r = { last: L, nextMi: null, nextDate: null, status: 'none', label: 'Sin registro' };
    var annualDoc = item.id === 'annual' ? _tdocs[t.id] : null;
    if (!L && !(annualDoc && annualDoc.exp)) return r;
    var st = 'ok', parts = [];
    if (L && item.mi > 0 && num(L.mileage) > 0){
      r.nextMi = num(L.mileage) + item.mi; var left = r.nextMi - cur;
      parts.push(left <= 0 ? 'vencido por ' + Math.abs(left).toLocaleString('en-US') + ' mi' : 'faltan ' + left.toLocaleString('en-US') + ' mi');
      if (left <= 0) st = 'overdue'; else if (left <= 1000) st = 'soon';
    }
    if (item.mo > 0 && (L || annualDoc)){
      r.nextDate = (annualDoc && annualDoc.exp) ? annualDoc.exp : addMonths(L.date, item.mo);
      if (L && annualDoc && annualDoc.exp && addMonths(L.date, item.mo) > annualDoc.exp) r.nextDate = addMonths(L.date, item.mo);
      var dd = daysTo(r.nextDate);
      parts.push(dd < 0 ? 'venció ' + fd(r.nextDate) : 'vence ' + fd(r.nextDate));
      if (dd < 0) st = 'overdue'; else if (dd <= 30 && st !== 'overdue') st = 'soon';
    }
    if (L && item.mi > 0 && !(num(L.mileage) > 0) && !(item.mo > 0)){ parts.push('falta el millaje del último servicio'); st = 'nomi'; }
    r.status = st; r.label = parts.join(' · ') || 'Al día';
    return r;
  }
  var ST_COL = { overdue: '#B91C1C', soon: '#B45309', ok: '#16A34A', none: '#64748B', nomi: '#B45309' };
  var ST_ICO = { overdue: '❌', soon: '⚠️', ok: '✅', none: '➖', nomi: '⚠️' };
  var ID_FIELDS = [['unitNo', 'Número de unidad', 'Ej. 1'], ['vehMake', 'Marca', 'Ej. Freightliner'], ['vehModel', 'Modelo', 'Ej. M2 106'], ['vehYear', 'Año', 'Ej. 2015'],
    ['vin', 'VIN (número de serie)', '17 caracteres'], ['tireSize', 'Medida de llantas', 'Ej. 11R22.5'], ['owner', 'Dueño (si no es la compañía)', 'Vacío = ' + coName()]];

  window.fmSet = function(id, field, val){
    var T = trucks(), t = T.find(function(x){ return String(x.id) === String(id); }); if (!t) return;
    t[field] = field === 'vin' ? String(val || '').trim().toUpperCase() : String(val || '').trim(); saveTrucks(T);
    if (field === 'vin' && t.vin && t.vin.length !== 17) toast('Ojo: el VIN normalmente tiene 17 caracteres (este tiene ' + t.vin.length + ').', '#B45309');
    fmRender();
  };
  window.fmSchedSet = function(i, field, val){
    var L = schedLoad(); if (!L[i]) return;
    if (field === 'mi' || field === 'mo') L[i][field] = Math.max(0, Math.round(num(val))); else L[i][field] = String(val || '').trim();
    if (field === 'name' && !L[i].kw) L[i].kw = L[i].name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '');
    schedSave(L); fmRender();
  };
  window.fmSchedAdd = function(){ var L = schedLoad(); L.push({ id: 'c' + Date.now(), name: 'Servicio nuevo', en: '', kw: 'servicio nuevo', mi: 0, mo: 12 }); schedSave(L); fmRender(); };
  window.fmSchedDel = function(i){ var L = schedLoad(); if (!L[i] || !confirm('¿Quitar "' + L[i].name + '" del programa?')) return; L.splice(i, 1); schedSave(L); fmRender(); };
  window.fmSchedReset = function(){ if (!confirm('¿Volver al programa original?')) return; schedSave(SCHED_DEFAULT.slice()); fmRender(); };

  window.fmRender = function(){
    var box = $('mt-fmcsa'); if (!box) return;
    // agrega los servicios del programa a la lista de "Tipo de servicio"
    try { var dl = $('mt-cat-list'); if (dl){ var have = [].map.call(dl.options, function(o){ return o.value; }); schedLoad().concat([{ name: 'Inspección en carretera (roadside)' }, { name: 'Reparación' }]).forEach(function(it){ if (have.indexOf(it.name) < 0){ var o = document.createElement('option'); o.value = it.name; dl.appendChild(o); } }); } } catch(e){}
    schedSync().then(function(ch){ if (ch) fmRender(); });
    truckDocsSync().then(function(ch){ if (ch) fmRender(); });
    var S = schedLoad(), T = trucks().filter(inUse);
    var inp = 'padding:6px 8px;border:1px solid var(--border2);border-radius:8px;background:var(--bg2);color:var(--text);font-size:13px;width:100%;box-sizing:border-box;';
    var html = '<div style="font-size:12px;color:var(--text3);line-height:1.45;margin-bottom:10px;">FMCSA (49 CFR 396.3) pide un archivo por cada camión con: identificación, el programa de inspecciones y mantenimiento con sus fechas, y el historial de cada inspección y reparación. Se guarda 1 año, y 6 meses más después de que el camión sale de la compañía. Se entrega cuando lo pidan en una auditoría.</div>';
    T.forEach(function(t){
      var missing = ID_FIELDS.filter(function(f){ return f[0] !== 'owner' && f[0] !== 'unitNo' && !t[f[0]]; }).length;
      var sched = S.map(function(it){ return { it: it, d: dueInfo(t, it) }; });
      var bad = sched.filter(function(x){ return x.d.status === 'overdue'; }).length, soon = sched.filter(function(x){ return x.d.status === 'soon'; }).length;
      html += '<div style="border:1px solid var(--border2);border-radius:12px;padding:12px;margin-bottom:12px;background:var(--bg3);">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><div style="font-size:15px;font-weight:800;">🚚 ' + esc(t.name) + (t.plate ? ' · ' + esc(t.plate) : '') + '</div>' +
        '<button class="btn-sm" style="background:var(--accent);color:#fff;border:none;" onclick="fmPrint(\'' + esc(t.id) + '\')">🖨️ Imprimir archivo FMCSA</button></div>' +
        '<div style="font-size:12px;margin:4px 0 8px;">' + (bad ? '<span style="color:#B91C1C;font-weight:700;">❌ ' + bad + ' servicio' + (bad !== 1 ? 's' : '') + ' vencido' + (bad !== 1 ? 's' : '') + '</span> ' : '') + (soon ? '<span style="color:#B45309;font-weight:700;">⚠️ ' + soon + ' por vencer</span> ' : '') + (missing ? '<span style="color:#B45309;font-weight:700;">· faltan ' + missing + ' dato' + (missing !== 1 ? 's' : '') + ' de identificación</span>' : '') + (!bad && !soon && !missing ? '<span style="color:#16A34A;font-weight:700;">✅ Archivo completo</span>' : '') + '</div>' +
        '<details' + (missing ? ' open' : '') + '><summary style="font-size:13px;font-weight:800;cursor:pointer;">Identificación del camión</summary>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px;margin-top:8px;">' +
        ID_FIELDS.map(function(f){ var v = t[f[0]] || (f[0] === 'unitNo' ? '' : ''); return '<div><label style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">' + esc(f[1]) + (f[0] !== 'owner' && f[0] !== 'unitNo' && !v ? ' <span style="color:#B45309;">· falta</span>' : '') + '</label><input type="text" value="' + esc(v) + '" placeholder="' + esc(f[0] === 'unitNo' ? t.name : f[2]) + '" onchange="fmSet(\'' + esc(t.id) + '\',\'' + f[0] + '\',this.value)" style="' + inp + '"/></div>'; }).join('') +
        '<div><label style="font-size:10px;color:var(--text3);font-weight:700;text-transform:uppercase;">GVWR (lb)</label><div style="padding:7px 0;font-size:13px;">' + (t.gvwr ? Number(t.gvwr).toLocaleString('en-US') + ' lb' : '<span style="color:var(--text3);">se pone en Auditoría FMCSA</span>') + '</div></div>' +
        '</div><div style="font-size:11px;color:var(--text3);margin-top:6px;">"Dueño" solo se llena si el camión no está a nombre de la compañía (por ejemplo, si está a nombre personal). Si se deja vacío, el archivo dice que es de ' + esc(coName()) + '.</div></details>' +
        '<div style="font-size:13px;font-weight:800;margin:10px 0 4px;">Programa preventivo · ' + num(t.mileage).toLocaleString('en-US') + ' mi hoy</div>' +
        sched.map(function(x){ var L = x.d.last; return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--border);font-size:12.5px;"><div style="flex:1;min-width:0;">' + ST_ICO[x.d.status] + ' ' + esc(x.it.name) +
          '<div style="font-size:11px;color:var(--text3);">Cada ' + [x.it.mi ? x.it.mi.toLocaleString('en-US') + ' mi' : '', x.it.mo ? x.it.mo + ' mes' + (x.it.mo !== 1 ? 'es' : '') : ''].filter(Boolean).join(' o ') + (L ? ' · último ' + fd(L.date) + (num(L.mileage) ? ' a ' + num(L.mileage).toLocaleString('en-US') + ' mi' : '') : '') + '</div></div>' +
          '<div style="font-size:11.5px;font-weight:700;color:' + ST_COL[x.d.status] + ';text-align:right;white-space:nowrap;">' + esc(x.d.label) + '</div></div>'; }).join('') +
        '</div>';
    });
    if (!T.length) html += '<div class="empty">No hay camiones en uso.</div>';
    html += '<details style="margin-top:4px;"><summary style="font-size:13px;font-weight:800;cursor:pointer;">⚙️ Editar el programa preventivo (aplica a todos los camiones)</summary><div style="overflow-x:auto;margin-top:8px;"><table style="width:100%;border-collapse:collapse;font-size:12.5px;min-width:520px;">' +
      '<tr style="font-size:10.5px;color:var(--text3);text-transform:uppercase;text-align:left;"><th style="padding:4px;">Servicio</th><th style="padding:4px;width:90px;">Cada (mi)</th><th style="padding:4px;width:80px;">Cada (meses)</th><th style="padding:4px;">Palabras que lo reconocen</th><th></th></tr>' +
      S.map(function(it, i){ return '<tr><td style="padding:3px;"><input value="' + esc(it.name) + '" onchange="fmSchedSet(' + i + ',\'name\',this.value)" style="' + inp + '"/></td><td style="padding:3px;"><input type="number" min="0" value="' + (it.mi || 0) + '" onchange="fmSchedSet(' + i + ',\'mi\',this.value)" style="' + inp + '"/></td><td style="padding:3px;"><input type="number" min="0" value="' + (it.mo || 0) + '" onchange="fmSchedSet(' + i + ',\'mo\',this.value)" style="' + inp + '"/></td><td style="padding:3px;"><input value="' + esc(it.kw) + '" onchange="fmSchedSet(' + i + ',\'kw\',this.value)" style="' + inp + '"/></td><td style="padding:3px;"><button class="btn-sm btn-red-sm" style="padding:3px 8px;" onclick="fmSchedDel(' + i + ')">✕</button></td></tr>'; }).join('') +
      '</table></div><div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;"><button class="btn-sm" onclick="fmSchedAdd()">+ Agregar servicio</button><button class="btn-sm" onclick="fmSchedReset()">Volver al original</button></div>' +
      '<div style="font-size:11px;color:var(--text3);margin-top:6px;line-height:1.4;">Pon 0 si no aplica. Cada servicio se reconoce en el historial por el "Tipo de servicio" o la descripción (las palabras se separan con |). Para que cuente, registra el servicio abajo con su millaje.</div></details>';
    box.innerHTML = html;
  };

  window.fmPrint = async function(id){
    var t = trucks().find(function(x){ return String(x.id) === String(id); }); if (!t) return;
    try { await truckDocsSync(); } catch(e){}
    try { await sigGet(); } catch(e){}
    var S = schedLoad();
    var recs = maint().filter(function(m){ return String(m.truckId) === String(t.id); }).sort(function(a, b){ return (a.date || '').localeCompare(b.date || ''); });
    var row = function(k, v){ return '<tr><th style="width:34%;">' + k + '</th><td>' + (v ? esc(v) : '<i style="color:#999;">—</i>') + '</td></tr>'; };
    var mk = t.vehMake || '', yr = t.vehYear || '';
    if (!mk && t.makeModel){ var m = String(t.makeModel).match(/^(\d{4})\s+(.*)$/); if (m){ yr = yr || m[1]; mk = m[2]; } else mk = t.makeModel; }
    var body = coHeader('VEHICLE MAINTENANCE FILE', '49 CFR 396.3 · Printed ' + fd(today())) +
      '<h2>1. Vehicle identification</h2><table>' +
      row('Company unit number', t.unitNo || t.name) + row('Make', mk) + row('Model', t.vehModel || '') + row('Year', yr) + row('VIN (serial number)', t.vin || '') +
      row('Tire size', t.tireSize || '') + row('License plate', t.plate || '') + row('GVWR', t.gvwr ? Number(t.gvwr).toLocaleString('en-US') + ' lb' : '') +
      row('Owner', t.owner ? t.owner + ' (vehicle not owned by the motor carrier)' : coName() + ' (motor carrier)') +
      row('Current odometer', num(t.mileage) ? num(t.mileage).toLocaleString('en-US') + ' mi' : '') + '</table>' +
      '<h2>2. Inspection and maintenance schedule</h2><table><tr><th>Service / inspection</th><th>Interval</th><th>Last performed</th><th>Next due</th></tr>' +
      S.map(function(it){ var d = dueInfo(t, it), L = d.last;
        return '<tr><td>' + esc(it.en || it.name) + '</td><td>' + [it.mi ? 'every ' + it.mi.toLocaleString('en-US') + ' mi' : '', it.mo ? 'every ' + it.mo + ' month' + (it.mo !== 1 ? 's' : '') : ''].filter(Boolean).join(' or ') + '</td>' +
          '<td>' + (L ? fd(L.date) + (num(L.mileage) ? ' · ' + num(L.mileage).toLocaleString('en-US') + ' mi' : '') : (it.id === 'annual' && _tdocs[t.id] && _tdocs[t.id].exp ? 'see annual inspection report on file' : '—')) + '</td>' +
          '<td>' + [d.nextMi ? d.nextMi.toLocaleString('en-US') + ' mi' : '', d.nextDate ? fd(d.nextDate) : ''].filter(Boolean).join(' or ') + (d.status === 'overdue' ? ' <b style="color:#B91C1C;">(OVERDUE)</b>' : '') + '</td></tr>'; }).join('') + '</table>' +
      '<h2>3. Record of inspections, repairs and maintenance</h2>' +
      (recs.length ? '<table><tr><th style="width:80px;">Date</th><th style="width:80px;">Odometer</th><th>Type of work</th><th>Description</th><th>Performed by</th><th class="r" style="width:70px;">Cost</th></tr>' +
        recs.map(function(r){ return '<tr><td>' + fd(r.date) + '</td><td>' + (num(r.mileage) ? num(r.mileage).toLocaleString('en-US') : '') + '</td><td>' + esc(r.category || '') + '</td><td>' + esc(r.description || '') + (r.receiptDriveLink ? ' <span class="small">(receipt on file)</span>' : '') + '</td><td>' + esc(r.vendor || '') + '</td><td class="r">' + (num(r.cost) ? '$' + num(r.cost).toFixed(2) : '') + '</td></tr>'; }).join('') + '</table>'
        : '<p>No inspection, repair or maintenance records entered yet.</p>') +
      '<p class="small" style="margin-top:14px;">Records retained where the vehicle is housed or maintained for 1 year, and for 6 months after the vehicle leaves the motor carrier\'s control (49 CFR 396.3(c)). Annual inspection reports are kept 14 months (396.21) and roadside inspection reports 12 months (396.9).</p>' +
      sigBlockHtml('Prepared by');
    printHtml('Maintenance file ' + (t.unitNo || t.name), body);
  };

  // =====================================================================
  // 2) ACCIDENTES (49 CFR 390.15) — admin y driver
  // =====================================================================
  var _acc = null, _accAt = 0, _accEdit = null, _accFilter = 'all';
  async function accLoad(force){
    var d = fb(); if (!d) return _acc || [];
    if (_acc && !force && Date.now() - _accAt < 30000) return _acc;
    try { var s = await d.collection('accidents').get(); var a = []; s.forEach(function(x){ a.push(Object.assign({}, x.data(), { id: x.id })); });
      a.sort(function(x, y){ return ((y.date || '') + (y.time || '')).localeCompare((x.date || '') + (x.time || '')); }); _acc = a; _accAt = Date.now(); }
    catch(e){ console.warn('accidents', e); }
    return _acc || [];
  }
  async function accSave(rec){ var d = fb(); if (!d) throw new Error('Sin conexión con la base de datos'); rec.updatedAt = new Date().toISOString(); await d.collection('accidents').doc(String(rec.id)).set(clean(rec)); _accAt = 0; }
  function accRecordable(a){ return num(a.fatalities) > 0 || num(a.injuries) > 0 || a.towed === 'yes'; }
  function threeYearsAgo(){ var d = new Date(); d.setFullYear(d.getFullYear() - 3); return iso(d); }
  async function accUploadFiles(fileList, label, onEach){
    var out = [];
    for (var f of [].slice.call(fileList || [])){
      try {
        var dataUrl = await new Promise(function(res, rej){ var fr = new FileReader(); fr.onload = function(){ res(fr.result); }; fr.onerror = rej; fr.readAsDataURL(f); });
        if (/^data:image\//.test(dataUrl) && typeof shrinkDataUrl === 'function'){ try { dataUrl = await shrinkDataUrl(dataUrl, 1600, 0.75); } catch(e){} }
        var r = await uploadReceiptToDrive(label, dataUrl);
        var isImg = /^data:image\//.test(dataUrl);
        var o = { id: r.id, link: r.webViewLink || ('https://drive.google.com/file/d/' + r.id + '/view'), name: f.name, img: isImg, thumb: isImg ? 'https://drive.google.com/thumbnail?id=' + r.id + '&sz=w400' : '' };
        out.push(o); if (onEach) onEach(o, null);
      } catch(e){ if (onEach) onEach(null, e); }
    }
    return out;
  }
  function filesHtml(files, delFn){
    if (!files || !files.length) return '';
    return '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">' + files.map(function(f, i){
      return '<span style="position:relative;display:inline-block;"><a href="' + esc(f.link) + '" target="_blank" rel="noopener" style="display:block;width:70px;height:70px;border:1px solid var(--border2);border-radius:8px;overflow:hidden;background:var(--bg2);text-align:center;font-size:11px;color:var(--text2);text-decoration:none;">' +
        (f.thumb ? '<img src="' + esc(f.thumb) + '" style="width:100%;height:100%;object-fit:cover;" loading="lazy"/>' : '<div style="padding-top:18px;">📄<br>' + esc(String(f.name || 'PDF').slice(0, 10)) + '</div>') + '</a>' +
        (delFn ? '<button onclick="' + delFn + '(' + i + ')" style="position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;border:none;background:#DC2626;color:#fff;font-size:11px;cursor:pointer;line-height:20px;padding:0;">✕</button>' : '') + '</span>'; }).join('') + '</div>';
  }
  async function revGeo(lat, lon){
    try { var r = await fetch('https://nominatim.openstreetmap.org/reverse?format=json&zoom=12&lat=' + lat + '&lon=' + lon, { headers: { 'Accept-Language': 'en' } }); var j = await r.json(); var a = j.address || {};
      var st = (a['ISO3166-2-lvl4'] || '').split('-')[1] || a.state || '';
      return { city: a.city || a.town || a.village || a.hamlet || a.county || '', state: st, place: j.display_name || '' }; } catch(e){ return null; }
  }
  function notifyAccident(rec){
    try {
      var msg = '🚨 Accidente reportado: ' + (rec.driverName || '') + ' · ' + (rec.truckName || '') + ' · ' + [rec.city, rec.state].filter(Boolean).join(', ') +
        ' · heridos: ' + (rec.injuries === '' || rec.injuries == null ? '?' : rec.injuries) + ' · grúa: ' + ({ yes: 'sí', no: 'no', unsure: 'no sabe' }[rec.towed] || '?');
      var n = { type: 'accident', accId: String(rec.id), driverName: rec.driverName || '', city1: rec.city || '', state1: rec.state || '', city2: '', msg: msg, text: msg, ts: new Date().toISOString(), read: false };
      if (typeof tgAddNotif === 'function') tgAddNotif(typeof sanitizeForFirestore === 'function' ? sanitizeForFirestore(n) : clean(n)).catch(function(){});
    } catch(e){}
  }

  // ---------- ADMIN ----------
  var A_FIELDS = ['date', 'time', 'city', 'state', 'address', 'driverUser', 'truckId', 'injuries', 'fatalities', 'towed', 'hazmat', 'description',
    'police', 'policeAgency', 'policeReport', 'citation', 'otherParty', 'otherInsurance', 'otherPolicy', 'otherPlate', 'claimNo', 'claimStatus', 'repairCost', 'deductible', 'daysOut', 'notes'];
  window.accNew = function(){ _accEdit = { id: String(Date.now()), date: today(), time: '', towed: 'no', hazmat: 'no', police: 'no', citation: 'no', claimStatus: 'none', injuries: 0, fatalities: 0, files: [], status: 'complete', source: 'admin' }; accRender(); setTimeout(function(){ var f = $('acc-form'); if (f) f.scrollIntoView({ behavior: 'smooth' }); }, 50); };
  window.accEditOpen = async function(id){ var a = (await accLoad()).find(function(x){ return String(x.id) === String(id); }); if (!a) return; _accEdit = JSON.parse(JSON.stringify(a)); _accEdit.files = _accEdit.files || []; accRender(); setTimeout(function(){ var f = $('acc-form'); if (f) f.scrollIntoView({ behavior: 'smooth' }); }, 50); };
  window.accCancel = function(){ _accEdit = null; accRender(); };
  function accReadForm(){
    var e = _accEdit; if (!e) return null;
    A_FIELDS.forEach(function(k){ var el = $('acc-f-' + k); if (el) e[k] = el.value; });
    e.injuries = Math.max(0, Math.round(num(e.injuries))); e.fatalities = Math.max(0, Math.round(num(e.fatalities)));
    e.repairCost = e.repairCost === '' ? '' : num(e.repairCost); e.deductible = e.deductible === '' ? '' : num(e.deductible); e.daysOut = e.daysOut === '' ? '' : Math.round(num(e.daysOut));
    e.state = String(e.state || '').trim().toUpperCase();
    var u = users().find(function(x){ return x.username === e.driverUser; }); e.driverName = u ? nameOfUser(u) : (e.driverName || '');
    var t = trucks().find(function(x){ return String(x.id) === String(e.truckId); }); e.truckName = t ? t.name + (t.plate ? ' · ' + t.plate : '') : (e.truckName || '');
    return e;
  }
  window.accFormChange = function(){ if (!_accEdit) return; accReadForm(); var b = $('acc-dot-badge'); if (b) b.innerHTML = accBadge(_accEdit); };
  window.accFormFiles = async function(input){
    accReadForm(); var st = $('acc-up-msg'); var n = input.files.length; if (!n) return; var done = 0;
    if (st) st.textContent = '☁️ Subiendo ' + n + ' archivo' + (n !== 1 ? 's' : '') + '…';
    await accUploadFiles(input.files, 'Accidente_' + (_accEdit.date || today()), function(o, err){ done++; if (o) _accEdit.files.push(o); if (st) st.textContent = err ? 'No se pudo subir un archivo: ' + (err.message || err) : '☁️ ' + done + ' de ' + n + ' listo' + (done !== 1 ? 's' : ''); });
    input.value = ''; accRender();
  };
  window.accFormDelFile = function(i){ accReadForm(); if (!confirm('¿Quitar este archivo del accidente? (sigue en Drive)')) return; _accEdit.files.splice(i, 1); accRender(); };
  window.accFormSave = async function(){
    var e = accReadForm(); if (!e) return;
    if (!e.date){ alert('Pon la fecha del accidente.'); return; }
    if (!e.city || !e.state){ alert('Pon la ciudad y el estado (FMCSA lo pide en el registro).'); return; }
    if (!e.driverUser && !e.driverName){ alert('Escoge el driver.'); return; }
    e.status = 'complete'; e.reviewedAt = e.reviewedAt || new Date().toISOString(); e.recordable = accRecordable(e);
    try { await accSave(e); _accEdit = null; toast('✓ Accidente guardado'); accRender(true); } catch(err){ alert('No se pudo guardar: ' + (err.message || err)); }
  };
  window.accDelete = async function(id){
    if (!confirm('¿Borrar este accidente del registro? FMCSA pide guardar cada accidente 3 años: bórralo solo si se registró por error.')) return;
    var d = fb(); if (!d) return; try { await d.collection('accidents').doc(String(id)).delete(); _accAt = 0; accRender(true); } catch(e){ alert('No se pudo borrar: ' + (e.message || e)); }
  };
  window.accSetFilter = function(v){ _accFilter = v; accRender(); };
  function accBadge(a){
    return accRecordable(a) ? '<span style="font-size:10.5px;font-weight:800;color:#fff;background:#DC2626;border-radius:8px;padding:2px 7px;">Cuenta para DOT</span>'
      : '<span style="font-size:10.5px;font-weight:800;color:#475569;background:#E2E8F0;border-radius:8px;padding:2px 7px;">Incidente (no cuenta para DOT)</span>';
  }
  function sel(id, val, opts){ return '<select id="acc-f-' + id + '" onchange="accFormChange()">' + opts.map(function(o){ return '<option value="' + esc(o[0]) + '"' + (String(val) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
  function fld(label, inner, full){ return '<div class="field"' + (full ? ' style="grid-column:1/-1;"' : '') + '><label>' + label + '</label>' + inner + '</div>'; }
  function txt(id, val, ph, type){ return '<input type="' + (type || 'text') + '" id="acc-f-' + id + '" value="' + esc(val == null ? '' : val) + '" placeholder="' + esc(ph || '') + '" onchange="accFormChange()"' + (type === 'number' ? ' min="0" step="any" inputmode="decimal"' : '') + '/>'; }
  var YN = [['no', 'No'], ['yes', 'Sí']];
  function formHtml(e){
    var drv = users().filter(function(u){ return u.role !== 'admin' && u.role !== 'dispatch' && u.role !== 'contador'; });
    if (e.driverUser && !drv.some(function(u){ return u.username === e.driverUser; })){ var me = users().find(function(u){ return u.username === e.driverUser; }); if (me) drv.push(me); }
    if (!drv.some(function(u){ return u.role === 'admin'; })) users().filter(function(u){ return u.role === 'admin'; }).forEach(function(u){ drv.push(u); });
    return '<div class="card" id="acc-form" style="border:2px solid var(--accent);">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;"><div class="card-title" style="margin:0;">' + (e.source === 'driver' && e.status !== 'complete' ? '📝 Completar reporte del driver' : (_acc || []).some(function(x){ return String(x.id) === String(e.id); }) ? '✏️ Editar accidente' : '➕ Registrar accidente') + '</div><span id="acc-dot-badge">' + accBadge(e) + '</span></div>' +
      (e.source === 'driver' ? '<div style="font-size:12px;background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;padding:6px 9px;margin-bottom:8px;">Lo reportó el driver el ' + fd(String(e.createdAt || '').slice(0, 10)) + '. Revisa y completa los datos; al guardar queda como revisado.</div>' : '') +
      '<div style="font-size:12px;font-weight:800;color:var(--text3);text-transform:uppercase;margin:6px 0 2px;">Lo que pide FMCSA</div><div class="g2">' +
      fld('Fecha', txt('date', e.date, '', 'date')) + fld('Hora', txt('time', e.time, '', 'time')) +
      fld('Ciudad (o la más cercana)', txt('city', e.city, 'Ej. Houston')) + fld('Estado', txt('state', e.state, 'TX')) +
      fld('Driver', sel('driverUser', e.driverUser || '', [['', '— Escoge —']].concat(drv.map(function(u){ return [u.username, nameOfUser(u)]; })))) +
      fld('Camión', sel('truckId', e.truckId || '', [['', '— Escoge —']].concat(trucks().map(function(t){ return [String(t.id), t.name + (t.plate ? ' · ' + t.plate : '')]; })))) +
      fld('Número de heridos', txt('injuries', e.injuries, '0', 'number')) + fld('Número de muertos', txt('fatalities', e.fatalities, '0', 'number')) +
      fld('¿Algún vehículo salió en grúa?', sel('towed', e.towed || 'no', [['no', 'No'], ['yes', 'Sí'], ['unsure', 'No se sabe']])) +
      fld('¿Se derramó material peligroso?', sel('hazmat', e.hazmat || 'no', [['no', 'No'], ['yes', 'Sí']])) +
      '</div><div style="font-size:11px;color:var(--text3);margin:2px 0 8px;">"Heridos" = personas que recibieron atención médica fuera del lugar. El diésel del propio tanque no cuenta como material peligroso.</div>' +
      '<div style="font-size:12px;font-weight:800;color:var(--text3);text-transform:uppercase;margin:6px 0 2px;">Qué pasó</div><div class="g2">' +
      fld('Lugar exacto (calle, autopista, milla)', txt('address', e.address, 'Ej. I-10 W milla 742'), true) +
      fld('Descripción', '<textarea id="acc-f-description" rows="3" onchange="accFormChange()" style="width:100%;box-sizing:border-box;">' + esc(e.description || '') + '</textarea>', true) +
      '</div><div style="font-size:12px;font-weight:800;color:var(--text3);text-transform:uppercase;margin:6px 0 2px;">Policía y el otro vehículo</div><div class="g2">' +
      fld('¿Llegó la policía?', sel('police', e.police || 'no', YN)) + fld('Agencia de policía', txt('policeAgency', e.policeAgency, 'Ej. Houston PD')) +
      fld('Número de reporte de policía', txt('policeReport', e.policeReport, '')) + fld('¿Le dieron ticket a nuestro driver?', sel('citation', e.citation || 'no', YN)) +
      fld('Otro conductor (nombre y teléfono)', txt('otherParty', e.otherParty, '')) + fld('Placa del otro vehículo', txt('otherPlate', e.otherPlate, '')) +
      fld('Aseguranza del otro', txt('otherInsurance', e.otherInsurance, '')) + fld('Póliza del otro', txt('otherPolicy', e.otherPolicy, '')) +
      '</div><div style="font-size:12px;font-weight:800;color:var(--text3);text-transform:uppercase;margin:6px 0 2px;">Seguro y costos</div><div class="g2">' +
      fld('Número de claim', txt('claimNo', e.claimNo, '')) + fld('Estado del reclamo', sel('claimStatus', e.claimStatus || 'none', [['none', 'Sin reclamo'], ['open', 'Abierto'], ['closed', 'Cerrado']])) +
      fld('Costo de reparación ($)', txt('repairCost', e.repairCost, '0.00', 'number')) + fld('Deducible ($)', txt('deductible', e.deductible, '0.00', 'number')) +
      fld('Días que el camión estuvo parado', txt('daysOut', e.daysOut, '0', 'number')) + fld('Notas', txt('notes', e.notes, '')) +
      '</div>' +
      '<div style="font-size:12px;font-weight:800;color:var(--text3);text-transform:uppercase;margin:10px 0 2px;">Fotos y reportes (policía, seguro, estado)</div>' +
      filesHtml(e.files, 'accFormDelFile') +
      '<div style="margin-top:8px;"><input type="file" id="acc-f-files" multiple accept="image/*,application/pdf" style="position:absolute;width:1px;height:1px;opacity:0;" onchange="accFormFiles(this)"/><label for="acc-f-files" class="btn-sm" style="display:inline-block;cursor:pointer;">📎 Agregar fotos o PDF</label> <span id="acc-up-msg" style="font-size:11px;color:var(--text3);"></span></div>' +
      '<div style="font-size:11px;color:var(--text3);margin-top:4px;">FMCSA pide guardar junto al registro las copias de los reportes que pidió el estado, la policía o el seguro.</div>' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;"><button class="btn-save" style="width:auto;padding:10px 22px;margin:0;" onclick="accFormSave()">Guardar</button><button class="btn-sm" onclick="accCancel()">Cancelar</button></div></div>';
  }
  window.accRender = async function(force){
    var box = $('acc-page'); if (!box) return;
    var u = user(); if (!u || u.role !== 'admin'){ try { sidebarNav('home'); } catch(e){} return; }
    if (!fb()){ box.innerHTML = '<div class="card"><div class="empty">Necesitas internet para ver los accidentes.</div></div>'; return; }
    if (!_acc) box.innerHTML = '<div class="card"><div class="empty">Cargando…</div></div>';
    var all = await accLoad(force), from3 = threeYearsAgo();
    var rec3 = all.filter(function(a){ return accRecordable(a) && (a.date || '') >= from3; });
    var pend = all.filter(function(a){ return a.status !== 'complete'; });
    var list = all.filter(function(a){ return _accFilter === 'all' ? true : _accFilter === 'dot' ? accRecordable(a) : _accFilter === 'pend' ? a.status !== 'complete' : !accRecordable(a); });
    var tile = function(n, l, c){ return '<div style="background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:22px;font-weight:900;color:' + c + ';">' + n + '</div><div style="font-size:11px;color:var(--text3);font-weight:700;">' + l + '</div></div>'; };
    var html = '<div class="card"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;"><div><div style="font-size:16px;font-weight:800;">🚨 Registro de accidentes</div>' +
      '<div style="font-size:12px;color:var(--text3);margin-top:4px;line-height:1.45;max-width:640px;">FMCSA (49 CFR 390.15) pide una lista de los accidentes de los últimos 3 años, con las copias de los reportes de la policía, el estado o el seguro. Para DOT es accidente si hubo un muerto, un herido atendido fuera del lugar, o un vehículo que salió en grúa. Lo demás se guarda aquí como incidente.</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn-sm" style="background:var(--accent);color:#fff;border:none;" onclick="accNew()">+ Registrar accidente</button><button class="btn-sm" onclick="accPrintRegister()">🖨️ Imprimir Accident Register</button></div></div>' +
      '<div class="g3" style="margin-top:12px;">' + tile(rec3.length, 'Cuentan para DOT (3 años)', rec3.length ? '#DC2626' : '#16A34A') + tile(all.length - all.filter(accRecordable).length, 'Incidentes', '#475569') + tile(pend.length, 'Reportes del driver por revisar', pend.length ? '#B45309' : '#16A34A') + '</div></div>';
    try { html += await certHtml(all); } catch(e){ console.warn('cert', e); }
    if (pend.length && !_accEdit) html += '<div class="card" style="border:2px solid #FDBA74;background:#FFF7ED;"><div style="font-weight:800;color:#9A3412;">📝 ' + pend.length + ' reporte' + (pend.length !== 1 ? 's' : '') + ' del driver por revisar</div><div style="font-size:12px;color:#7C2D12;margin-top:2px;">Ábrelo, completa lo que falte (policía, seguro) y guárdalo.</div></div>';
    if (_accEdit) html += formHtml(_accEdit);
    html += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;"><div class="card-title" style="margin:0;">Historial</div>' +
      '<select onchange="accSetFilter(this.value)" style="width:auto;">' + [['all', 'Todos'], ['dot', 'Cuentan para DOT'], ['inc', 'Incidentes'], ['pend', 'Por revisar']].map(function(o){ return '<option value="' + o[0] + '"' + (_accFilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
      (list.length ? list.map(function(a){
        var tow = { yes: 'sí', no: 'no', unsure: 'no se sabe' }[a.towed] || '—';
        return '<div style="border:1px solid var(--border2);border-radius:12px;padding:11px 12px;margin-bottom:9px;background:var(--bg3);">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;"><div><div style="font-size:14px;font-weight:800;">' + fd(a.date) + (a.time ? ' · ' + esc(a.time) : '') + ' · ' + esc([a.city, a.state].filter(Boolean).join(', ') || 'sin lugar') + '</div>' +
          '<div style="font-size:12px;color:var(--text3);margin-top:2px;">' + esc(a.driverName || '—') + ' · ' + esc(a.truckName || '—') + '</div></div>' +
          '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;">' + accBadge(a) + (a.status !== 'complete' ? '<span style="font-size:10.5px;font-weight:800;color:#fff;background:#EA580C;border-radius:8px;padding:2px 7px;">Por revisar</span>' : '') + '</div></div>' +
          '<div style="font-size:12.5px;margin-top:6px;">Heridos: <b>' + (a.injuries === '' || a.injuries == null ? '?' : esc(a.injuries)) + '</b> · Muertos: <b>' + esc(a.fatalities || 0) + '</b> · Grúa: <b>' + tow + '</b> · Material peligroso: <b>' + (a.hazmat === 'yes' ? 'sí' : 'no') + '</b>' +
          (a.policeReport ? ' · Reporte policía #' + esc(a.policeReport) : '') + (a.claimNo ? ' · Claim #' + esc(a.claimNo) + ' (' + ({ open: 'abierto', closed: 'cerrado', none: 'sin reclamo' }[a.claimStatus] || '') + ')' : '') + (num(a.repairCost) ? ' · Reparación $' + num(a.repairCost).toFixed(2) : '') + '</div>' +
          (a.description ? '<div style="font-size:12px;color:var(--text2);margin-top:4px;">' + esc(a.description) + '</div>' : '') +
          filesHtml(a.files) +
          '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;"><button class="btn-sm" onclick="accEditOpen(\'' + esc(a.id) + '\')">' + (a.status !== 'complete' ? '📝 Revisar y completar' : '✏️ Editar') + '</button><button class="btn-sm" onclick="accPrintOne(\'' + esc(a.id) + '\')">🖨️ Reporte</button><button class="btn-sm btn-red-sm" onclick="accDelete(\'' + esc(a.id) + '\')">✕</button></div></div>';
      }).join('') : '<div class="empty">' + (all.length ? 'Nada con este filtro.' : 'Sin accidentes registrados. Si llega una auditoría, imprime el Accident Register en ceros.') + '</div>') + '</div>';
    box.innerHTML = html;
  };
  window.accPrintRegister = async function(){ printHtml('Accident Register', await registerBody()); };
  async function registerBody(){
    var all = await accLoad(true), from3 = threeYearsAgo(), to = today(); if (CERT_START + '-01' > from3) from3 = CERT_START + '-01';
    var L = all.filter(function(a){ return accRecordable(a) && (a.date || '') >= from3; }).sort(function(a, b){ return (a.date || '').localeCompare(b.date || ''); });
    var certPrintHtml = async function(all){
      var C = await certLoad(true), M = monthsFromStart().filter(function(k){ return C[k]; });
      if (!M.length){ try { await sigGet(); } catch(e){} return sigBlockHtml('Certified by'); }
      return '<h2>Certification of accident register</h2><p class="small">Each month listed below, the named official reviewed this accident register and certified that it is complete and accurate, and that the motor carrier maintains the register and copies of required accident reports (49 CFR 390.15). Register maintained since ' + mLabel(CERT_START, true) + '.</p>' +
        '<table><tr><th>Month</th><th style="width:80px;">DOT-recordable accidents</th><th>Certified by</th><th style="width:80px;">Date signed</th><th style="width:150px;">Signature</th></tr>' +
        M.map(function(k){ var c = C[k]; return '<tr><td>' + mLabel(k, true) + '</td><td>' + (c.dot || 0) + '</td><td>' + esc(c.name || '') + (c.title ? ', ' + esc(c.title) : '') + '</td><td>' + fd(c.signedDate || String(c.signedAt || '').slice(0, 10)) + '</td><td>' + (c.signature ? '<img src="' + c.signature + '" style="height:38px;max-width:140px;object-fit:contain;">' : '') + '</td></tr>'; }).join('') + '</table>';
    };
    var body = coHeader('ACCIDENT REGISTER', '49 CFR 390.15(b) · Period ' + fd(from3) + ' – ' + fd(to)) +
      '<table><tr><th style="width:74px;">Date</th><th>City / town (or nearest) </th><th style="width:44px;">State</th><th>Driver name</th><th style="width:60px;">Injuries</th><th style="width:66px;">Fatalities</th><th style="width:90px;">Hazmat released (other than fuel from vehicle tanks)</th><th style="width:96px;">Copies of required reports on file</th></tr>' +
      (L.length ? L.map(function(a){ return '<tr><td>' + fd(a.date) + '</td><td>' + esc(a.city || '') + '</td><td>' + esc(a.state || '') + '</td><td>' + esc(a.driverName || '') + '</td><td>' + esc(a.injuries || 0) + '</td><td>' + esc(a.fatalities || 0) + '</td><td>' + (a.hazmat === 'yes' ? 'Yes' : 'No') + '</td><td>' + ((a.files && a.files.length) || a.policeReport ? 'Yes' : 'No') + '</td></tr>'; }).join('')
        : '<tr><td colspan="8" style="text-align:center;padding:18px;font-weight:700;">No DOT-recordable accidents during this period.</td></tr>') + '</table>' +
      '<p class="small" style="margin-top:10px;">Accident (49 CFR 390.5): an occurrence involving a commercial motor vehicle operating on a highway in interstate or intrastate commerce which results in a fatality; bodily injury to a person who, as a result of the injury, immediately receives medical treatment away from the scene; or one or more motor vehicles incurring disabling damage requiring them to be towed from the scene. Records are kept for 3 years after the date of each accident.</p>' +
      await certPrintHtml(all);
    return body;
  }
  // PDF de respaldo del Accident Register (con las certificaciones firmadas): se guarda en Drive y se puede descargar
  window.accRegisterPdf = async function(btn, opts){
    opts = opts || {}; var old = btn ? btn.textContent : '';
    if (btn){ btn.disabled = true; btn.textContent = '⏳ Armando PDF…'; }
    try {
      var body = await registerBody(), blob = await pdfFromBody('Accident Register', body);
      var name = 'Accident_Register_YENAVI_' + today() + '.pdf', link = '', id = '';
      if (btn) btn.textContent = '☁️ Guardando en Drive…';
      try { var r = await uploadReceiptToDrive('FMCSA_Accident_Register', await blobToDataUrl(blob)); id = r.id; link = r.webViewLink || ('https://drive.google.com/file/d/' + r.id + '/view'); } catch(e){ console.warn('pdf drive', e); }
      var d = fb();
      if (d && link){
        var info = { link: link, id: id, name: name, date: today(), at: new Date().toISOString(), by: (user() || {}).username || '' };
        try { await d.collection('data').doc('accidentRegisterPdf').set(clean(info)); } catch(e){}
        var C = await certLoad(true);
        for (var k in C){ if (!C[k].pdfLink){ try { await d.collection('accidentCerts').doc(k).set(Object.assign({}, C[k], { pdfLink: link, pdfDate: today() })); } catch(e){} } }
        _certsAt = 0; _regPdf = info;
      }
      if (!opts.auto) await shareOrDownload(blob, name);
      toast(link ? '✓ PDF guardado en Drive' + (opts.auto ? '' : ' y listo para descargar') : (opts.auto ? 'No se pudo guardar el PDF en Drive. Usa "PDF de respaldo".' : '✓ PDF listo (no se pudo guardar en Drive)'), link ? '#16A34A' : '#B45309');
      accRender(true);
    } catch(e){ alert('No se pudo armar el PDF: ' + (e.message || e)); }
    finally { if (btn){ btn.disabled = false; btn.textContent = old; } }
  };
  window.accPrintOne = async function(id){
    var a = (await accLoad()).find(function(x){ return String(x.id) === String(id); }); if (!a) return;
    try { await sigGet(); } catch(e){}
    var row = function(k, v){ return '<tr><th style="width:36%;">' + k + '</th><td>' + (v === '' || v == null ? '<i style="color:#999;">—</i>' : esc(v)) + '</td></tr>'; };
    var yn = function(v){ return v === 'yes' ? 'Yes' : v === 'unsure' ? 'Unknown' : 'No'; };
    var body = coHeader('ACCIDENT REPORT', (accRecordable(a) ? 'DOT-recordable accident' : 'Incident — not DOT-recordable') + ' · Printed ' + fd(today())) +
      '<h2>Accident register information (49 CFR 390.15)</h2><table>' + row('Date / time', fd(a.date) + (a.time ? ' ' + a.time : '')) + row('City / state', [a.city, a.state].filter(Boolean).join(', ')) + row('Exact location', a.address) +
      row('Driver', a.driverName) + row('Vehicle', a.truckName) + row('Injuries', a.injuries) + row('Fatalities', a.fatalities || 0) + row('Vehicle towed', yn(a.towed)) + row('Hazardous materials released', yn(a.hazmat)) + '</table>' +
      '<h2>Description</h2><p>' + (esc(a.description) || '—') + '</p>' +
      '<h2>Police and other party</h2><table>' + row('Police at scene', yn(a.police)) + row('Police agency', a.policeAgency) + row('Police report number', a.policeReport) + row('Citation issued to our driver', yn(a.citation)) +
      row('Other driver', a.otherParty) + row('Other vehicle plate', a.otherPlate) + row('Other insurance / policy', [a.otherInsurance, a.otherPolicy].filter(Boolean).join(' · ')) + '</table>' +
      '<h2>Insurance and cost</h2><table>' + row('Claim number', a.claimNo) + row('Claim status', { open: 'Open', closed: 'Closed', none: 'No claim' }[a.claimStatus] || '') + row('Repair cost', num(a.repairCost) ? '$' + num(a.repairCost).toFixed(2) : '') + row('Deductible', num(a.deductible) ? '$' + num(a.deductible).toFixed(2) : '') + row('Days out of service', a.daysOut) + '</table>' +
      ((a.files && a.files.length) ? '<h2>Photos and documents on file</h2><ul>' + a.files.map(function(f){ return '<li>' + esc(f.name || 'file') + ' — <a href="' + esc(f.link) + '">' + esc(f.link) + '</a></li>'; }).join('') + '</ul>' : '') +
      sigBlockHtml('Reviewed by');
    printHtml('Accident ' + fd(a.date), body);
  };

  // ---------- CERTIFICACIÓN MENSUAL DEL REGISTRO (constancia firmada de que se lleva el registro, aunque sea en ceros) ----------
  var CERT_START = '2026-07';
  var _certs = null, _certsAt = 0, _certPending = null, _certSig = null, _certUseSaved = false;
  var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function monthsFromStart(){ var out = [], p = CERT_START.split('-'), y = +p[0], m = +p[1], now = new Date(), cy = now.getFullYear(), cm = now.getMonth() + 1;
    while (y < cy || (y === cy && m <= cm)){ out.push(y + '-' + String(m).padStart(2, '0')); m++; if (m > 12){ m = 1; y++; } } return out; }
  function mLabel(k, en){ var p = k.split('-'); return en ? MON[+p[1] - 1] + ' ' + p[0] : MES[+p[1] - 1] + ' ' + p[0]; }
  function monthEnd(k){ var p = k.split('-'); return iso(new Date(+p[0], +p[1], 0)); }
  function monthStats(all, k){ var a = all.filter(function(x){ return String(x.date || '').slice(0, 7) === k; }); return { dot: a.filter(accRecordable).length, inc: a.filter(function(x){ return !accRecordable(x); }).length }; }
  async function certLoad(force){
    var d = fb(); if (!d) return _certs || {};
    if (_certs && !force && Date.now() - _certsAt < 30000) return _certs;
    try { var s = await d.collection('accidentCerts').get(); var o = {}; s.forEach(function(x){ o[x.id] = x.data(); }); _certs = o; _certsAt = Date.now(); } catch(e){ console.warn('accidentCerts', e); }
    return _certs || {};
  }
  var _regPdf = null;
  async function regPdfLoad(){ if (_regPdf) return _regPdf; var d = fb(); if (!d) return null; try { var s = await d.collection('data').doc('accidentRegisterPdf').get(); _regPdf = s.exists ? s.data() : false; } catch(e){} return _regPdf || null; }
  async function certHtml(all){
    var C = await certLoad(), M = monthsFromStart(), cur = today().slice(0, 7), P = await regPdfLoad();
    var pend = M.filter(function(k){ return !C[k] && k < cur; });
    var stale = M.filter(function(k){ var c = C[k]; if (!c) return false; var s = monthStats(all, k); return s.dot !== c.dot || s.inc !== c.inc; });
    return '<div class="card"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;"><div><div class="card-title" style="margin:0;">✍️ Certificación del registro</div>' +
      '<div style="font-size:12px;color:var(--text3);margin-top:4px;line-height:1.45;max-width:620px;">Cada mes firmas que revisaste el registro y que está completo, aunque no haya accidentes. Así queda constancia de que la compañía lleva el registro desde ' + mLabel(CERT_START) + '. Las firmas salen en el Accident Register impreso.</div></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' + (pend.length ? '<button class="btn-sm" style="background:var(--accent);color:#fff;border:none;" onclick="certOpen(\'pend\')">✍️ Certificar ' + pend.length + ' mes' + (pend.length !== 1 ? 'es' : '') + ' pendiente' + (pend.length !== 1 ? 's' : '') + '</button>' : '') +
      (Object.keys(C).length ? '<button class="btn-sm" onclick="accRegisterPdf(this)">📄 PDF de respaldo</button>' : '') + '</div></div>' +
      (P && P.link ? '<div style="font-size:12px;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:8px;padding:6px 9px;margin-top:8px;">📄 Último PDF de respaldo: <a href="' + esc(P.link) + '" target="_blank" rel="noopener" style="font-weight:700;">' + esc(P.name || 'Accident Register') + '</a> · guardado en Drive el ' + fd(P.date) + '</div>' : (Object.keys(C).length ? '<div style="font-size:12px;color:#B45309;margin-top:8px;">Todavía no hay PDF de respaldo. Toca "📄 PDF de respaldo".</div>' : '')) +
      (stale.length ? '<div style="font-size:12px;background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;padding:6px 9px;margin-top:8px;">⚠️ Cambiaron los accidentes de ' + stale.map(function(k){ return mLabel(k); }).join(', ') + ' después de firmar. Vuelve a certificar ese mes.</div>' : '') +
      '<div style="margin-top:8px;">' + M.slice().reverse().map(function(k){
        var c = C[k], s = monthStats(all, k), isCur = k === cur, chg = c && (s.dot !== c.dot || s.inc !== c.inc);
        return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--border);font-size:13px;">' +
          '<div style="flex:1;min-width:0;"><b style="text-transform:capitalize;">' + mLabel(k) + '</b><div style="font-size:11px;color:var(--text3);">' + (s.dot ? s.dot + ' accidente' + (s.dot !== 1 ? 's' : '') + ' DOT' : 'Sin accidentes DOT') + (s.inc ? ' · ' + s.inc + ' incidente' + (s.inc !== 1 ? 's' : '') : '') + '</div></div>' +
          (c ? '<div style="text-align:right;display:flex;align-items:center;gap:8px;">' + (c.signature ? '<img src="' + c.signature + '" style="height:30px;max-width:90px;object-fit:contain;background:#fff;border:1px solid var(--border);border-radius:4px;">' : '') + '<div><div style="font-size:11.5px;font-weight:700;color:' + (chg ? '#B45309' : '#16A34A') + ';">' + (chg ? '⚠️ Firmado, pero cambió' : '✅ Certificado') + '</div><div style="font-size:10.5px;color:var(--text3);">' + esc(c.name || '') + ' · ' + fd(c.signedDate || String(c.signedAt || '').slice(0, 10)) + '</div>' + (chg ? '<button class="btn-sm" style="padding:2px 8px;font-size:11px;margin-top:2px;" onclick="certOpen(\'' + k + '\')">Volver a firmar</button>' : '') + '</div></div>'
            : isCur ? '<span style="font-size:11.5px;color:var(--text3);">Se certifica al terminar el mes</span>'
            : '<button class="btn-sm" style="padding:4px 10px;" onclick="certOpen(\'' + k + '\')">✍️ Certificar</button>') + '</div>';
      }).join('') + '</div></div>';
  }
  window.certOpen = async function(which){
    var all = await accLoad(), C = await certLoad(), cur = today().slice(0, 7);
    var months = which === 'pend' ? monthsFromStart().filter(function(k){ return !C[k] && k < cur; }) : [which];
    if (!months.length) return; _certPending = months;
    var u = user() || {}, co = company(), saved = await sigGet();
    var myName = (saved && saved.name) || (u.firstName && u.lastName ? u.firstName + ' ' + u.lastName : (co.ownerName || 'Leonardo Juarez'));
    var rows = months.map(function(k){ var s = monthStats(all, k); return '<li><span style="text-transform:capitalize;">' + mLabel(k) + '</span>: <b>' + (s.dot ? s.dot + ' accidente' + (s.dot !== 1 ? 's' : '') + ' DOT' : 'sin accidentes DOT') + '</b>' + (s.inc ? ' · ' + s.inc + ' incidente(s)' : '') + '</li>'; }).join('');
    var ov = document.createElement('div'); ov.id = 'cert-ov';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;';
    ov.innerHTML = '<div style="background:var(--bg2,#fff);color:var(--text,#111);border-radius:16px;max-width:520px;width:100%;max-height:92vh;overflow:auto;padding:16px;box-sizing:border-box;">' +
      '<div style="font-size:16px;font-weight:900;margin-bottom:6px;">✍️ Certificar el registro de accidentes</div><ul style="margin:0 0 8px 18px;padding:0;font-size:13px;line-height:1.5;">' + rows + '</ul>' +
      '<div style="font-size:12.5px;background:var(--bg3,#F8FAFC);border:1px solid var(--border,#E5E7EB);border-radius:10px;padding:9px 10px;line-height:1.45;">Certifico que revisé el registro de accidentes de ' + esc(coName()) + ' (USDOT ' + esc(coDot()) + ') de ' + (months.length > 1 ? 'estos meses' : 'este mes') + ', que está completo y correcto, y que la compañía lleva este registro y guarda las copias de los reportes como pide 49 CFR 390.15.</div>' +
      '<div class="g2" style="margin-top:10px;"><div class="field"><label>Nombre</label><input id="cert-name" value="' + esc(myName) + '"/></div><div class="field"><label>Cargo</label><input id="cert-title" value="' + esc((saved && saved.title) || 'Owner / Safety Manager') + '"/></div></div>' +
      (saved ? '<div id="cert-saved" style="margin-top:8px;"><label style="display:block;font-size:11px;font-weight:700;color:var(--text3,#64748B);">TU FIRMA GUARDADA</label><div style="background:#fff;border:2px solid #16A34A;border-radius:12px;padding:8px;text-align:center;"><img src="' + saved.png + '" style="height:70px;max-width:100%;object-fit:contain;"></div><a href="#" onclick="certHand();return false;" style="font-size:12px;">Firmar a mano esta vez</a></div>' : '') +
      '<div id="cert-hand" style="display:' + (saved ? 'none' : 'block') + ';"><label style="display:block;font-size:11px;font-weight:700;color:var(--text3,#64748B);margin-top:8px;">FIRMA CON EL DEDO O EL MOUSE</label>' +
      '<canvas id="cert-sig" style="width:100%;height:150px;border:2px solid #94A3B8;border-radius:12px;background:#fff;touch-action:none;display:block;"></canvas></div>' +
      '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;"><button class="btn-save" style="width:auto;padding:10px 20px;margin:0;" onclick="certSave(this)">Firmar y certificar</button><button class="btn-sm" id="cert-clear" style="display:' + (saved ? 'none' : '') + ';" onclick="certSigClear()">Borrar firma</button><button class="btn-sm" onclick="certClose()">Cancelar</button></div></div>';
    _certUseSaved = !!saved;
    document.body.appendChild(ov);
    _certSig = saved ? null : padMount($('cert-sig'));
  };
  window.certHand = function(){ _certUseSaved = false; $('cert-saved').style.display = 'none'; $('cert-hand').style.display = 'block'; $('cert-clear').style.display = ''; _certSig = padMount($('cert-sig')); };
  window.certSigClear = function(){ if (_certSig) _certSig.clear(); };
  window.certClose = function(){ var o = $('cert-ov'); if (o) o.remove(); _certSig = null; _certPending = null; };
  window.certSave = async function(btn){
    var saved = sigNow(), sig = null;
    if (_certUseSaved && saved) sig = saved.png;
    else { if (!_certSig || !_certSig.has){ alert('Firma en el cuadro blanco.'); return; } sig = _certSig.png(); if (!sig){ alert('Firma en el cuadro blanco.'); return; } }
    var name = ($('cert-name').value || '').trim(), title = ($('cert-title').value || '').trim();
    if (!name){ alert('Escribe tu nombre.'); return; }
    var d = fb(); if (!d){ alert('Sin conexión.'); return; }
    if (btn){ btn.disabled = true; btn.textContent = 'Guardando…'; }
    try {
      var all = await accLoad(true), u = user() || {}, now = new Date().toISOString();
      for (var k of _certPending){ var s = monthStats(all, k);
        await d.collection('accidentCerts').doc(k).set(clean({ month: k, dot: s.dot, inc: s.inc, name: name, title: title, signature: sig, signedAt: now, signedDate: today(), by: u.username || '', statement: 'I certify that I have reviewed the accident register of ' + coName() + ' (USDOT ' + coDot() + ') for ' + mLabel(k, true) + ', that it is complete and accurate, and that the motor carrier maintains this register and copies of required accident reports as required by 49 CFR 390.15.' })); }
      var n = _certPending.length; certClose(); _certsAt = 0; toast('✓ ' + n + ' mes' + (n !== 1 ? 'es' : '') + ' certificado' + (n !== 1 ? 's' : '') + ' · armando el PDF de respaldo…'); await accRender(true);
      accRegisterPdf(null, { auto: true });
    } catch(e){ alert('No se pudo guardar: ' + (e.message || e)); if (btn){ btn.disabled = false; btn.textContent = 'Firmar y certificar'; } }
  };

  // ---------- DRIVER ----------
  var _dForm = null, _dFiles = [];
  function myTruck(){ try { var id = typeof docsMyTruckId === 'function' ? docsMyTruckId() : ''; return trucks().find(function(t){ return String(t.id) === String(id); }) || null; } catch(e){ return null; } }
  window.accDriverGps = function(){
    var m = $('accd-gps-msg'); if (m) m.textContent = 'Getting your location…';
    if (!navigator.geolocation){ if (m) m.textContent = 'Location not available. Type the city and state.'; return; }
    navigator.geolocation.getCurrentPosition(async function(p){
      var lat = p.coords.latitude, lon = p.coords.longitude; _dForm = _dForm || {}; _dForm.lat = lat; _dForm.lon = lon;
      var g = await revGeo(lat, lon);
      if (g){ if ($('accd-city')) $('accd-city').value = g.city; if ($('accd-state')) $('accd-state').value = g.state; if ($('accd-address') && !$('accd-address').value) $('accd-address').value = g.place.split(',').slice(0, 3).join(','); }
      if (m) m.textContent = g ? '✓ Location added' : '✓ GPS saved. Type the city and state.';
    }, function(){ if (m) m.textContent = 'Could not get location. Type the city and state.'; }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  };
  window.accDriverFiles = function(input){
    [].slice.call(input.files || []).forEach(function(f){ _dFiles.push(f); }); input.value = '';
    var p = $('accd-files-prev'); if (p) p.innerHTML = _dFiles.map(function(f, i){ return '<span style="display:inline-block;margin:3px;padding:4px 8px;border:1px solid var(--border2);border-radius:8px;font-size:12px;">' + (/^image\//.test(f.type) ? '📷' : '📄') + ' ' + esc(f.name.slice(0, 18)) + ' <a href="#" onclick="accDriverDelFile(' + i + ');return false;" style="color:#DC2626;">✕</a></span>'; }).join('');
  };
  window.accDriverDelFile = function(i){ _dFiles.splice(i, 1); window.accDriverFiles({ files: [] , value: '' }); };
  window.accDriverSubmit = async function(btn){
    var u = user() || {}, t = myTruck(), v = function(id){ var el = $(id); return el ? el.value : ''; };
    var injSel = v('accd-inj');
    var rec = { id: String(Date.now()), date: v('accd-date') || today(), time: v('accd-time'), city: v('accd-city').trim(), state: v('accd-state').trim().toUpperCase(), address: v('accd-address').trim(),
      lat: _dForm && _dForm.lat || null, lon: _dForm && _dForm.lon || null,
      driverUser: u.username || '', driverName: u.firstName && u.lastName ? u.firstName + ' ' + u.lastName : (u.name || u.username || ''),
      truckId: t ? String(t.id) : '', truckName: t ? t.name + (t.plate ? ' · ' + t.plate : '') : '',
      injuries: injSel === 'unsure' ? '' : Math.max(0, Math.round(num(v('accd-injn') || (injSel === 'yes' ? 1 : 0)))), fatalities: 0, injuriesNote: injSel === 'unsure' ? 'driver not sure' : '',
      towed: v('accd-towed'), hazmat: 'no', police: v('accd-police'), policeAgency: v('accd-pagency').trim(), policeReport: v('accd-preport').trim(), citation: v('accd-citation'),
      otherParty: v('accd-oname').trim(), otherPlate: v('accd-oplate').trim(), otherInsurance: v('accd-oins').trim(), otherPolicy: v('accd-opol').trim(),
      description: v('accd-desc').trim(), files: [], status: 'reported', source: 'driver', createdAt: new Date().toISOString(), claimStatus: 'none' };
    if (!rec.city || !rec.state){ alert('Please add the city and state (tap "Use my location").'); return; }
    if (!rec.towed){ alert('Please answer: was any vehicle towed?'); return; }
    if (btn){ btn.disabled = true; btn.textContent = 'Sending…'; }
    try { await accSave(rec); }
    catch(e){ alert('Could not send the report: ' + (e.message || e) + '\nCall the office now.'); if (btn){ btn.disabled = false; btn.textContent = 'Send report to the office'; } return; }
    notifyAccident(rec);
    var files = _dFiles.slice(); _dFiles = [];
    if (files.length){
      if (btn) btn.textContent = 'Uploading photos… 0/' + files.length;
      var n = 0;
      await accUploadFiles(files, 'Accident_' + rec.date + '_' + (rec.driverUser || ''), function(o){ n++; if (o) rec.files.push(o); if (btn) btn.textContent = 'Uploading photos… ' + n + '/' + files.length; });
      try { await accSave(rec); } catch(e){}
      if (rec.files.length < files.length) alert((files.length - rec.files.length) + ' photo(s) could not upload. The report was sent. Send the missing photos to the office by WhatsApp.');
    }
    _dForm = null; toast('✓ Report sent to the office'); accDriverRender(true);
  };
  window.accDriverRender = async function(force){
    var box = $('accd-body'); if (!box) return;
    var u = user() || {}, t = myTruck(), now = new Date();
    var hh = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    var radio = function(name, opts){ return '<select id="' + name + '" style="width:100%;">' + opts.map(function(o){ return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select>'; };
    var f = function(l, inner){ return '<div class="field"><label>' + l + '</label>' + inner + '</div>'; };
    var html = '<div class="card" style="border:2px solid #FCA5A5;background:#FEF2F2;"><div style="font-size:16px;font-weight:900;color:#991B1B;">🚨 In an accident? First:</div>' +
      '<ol style="margin:8px 0 0 18px;padding:0;font-size:14px;line-height:1.55;color:#7F1D1D;"><li><b>Call 911</b> if anyone is hurt or the road is blocked.</li><li>Turn on your hazard lights and put out your warning triangles.</li><li><b>Call the office</b>.</li><li>Don\'t sign anything and don\'t say whose fault it was. Just exchange information.</li><li>Take photos: all vehicles, plates, damage, the road, the other driver\'s license and insurance card.</li></ol>' +
      '<div style="font-size:12px;color:#7F1D1D;margin-top:6px;">Then fill in this report. Anything you don\'t know, leave it blank.</div></div>' +
      '<div class="card"><div class="card-title">Accident report</div>' +
      '<button type="button" class="btn-sm" onclick="accDriverGps()" style="width:100%;padding:12px;font-size:14px;font-weight:800;">📍 Use my location</button><div id="accd-gps-msg" style="font-size:12px;color:var(--text3);margin:4px 0 8px;"></div>' +
      '<div class="g2">' + f('Date', '<input type="date" id="accd-date" value="' + today() + '"/>') + f('Time', '<input type="time" id="accd-time" value="' + hh + '"/>') +
      f('City', '<input type="text" id="accd-city" placeholder="City"/>') + f('State', '<input type="text" id="accd-state" placeholder="TX" maxlength="2" style="text-transform:uppercase;"/>') + '</div>' +
      f('Exact place (street, highway, mile marker)', '<input type="text" id="accd-address" placeholder="e.g. I-10 W mile 742"/>') +
      '<div style="font-size:13px;color:var(--text3);margin:4px 0 8px;">Truck: <b>' + esc(t ? t.name.replace(/Cami[oó]n/i, 'Truck') + (t.plate ? ' · ' + t.plate : '') : 'not assigned') + '</b></div>' +
      '<div class="g2">' + f('Was anyone hurt?', radio('accd-inj', [['no', 'No'], ['yes', 'Yes'], ['unsure', 'Not sure']])) + f('How many people hurt?', '<input type="number" id="accd-injn" min="0" inputmode="numeric" placeholder="0"/>') +
      f('Was any vehicle towed?', radio('accd-towed', [['', '— Choose —'], ['no', 'No'], ['yes', 'Yes'], ['unsure', 'Not sure']])) + f('Did police come?', radio('accd-police', [['no', 'No'], ['yes', 'Yes']])) +
      f('Police department', '<input type="text" id="accd-pagency" placeholder="e.g. Houston PD"/>') + f('Police report number', '<input type="text" id="accd-preport"/>') +
      f('Did you get a ticket?', radio('accd-citation', [['no', 'No'], ['yes', 'Yes']])) + '</div>' +
      '<div style="font-size:13px;font-weight:800;margin:10px 0 4px;">Other vehicle</div><div class="g2">' +
      f('Other driver name and phone', '<input type="text" id="accd-oname"/>') + f('Other vehicle plate', '<input type="text" id="accd-oplate"/>') +
      f('Their insurance company', '<input type="text" id="accd-oins"/>') + f('Their policy number', '<input type="text" id="accd-opol"/>') + '</div>' +
      f('What happened?', '<textarea id="accd-desc" rows="4" style="width:100%;box-sizing:border-box;" placeholder="Short description"></textarea>') +
      '<input type="file" id="accd-files" multiple accept="image/*,application/pdf" style="position:absolute;width:1px;height:1px;opacity:0;" onchange="accDriverFiles(this)"/>' +
      '<label for="accd-files" class="btn-sm" style="display:block;text-align:center;padding:12px;font-size:14px;font-weight:800;cursor:pointer;margin-top:6px;">📷 Add photos</label><div id="accd-files-prev" style="margin-top:4px;"></div>' +
      '<button type="button" onclick="accDriverSubmit(this)" style="width:100%;margin-top:14px;padding:14px;border:none;border-radius:12px;background:#DC2626;color:#fff;font-size:15px;font-weight:900;cursor:pointer;">Send report to the office</button></div>';
    var mine = (await accLoad(force)).filter(function(a){ return a.driverUser && a.driverUser === u.username; });
    html += '<div class="card"><div class="card-title">My reports</div>' + (mine.length ? mine.map(function(a){
      return '<div style="padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;"><b>' + fd(a.date) + '</b> · ' + esc([a.city, a.state].filter(Boolean).join(', ')) + ' <span style="font-size:11px;font-weight:700;color:' + (a.status === 'complete' ? '#16A34A' : '#B45309') + ';">' + (a.status === 'complete' ? '✓ Reviewed by office' : 'Sent · waiting for office') + '</span>' + (a.files && a.files.length ? '<div style="font-size:11px;color:var(--text3);">' + a.files.length + ' photo(s)</div>' : '') + '</div>';
    }).join('') : '<div style="font-size:13px;color:var(--text3);">No reports. Drive safe!</div>') + '</div>';
    box.innerHTML = html; _dFiles = [];
  };

  // Pinta la página si ya está abierta cuando carga este archivo
  setTimeout(function(){
    try { if (typeof _currentSidebarId !== 'undefined'){ if (_currentSidebarId === 'accidentes') accRender(); if (_currentSidebarId === 'accidente') accDriverRender(); if (_currentSidebarId === 'mantenimiento') fmRender(); } } catch(e){}
  }, 0);
  // Carga la firma del admin en cuanto entra (para que los vouchers ya la traigan)
  (function sigPreload(n){ try { var u = user(); if (u && u.role === 'admin' && fb()){ sigGet(); return; } } catch(e){} if (n < 60) setTimeout(function(){ sigPreload(n + 1); }, 3000); })(0);
  window.accRecordable = accRecordable; window.accLoad = accLoad;
})();
