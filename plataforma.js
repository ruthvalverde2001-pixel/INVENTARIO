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
  const guardar = s => { SES = s; if (s) localStorage.setItem('PLAT', JSON.stringify(s)); else localStorage.removeItem('PLAT'); };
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
    if (SES.yo.rol === 'admin') { it.push('<div class="grp">ADMINISTRACIÓN</div>'); it.push(a('personas', '👥 Personas')); }
    it.push(a('ajustes', '⚙️ Ajustes'));
    q('#menu').innerHTML = it.join('');
  }
  window.addEventListener('hashchange', () => { if (SES) { pintarMenu(); ruta(); } });
  window.addEventListener('message', e => { if (e.data && e.data.tipo === 'salir-app') location.hash = 'inicio'; });
  const cont = () => { const c = q('#principal'); c.classList.remove('app'); return c; };
  const cab = (migas, h, p) => '<div class="tarjeta"><div class="migas"><a href="#inicio">Inicio</a>' + migas + '</div><h2>' + h + '</h2><p>' + p + '</p></div>';

  function ruta() {
    const r = location.hash.replace(/^#/, '') || 'inicio';
    if (r.indexOf('app/') === 0) return vistaApp(r.slice(4));
    if (r === 'personas' && SES.yo.rol === 'admin') return vistaPersonas();
    if (r === 'ajustes') return vistaAjustes();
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
      '<div style="overflow-x:auto"><table class="tabla"><tr><th>Usuario</th><th>Nombre</th><th>Cargo</th><th>Rol</th><th>Estado</th><th></th></tr>' +
      LISTA.map(p => '<tr class="' + (p.activo ? '' : 'inactiva') + '"><td><b>' + E(p.usuario) + '</b></td><td>' + E(p.nombre) + '</td><td>' + E(p.cargo) + '</td><td><span class="rol ' + p.rol + '">' + E(ROL[p.rol]) + '</span></td><td>' + (p.activo ? 'Activa' : 'Desactivada') + '</td>' +
        '<td style="white-space:nowrap"><button class="btn peq gris" data-ed="' + E(p.usuario) + '">Editar</button> <button class="btn peq rojo" data-del="' + E(p.usuario) + '">Eliminar</button></td></tr>').join('') + '</table></div>';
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

  /* ---------- ajustes ---------- */
  async function vistaAjustes() {
    const c = cont(), adm = SES.yo.rol === 'admin'; let cfg = {};
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Tu contraseña' + (adm ? ' y la conexión con el Drive de Despacho' : '') + '.') + '<p class="etq">Cargando…</p>';
    if (adm) { try { cfg = await api('platConfigGet', T()); } catch (e) { cfg = {}; } }
    const sync = cfg.ultima_sync ? 'Última sincronización: ' + new Date(cfg.ultima_sync).toLocaleString('es-PE') : 'Aún no se ha sincronizado.';
    c.innerHTML = cab(' / Ajustes', 'Ajustes', 'Tu contraseña' + (adm ? ' y la conexión con el Drive de Despacho' : '') + '.') +
      '<div class="tarjeta"><h2 style="font-size:16px">Cambiar mi contraseña</h2><label class="etq">Contraseña actual</label><input class="campo" type="password" id="aj-act" autocomplete="current-password" style="max-width:320px">' +
      '<label class="etq">Contraseña nueva (mínimo 6)</label><input class="campo" type="password" id="aj-nue" autocomplete="new-password" style="max-width:320px"><button class="btn" id="aj-cambiar">Cambiar contraseña</button><div class="res" id="aj-res1"></div></div>' +
      (adm ? '<div class="tarjeta"><h2 style="font-size:16px">Drive de Despacho (lectura en vivo)</h2><div class="ayuda">En Google Sheets: <b>Archivo → Compartir → Publicar en la web</b>, elige <b>una pestaña</b>, formato <b>CSV</b> y copia el enlace. Uno para <b>L400</b> y otro para <b>DINAMICA</b>.</div>' +
        '<label class="etq">Enlace CSV de L400 (viajes y fases)</label><input class="campo" id="aj-l400" value="' + E(cfg.DRIVE_CSV_L400 || '') + '" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&output=csv">' +
        '<label class="etq">Enlace CSV de DINAMICA (canales y cono)</label><input class="campo" id="aj-din" value="' + E(cfg.DRIVE_CSV_DINAMICA || '') + '" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&output=csv">' +
        '<div class="barra"><button class="btn" id="aj-guardar">Guardar enlaces</button><button class="btn gris" id="aj-sync">🔄 Sincronizar ahora</button></div><div class="etq" style="text-transform:none;font-weight:400">' + E(sync) + '</div><div class="res" id="aj-res2"></div></div>' : '');
    q('#aj-cambiar').onclick = async () => { const r = q('#aj-res1'); try { await api('cambiarMiClave', T(), q('#aj-act').value, q('#aj-nue').value); r.className = 'res ok'; r.textContent = 'Contraseña cambiada ✔'; q('#aj-act').value = q('#aj-nue').value = ''; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    if (!adm) return;
    const datos = () => ({ DRIVE_CSV_L400: q('#aj-l400').value, DRIVE_CSV_DINAMICA: q('#aj-din').value });
    q('#aj-guardar').onclick = async () => { const r = q('#aj-res2'); try { await api('platConfigSet', T(), datos()); r.className = 'res ok'; r.textContent = 'Enlaces guardados ✔'; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
    q('#aj-sync').onclick = async () => { const r = q('#aj-res2'); r.className = 'res'; r.textContent = 'Sincronizando…'; try { await api('platConfigSet', T(), datos()); const x = await api('adminSyncDrive', T()); r.className = 'res ok'; r.textContent = x.msg; } catch (e) { r.className = 'res bad'; r.textContent = e.message; } };
  }

  /* ---------- arranque ---------- */
  (async function () {
    try { SES = JSON.parse(localStorage.getItem('PLAT') || 'null'); } catch (e) { SES = null; }
    if (SES && SES.token) { try { SES.yo = await api('authYo', SES.token); guardar(SES); return iniciar(); } catch (e) { guardar(null); } }
    mostrarLogin();
  })();
})();
