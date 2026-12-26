/* Plataforma de inventarios: login, menú por rol, módulos (cada app vive dentro de «Inventario»), personas y ajustes. */
(function () {
  'use strict';
  const q = s => document.querySelector(s), E = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ROL = { admin: 'Administradora', asistente: 'Asistente', validador: 'Validador' };
  /* Para agregar otra app (p. ej. Maquilas): una línea más aquí. */
  const MODULOS = [{ id: 'inventario', nombre: 'Inventario', icono: '📦', desc: 'Apps de inventario y validación',
    apps: [{ id: 'canales', nombre: 'Inventario Canales', icono: '✅', desc: 'Validación ciega de canales Outbound', url: 'canales.html', roles: ['admin', 'asistente', 'validador'] },
           { id: 'maquilas', nombre: 'Inventario Maquilas', icono: '🏭', desc: 'Próximamente', url: '', roles: [] }] }];
  let SES = null;

  function toast(m) { const t = q('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3200); }
  const guardar = s => { SES = s; window.PLAT_SES = s || null; };   // solo en memoria: al recargar la página se vuelve a pedir el ingreso
  async function api(fn, ...args) {
    const url = String(window.INV_API || '').replace(/\/$/, ''); if (!url) throw new Error('Falta configurar INV_API en config.js');
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn, args, token: SES ? SES.token : '' }) });
    const j = await r.json().catch(() => { throw new Error('Respuesta inválida del servidor (' + r.status + ')'); });
    if (!j.ok) { if (/^Sesión/.test(j.error || '')) { guardar(null); mostrarLogin(); } throw new Error(j.error || 'Error del servidor'); }
    api.ms = j.ms; return j.result;
  }
  const T = () => SES.token;

  /* ---------- login ---------- */
  function errorLogin(m) { const e = q('#error-login'); e.textContent = m || ''; e.style.display = m ? 'block' : 'none'; }
  async function mostrarLogin() {
    q('#contenedor-principal').style.display = 'none'; q('#vista-login').style.display = 'flex'; errorLogin('');
    try { const e = await api('authEstado'); q('#form-login').style.display = e.hayCuentas ? '' : 'none'; q('#form-primera').style.display = e.hayCuentas ? 'none' : ''; }
    catch (e) { errorLogin('No se pudo conectar con el servidor: ' + e.message); }
  }
  document.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { const i = q('#' + b.dataset.ver); i.type = i.type === 'password' ? 'text' : 'password'; });
  async function entrarCon(fn, ...a) {
    const botones = document.querySelectorAll('.btn-ingresar'); botones.forEach(b => b.disabled = true); errorLogin('');
    try { const r = await api(fn, ...a); if (!r.ok) return errorLogin(r.msg); guardar({ token: r.token, yo: r.yo }); iniciar(); }
    catch (e) { errorLogin(e.message); } finally { botones.forEach(b => b.disabled = false); }
  }
  q('#form-login').onsubmit = e => { e.preventDefault(); entrarCon('authLogin', q('#login-usuario').value, q('#login-password').value); };
  q('#form-primera').onsubmit = e => {
    e.preventDefault(); if (q('#pri-pass').value !== q('#pri-pass2').value) return errorLogin('Las contraseñas no coinciden.');
    entrarCon('authCrearPrimera', q('#pri-usuario').value, q('#pri-nombre').value, q('#pri-pass').value);
  };
  q('#btn-cerrar-sesion').onclick = () => { guardar(null); location.hash = ''; q('#principal').innerHTML = ''; mostrarLogin(); q('#login-password').value = ''; };

  /* ---------- armado de la plataforma ---------- */
  function iniciar() {
    q('#vista-login').style.display = 'none'; q('#contenedor-principal').style.display = 'block';
    const y = SES.yo; q('#nombre-usuario-display').textContent = y.nombre; q('#cargo-usuario-display').textContent = y.cargo ? y.cargo : ''; q('#etiqueta-rol').textContent = ROL[y.rol] || y.rol;
    pintarMenu(); ruta();
  }
  const appsDe = m => m.apps.filter(a => a.roles.indexOf(SES.yo.rol) >= 0 || !a.url);
  function pintarMenu() {
    const r = location.hash.replace(/^#/, '') || 'inicio', it = [];
    const a = (h, t, cl) => '<a href="#' + h + '" class="' + (cl || '') + (r === h ? ' on' : '') + '">' + t + '</a>';
    it.push(a('inicio', '🏠 Inicio'));
    MODULOS.forEach(m => { it.push(a(m.id, m.icono + ' ' + m.nombre)); appsDe(m).forEach(ap => it.push(ap.url ? a('app/' + ap.id, ap.nombre, 'sub') : '<a class="sub off">' + E(ap.nombre) + ' (pronto)</a>')); });
    if (SES.yo.rol === 'admin' || SES.yo.rol === 'asistente') { it.push('<div class="grp">ADMINISTRACIÓN</div>'); it.push(a('cargas', '📋 Cargas por fase')); it.push(a('reporte', '📊 Reporte de diferencias')); it.push(a('traza', '🔎 Trazabilidad de picking')); }
    if (SES.yo.rol === 'admin') { it.push(a('personas', '👥 Personas')); it.push(a('ajustes', '⚙️ Ajustes')); }
    q('#menu').innerHTML = it.join('');
  }
  window.addEventListener('hashchange', () => { if (SES) { pintarMenu(); ruta(); } });
  window.addEventListener('message', e => { if (e.data && e.data.tipo === 'salir-app') location.hash = 'inicio'; });
  const cont = () => { const c = q('#principal'); c.classList.remove('app'); return c; };
  const cab = (migas, h, p) => '<div class="tarjeta"><div class="migas"><a href="#inicio">Inicio</a>' + migas + '</div><h2>' + h + '</h2><p>' + p + '</p></div>';

  function ruta() {
    const r = location.hash.replace(/^#/, '') || 'inicio';
    if (r.indexOf('app/') === 0) return vistaApp(r.slice(4));
    if (r === 'cargas' && SES.yo.rol !== 'validador') return vistaCargas();
    if (r === 'reporte' && SES.yo.rol !== 'validador') return vistaReporte();
    if (r === 'traza' && SES.yo.rol !== 'validador') return vistaTraza();
    if (r === 'personas' && SES.yo.rol === 'admin') return vistaPersonas();
    if (r === 'ajustes' && SES.yo.rol === 'admin') return vistaAjustes();
    const m = MODULOS.find(x => x.id === r); if (m) return vistaModulo(m);
    vistaInicio();
  }
  function vistaInicio() {
    cont().innerHTML = cab('', 'Hola, ' + E(SES.yo.nombre.split(' ')[0]), 'Elige un módulo para empezar.') + '<div class="rejilla">' +
      MODULOS.map(m => '<div class="modulo" onclick="location.hash=\'' + m.id + '\'"><div class="ic">' + m.icono + '</div><div class="nm">' + E(m.nombre) + '</div><div class="ds">' + E(m.desc) + '</div></div>').join('') + '</div>';
  }
  function vistaModulo(m) {
    cont().innerHTML = cab(' / ' + E(m.nombre), E(m.nombre), E(m.desc)) + '<div class="rejilla">' +
      appsDe(m).map(a => '<div class="modulo' + (a.url ? '' : ' off') + '"' + (a.url ? ' onclick="location.hash=\'app/' + a.id + '\'"' : '') + '><div class="ic">' + a.icono + '</div><div class="nm">' + E(a.nombre) + '</div><div class="ds">' + E(a.desc) + '</div></div>').join('') + '</div>';
  }
  function vistaApp(id) {
    let ap = null; MODULOS.forEach(m => m.apps.forEach(a => { if (a.id === id) ap = a; }));
    if (!ap || !ap.url || ap.roles.indexOf(SES.yo.rol) < 0) return vistaInicio();
    const c = q('#principal'); c.classList.add('app'); c.innerHTML = '<iframe src="' + ap.url + '" title="' + E(ap.nombre) + '"></iframe>';
  }

  /* ---------- personas (solo administradora) ---------- */
  let LISTA = [], EDIT = null;
  async function vistaPersonas() {
    const c = cont(); c.innerHTML = cab(' / Personas', 'Personas y accesos', 'Crea las cuentas de validadores y asistentes. Tú decides usuario y contraseña de cada uno.') + '<p class="etq">Cargando…</p>';
    try { LISTA = await api('cuentasListar', T()); } catch (e) { c.innerHTML += '<div class="res bad">' + E(e.message) + '</div>'; return; }
    c.innerHTML = cab(' / Personas', 'Personas y accesos', 'Crea las cuentas de validadores y asistentes. Tú decides usuario y contraseña de cada uno.') +
      '<div class="barra"><button class="btn" data-acc="per-nueva">➕ Nueva persona</button><button class="btn gris" data-acc="lote-abrir">📋 Pegar lista de validadores</button></div>' +
      '<div style="overflow-x:auto"><table class="tabla"><tr><th>Usuario</th><th>Nombre</th><th>Cargo</th><th>Rol</th><th>Contraseña</th><th>Estado</th><th></th></tr>' +
      LISTA.map(p => '<tr class="' + (p.activo ? '' : 'inactiva') + '"><td><b>' + E(p.usuario) + '</b></td><td>' + E(p.nombre) + '</td><td>' + E(p.cargo) + '</td><td><span class="rol ' + p.rol + '">' + E(ROL[p.rol]) + '</span></td><td>' + (p.clave ? '<span class="clv" data-c="' + E(p.clave) + '">••••••</span> <button class="btn peq gris" data-ver="' + E(p.usuario) + '" title="Ver / ocultar">👁️</button>' : '<span style="color:#999">—</span>') + '</td><td>' + (p.activo ? 'Activa' : 'Desactivada') + '</td>' +
        '<td style="white-space:nowrap"><button class="btn peq gris" data-ed="' + E(p.usuario) + '">Editar</button> <button class="btn peq rojo" data-del="' + E(p.usuario) + '">Eliminar</button></td></tr>').join('') + '</table></div>';
    c.querySelectorAll('[data-ver]').forEach(b => b.onclick = () => { const s = b.previousElementSibling; s.textContent = s.textContent === '••••••' ? s.dataset.c : '••••••'; });
    c.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => abrirPersona(LISTA.find(x => x.usuario === b.dataset.ed)));
    c.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('¿Eliminar la cuenta «' + b.dataset.del + '»? Ya no podrá ingresar. (Para solo bloquear el acceso, mejor desactívala.)')) return;
      try { await api('cuentasEliminar', T(), b.dataset.del); toast('Cuenta eliminada'); vistaPersonas(); } catch (e) { alert(e.message); }
    });
  }
  function abrirPersona(p) {
    EDIT = p || null; q('#per-titulo').textContent = p ? 'Editar persona' : 'Nueva persona';
    q('#per-rol').value = p ? p.rol : 'validador'; q('#per-usuario').value = p ? p.usuario : ''; q('#per-usuario').disabled = !!p;
    q('#per-nombre').value = p ? p.nombre : ''; q('#per-cargo').value = p ? p.cargo : ''; q('#per-pass').value = '';
    q('#per-etq-pass').textContent = p ? 'Nueva contraseña (vacía = no cambiar)' : 'Contraseña (mínimo 6)'; q('#per-activo').checked = p ? p.activo : true;
    q('#modal-persona').classList.add('on');
  }
  const cerrarModales = () => document.querySelectorAll('.fondo-modal').forEach(m => m.classList.remove('on'));
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-acc]'); if (!b) return; const a = b.dataset.acc;
    if (a === 'per-nueva') abrirPersona(null);
    else if (a === 'lote-abrir') { q('#lote-texto').value = ''; q('#modal-lote').classList.add('on'); }
    else if (a === 'per-cerrar') cerrarModales();
    else if (a === 'per-guardar') {
      try { const r = await api('cuentasGuardar', T(), { usuario: q('#per-usuario').value, nombre: q('#per-nombre').value, cargo: q('#per-cargo').value, rol: q('#per-rol').value, clave: q('#per-pass').value, activo: q('#per-activo').checked });
        cerrarModales(); toast(r.msg); vistaPersonas(); } catch (e) { alert(e.message); }
    } else if (a === 'lote-guardar') {
      const filas = q('#lote-texto').value.split(/\r?\n/).map(l => l.split(/\t|;/).map(x => x.trim())).filter(c => c[0]).map(c => ({ usuario: c[0], nombre: c[1] || '', clave: c[2] || '', rol: 'validador' }));
      if (!filas.length) return alert('Pega al menos una línea.');
      try { const r = await api('cuentasLote', T(), filas); cerrarModales(); toast(r.ok + ' cuentas guardadas'); if (r.errores.length) alert('No se pudieron guardar:\n' + r.errores.join('\n')); vistaPersonas(); } catch (e) { alert(e.message); }
    }
  });


  /* ---------- cargas por fase (administradora y asistente) ---------- */
  const MATCH = { 'COINCIDE': ['ok', 'Coincide'], 'DIFIERE': ['bad', 'Difiere'], 'SOLO ENTREGAS': ['aviso', 'Falta picking'], 'SOLO PICKING': ['aviso', 'Faltan entregas'], 'SIN CARGAR': ['gris', 'Sin cargar'] };
  async function vistaCargas() {
    const c = cont(), tit = cab(' / Cargas por fase', 'Cargas por fase', 'Lo que se cargó de cada fase CONFIRMADA o EN PROCESO: entregas, picking y si los códigos coinciden.');
    c.innerHTML = tit + '<p class="etq">Cargando…</p>'; let D;
    try { D = await api('adminCargasFase', T()); } catch (e) { c.innerHTML = tit + '<div class="res bad">' + E(e.message) + '</div>'; return; }
    let FILTRO = 'TODAS';
    const R = D.resumen, chip = (k, t, n) => '<button class="chip' + (FILTRO === k ? ' on' : '') + '" data-f="' + k + '">' + t + ' <b>' + n + '</b></button>';
    const pintar = () => {
      const bus = (q('#cg-bus') ? q('#cg-bus').value : '').trim().toLowerCase();
      const L = D.fases.filter(f => (FILTRO === 'TODAS' || f.match === FILTRO) && (!bus || (f.fase + ' ' + f.fo + ' ' + f.sis + ' ' + f.fis + ' ' + f.val).toLowerCase().indexOf(bus) >= 0));
      q('#cg-chips').innerHTML = chip('TODAS', 'Todas', D.fases.length) + chip('COINCIDE', 'Coinciden', R.COINCIDE) + chip('DIFIERE', 'Difieren', R.DIFIERE) + chip('SOLO ENTREGAS', 'Falta picking', R.SOLO_ENTREGAS) + chip('SOLO PICKING', 'Faltan entregas', R.SOLO_PICKING) + chip('SIN CARGAR', 'Sin cargar', R.SIN_CARGAR);
      q('#cg-chips').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { FILTRO = b.dataset.f; pintar(); });
      q('#cg-tabla').innerHTML = '<tr><th>FO</th><th>Fase</th><th>Drive</th><th>Canal sistema / físico</th><th>Cono</th><th>Estado</th><th>Entregas</th><th>Picking</th><th>Códigos</th><th>Resultado</th><th></th></tr>' +
        (L.length ? L.map(f => { const m = MATCH[f.match]; return '<tr><td>' + E(f.fo || '—') + '</td><td><b>' + E(f.fase) + '</b></td><td>' + E(f.drive || '—') + '</td><td>' + E(f.sis) + '<br><small>' + E(f.fis) + '</small></td><td>' + E(f.cono) + '</td>' +
          '<td>' + E(f.est) + (f.val ? '<br><small>' + E(f.val) + '</small>' : '') + '</td><td>' + (f.ent ? f.ent + ' ent. · ' + f.lin + ' líneas' : '—') + '</td>' +
          '<td>' + (f.tar ? f.tar + ' tareas · ' + f.conf + ' conf.' + (f.anul ? ' · ' + f.anul + ' anul.' : '') : '—') + '</td>' +
          '<td>' + (f.codsEnt || f.codsPk ? f.codsEnt + ' ent. / ' + f.codsPk + ' pick.' + (f.falta ? '<br><small class="rojo-t">faltan ' + f.falta + ' en picking</small>' : '') + (f.sobra ? '<br><small class="rojo-t">sobran ' + f.sobra + ' en picking</small>' : '') : '—') + '</td>' +
          '<td><span class="sello ' + m[0] + '">' + m[1] + '</span></td><td>' + (f.ent || f.tar ? '<button class="btn peq gris" data-det="' + E(f.fase) + '">Ver</button>' : '') + '</td></tr>'; }).join('') : '<tr><td colspan="11" style="text-align:center;padding:18px">Sin resultados</td></tr>');
      q('#cg-tabla').querySelectorAll('[data-det]').forEach(b => b.onclick = () => detalleFase(b.dataset.det));
    };
    c.innerHTML = tit + '<div class="tarjeta"><div id="cg-chips" class="chips"></div><input class="campo" id="cg-bus" placeholder="Buscar fase, FO, canal o validador…" style="margin-top:10px">' +
      (D.entregasSinFase ? '<div class="res bad" style="display:block;margin-top:10px">⚠ ' + D.entregasSinFase + ' entregas cargadas todavía sin fase (sus códigos no coinciden con ningún picking cargado).</div>' : '') + '</div>' +
      '<div style="overflow-x:auto"><table class="tabla" id="cg-tabla"></table></div>';
    q('#cg-bus').oninput = pintar; pintar();
    const ba = document.createElement('button'); ba.className = 'btn gris'; ba.id = 'cg-act'; ba.style.marginTop = '10px'; ba.textContent = '🔄 Actualizar'; ba.onclick = () => vistaCargas(); q('#cg-bus').after(ba);
  }
  async function detalleFase(fase) {
    let d; try { d = await api('adminFaseDetalle', T(), fase); } catch (e) { return alert(e.message); }
    const fo = document.createElement('div'); fo.className = 'fondo-modal on';
    const col = { 'OK': 'ok', 'CANTIDAD DISTINTA': 'aviso', 'FALTA EN PICKING': 'bad', 'SOBRA EN PICKING': 'bad' };
    fo.innerHTML = '<div class="modal" style="max-width:820px"><h3>Fase ' + E(fase) + '</h3><div class="etq" style="text-transform:none">' + d.tareas + ' tareas de picking' + (d.anuladas ? ' (' + d.anuladas + ' anuladas, no cuentan)' : '') + ' · ' + d.entregas.length + ' entregas</div>' +
      '<label>Entregas</label><div>' + (d.entregas.length ? d.entregas.map(e => '<span class="sello gris">' + E(e.entrega) + ' · ' + e.cods + ' cód.' + (e.auto ? ' · auto' : '') + '</span> ').join('') : '<small>Sin entregas cargadas para esta fase.</small>') + '</div>' +
      '<label>Códigos: entrega vs picking</label><div style="overflow-x:auto"><table class="tabla"><tr><th>Código</th><th>Descripción</th><th>Entrega</th><th>Picking previsto</th><th>Picking confirmado</th><th>Estado</th></tr>' +
      d.codigos.map(x => '<tr><td><b>' + E(x.codigo) + '</b></td><td>' + E(x.desc) + '</td><td>' + x.ent + '</td><td>' + x.pkPrev + '</td><td>' + x.pkReal + '</td><td><span class="sello ' + col[x.estado] + '">' + E(x.estado) + '</span></td></tr>').join('') + '</table></div>' +
      '<div class="ayuda" style="margin-top:10px">La estructura la manda la entrega: el picking debe traer esos códigos y ningún otro; las cantidades pueden variar por tareas anuladas.</div><div class="botones"><button class="btn gris">Cerrar</button></div></div>';
    fo.onclick = e => { if (e.target === fo || e.target.tagName === 'BUTTON') fo.remove(); }; document.body.appendChild(fo);
  }


  /* ---------- reporte de diferencias (administradora y asistente) ---------- */
  const iso = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  const COLS = [['MES', 'mes', 12, 'r'], ['SEMANA', 'semana', 12, 'r'], ['FECHA', 'fecha', 12, 'r'], ['FO', 'fo', 13, 'r'], ['FASE', 'fase', 13, 'r'], ['SUPERVISOR', 'supervisor', 16, 'n'], ['AUDITOR', 'auditor', 14, 'n'], ['ÁREA', 'area', 12, 'n'],
    ['USUARIO', 'usuario', 14, 'n'], ['COLABORADOR', 'colaborador', 28, 'n'], ['CÓDIGO', 'codigo', 11, 'n'], ['DESCRIPCIÓN', 'desc', 42, 'n'], ['CANTIDAD', 'cant', 10, 'n'], ['UM', 'uma', 6, 'n'],
    ['STATUS', 'status', 12, 'r'], ['VALOR NETO', 'valor', 14, 'r'], ['ABS', 'abs', 14, 'r'], ['TIPO DE ERROR', 'tipo', 22, 'g'], ['REPORTADO', 'reportado', 16, 'g'], ['ACCIÓN', 'accion', 30, 'g'], ['SITUACIÓN', 'situacion', 14, 'x'], ['TIEMPO SUBSANACIÓN (min)', 'tsub', 16, 'x'], ['QUÉ SE HIZO AL SUBSANAR', 'hecho', 50, 'x']];
  const cargarLib = () => window.ExcelJS ? Promise.resolve() : new Promise((ok, ko) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'; s.onload = ok; s.onerror = () => ko(new Error('No se pudo cargar el generador de Excel')); document.head.appendChild(s); });
  async function descargarExcel(filas, nombre) {
    try { await cargarLib(); } catch (e) { return descargarCsv(filas, nombre); }
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('DIFERENCIAS', { views: [{ state: 'frozen', ySplit: 4 }] }), n = COLS.length;
    ws.mergeCells(2, 1, 2, n); const t = ws.getCell(2, 1); t.value = 'DIFERENCIAS DE RASTREOS - OUTBOUND'; t.font = { bold: true, size: 14 }; t.alignment = { horizontal: 'center' };
    const FC = { r: 'FFC00000', n: 'FF0B1F5C', g: 'FF00A651', x: 'FF6B7280' };
    COLS.forEach((c, i) => { const h = ws.getCell(4, i + 1); h.value = c[0]; h.font = { bold: true, color: { argb: 'FFFFFFFF' } }; h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FC[c[3]] } }; h.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; ws.getColumn(i + 1).width = c[2]; });
    filas.forEach((f, r) => { COLS.forEach((c, i) => { const cell = ws.getCell(5 + r, i + 1); let v = f[c[1]]; if (c[1] === 'fo' || c[1] === 'fase' || c[1] === 'codigo') { const x = Number(v); v = isNaN(x) ? v : x; } cell.value = v; cell.border = { bottom: { style: 'hair', color: { argb: 'FFBBBBBB' } } };
      if (c[1] === 'valor' || c[1] === 'abs') { cell.numFmt = '"S/" #,##0.00;[Red]-"S/" #,##0.00'; cell.alignment = { horizontal: 'right' }; }
      if (c[1] === 'status') { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f.status === 'FALTANTE' ? 'FFFFC7CE' : 'FFFFEB9C' } }; cell.alignment = { horizontal: 'center' }; } }); });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: n } };
    const buf = await wb.xlsx.writeBuffer(); bajar(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nombre + '.xlsx');
  }
  function descargarCsv(filas, nombre) {
    const q2 = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    bajar(new Blob(['\ufeff' + [COLS.map(c => q2(c[0])).join(';')].concat(filas.map(f => COLS.map(c => q2(f[c[1]])).join(';'))).join('\r\n')], { type: 'text/csv' }), nombre + '.csv'); toast('No cargó el generador de Excel: se bajó en CSV (ábrelo con Excel).');
  }
  function bajar(blob, nombre) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  async function vistaReporte() {
    const c = cont(), tit = cab(' / Reporte de diferencias', 'Reporte de diferencias', 'Diferencias detectadas al cerrar cada viaje (aunque luego se hayan subsanado y el viaje salga cuadrado), con el colaborador responsable y su valor según MARA. Completa área, reportado y acción y descarga el Excel.');
    const hoy = new Date(), ini = new Date(hoy.getTime() - 6 * 86400000); let D = null;
    c.innerHTML = tit + '<div class="tarjeta"><div class="barra"><div><label class="etq">Desde</label><input type="date" class="campo" id="rp-d" value="' + iso(ini) + '"></div><div><label class="etq">Hasta</label><input type="date" class="campo" id="rp-h" value="' + iso(hoy) + '"></div>' +
      '<button class="btn" id="rp-go" style="align-self:flex-end">🔄 Actualizar</button><button class="btn gris" id="rp-xls" style="align-self:flex-end" disabled>⬇ Descargar Excel</button></div><div id="rp-res"></div></div><div style="overflow-x:auto"><table class="tabla" id="rp-tabla"></table></div>';
    const sel = (lista, val, k, i, vacio) => '<select class="campo peq-s" data-k="' + k + '" data-i="' + i + '">' + (vacio ? '<option value="">—</option>' : '') + lista.concat(val && lista.indexOf(val) < 0 ? [val] : []).map(x => '<option' + (x === val ? ' selected' : '') + '>' + E(x) + '</option>').join('') + '</select>';
    const pintar = () => {
      const F = D.filas, tot = F.reduce((a, f) => { a[f.valor < 0 ? 'f' : 's'] += f.valor; return a; }, { f: 0, s: 0 }), m = x => 'S/ ' + x.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      q('#rp-res').innerHTML = '<div class="etq" style="text-transform:none;margin-top:8px"><b>' + F.length + '</b> diferencias en <b>' + D.fos + '</b> FO · faltante <b class="rojo-t">' + m(Math.abs(tot.f)) + '</b> · sobrante <b>' + m(tot.s) + '</b> · <b>' + F.filter(x => x.situacion === 'SUBSANADO').length + '</b> ya subsanadas, <b>' + F.filter(x => x.situacion !== 'SUBSANADO').length + '</b> pendientes</div>' + D.avisos.map(a => '<div class="res bad" style="display:block;margin-top:6px">⚠ ' + E(a) + '</div>').join('');
      q('#rp-xls').disabled = !F.length; const L = D.listas;
      q('#rp-tabla').innerHTML = '<tr><th>Fecha</th><th>FO</th><th>Fase</th><th>Código</th><th>Cant.</th><th>Status</th><th>Valor</th><th>Colaborador</th><th>Supervisor</th><th>Área</th><th>Tipo de error</th><th>Reportado</th><th>Acción</th><th>Situación</th><th>Qué se hizo al subsanar</th><th></th></tr>' +
        (F.length ? F.map((f, i) => '<tr><td>' + E(f.fecha) + '</td><td>' + E(f.fo) + '</td><td>' + E(f.fase) + '</td><td><b>' + E(f.codigo) + '</b><br><small>' + E(f.desc) + '</small></td><td>' + f.cant + ' ' + E(f.uma) + '</td><td><span class="sello ' + (f.status === 'FALTANTE' ? 'bad' : 'aviso') + '">' + E(f.status) + '</span></td><td>' + (f.precio ? 'S/ ' + f.valor.toFixed(2) : '<small>sin precio</small>') + '</td>' +
          '<td>' + E(f.colaborador || f.usuario || '—') + '</td><td>' + E(f.supervisor) + '</td><td>' + sel(L.area, f.area, 'area', i) + '</td><td>' + sel(L.tipoError, f.tipo, 'tipo_error', i) + '</td><td>' + sel(L.reportado, f.reportado, 'reportado', i, 1) + '</td><td>' + sel(L.accion, f.accion, 'accion', i, 1) + '</td><td><span class="sello ' + (f.situacion === 'SUBSANADO' ? 'ok' : 'aviso') + '">' + (f.situacion === 'SUBSANADO' ? 'Subsanado' : 'Pendiente') + '</span>' + (f.resuelto ? '<br><small>' + E(f.resuelto) + ' · ' + E(f.resueltoPor) + (f.tsub !== '' ? ' · ' + f.tsub + ' min' : '') + '</small>' : '') + '</td><td><small>' + E(f.hecho || '') + '</small></td><td><button class="btn peq gris" data-nd="' + i + '" title="No era un error">✕</button></td></tr>').join('') : '<tr><td colspan="16" style="text-align:center;padding:18px">Sin diferencias en este rango</td></tr>');
      q('#rp-tabla').querySelectorAll('[data-nd]').forEach(b => b.onclick = async () => { const f = D.filas[+b.dataset.nd]; if (!confirm('¿Quitar del reporte la diferencia del código ' + f.codigo + ' (fase ' + f.fase + ')? Úsalo solo si no fue un error real.')) return;
        try { await api('adminIncidenteDescartar', T(), f.fase, f.codigo); D.filas.splice(+b.dataset.nd, 1); pintar(); } catch (e) { alert(e.message); } });
      q('#rp-tabla').querySelectorAll('select').forEach(sl => sl.onchange = async () => { const f = D.filas[+sl.dataset.i], k = sl.dataset.k; f[k === 'tipo_error' ? 'tipo' : k] = sl.value;
        const o = {}; o[k] = sl.value; if (k === 'tipo_error' || k === 'area') { o.tipo_error = f.tipo; o.area = f.area; }
        try { await api('adminDifGuardar', T(), f.fase, f.fo, f.codigo, o); sl.style.outline = '2px solid #2e9e4f'; setTimeout(() => sl.style.outline = '', 900); } catch (e) { alert(e.message); } });
    };
    q('#rp-go').onclick = async () => { const b = q('#rp-go'); b.disabled = true; q('#rp-res').innerHTML = '<p class="etq">Actualizando el reporte…</p>';
      try { D = await api('adminReporteDif', T(), q('#rp-d').value, q('#rp-h').value); pintar(); } catch (e) { q('#rp-res').innerHTML = '<div class="res bad" style="display:block">' + E(e.message) + '</div>'; } finally { b.disabled = false; } };
    q('#rp-xls').onclick = () => { if (D && D.filas.length) descargarExcel(D.filas, 'Diferencias ' + q('#rp-d').value + ' a ' + q('#rp-h').value); };
    q('#rp-go').click();
  }


  /* ---------- trazabilidad de picking (administradora y asistente) ---------- */
  async function vistaTraza() {
    const c = cont(), hoy = new Date(), ini = new Date(hoy.getTime() - 6 * 86400000); let D = null;
    c.innerHTML = cab(' / Trazabilidad de picking', 'Trazabilidad de picking', 'Quién deja paletas sin HU, quién no corta tarea (1 HU en varias paletas) y quién deja paletas que pertenecen a otro viaje. Se cruza por HU y por contenido con el picking de SAP, en los viajes ya cerrados del rango. Cada evento suma puntos de castigo (se configuran en Ajustes).') +
      '<div class="tarjeta"><div class="barra"><div><label class="etq">Desde (cierre)</label><input type="date" class="campo" id="tz-d" value="' + iso(ini) + '"></div><div><label class="etq">Hasta</label><input type="date" class="campo" id="tz-h" value="' + iso(hoy) + '"></div>' +
      '<button class="btn" id="tz-go" style="align-self:flex-end">🔄 Actualizar</button><button class="btn gris" id="tz-xls" style="align-self:flex-end" disabled>⬇ Descargar Excel</button></div><div id="tz-res"></div></div>' +
      '<div style="overflow-x:auto"><table class="tabla" id="tz-res-t"></table></div><div style="overflow-x:auto;margin-top:14px"><table class="tabla" id="tz-det"></table></div>';
    const pintar = () => {
      q('#tz-res').innerHTML = '<div class="etq" style="text-transform:none;margin-top:8px"><b>' + D.eventos.length + '</b> eventos en <b>' + D.fos + '</b> FO · puntos: sin HU <b>' + D.pesos.PESO_SIN_HU + '</b>, no cortó tarea <b>' + D.pesos.PESO_NO_CORTO + '</b> (por paleta extra), HU de otro viaje <b>' + D.pesos.PESO_OTRO_VIAJE + '</b></div>' + D.avisos.map(a => '<div class="res bad" style="display:block;margin-top:6px">⚠ ' + E(a) + '</div>').join('');
      q('#tz-xls').disabled = !D.eventos.length;
      q('#tz-res-t').innerHTML = '<tr><th>Picador</th><th>Supervisor</th><th>Paletas sin HU</th><th>No cortó tarea</th><th>HU de otro viaje</th><th>Puntos</th></tr>' + (D.resumen.length ? D.resumen.map(r => '<tr><td><b>' + E(r.picador) + '</b></td><td>' + E(r.supervisor) + '</td><td>' + r.sinHu + '</td><td>' + r.noCorto + '</td><td>' + r.otroViaje + '</td><td><b>' + r.puntos + '</b></td></tr>').join('') : '<tr><td colspan="6" style="text-align:center;padding:18px">Sin eventos en este rango</td></tr>');
      q('#tz-det').innerHTML = D.eventos.length ? '<tr><th>Fecha</th><th>FO</th><th>Fase</th><th>HU</th><th>Paletas</th><th>Evento</th><th>Picador</th><th>Bultos</th><th>Puntos</th><th>Detalle</th></tr>' + D.eventos.map(e => '<tr><td>' + E(e.fecha) + '</td><td>' + E(e.fo) + '</td><td>' + E(e.fase) + '</td><td>' + E(e.hu) + '</td><td>' + E(e.pal) + '</td><td><span class="sello ' + (e.evento === 'PALETA SIN HU' ? 'bad' : 'aviso') + '">' + E(e.evento) + '</span></td><td>' + E(e.picador) + '</td><td>' + e.bultos + '</td><td>' + e.puntos + '</td><td><small>' + E(e.obs) + '</small></td></tr>').join('') : '';
    };
    q('#tz-go').onclick = async () => { const b = q('#tz-go'); b.disabled = true; q('#tz-res').innerHTML = '<p class="etq">Cruzando HU con el picking… (puede tardar con muchos viajes)</p>';
      try { D = await api('adminTrazabilidad', T(), q('#tz-d').value, q('#tz-h').value); pintar(); } catch (e) { q('#tz-res').innerHTML = '<div class="res bad" style="display:block">' + E(e.message) + '</div>'; } finally { b.disabled = false; } };
    q('#tz-xls').onclick = async () => { if (!D || !D.eventos.length) return; const nom = 'Trazabilidad ' + q('#tz-d').value + ' a ' + q('#tz-h').value;
      const hojas = [['RESUMEN POR PICADOR', [['PICADOR', 'picador', 30], ['SUPERVISOR', 'supervisor', 18], ['PALETAS SIN HU', 'sinHu', 14], ['NO CORTÓ TAREA', 'noCorto', 14], ['HU DE OTRO VIAJE', 'otroViaje', 16], ['PUNTOS', 'puntos', 10]], D.resumen],
        ['DETALLE', [['FECHA', 'fecha', 12], ['FO', 'fo', 13], ['FASE', 'fase', 13], ['HU', 'hu', 22], ['PALETAS', 'pal', 12], ['EVENTO', 'evento', 20], ['PICADOR', 'picador', 28], ['USUARIO', 'usuario', 14], ['SUPERVISOR', 'supervisor', 18], ['BULTOS', 'bultos', 10], ['PUNTOS', 'puntos', 10], ['DETALLE', 'obs', 50]], D.eventos]];
      try { await cargarLib(); } catch (e) { const q2 = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"', h = hojas[1]; return bajar(new Blob(['\ufeff' + [h[1].map(x => q2(x[0])).join(';')].concat(h[2].map(f => h[1].map(x => q2(f[x[1]])).join(';'))).join('\r\n')], { type: 'text/csv' }), nom + '.csv'); }
      const wb = new ExcelJS.Workbook();
      hojas.forEach(h => { const ws = wb.addWorksheet(h[0], { views: [{ state: 'frozen', ySplit: 1 }] });
        h[1].forEach((x, i) => { const c = ws.getCell(1, i + 1); c.value = x[0]; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F5C' } }; c.alignment = { horizontal: 'center', wrapText: true }; ws.getColumn(i + 1).width = x[2]; });
        h[2].forEach((f, r) => h[1].forEach((x, i) => { ws.getCell(2 + r, i + 1).value = f[x[1]]; })); ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: h[1].length } }; });
      bajar(new Blob([await wb.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nom + '.xlsx'); };
    q('#tz-go').click();
  }

  /* ---------- ajustes (solo administradora) ---------- */
  async function vistaAjustes() {
    const c = cont(); let cfg = {};
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Conexión con el Drive de Despacho.') + '<p class="etq">Cargando…</p>';
    let LD = {}; try { cfg = await api('platConfigGet', T()); LD = await api('difListasGet', T()); } catch (e) { cfg = {}; }
    const fh = n => n ? new Date(n).toLocaleString('es-PE') : 'aún no';
    const campo = (id, et, k, ph) => '<label class="etq">' + et + '</label><input class="campo" id="' + id + '" value="' + E(cfg[k] || '') + '" placeholder="' + ph + '">';
    const ph = 'https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&output=csv';
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Conexión con el Drive de Despacho.') +
      '<div class="tarjeta"><div class="ayuda">En Google Sheets: <b>Archivo → Compartir → Publicar en la web</b>, elige <b>una pestaña</b>, formato <b>CSV</b> y copia el enlace. Uno por pestaña. La app se actualiza sola (Drive cada 2 min, MARA cada 6 h) sin hacer esperar a nadie.</div>' +
      campo('aj-l400', 'Enlace CSV de L400 (viajes, FO y fases)', 'DRIVE_CSV_L400', ph) + campo('aj-din', 'Enlace CSV de DINAMICA (canales, cono y status)', 'DRIVE_CSV_DINAMICA', ph) + campo('aj-mara', 'Enlace CSV de MARA (maestro de códigos)', 'DRIVE_CSV_MARA', ph) +
      '<div class="barra"><button class="btn" id="aj-guardar">Guardar enlaces</button><button class="btn gris" id="aj-sync">🔄 Sincronizar ahora</button><button class="btn gris" id="aj-med">⏱ Medir velocidad</button></div>' +
      '<div class="etq" style="text-transform:none;font-weight:400">Última sincronización del Drive: ' + E(fh(cfg.ultima_sync)) + ' · MARA: ' + E(fh(cfg.mara_sync)) + '</div>' +
      (cfg.error ? '<div class="res bad">⚠ Último error: ' + E(cfg.error) + '</div>' : '') + '<div class="res" id="aj-res2"></div></div>' +
      '<div class="tarjeta"><h3 style="margin:0 0 4px">Listas del reporte de diferencias</h3><div class="ayuda">Una opción por línea. Las usan el validador (tipo de error) y la asistente (área, reportado, acción). Para valorizar, agrega a la hoja <b>MARA</b> una columna <b>PRECIO</b> (precio por la misma unidad de la columna UMA).</div>' +
      [['LISTA_TIPO_ERROR', 'Tipos de error'], ['LISTA_AREA', 'Áreas'], ['LISTA_REPORTADO', 'Reportado a'], ['LISTA_ACCION', 'Acciones']].map(x => '<label class="etq">' + x[1] + '</label><textarea class="campo" rows="5" id="ls-' + x[0] + '">' + E(LD[x[0]] || '') + '</textarea>').join('') +
      '<label class="etq">Puntos de castigo en la Trazabilidad de picking (los HU sin etiqueta pesan más porque cuesta más identificarlos)</label><div class="barra">' +
        [['PESO_SIN_HU', 'Paleta sin HU'], ['PESO_NO_CORTO', 'No cortó tarea (por paleta extra)'], ['PESO_OTRO_VIAJE', 'HU de otro viaje']].map(x => '<div><label class="etq">' + x[1] + '</label><input class="campo" type="number" min="0" step="0.5" id="ps-' + x[0] + '" value="' + E((LD.PESOS || {})[x[0]]) + '" style="width:110px"></div>').join('') + '</div>' +
      '<div class="barra"><button class="btn" id="ls-guardar">Guardar listas</button><button class="btn gris" id="ls-reset">Restablecer lo recomendado</button></div><div class="res" id="ls-res"></div></div>';
    {   // ---- espacio, limpieza y respaldo ----
      const bx = document.createElement('div'); bx.className = 'tarjeta'; bx.id = 'al-box'; c.appendChild(bx);
      const pintarAl = async () => {
        let A; try { A = await api('adminAlmacenamiento', T()); } catch (e) { bx.innerHTML = '<div class="res bad" style="display:block">' + E(e.message) + '</div>'; return; }
        const col = A.pct >= 85 ? '#c00' : A.pct >= 70 ? '#d98200' : '#0a7a3b', P = A.pendiente;
        bx.innerHTML = '<h3 style="margin:0 0 6px">💾 Espacio y respaldo</h3>' +
          '<div style="font-size:15px">Base de datos: <b>' + A.mb + ' MB</b> de ' + A.limiteMB + ' MB <b style="color:' + col + '">(' + A.pct + '%)</b></div>' +
          '<div style="background:#e6ebf5;border-radius:8px;height:12px;margin:6px 0 10px;overflow:hidden"><div style="height:12px;width:' + Math.min(100, A.pct) + '%;background:' + col + '"></div></div>' +
          (A.pct >= 70 ? '<div class="res bad" style="display:block;margin-bottom:8px">⚠ Te estás acercando al límite del plan. Pasa a un plan con más espacio o baja los días de retención.</div>' : '') +
          '<table class="tabla"><tr><th>Tabla</th><th>Tamaño</th><th>Filas aprox.</th></tr>' + A.tablas.map(t => '<tr><td>' + E(t.tabla) + '</td><td>' + t.mb + ' MB</td><td>' + t.filas + '</td></tr>').join('') + '</table>' +
          '<div class="barra" style="margin-top:10px">' + [['RETENCION_SAP_DIAS', 'Guardar picking y entregas de SAP (días)'], ['RETENCION_REG_DIAS', 'Guardar registros de validación (días)'], ['DB_LIMITE_MB', 'Espacio de tu plan (MB)']].map(x => '<div><label class="etq">' + x[1] + '</label><input class="campo" type="number" min="1" id="al-' + x[0] + '" value="' + A.cfg[x[0]] + '" style="width:130px"></div>').join('') + '</div>' +
          '<div class="etq" style="text-transform:none;margin:4px 0">La limpieza corre sola una vez al día y solo borra fases <b>cerradas</b>. Se conservan siempre: incidentes, reporte de diferencias, estados y la trazabilidad ya calculada.</div>' +
          '<div class="etq" style="text-transform:none;margin:4px 0">Ahora se limpiaría: <b>' + P.picking + '</b> filas de picking y <b>' + P.entregas + '</b> de entregas (' + P.fasesSap + ' fases), y <b>' + P.registros + '</b> registros (' + P.fasesReg + ' fases).</div>' +
          '<div class="barra"><button class="btn" id="al-g">Guardar</button><button class="btn gris" id="al-l">🧹 Limpiar ahora</button></div><div class="res" id="al-r"></div>' +
          '<div class="etq" style="text-transform:none;margin-top:10px"><b>Respaldo:</b> GitHub → Actions → «Respaldo diario de la base de datos» se ejecuta cada día (3 a.m. Lima) y guarda una copia por 30 días; también puedes ejecutarla a mano con «Run workflow».</div>';
        q('#al-g').onclick = async () => { const r = q('#al-r'), o = {}; ['RETENCION_SAP_DIAS', 'RETENCION_REG_DIAS', 'DB_LIMITE_MB'].forEach(k => o[k] = q('#al-' + k).value); try { await api('almacenamientoSet', T(), o); await pintarAl(); const r2 = q('#al-r'); r2.className = 'res ok'; r2.textContent = 'Guardado ✔'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
        q('#al-l').onclick = async () => { if (!confirm('Se borrarán las filas antiguas de fases CERRADAS indicadas arriba. ¿Continuar?')) return; const r = q('#al-r'); r.className = 'res'; r.textContent = 'Limpiando…'; try { const x = await api('adminLimpiar', T()); await pintarAl(); const r2 = q('#al-r'); r2.className = 'res ok'; r2.textContent = 'Listo ✔' + (x.restantes ? ' · quedan ' + x.restantes + ' fases (se limpian en la siguiente pasada)' : ''); } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
      };
      pintarAl();
    }
    const datos = () => ({ DRIVE_CSV_L400: q('#aj-l400').value, DRIVE_CSV_DINAMICA: q('#aj-din').value, DRIVE_CSV_MARA: q('#aj-mara').value });
    q('#aj-guardar').onclick = async () => { const r = q('#aj-res2'); try { await api('platConfigSet', T(), datos()); r.className = 'res ok'; r.textContent = 'Enlaces guardados ✔ (pulsa «Sincronizar ahora» para traer los datos)'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#ls-guardar').onclick = async () => { const r = q('#ls-res'), o = { PESOS: {} }; ['LISTA_TIPO_ERROR', 'LISTA_AREA', 'LISTA_REPORTADO', 'LISTA_ACCION'].forEach(k => o[k] = q('#ls-' + k).value); ['PESO_SIN_HU', 'PESO_NO_CORTO', 'PESO_OTRO_VIAJE'].forEach(k => o.PESOS[k] = q('#ps-' + k).value);
      try { await api('difListasSet', T(), o); r.className = 'res ok'; r.textContent = 'Listas guardadas ✔'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#ls-reset').onclick = async () => { if (!confirm('¿Volver a las listas recomendadas (tipos de error, áreas, reportado a y acciones)?')) return; const r = q('#ls-res'); try { await api('difListasSet', T(), { LISTA_TIPO_ERROR: '', LISTA_AREA: '', LISTA_REPORTADO: '', LISTA_ACCION: '' }); vistaAjustes(); } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#aj-med').onclick = async () => { const r = q('#aj-res2'); r.className = 'res'; r.textContent = 'Midiendo…'; try { const o = []; for (let i = 0; i < 3; i++) { const t0 = performance.now(); await api('adminFases', T()); o.push([Math.round(performance.now() - t0), api.ms]); }
      r.className = 'res ok'; r.innerHTML = o.map((x, i) => 'Prueba ' + (i + 1) + ': total <b>' + x[0] + ' ms</b> · servidor <b>' + (x[1] == null ? 'n/d' : x[1] + ' ms') + '</b>' + (x[1] == null ? '' : ' · red/arranque ' + (x[0] - x[1]) + ' ms')).join('<br>') + '<br><small>Si «servidor» es alto, hay que optimizar consultas; si «red/arranque» es alto, es la región o el arranque en frío de la función.</small>'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#aj-sync').onclick = async () => { const r = q('#aj-res2'); r.className = 'res'; r.textContent = 'Sincronizando…'; try { await api('platConfigSet', T(), datos()); const x = await api('adminSyncDrive', T()); r.className = 'res ok'; r.textContent = x.msg; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
  }

  /* ---------- arranque ---------- */
  (async function () {
    guardar(null); mostrarLogin();
  })();
})();
