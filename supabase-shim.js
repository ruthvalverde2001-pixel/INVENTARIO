/* Reemplaza google.script.run (Apps Script) por llamadas a la Edge Function de Supabase.
 * El Index.html sigue usando exactamente la misma API: google.script.run.withSuccessHandler(..).withFailureHandler(..).funcion(args) */
(function () {
  function llamar(fn, args) {
    var url = String(window.INV_API || '').replace(/\/$/, '');
    if (!url) return Promise.reject(new Error('Falta configurar INV_API en config.js'));
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: fn, args: args }) })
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
