/* Une la app de canales con la plataforma: usa la sesión de la plataforma (sin segundo login)
 * y deja el HTML original de la app tal cual. Si no hay sesión, vuelve a la plataforma. */
(function () {
  function ses() { try { return window.parent && window.parent !== window ? window.parent.PLAT_SES : null; } catch (e) { return null; } }
  var S0 = ses();
  if (!S0 || !S0.token) { (window.top || window).location.href = 'index.html'; return; }
  var rol = S0.yo.rol, nombre = S0.yo.nombre;
  function auto() {
    try {
      if (rol === 'validador') {
        var u = document.getElementById('usr');
        if (!Array.prototype.some.call(u.options, function (o) { return o.value === nombre; })) u.add(new Option(nombre, nombre));
        u.value = nombre; ingresar();
      } else {
        AD.ir(); document.getElementById('ausr').value = 'plataforma'; document.getElementById('apw').value = 'plataforma'; AD.entrar();
      }
    } catch (e) { console.error(e); }
  }
  var _salir = window.salir;
  window.salir = function () { try { _salir(); } catch (e) {} (window.parent !== window ? window.parent : window).postMessage({ tipo: 'salir-app' }, '*'); };
  window.addEventListener('load', function () { setTimeout(auto, 50); });
})();
