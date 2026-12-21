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
    return j.result;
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
    if (SES.yo.rol === 'admin' || SES.yo.rol === 'asistente') { it.push('<div class="grp">ADMINISTRACIÓN</div>'); it.push(a('cargas', '📋 Cargas por fase')); }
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

  /* ---------- ajustes (solo administradora) ---------- */
  async function vistaAjustes() {
    const c = cont(); let cfg = {};
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Conexión con el Drive de Despacho.') + '<p class="etq">Cargando…</p>';
    try { cfg = await api('platConfigGet', T()); } catch (e) { cfg = {}; }
    const fh = n => n ? new Date(n).toLocaleString('es-PE') : 'aún no';
    const campo = (id, et, k, ph) => '<label class="etq">' + et + '</label><input class="campo" id="' + id + '" value="' + E(cfg[k] || '') + '" placeholder="' + ph + '">';
    const ph = 'https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&output=csv';
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Conexión con el Drive de Despacho.') +
      '<div class="tarjeta"><div class="ayuda">En Google Sheets: <b>Archivo → Compartir → Publicar en la web</b>, elige <b>una pestaña</b>, formato <b>CSV</b> y copia el enlace. Uno por pestaña. La app se actualiza sola (Drive cada 2 min, MARA cada 6 h) sin hacer esperar a nadie.</div>' +
      campo('aj-l400', 'Enlace CSV de L400 (viajes, FO y fases)', 'DRIVE_CSV_L400', ph) + campo('aj-din', 'Enlace CSV de DINAMICA (canales, cono y status)', 'DRIVE_CSV_DINAMICA', ph) + campo('aj-mara', 'Enlace CSV de MARA (maestro de códigos)', 'DRIVE_CSV_MARA', ph) +
      '<div class="barra"><button class="btn" id="aj-guardar">Guardar enlaces</button><button class="btn gris" id="aj-sync">🔄 Sincronizar ahora</button></div>' +
      '<div class="etq" style="text-transform:none;font-weight:400">Última sincronización del Drive: ' + E(fh(cfg.ultima_sync)) + ' · MARA: ' + E(fh(cfg.mara_sync)) + '</div>' +
      (cfg.error ? '<div class="res bad">⚠ Último error: ' + E(cfg.error) + '</div>' : '') + '<div class="res" id="aj-res2"></div></div>';
    const datos = () => ({ DRIVE_CSV_L400: q('#aj-l400').value, DRIVE_CSV_DINAMICA: q('#aj-din').value, DRIVE_CSV_MARA: q('#aj-mara').value });
    q('#aj-guardar').onclick = async () => { const r = q('#aj-res2'); try { await api('platConfigSet', T(), datos()); r.className = 'res ok'; r.textContent = 'Enlaces guardados ✔ (pulsa «Sincronizar ahora» para traer los datos)'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#aj-sync').onclick = async () => { const r = q('#aj-res2'); r.className = 'res'; r.textContent = 'Sincronizando…'; try { await api('platConfigSet', T(), datos()); const x = await api('adminSyncDrive', T()); r.className = 'res ok'; r.textContent = x.msg; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
  }

  /* ---------- arranque ---------- */
  (async function () {
    guardar(null); mostrarLogin();
  })();
})();
