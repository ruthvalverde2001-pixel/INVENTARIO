/* Reemplaza google.script.run (Apps Script) por llamadas a la Edge Function de Supabase.
 * El Index.html sigue usando exactamente la misma API: google.script.run.withSuccessHandler(..).withFailureHandler(..).funcion(args) */
(function () {
  // Sesión de la plataforma (se define aquí, antes de que la app haga sus primeras llamadas)
  window.PLAT_TOKEN = function () { try { return ((window.parent && window.parent !== window ? window.parent.PLAT_SES : null) || {}).token || ''; } catch (e) { return ''; } };
  // Última lista vista (solo en memoria de la plataforma): la pantalla la muestra al instante y luego se actualiza
  window.platCache = function (k) { try { var c = window.parent.PLAT_SES && window.parent.PLAT_SES.cache; return c && c[k] || null; } catch (e) { return null; } };
  window.platCacheSet = function (k, v) { try { var s = window.parent.PLAT_SES; if (s) (s.cache = s.cache || {})[k] = v; } catch (e) {} };
  window.platYo = function () { try { return window.parent.PLAT_SES.yo.nombre || ''; } catch (e) { return ''; } };
  var SIN_SESION = !window.PLAT_TOKEN();
  if (SIN_SESION) { try { (window.top || window).location.replace('index.html'); } catch (e) {} }   // abierta suelta (o tras recargar): volver a la plataforma a ingresar
  function llamar(fn, args) {
    if (SIN_SESION) return new Promise(function () {});   // no se hace ninguna llamada sin sesión
    // Dentro de la plataforma el acceso de administración usa la sesión ya iniciada (la función valida el rol).
    if (fn === 'adminLogin' && window.PLAT_TOKEN) return Promise.resolve({ ok: true, token: window.PLAT_TOKEN() });
    var url = String(window.INV_API || '').replace(/\/$/, '');
    if (!url) return Promise.reject(new Error('Falta configurar INV_API en config.js'));
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: fn, args: args, token: window.PLAT_TOKEN ? window.PLAT_TOKEN() : '' }) })
      .then(function (r) { return r.json().catch(function () { throw new Error('Respuesta inválida del servidor (' + r.status + ')'); }); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'Error del servidor'); return j.result; });
  }
  function run(ok, ko) {
    return new Proxy({}, { get: function (_, p) {
      if (p === 'withSuccessHandler') return function (f) { return run(f, ko); };
      if (p === 'withFailureHandler') return function (f) { return run(ok, f); };
      if (p === 'withUserObject') return function () { return run(ok, ko); };
      return function () {
        llamar(String(p), Array.prototype.slice.call(arguments)).then(
          function (v) { if (ok) ok(v); },
          function (e) { if (ko) ko(e); else console.error(e); });
      };
    } });
  }
  window.google = { script: { run: run(null, null) } };
})();
