// @ts-nocheck
/** INVENTARIO CANALES · backend (Supabase Edge Function).
 *  Port 1:1 de Code.gs + AUDITORIA.gs: la lógica es la misma; lo único que cambió es el acceso a datos
 *  (hojas de Google -> tablas de Postgres) y los bloqueos (LockService -> advisory locks). */

export let db = null;                 // { q(sql, params) -> filas[], tx(fn(db)) }
export const setDB = d => { db = d; };
const envGet = k => (typeof Deno !== 'undefined' ? Deno.env.get(k) : process.env[k]);

/* ---------- utilidades generales ---------- */
const FACTOR_SAP = 0;
const clean = v => String(v).trim().replace(/\.0+$/, '');
const norm = v => clean(v).replace(/^S/i, '');
const p2_ = n => String(n).padStart(2, '0');
/** Lima = UTC-5 todo el año (sin horario de verano) */
const limaP_ = dt => { const t = new Date(dt.getTime() - 5 * 3600000); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() }; };
const fmtLima_ = dt => { const p = limaP_(dt); return p2_(p.d) + '/' + p2_(p.mo) + '/' + p.y + ' ' + p2_(p.h) + ':' + p2_(p.mi) + ':' + p2_(p.s); };
const fmtUTC_ = dt => p2_(dt.getUTCDate()) + '/' + p2_(dt.getUTCMonth() + 1) + '/' + dt.getUTCFullYear();
const now = () => fmtLima_(new Date());
const hoyTxt_ = () => now().slice(0, 10);

/* ---------- acceso a datos (equivale a leer las hojas) ---------- */
/** select -> filas como arreglos (null -> ''), en el mismo orden de columnas que tenía la hoja */
const sel = async (d, table, cols, where = '', p = []) =>
  (await d.q(`select ${cols.join(',')} from ${table} ${where} order by ord`, p)).map(r => cols.map(c => r[c] == null ? '' : r[c]));
async function ins(d, table, cols, rows, casts = {}) {
  for (let i = 0; i < rows.length; i += 300) {
    const p = [], vals = rows.slice(i, i + 300).map(r => '(' + cols.map((c, j) => { p.push(r[j]); return '$' + p.length + (casts[c] || ''); }).join(',') + ')').join(',');
    await d.q(`insert into ${table} (${cols.join(',')}) values ${vals}`, p);
  }
}
async function upd(d, table, key, kv, o) {
  const ks = Object.keys(o); if (!ks.length) return;
  await d.q(`update ${table} set ${ks.map((k, i) => k + '=$' + (i + 1)).join(',')} where ${key}=$${ks.length + 1}`, ks.map(k => o[k]).concat([kv]));
}
const lock_ = d => d.q('select pg_advisory_xact_lock(7001)');   // un solo escritor a la vez (antes: LockService)

const EST_DB = ['fase', 'fo', 'estado', 'validador', 'f_y_h_inicio', 'f_y_h_fin', 'comentario', 'canal_sistema', 'canal_fisico', 'cono', 'alta', 'paletas', 'bultos', 'faltantes_fo', 'sobrantes_fo', 'no_pertenecen', 'fin_modulado', 'modulado_por', 'ajustado', 't_validacion_min', 't_modulado_min'];
const leerEst_ = (d = db, where = '', p = []) => sel(d, 'estados', EST_DB, where, p);
const REG_DB = ['fo', 'fase', 'canal_sistema', 'canal_fisico', 'paleta', 'codigo', 'descripcion', 'cantidad', 'comentario', 'hu', 'f_y_h_registro'];
/** REGISTROS: [id, fo, fase, sis, fis, paleta, codigo, desc, cant, comentario, hu, f y h] */
async function leerRegistros_(d = db, fo) {
  const rs = await sel(d, 'registros', REG_DB, fo ? 'where fo=$1' : '', fo ? [String(fo)] : []);
  return rs.map(r => [r[1] + r[5], r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9], r[10]]).filter(r => r[2] !== '' && r[6] !== '');
}
const PICK_DB = ['fase', 'tarea', 'orden', 'status', 'clase_proceso', 'hu', 'producto', 'descripcion', 'ctd_prev', 'ctd_dif', 'ctd_real', 'fe_caducidad', 'fe_prefer_consum', 'lote', 'confirmado_por', 'fecha_confirmacion', 'hora_confirmacion', 'peso', 'cola', 'fo'];
const leerPick_ = async (d = db) => (await sel(d, 'picking', PICK_DB)).filter(r => r[0] !== '');
const leerPickD_ = leerPick_;
const T_DIN = async () => ({ rows: await sel(db, 'dinamica_drive', ['fo_real', 'fase', 'canal_sistema', 'canal_fisico', 'status', 'cono', 'stock_cargado']), k: { fo: 0, fase: 1, sis: 2, fis: 3, cono: 5, stock: 6 } });
const T_STOCK = async () => ({ rows: await sel(db, 'stock_entregas', ['material', 'denominacion', 'cantidad_entrega', 'peso_total', 'un_medida_venta', 'fo', 'fase', 'entrega']), k: { mat: 0, desc: 1, cant: 2, peso: 3, um: 4, fo: 5, fase: 6 } });
const T_PICK = async () => ({ rows: await leerPick_(), k: { fase: 0, st: 3, prod: 6, desc: 7, prev: 8, real: 10, fo: 19 } });
async function limMap_() {
  const m = {}; (await db.q('select fo, limite from limites_paletas')).forEach(r => { if (clean(r.fo)) m[clean(r.fo)] = Number(r.limite) || 0; });
  return m;
}

/* ---------- secciones copiadas de Code.gs (lógica pura) ---------- */
/** HU: 'S/N', 'S.N' -> 'SN'. huKey_ sirve para comparar etiquetas (sin prefijo HUD ni símbolos) */
const huN_ = v => { v = String(v == null ? '' : v).trim().toUpperCase(); return v && /^S\s*[\/.\-]?\s*N$/.test(v) ? 'SN' : v; };
const huKey_ = v => huN_(v).replace(/[^A-Z0-9]/g, '').replace(/^HUD/, '');
const mult1000_ = a => { const p = a.filter(x => x > 0); return p.length >= 3 && p.every(x => x % 1000 === 0); };
const facSap_ = a => FACTOR_SAP > 0 ? FACTOR_SAP : (mult1000_(a) ? 1000 : 1);
const dia_ = v => { v = String(v == null ? '' : v).trim();
  let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''; };

const nF_ = v => (String(v).trim() !== '' && !isNaN(Number(v))) ? Number(v) : String(v);
const esSF_ = fa => /^SF\d/.test(String(fa));   // fase provisional de una FO cuyas entregas aún no tienen fase: 'SF' + FO
const txt_ = v => v instanceof Date ? fmtLima_(v) : String(v == null ? '' : v).trim();
const ts_ = v => { v = txt_(v); let m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/), y, mo, d;
  if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else { m = v.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/); if (!m) return 0; y = +m[1]; mo = +m[2]; d = +m[3]; }
  return Date.UTC(y, mo - 1, d, +m[4], +m[5], +(m[6] || 0)) + 5 * 3600000; };
function pickUsr_(pk, fase, cod, hu) {
  const u = {}, k = huKey_(hu), P = pk.filter(r => clean(r[0]) === String(fase) && clean(r[6]) === String(cod) && String(r[14]).trim());
  let L = k && k !== 'SN' ? P.filter(r => huKey_(r[5]) === k) : [], por = 'HU';
  if (!L.length) { L = P; por = 'fase'; }
  L.forEach(r => { u[String(r[14]).trim()] = 1; });
  const n = Object.keys(u); return n.length ? n.join(', ') + ' (por ' + por + ')' : '';
}

async function pickStats_() {          // sumas en la base de datos (no se traen las filas)
  const m = {};
  (await db.q("select fase, count(*)::int tar, count(*) filter (where upper(trim(coalesce(status,'')))<>'C')::int ab, max(nullif(trim(coalesce(fo,'')),'')) fo from picking where coalesce(fase,'')<>'' and upper(trim(coalesce(status,'')))<>'A' group by fase"))
    .forEach(r => { const fa = clean(r.fase); if (fa) m[fa] = { tar: r.tar, ab: r.ab, fo: r.fo ? clean(r.fo) : '' }; });
  return m;
}

async function leerDin_() {
  const t = await T_DIN(), k = t.k, out = []; let fo = '';
  t.rows.forEach(r => {
    if (txt_(r[k.fo]) !== '') fo = clean(r[k.fo]);
    if (txt_(r[k.fase]) === '') return;   // se listan todas las fases del Drive, tengan o no picking/entregas
    out.push({ fase: clean(r[k.fase]), fo, sis: txt_(r[k.sis]), fis: txt_(r[k.fis]), cono: txt_(r[k.cono]) });
  });
  return out;
}

async function getFOs() {
  await driveAuto_(); await mantenimientoDiario_();
  const [din, pk, cn, LIM, REGS, st, fp, SUB] = await Promise.all([leerDin_(), pickStats_(), canal_(), limMap_(), regsAgg_(), stFases_(), foPorFase_(), subAgg_()]);
  await syncEstados_(din);
  const PAL = {}, BUL = {};                              // paletas reales (distintas) y bultos por fase, desde REGISTROS
  REGS.forEach(r => { const fa = clean(r.fase); PAL[fa] = Number(r.pal) || 0; BUL[fa] = Number(r.bul) || 0; });
  const E = {};
  (await leerEst_()).forEach(r => { E[clean(r[0])] = r; });
  const out = [], vistos = {};
  const push = (fa, f, sis, fis, enHoja, cono) => {
    const e = E[fa] || [], p = pk[fa], c = cn[fa] || {};
    out.push({ fo: f, fase: fa, sis: sis || c.sis || '', fis: fis || c.fis || '', cono: cono || c.cono || '',
      est: txt_(e[2]) || 'PENDIENTE', val: txt_(e[3]), ini: txt_(e[4]), fin: txt_(e[5]), dia: dia_(e[5]), diaIni: dia_(e[4]), diaAlta: dia_(e[10]), alta: txt_(e[10]),
      sub: SUB[fa] || 0, pal: PAL[fa] || 0, bul: BUL[fa] || 0, lim: LIM[clean(f)] || 0,
      finMod: txt_(e[16]), modPor: txt_(e[17]), modAj: txt_(e[18]), tVal: (e[19] === '' || e[19] == null) ? '' : Number(e[19]), tMod: (e[20] === '' || e[20] == null) ? '' : Number(e[20]),
      pk: p ? (p.ab ? 'EN CURSO' : 'CONFIRMADA') : (enHoja ? 'SIN PICKING' : 'FUERA DE HOJAS'), ab: p ? p.ab : 0, tar: p ? p.tar : 0, sinFase: esSF_(fa) });
  };
  din.forEach(d => { if (vistos[d.fase]) return; vistos[d.fase] = true; push(d.fase, d.fo, d.sis, d.fis, true, d.cono); });
  Object.keys(E).forEach(fase => {                       // guardadas en ESTADOS que ya no están en DINAMICA DRIVE
    if (!fase || vistos[fase]) return; vistos[fase] = true; const e = E[fase];
    push(fase, clean(e[1]), txt_(e[7]), txt_(e[8]), false, txt_(e[9]));
  });
  Object.keys(pk).forEach(fa => { if (vistos[fa]) return; vistos[fa] = true; push(fa, fp[fa] || pk[fa].fo || '', '', '', false, ''); });   // en PICKING, aún sin lista
  // ENTREGAS (STOCK ENTREGAS): fases que no vinieron de DINAMICA DRIVE ni de PICKING, y FO cuyas entregas aún no tienen fase
  const a = st.k, sinF = {};
  st.rows.forEach(r => {
    const f = clean(r[a.fo]), fa = clean(r[a.fase]);
    if (!f || f.charAt(0) === '#' || isNaN(Number(f)) || r[a.mat] === '') return;
    if (fa && fa.charAt(0) !== '#' && !isNaN(Number(fa))) { if (!vistos[fa]) { vistos[fa] = true; push(fa, f, '', '', true, ''); } }
    else sinF[f] = true;
  });
  const conFase = {}; out.forEach(o => { if (!o.sinFase) conFase[o.fo] = true; });
  Object.keys(sinF).sort().forEach(f => {                // FO con entregas sin fase: solo si la FO no tiene ya ninguna fase real
    const fa = 'SF' + f; if (vistos[fa] || conFase[f]) return; vistos[fa] = true; push(fa, f, '', '', true, '');
  });
  const rank = { 'EN PROCESO': 0, 'PENDIENTE': 1, 'CERRADO': 2 };
  return out.map((o, i) => [o, i]).sort((a, b) => ((rank[a[0].est] ?? 1) - (rank[b[0].est] ?? 1)) || a[1] - b[1]).map(x => x[0]);
}

async function esperado_(fo) {
  const F = {}, esc = [];
  const add = (fa, k, desc, e) => { const f = F[fa] = F[fa] || {}; const o = f[k] = f[k] || { codigo: k, desc: String(desc), esp: 0 }; o.esp += e; };
  const mult = a => { const p = a.filter(x => x > 0); return p.length >= 3 && p.every(x => x % 1000 === 0); };
  const fac = a => FACTOR_SAP > 0 ? FACTOR_SAP : (mult(a) ? 1000 : 1);
  const faseOk = v => { const t = clean(v); return (t === '' || t.charAt(0) === '#' || isNaN(Number(t))) ? '' : t; };
  const st = await T_STOCK(), pk = await T_PICK(), a = st.k, p = pk.k;
  const sRows = st.rows.filter(r => clean(r[a.fo]) === String(fo) && r[a.mat] !== '' && !isNaN(Number(r[a.mat])));
  const fases = {};
  sRows.forEach(r => { const fa = faseOk(r[a.fase]); if (fa) fases[fa] = true; });
  pk.rows.forEach(r => { if (r[p.fase] !== '' && clean(r[p.fo]) === String(fo)) fases[clean(r[p.fase])] = true; });
  (await fasesConocidas_(fo)).forEach(fa => fases[fa] = true);
  const unica = Object.keys(fases).length === 1 ? Object.keys(fases)[0] : '';
  const faseDe = r => faseOk(r[a.fase]) || unica || ('SF' + fo);
  const pRows = pk.rows.filter(r => r[p.fase] !== '' && fases[clean(r[p.fase])] && String(r[p.st]).trim().toUpperCase() !== 'A'); // status A = tarea anulada
  const pv = {}, sv = {};
  pRows.forEach(r => { const fa = clean(r[p.fase]); (pv[fa] = pv[fa] || []).push(Number(r[p.prev]) || 0); });
  sRows.forEach(r => { const fa = faseDe(r); (sv[fa] = sv[fa] || []).push(Number(r[a.cant]) || 0); });
  const enPk = {}, AB = {}, PK = {};
  pRows.forEach(r => {                                  // PICKING manda en las fases ya cargadas
    const fa = clean(r[p.fase]), f = fac(pv[fa]); enPk[fa] = true; if (f > 1 && esc.indexOf(fa) < 0) esc.push(fa);
    const pkf = PK[fa] = PK[fa] || { conf: true, ab: 0 };
    if (String(r[p.st]).trim().toUpperCase() !== 'C') {    // tarea sin confirmar: lo esperado es lo previsto y la mercadería sigue en su ubicación de picking
      pkf.conf = false; pkf.ab++; const ab = AB[fa] = AB[fa] || {}, kk = clean(r[p.prod]); ab[kk] = (ab[kk] || 0) + Math.round((Number(r[p.prev]) || 0) / f);
    }
    add(fa, clean(r[p.prod]), r[p.desc], Math.round((String(r[p.st]).trim() === 'C' ? Number(r[p.real]) || 0 : Number(r[p.prev]) || 0) / f));
  });
  sRows.forEach(r => {                                  // el resto con STOCK ENTREGAS
    const fa = faseDe(r); if (enPk[fa]) return;
    const f = fac(sv[fa]); if (f > 1 && esc.indexOf(fa) < 0) esc.push(fa);
    add(fa, clean(r[a.mat]), r[a.desc], Math.round((Number(r[a.cant]) || 0) / f));
  });
  return { F, esc, AB, PK };
}

const ajCap_ = t => { let n = 0; String(t || '').replace(/No se cargó (\d+) cajas/g, (m, x) => { n += Number(x); return m; }); return n; };


/* ---------- catálogos ---------- */
async function getValidadores() {
  const a = (await db.q("select nombre from cuentas where rol='validador' and activo order by nombre")).map(r => r.nombre), b = (await db.q('select nombre from validadores order by ord')).map(r => r.nombre);
  return Array.from(new Set(a.concat(b).filter(x => x)));
}
async function getMara() {
  const rs = await sel(db, 'mara', ['codigo', 'descripcion', 'ean', 'uma', 'cama_x_pqt']);
  return rs.filter(r => r[0] !== '').map(r => [clean(r[0]), String(r[1]), clean(r[2]), String(r[3]).trim(), Number(r[4]) || 0]);
}
async function buscarCodigo(c) {
  const t = norm(c);
  for (const r of await getMara()) if (norm(r[0]) === t || norm(r[2]) === t) return { codigo: r[0], desc: r[1], uma: r[3], cama: r[4] };
  return null;
}
async function siguientePaleta(fase) {
  const n = (await leerRegistros_()).filter(r => clean(r[2]) === String(fase)).map(r => Number(r[5]) || 0);
  return (n.length ? Math.max(...n) : 0) + 1;
}

/* ---------- ESTADOS (memoria de fases) ---------- */
/** Tiempo de validación (inicio -> fin) y de modulado (primer inicio de la FO -> fin del modulado) */
async function tiempos_(fase, d = db) {
  const E = await leerEst_(d), v = E.find(x => clean(x[0]) === String(fase)); if (!v) return;
  const f = ts_(v[5]), m = ts_(v[16]), a = ts_(v[4]), fo = clean(v[1]); let amin = a;
  if (fo) E.forEach(x => { if (clean(x[1]) === fo) { const t = ts_(x[4]); if (t && (!amin || t < amin)) amin = t; } });
  const aMod = amin || a, mn = (x, y) => (x && y && y >= x) ? Math.round((y - x) / 60000) : null;
  await d.q('update estados set t_validacion_min=$1, t_modulado_min=$2 where fase=$3', [mn(a, f), mn(aMod, m), String(fase)]);
}
/** Copia a ESTADOS lo que trae DINAMICA DRIVE y da de alta las fases nuevas como PENDIENTE (nunca borra; un dato vacío no pisa uno guardado) */
async function syncEstados_(din) {
  if (!din.length) return;
  const V = await leerEst_(), idx = {};
  V.forEach((r, i) => { const fa = clean(r[0]); if (fa) idx[fa] = i; });
  const hoy = hoyTxt_(), nuevos = [], visto = {}, cambios = [];
  for (const d of din) {
    if (visto[d.fase]) continue; visto[d.fase] = true;            // fase repetida en el mismo DRIVE
    const i = idx[d.fase];
    if (i === undefined) { nuevos.push([String(d.fase), d.fo ? String(d.fo) : '', 'PENDIENTE', '', d.sis || '', d.fis || '', d.cono || '', hoy]); continue; }
    const r = V[i], cerr = txt_(r[2]) === 'CERRADO', o = {};
    const nuevo = (col, v) => { v = String(v || '').trim(); if (!v) return false; const a = txt_(r[col]); return a === '' || (!cerr && a !== v); };
    if (txt_(r[1]) === '' && d.fo) o.fo = String(d.fo);
    if (nuevo(7, d.sis)) o.canal_sistema = d.sis;
    if (nuevo(8, d.fis)) o.canal_fisico = d.fis;
    if (nuevo(9, d.cono)) o.cono = d.cono;
    if (txt_(r[10]) === '') o.alta = hoy;
    if (Object.keys(o).length) cambios.push([String(d.fase), o]);
  }
  const cols = ['fase', 'fo', 'estado', 'validador', 'canal_sistema', 'canal_fisico', 'cono', 'alta'];
  for (let i = 0; i < nuevos.length; i += 200) {                  // altas en bloques (antes: una consulta por fase)
    const parte = nuevos.slice(i, i + 200), ph = parte.map((_, k) => '(' + cols.map((_, c) => '$' + (k * cols.length + c + 1)).join(',') + ')').join(',');
    await db.q('insert into estados (' + cols.join(',') + ') values ' + ph + ' on conflict (fase) do nothing', parte.flat());
  }
  await Promise.all(cambios.map(([fa, o]) => upd(db, 'estados', 'fase', fa, o)));
}
/** Paletas / bultos / faltantes / sobrantes / no pertenecen de la fase */
async function statsEstado_(fase, d) {
  const L = d.lines.filter(l => l.fase === String(fase)), pals = {}; let b = 0;
  L.forEach(l => { pals[l.pal] = 1; b += l.cant; });
  const c = st => d.vo.filter(a => a.status === st).length;
  await db.q('update estados set paletas=$1, bultos=$2, faltantes_fo=$3, sobrantes_fo=$4, no_pertenecen=$5 where fase=$6',
    [Object.keys(pals).length, b, c('FALTANTE'), c('SOBRANTE'), c('NO PERTENECE'), String(fase)]);
}
async function fasesConocidas_(fo) {
  const r = {}, t = await T_DIN(), k = t.k; let f = '';
  t.rows.forEach(x => { if (txt_(x[k.fo]) !== '') f = clean(x[k.fo]); if (f === String(fo) && txt_(x[k.fase]) !== '') r[clean(x[k.fase])] = true; });
  (await db.q('select fase, fo from estados')).forEach(x => { if (clean(x.fo) === String(fo) && clean(x.fase) !== '') r[clean(x.fase)] = true; });
  return Object.keys(r);
}

/* ---------- operarios ---------- */
async function iniciar(row, fase, user, fo, sis, fis, cono) {
  const res = await db.tx(async d => {
    await lock_(d);
    const cur = (await leerEst_(d, 'where fase=$1', [String(fase)]))[0], e = cur ? txt_(cur[2]) : '', v = cur ? txt_(cur[3]) : '';
    if (e === 'CERRADO') return { ok: false, msg: 'Esta FO ya está cerrada.' };
    if (e === 'EN PROCESO' && v && v !== user) return { ok: false, msg: 'Ya la está validando ' + v };
    if (e !== 'EN PROCESO') {
      const o = { fo: String(fo), estado: 'EN PROCESO', validador: user, f_y_h_inicio: now(), f_y_h_fin: null, comentario: null,
        canal_sistema: sis || (cur && cur[7]) || '', canal_fisico: fis || (cur && cur[8]) || '', cono: cono || (cur && cur[9]) || '' };
      if (cur) await upd(d, 'estados', 'fase', String(fase), o);
      else await ins(d, 'estados', ['fase'].concat(Object.keys(o), ['alta']), [[String(fase)].concat(Object.keys(o).map(k => o[k]), [hoyTxt_()])]);
    }
    return { ok: true };
  });
  return res.ok ? { ok: true, pal: await siguientePaleta(fase) } : res;
}
/** Si se corrige una paleta que ya existía, deja constancia de cada código cuya cantidad cambió */
async function logAjustes_(f, pal, prev, items, hu, d) {
  if (!prev.length && !/^Subsanación/.test(String(f.motivo || ''))) return;      // paleta nueva: solo se registra si se agrega al subsanar
  const A = {}, B = {}, D = {};
  prev.forEach(r => { const c = clean(r[6]); A[c] = (A[c] || 0) + (Number(r[8]) || 0); D[c] = String(r[7]); });
  items.forEach(i => { const c = clean(i.codigo); B[c] = (B[c] || 0) + Math.round(Number(i.cant) || 0); D[c] = D[c] || String(i.desc || ''); });
  const filas = [], pk = await leerPick_(d), t = now();
  Object.keys(Object.assign({}, A, B)).forEach(c => {
    const a = A[c] || 0, b = B[c] || 0; if (a === b) return;
    filas.push([t, String(f.fo), String(f.fase), Number(pal), c, D[c] || '', a, b, b - a, String(f.motivo || ''), String(f.user || ''), pickUsr_(pk, f.fase, c, hu)]);
  });
  if (!filas.length) return;
  await ins(d, 'ajustes', ['f_y_h', 'fo', 'fase', 'paleta', 'codigo', 'descripcion', 'antes', 'despues', 'diferencia', 'motivo', 'usuario', 'picking_usuarios'], filas);
}
async function adminAjustes(t, fo) {
  await adm_(t); fo = String(fo);
  const rs = await sel(db, 'ajustes', ['f_y_h', 'fo', 'fase', 'paleta', 'codigo', 'descripcion', 'antes', 'despues', 'diferencia', 'motivo', 'usuario', 'picking_usuarios'], 'where fo=$1', [fo]);
  return rs.map(r => ({ hora: txt_(r[0]), fase: clean(r[2]), pal: Number(r[3]) || 0, codigo: clean(r[4]), desc: String(r[5]), antes: Number(r[6]) || 0, desp: Number(r[7]) || 0, motivo: String(r[9]), usuario: String(r[10]), pick: String(r[11]) })).reverse();
}
async function guardarPaleta(f, pal, items, hu) {
  let cerrada_ = false;
  await db.tx(async d => {
    await lock_(d);
    const er = await d.q('select estado from estados where fase=$1', [String(f.fase)]);
    if (er.length && er[0].estado === 'CERRADO') {      // cerrada: solo se puede corregir si hay diferencias por subsanar (la validación no se reabre)
      const ab = await d.q("select count(*)::int n from incidentes where fase=$1 and situacion='ABIERTO'", [String(f.fase)]);
      if (!ab[0].n) throw new Error('La validación de esta fase ya está cerrada y no tiene diferencias por subsanar. Para cambiar paletas primero hay que reabrirla.');
      cerrada_ = true; f = Object.assign({}, f, { motivo: 'Subsanación (corrección de paletas)' });
    }
    const h = huN_(hu) || 'SN';
    const prev = (await leerRegistros_(d)).filter(r => clean(r[2]) === String(f.fase) && Number(r[5]) === Number(pal));
    await d.q('delete from registros where fase=$1 and paleta=$2', [String(f.fase), Number(pal)]);
    await ins(d, 'registros', ['fo', 'fase', 'canal_sistema', 'canal_fisico', 'paleta', 'codigo', 'descripcion', 'cantidad', 'comentario', 'hu', 'f_y_h_registro'],
      items.map(i => [String(f.fo), String(f.fase), f.sis || '', f.fis || '', Number(pal), String(i.codigo), String(i.desc || ''), Number(i.cant), '', h, now()]));
    try { await logAjustes_(f, pal, prev, items, h, d); } catch (e) { /* el registro de ajustes no debe frenar el guardado */ }
  });
  const d = await getAcumulado(f.fase, f.fo);
  if (cerrada_) await refrescarResultados_(f.fase, f.fo, d);
  try { await statsEstado_(f.fase, d); } catch (e) { /* las estadísticas no deben frenar el guardado */ }
  return d;
}
/** Si la FO ya no está en STOCK/PICKING (se reemplazaron los datos), reconstruye lo esperado desde RESULTADOS */
async function desdeResultados_(fo) {
  const F = {};
  (await sel(db, 'resultados', ['fecha_cierre', 'validador', 'fo', 'fase', 'canal_sistema', 'canal_fisico', 'codigo', 'descripcion', 'esperado', 'registrado', 'diferencia', 'status'], 'where fo=$1', [String(fo)])).forEach(r => {
    if (clean(r[2]) !== String(fo) || r[11] === 'NO PERTENECE') return;
    const fa = clean(r[3]), k = clean(r[6]);
    F[fa] = F[fa] || {}; F[fa][k] = { codigo: k, desc: String(r[7]), esp: Number(r[8]) || 0 };
  });
  return { F, esc: [] };
}
/** Comentarios por código: { 'fase|codigo': texto } de una FO */
async function comMap_(fo) {
  const m = {};
  (await sel(db, 'comentarios_codigo', ['fase', 'fo', 'codigo', 'descripcion', 'comentario', 'usuario', 'f_y_h'], 'where fo=$1', [String(fo)])).forEach(r => {
    if (clean(r[1]) === String(fo) && txt_(r[4]) !== '') m[clean(r[0]) + '|' + clean(r[2])] = txt_(r[4]);
  });
  return m;
}
async function adminComCod(t, fo, fase, codigo, desc, txt) { await adm_(t); return guardarComCod(String(fase), String(fo), String(codigo), desc, txt, '(administrador)'); }
async function guardarComCod(fase, fo, codigo, desc, txt, user) {
  txt = String(txt || '').trim();
  if (!txt) { await db.q('delete from comentarios_codigo where fase=$1 and codigo=$2', [String(fase), String(codigo)]); return true; }
  await db.q(`insert into comentarios_codigo (fase,fo,codigo,descripcion,comentario,usuario,f_y_h) values ($1,$2,$3,$4,$5,$6,$7)
    on conflict (fase,codigo) do update set fo=excluded.fo, descripcion=excluded.descripcion, comentario=excluded.comentario, usuario=excluded.usuario, f_y_h=excluded.f_y_h`,
    [String(fase), String(fo), String(codigo), String(desc || ''), txt, String(user || ''), now()]);
  return true;
}

async function getAcumulado(fase, fo) {
  let E = await esperado_(fo);
  if (!Object.keys(E.F).length) E = await desdeResultados_(fo);
  const F = E.F, fa = String(fase), nombres = Object.keys(F), AB = E.AB || {}, COM = await comMap_(fo);
  const lines = (await leerRegistros_(db, fo)).filter(r => clean(r[1]) === String(fo))
    .map(r => ({ fase: clean(r[2]), pal: Number(r[5]), codigo: clean(r[6]), desc: r[7], cant: Number(r[8]), hu: huN_(r[10]) || 'SN', hora: txt_(r[11]) }));
  const reg = {}, desc = {};
  lines.forEach(l => { const m = reg[l.codigo] = reg[l.codigo] || {}; m[l.fase] = (m[l.fase] || 0) + l.cant; desc[l.codigo] = String(l.desc); });
  const espF = (f, k) => (F[f] && F[f][k]) ? F[f][k].esp : 0;
  const regF = (f, k) => (reg[k] && reg[k][f]) || 0;
  const enFO = k => nombres.some(x => F[x][k]);
  const orden = (x, y) => ((x.en ? (x.otra ? 1 : 2) : 0) - (y.en ? (y.otra ? 1 : 2) : 0)); // alertas arriba

  // --- vista TOTAL FO
  const mo = {};
  nombres.forEach(x => Object.values(F[x]).forEach(o => {
    mo[o.codigo] = mo[o.codigo] || { codigo: o.codigo, desc: o.desc, esp: 0, reg: 0, en: true };
    mo[o.codigo].esp += o.esp;
  }));
  lines.forEach(l => {
    mo[l.codigo] = mo[l.codigo] || { codigo: l.codigo, desc: String(l.desc), esp: 0, reg: 0, en: false };
    mo[l.codigo].reg += l.cant;
  });
  const vo = Object.values(mo).map(a => {
    const d = a.reg - a.esp, c = [];
    nombres.forEach(x => { const t = COM[x + '|' + a.codigo]; if (t) c.push(t); });
    let st = !a.en ? 'NO PERTENECE' : (a.reg === 0 && a.esp > 0) ? 'PENDIENTE' : d === 0 ? 'CUADRADO' : d > 0 ? 'SOBRANTE' : 'FALTANTE';
    const aj = ajCap_(c.join(' | '));
    if ((st === 'FALTANTE' || st === 'PENDIENTE') && aj > 0 && a.reg + aj >= a.esp) st = 'AJUSTE';   // lo previsto no se cargó completo por capacidad: lo validado es lo despachado
    return Object.assign({}, a, { com: c.join(' | '), aj, status: st });
  }).sort(orden);
  const sfDe = {}; vo.forEach(a => sfDe[a.codigo] = a.status);

  // --- vista ESTA FASE
  const codigos = {};
  Object.keys(F[fa] || {}).forEach(k => codigos[k] = F[fa][k].desc);
  Object.keys(reg).forEach(k => { if (regF(fa, k) > 0 && !codigos[k]) codigos[k] = desc[k]; });
  const vf = Object.keys(codigos).map(k => {
    const esp = espF(fa, k), r = regF(fa, k), d = r - esp, en = enFO(k);
    const otros = nombres.filter(x => x !== fa);
    const sobra = otros.filter(x => regF(x, k) > espF(x, k)), falta = otros.filter(x => espF(x, k) > regF(x, k));
    const sobraN = sobra.reduce((t, x) => t + regF(x, k) - espF(x, k), 0), faltaN = falta.reduce((t, x) => t + espF(x, k) - regF(x, k), 0);
    let status, ofase = '';
    if (!en) status = 'NO PERTENECE';
    else if (d === 0) status = (r === 0 && esp > 0) ? 'PENDIENTE' : 'CUADRADO';
    else if (d < 0) { if (sobraN >= -d) { status = 'EN OTRA FASE'; ofase = sobra[0]; } else status = r === 0 ? 'PENDIENTE' : 'FALTANTE'; }
    else { if (faltaN >= d) { status = 'DE OTRA FASE'; ofase = falta[0]; } else status = 'SOBRANTE'; }
    let oth = 0; Object.keys(reg[k] || {}).forEach(x => { if (x !== fa) oth += reg[k][x]; });
    const com = COM[fa + '|' + k] || '', aj = ajCap_(com);
    if ((status === 'FALTANTE' || status === 'PENDIENTE') && aj > 0 && r + aj >= esp) status = 'AJUSTE';
    return { codigo: k, desc: codigos[k], esp, reg: r, oth, en, otra: /OTRA FASE$/.test(status), ofase, status,
      ab: (AB[fa] || {})[k] || 0, sf: sfDe[k] || '', com, aj };
  }).sort(orden);

  return { lines, vf, vo, sinEsp: !F[fa], esc: (E.esc || []).indexOf(fa) >= 0, escFo: (E.esc || []).length > 0, pk: (E.PK || {})[fa] || null };
}


/** Foto final de la fase (lo esperado vs lo registrado, con su status) -> tabla RESULTADOS */
async function guardarResultado_(fase, fo, val, sis, fis, cono) {
  const d = await getAcumulado(fase, fo), f = now();
  await db.tx(async t => {
    await t.q('delete from resultados where fase=$1', [String(fase)]);
    await ins(t, 'resultados', ['fecha_cierre', 'validador', 'fo', 'fase', 'canal_sistema', 'canal_fisico', 'codigo', 'descripcion', 'esperado', 'registrado', 'diferencia', 'status', 'cono'],
      d.vf.map(a => [f, val, String(fo), String(fase), sis, fis, String(a.codigo), a.desc, a.esp, a.reg, a.reg - a.esp, a.status, cono || '']));
  });
  try { await incidentes_(fase, fo, val, d.vf); } catch (e) { }
  try { await statsEstado_(fase, d); } catch (e) { }
}
async function finalizar(row, fase) {
  const fila = (await leerEst_(db, 'where fase=$1', [String(fase)]))[0];
  if (!fila) throw new Error('La FO no tiene validación iniciada.');
  await db.q("update estados set estado='CERRADO', f_y_h_fin=$1 where fase=$2", [now(), String(fase)]);
  try { await tiempos_(fase); } catch (e) { }
  try { await guardarResultado_(fase, clean(fila[1]), String(fila[3]), String(fila[7]), String(fila[8]), String(fila[9])); } catch (e) { /* el cierre no se pierde si falla la foto */ }
  return true;
}
/** El validador reabre una fase que cerró (sigue EN PROCESO, se conserva la hora de inicio) */
async function reabrirFase(fase, user, motivo) {
  const r = (await leerEst_(db, 'where fase=$1', [String(fase)]))[0];
  if (!r) return { ok: false, msg: 'La fase no tiene validación iniciada.' };
  if (r[2] !== 'CERRADO') return { ok: false, msg: 'La fase no está cerrada.' };
  await upd(db, 'estados', 'fase', String(fase), { estado: 'EN PROCESO', validador: String(user || ''), f_y_h_fin: null, fin_modulado: null, modulado_por: null, ajustado: null, t_validacion_min: null, t_modulado_min: null });
  try { await db.q("update incidentes set motivo_reapertura=$2 where fase=$1 and situacion='ABIERTO'", [String(fase), 'CONTEO']); } catch (e) { }
  return { ok: true };
}
async function guardarComentario(row, fase, txt) {
  const r = (await leerEst_(db, 'where fase=$1', [String(fase)]))[0];
  if (!r || r[2] !== 'CERRADO') throw new Error('Cierra el viaje antes de comentar.');
  await upd(db, 'estados', 'fase', String(fase), { comentario: String(txt) });
  return true;
}

/* ====================== MODULADO ====================== */
/** Fases CERRADAS de la FO a la que pertenece la fase (el modulado es de la FO completa). */
async function filasFO_(fase, d = db) {
  const v = await leerEst_(d), r0 = v.findIndex(x => clean(x[0]) === String(fase)); if (r0 < 0) return [];
  const fo = clean(v[r0][1]), out = [];
  v.forEach((x, i) => { if ((fo ? clean(x[1]) === fo : i === r0) && String(x[2]) === 'CERRADO') out.push({ fase: clean(x[0]), fin: ts_(x[5]), finMod: txt_(x[16]) }); });
  return out;
}
async function finModulado(fase, user) {
  return db.tx(async d => {
    await lock_(d);
    const rows = await filasFO_(fase, d);
    if (!rows.length) return { ok: false, msg: 'Primero finalice la auditoría de la fase.' };
    const t = now();
    for (const x of rows) if (x.finMod === '') { await upd(d, 'estados', 'fase', x.fase, { fin_modulado: t, modulado_por: String(user || ''), ajustado: null }); await tiempos_(x.fase, d); }
    return { ok: true };
  });
}
/** El administrador marca (o corrige) el fin del modulado de la FO. hora = 'yyyy-MM-ddTHH:mm' (hora de Lima); vacío = ahora. */
async function adminFinModulado(t, fase, hora) {
  await adm_(t); fase = String(fase);
  return db.tx(async d => {
    await lock_(d);
    const rows = await filasFO_(fase, d);
    if (!rows.length) return { ok: false, msg: 'La validación de la fase debe estar cerrada.' };
    const f = Math.max.apply(null, rows.map(x => x.fin || 0)); let txt = now();
    if (hora) {
      const m = String(hora).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/); if (!m) return { ok: false, msg: 'Hora inválida.' };
      const t0 = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) + 5 * 3600000;
      if (f && t0 < f - 60000) return { ok: false, msg: 'La hora no puede ser anterior al fin de la última validación de la FO.' };
      if (t0 > Date.now() + 60000) return { ok: false, msg: 'La hora no puede ser futura.' };
      txt = m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + m[5] + ':00';
    }
    for (const x of rows) { await upd(d, 'estados', 'fase', x.fase, { fin_modulado: txt, modulado_por: '(administrador)', ajustado: 'SI' }); await tiempos_(x.fase, d); }
    return { ok: true };
  });
}
/** Límite de paletas de una FO (0 = quitar el límite). */
async function adminSetLimite(t, fo, lim) {
  await adm_(t); fo = clean(fo); lim = Math.round(Number(lim));
  if (!/^\d{6,}$/.test(fo)) return { ok: false, msg: 'FO inválida.' };
  if (!(lim >= 0)) return { ok: false, msg: 'El límite debe ser un número.' };
  if (lim === 0) { await db.q('delete from limites_paletas where fo=$1', [fo]); return { ok: true }; }
  await db.q(`insert into limites_paletas (fo,limite,usuario,f_y_h) values ($1,$2,'(administrador)',$3) on conflict (fo) do update set limite=excluded.limite, usuario=excluded.usuario, f_y_h=excluded.f_y_h`, [fo, lim, now()]);
  return { ok: true };
}

/* ====================== ADMINISTRADOR (sesiones y cuentas: ver auth_part.js) ====================== */

const PICK_STD = ['Fase', 'Tarea de almacén', 'Orden de almacén', 'Status de tarea de almacén', 'Cl.proceso almacén', 'UMp destino', 'Producto', 'Descripción producto',
  'Ctd.prev.proced.UMA', 'Ctd.dif.dest.en UMA', 'Ctd.real dest.UMA', 'FeCaducidad', 'FePreferConsum', 'Lote', 'Confirmado por', 'Fecha confirmación', 'Hora de confirmación', 'Peso de carga', 'Cola', 'FO'];
const nrm_ = x => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
const num_ = v => { if (typeof v === 'number') return v; let t = String(v).trim().replace(/\s/g, ''); if (t === '') return 0;
  if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.'); return Number(t) || 0; };
/** para cada columna destino, su índice en el archivo (nombre exacto o mismas 7 primeras letras) */
function mapCols_(src, tgt) {
  const s = src.map(nrm_);
  return tgt.map(t => { const n = nrm_(t); let i = s.indexOf(n); if (i < 0) i = s.findIndex(x => x.slice(0, 7) === n.slice(0, 7)); return i; });
}


async function foPorFase_() {
  const m = {}, st = await T_STOCK(), a = st.k;
  st.rows.forEach(r => { const fo = clean(r[a.fo]), fa = clean(r[a.fase]); if (fo && fa && !isNaN(Number(fo)) && !isNaN(Number(fa))) m[fa] = fo; });
  (await leerEst_()).forEach(r => { const fa = clean(r[0]); if (fa && clean(r[1])) m[fa] = m[fa] || clean(r[1]); });
  const t = await T_DIN(), k = t.k; let fo = '';
  t.rows.forEach(r => { if (txt_(r[k.fo]) !== '') fo = clean(r[k.fo]); const fa = clean(r[k.fase]); if (fa && fo) m[fa] = m[fa] || fo; });
  return m;
}
async function canal_() {
  const m = {}, t = await T_DIN(), k = t.k;
  t.rows.forEach(r => { const fa = clean(r[k.fase]); if (fa) m[fa] = { sis: txt_(r[k.sis]), fis: txt_(r[k.fis]), cono: txt_(r[k.cono]) }; });
  (await leerEst_()).forEach(r => {      // lo guardado en ESTADOS completa lo que el DRIVE ya no trae
    const fa = clean(r[0]); if (!fa) return; const o = m[fa] = m[fa] || { sis: '', fis: '', cono: '' };
    o.sis = o.sis || txt_(r[7]); o.fis = o.fis || txt_(r[8]); o.cono = o.cono || txt_(r[9]);
  });
  try {                                   // y L400 (de donde nace DINAMICA) completa lo que falte: ahí siempre está la fase
    (await db.q('select fase, canal_sistema, canal_fisico, cono from drive_fases')).forEach(r => { const fa = clean(r.fase); if (!fa) return; const o = m[fa] = m[fa] || { sis: '', fis: '', cono: '' };
      o.sis = o.sis || txt_(r.canal_sistema); o.fis = o.fis || txt_(r.canal_fisico); o.cono = o.cono || txt_(r.cono); });
  } catch (e) { /* tabla aún no creada */ }
  return m;
}
async function fasesDeFO_(fo) {
  const r = {}; (await fasesConocidas_(fo)).forEach(x => r[x] = 1);
  const p = await T_PICK(), s = await T_STOCK();
  p.rows.forEach(x => { if (clean(x[p.k.fo]) === String(fo) && clean(x[p.k.fase])) r[clean(x[p.k.fase])] = 1; });
  s.rows.forEach(x => { const fa = clean(x[s.k.fase]); if (clean(x[s.k.fo]) === String(fo) && fa && fa.charAt(0) !== '#' && !isNaN(Number(fa))) r[fa] = 1; });
  return Object.keys(r);
}

async function adminFases(t) { await adm_(t); return getFOs(); }

async function adminSugerirFO(t, fase) {
  await adm_(t); fase = String(fase);
  const P = (await leerPick_()).filter(r => clean(r[0]) === fase && String(r[3]).trim().toUpperCase() !== 'A');
  if (!P.length) return null;
  const f = facSap_(P.map(r => Number(r[8]) || 0)), pc = {};
  P.forEach(r => { const k = clean(r[6]); pc[k] = (pc[k] || 0) + (String(r[3]).trim().toUpperCase() === 'C' ? Number(r[10]) || 0 : Number(r[8]) || 0) / f; });
  const st = await T_STOCK(), a = st.k, S = {}, arr = {};
  st.rows.forEach(r => { const fo = clean(r[a.fo]); if (!fo || fo.charAt(0) === '#' || isNaN(Number(fo)) || r[a.mat] === '') return; (arr[fo] = arr[fo] || []).push(Number(r[a.cant]) || 0); });
  const fs = {}; Object.keys(arr).forEach(fo => fs[fo] = facSap_(arr[fo]));
  st.rows.forEach(r => { const fo = clean(r[a.fo]); if (!fs[fo] || r[a.mat] === '') return; const o = S[fo] = S[fo] || {}, k = clean(r[a.mat]); o[k] = (o[k] || 0) + (Number(r[a.cant]) || 0) / fs[fo]; });
  const cods = Object.keys(pc); let best = null;
  Object.keys(S).forEach(fo => {
    if (!cods.every(k => S[fo][k] !== undefined && S[fo][k] >= pc[k])) return;
    const ex = cods.filter(k => S[fo][k] === pc[k]).length;
    if (!best || ex > best.exactos) best = { fo, exactos: ex, n: cods.length };
  });
  return best;
}


/** Pone la FO a una fase que llegó sin FO (PICKING, ESTADOS y REGISTROS) */
async function adminAsignarFO(t, fase, fo) {
  await adm_(t); fase = String(fase); fo = clean(fo);
  if (!/^\d{6,}$/.test(fo)) return { ok: false, msg: 'La FO debe ser un número (ej. 1000171135).' };
  await db.tx(async d => {
    await lock_(d);
    for (const tb of ['picking', 'estados', 'registros']) await d.q(`update ${tb} set fo=$1 where fase=$2`, [fo, fase]);
  });
  return { ok: true };
}
/** Cierra la validación de una fase (guarda la foto en RESULTADOS) */
async function adminCerrar(t, fase) {
  await adm_(t); fase = String(fase);
  let r = (await leerEst_(db, 'where fase=$1', [fase]))[0];
  const fo = ((await foPorFase_())[fase]) || (esSF_(fase) ? fase.slice(2) : ''), cn = (await canal_())[fase] || {};
  if (!r) {
    if (!fo) return { ok: false, msg: 'La fase no tiene FO: asígnela primero.' };
    await ins(db, 'estados', ['fase', 'fo', 'estado', 'validador', 'f_y_h_inicio', 'canal_sistema', 'canal_fisico', 'cono', 'alta'], [[fase, String(fo), 'EN PROCESO', '(administrador)', now(), cn.sis || '', cn.fis || '', cn.cono || '', hoyTxt_()]]);
  }
  await db.q("update estados set estado='CERRADO', f_y_h_fin=$1 where fase=$2", [now(), fase]);
  try { await tiempos_(fase); } catch (e) { }
  const f = (await leerEst_(db, 'where fase=$1', [fase]))[0];
  try { await guardarResultado_(fase, clean(f[1]), String(f[3]), String(f[7]), String(f[8]), String(f[9])); } catch (e) { }
  return { ok: true };
}
async function adminReabrir(t, fase) {
  await adm_(t); fase = String(fase);
  if (!(await leerEst_(db, 'where fase=$1', [fase])).length) return { ok: false, msg: 'La fase no tiene validación iniciada.' };
  await upd(db, 'estados', 'fase', fase, { estado: 'EN PROCESO', f_y_h_fin: null, fin_modulado: null, modulado_por: null, ajustado: null, t_validacion_min: null, t_modulado_min: null });
  return { ok: true };
}

async function adminRegistros(t, fo, fase) { await adm_(t); return getAcumulado(String(fase), String(fo)); }
async function adminGuardarPaleta(t, fo, fase, pal, hu, items) {
  await adm_(t); const c = (await canal_())[String(fase)] || {};
  return guardarPaleta({ fase: String(fase), fo: String(fo), sis: c.sis || '', fis: c.fis || '', user: '(administrador)', motivo: 'Corrección del administrador' }, Number(pal), items || [], hu);
}


/* ---------- carga de documentos ---------- */
const HOJAS_REEMPLAZO = { MONITOR: 'MONITOR', DOCUMENTO: 'DOCUMENTO', CRUCE: 'CRUCE FASE ENTREGA' };
/** Tablas de referencia que también se pueden cargar desde "Cargar documento" (se reemplaza todo el contenido).
 *  cols: [columna, función(encabezado normalizado), posición por defecto, 'n' si es numérica] · key: encabezado que marca la fila de títulos */
const REFERENCIAS = {
  MARA: { tabla: 'mara', cols: [['codigo', x => x.indexOf('CODIGO') === 0, 0], ['descripcion', x => x.indexOf('DESCRIPCION') === 0, 1], ['ean', x => x.indexOf('EAN') === 0, 2], ['uma', x => x === 'UMA', 3],
    ['cama_x_pqt', x => x.indexOf('CAMA') >= 0 && x.indexOf('PQT') >= 0, 4, 'n'], ['pal_pqt', x => x.indexOf('PAL / PQT') >= 0, 6, 'n'],
    ['precio', x => x.indexOf('PRECIO') === 0 || x.indexOf('VALOR') === 0 || x.indexOf('COSTO') === 0, -1, 'n']], req: 'codigo' },
  VALIDADORES: { tabla: 'validadores', cols: [['nombre', x => x.indexOf('VALIDADOR') === 0 || x === 'NOMBRE', 0]], req: 'nombre' },
  PICADORES: { tabla: 'picadores', cols: [['usuario', x => x.indexOf('USUARIO') === 0 || x === 'ID', 0], ['nombre', x => x === 'NOMBRE', 1], ['supervisor', x => x === 'SUPERVISOR', 2]], req: 'usuario' },
  DINAMICA: { tabla: 'dinamica_drive', cols: [['fo_real', x => x === 'FO REAL', 0], ['fase', x => x === 'FASE', 1], ['canal_sistema', x => x === 'CANAL SISTEMA', 2], ['canal_fisico', x => x.indexOf('CANAL FISICO') === 0, 3],
    ['status', x => x.indexOf('STATUS') === 0, 4], ['cono', x => x === 'CONO' || (x.indexOf('COLOR') === 0 && x.indexOf('CONO') > 0), 5], ['stock_cargado', x => x === 'STOCK CARGADO', 6]], req: null },
  DRIVE: { tabla: 'drive_viajes', key: 'FO REAL', cols: [['gestion', x => x === 'GESTION', -1], ['fo_real', x => x === 'FO REAL', -1], ['cliente', x => x === 'CLIENTE', -1], ['transportista', x => x === 'TRANSPORTISTA', -1],
    ['placa', x => x === 'PLACA', -1], ['rampa', x => x === 'RAMPA', -1], ['fecha_cita', x => x === 'FECHA DE CITA', -1], ['hora_cita', x => x === 'HORA DE CITA', -1]], req: 'fo_real' }
};
async function cargarReferencia_(tipo, filas) {
  const R = REFERENCIAS[tipo]; let h0 = 0;
  if (R.key) { h0 = filas.slice(0, 15).findIndex(r => r.map(nrm_).indexOf(R.key) >= 0); if (h0 < 0) throw new Error('No encuentro la columna ' + R.key + ' en el archivo.'); }
  const H = filas[h0].map(nrm_), idx = R.cols.map(c => { let i = H.findIndex(c[1]); if (i < 0) i = c[2]; return i; });
  if (R.cols.every((c, j) => idx[j] < 0)) throw new Error('El archivo no tiene las columnas de ' + tipo + '.');
  const rows = filas.slice(h0 + 1).filter(r => idx.some(i => i >= 0 && String(r[i] == null ? '' : r[i]).trim() !== ''))
    .map(r => R.cols.map((c, j) => { const v = idx[j] >= 0 && r[idx[j]] != null ? r[idx[j]] : ''; return c[3] === 'n' ? num_(v) : String(v).trim(); }));
  const ri = R.req ? R.cols.findIndex(c => c[0] === R.req) : -1, ok = ri >= 0 ? rows.filter(r => r[ri] !== '') : rows;
  await db.tx(async d => { await lock_(d); await d.q('delete from ' + R.tabla); await ins(d, R.tabla, R.cols.map(c => c[0]), ok); });
  return ok.length;
}
/** MONITOR, DOCUMENTO, CRUCE FASE ENTREGA: se guardan por encabezado */
async function cargarHojaApoyo_(nombre, filas) {
  const H = filas[0].map(x => String(x == null ? '' : x).trim());
  const rows = filas.slice(1).filter(r => r.some(x => String(x == null ? '' : x).trim() !== '')).map(r => { const o = {}; H.forEach((h, j) => { if (h) o[h] = r[j] == null ? '' : r[j]; }); return [nombre, JSON.stringify(o)]; });
  await db.tx(async d => { await lock_(d); await d.q('delete from hojas_apoyo where hoja=$1', [nombre]); await ins(d, 'hojas_apoyo', ['hoja', 'datos'], rows, { datos: '::text::jsonb' }); });
  return rows.length;
}
/** Carga PICKING o STOCK ENTREGAS desde un archivo/pegado (fila 1 = encabezados) */
async function adminCargar(t, tipo, filas, sobre) {
  await db.q("insert into config(clave,valor) values('cache_ver',$1) on conflict (clave) do update set valor=excluded.valor", [String(Date.now())]);
  await adm_(t); const opt = { reemplazarConfirmadas: !!sobre };
  if (!filas || filas.length < 2) throw new Error('El archivo no trae filas.');
  if (HOJAS_REEMPLAZO[tipo]) { const r = await cargarHojaApoyo_(HOJAS_REEMPLAZO[tipo], filas); return { msg: HOJAS_REEMPLAZO[tipo] + ': ' + r + ' filas cargadas (se reemplazó el contenido anterior).' }; }
  if (REFERENCIAS[tipo]) { const r = await cargarReferencia_(tipo, filas); return { msg: tipo + ': ' + r + ' filas cargadas (se reemplazó el contenido anterior).' }; }
  if (tipo === 'STOCK') { await driveAuto_(); const r = await cargarStock_(filas); const a = await asignarEntregas_(); return { msg: 'STOCK ENTREGAS: ' + r.filas + ' líneas de ' + r.entregas + ' entregas cargadas (se reemplazó la hoja completa).' + msgAsig_(a) + (a.entregas ? '' : '\nLa fase/FO se asignará al subir el PICKING.') }; }
  await driveAuto_(true); const r = await cargarPicking_(filas, opt); const a = await asignarEntregas_();
  return { msg: 'PICKING cargado. Fases actualizadas: ' + (r.cargadas.join(', ') || 'ninguna') + msgAsig_(a)
    + (r.omitidas.length ? '\nNo se tocaron por estar CONFIRMADAS (marque la casilla para reemplazarlas): ' + r.omitidas.join(', ') : '')
    + (r.sinFO.length ? '\nSIN FO (use «Asignar FO» en la fase): ' + r.sinFO.join(', ') : '') };
}
/** SAP/Excel entrega fecha y hora como número (serie): se guardan como texto legible */
const numS_ = v => (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim())) ? Number(v) : v;
const fecha_ = v => (v = numS_(v), typeof v === 'number' && v >= 1) ? fmtUTC_(new Date(Math.round((v - 25569) * 86400000))) : v;
const hora_ = v => { v = numS_(v); if (typeof v !== 'number') return v; const t = Math.round((v % 1) * 86400), p = x => ('0' + x).slice(-2); return p(Math.floor(t / 3600)) + ':' + p(Math.floor(t % 3600 / 60)) + ':' + p(t % 60); };

async function cargarPicking_(filas, opt) {
  const idx = mapCols_(filas[0], PICK_STD);
  if (idx[0] < 0) throw new Error('No encuentro la columna Fase. Incluya la fila de encabezados.');
  const nuevas = filas.slice(1).filter(r => String(r[idx[0]]).trim() !== '').map(r => idx.map((i, j) => { const v = i >= 0 ? r[i] : ''; return (j >= 8 && j <= 10) ? num_(v) : j === 15 ? fecha_(v) : j === 16 ? hora_(v) : v; }));
  const ant = await leerPick_(), conf = {};
  ant.forEach(r => { const fa = clean(r[0]), e = String(r[3]).trim().toUpperCase(); if (!(fa in conf)) conf[fa] = true; if (e !== 'C' && e !== 'A') conf[fa] = false; });
  const nf = {}; nuevas.forEach(r => nf[clean(r[0])] = true);
  const reemp = {}, omitidas = [];
  Object.keys(nf).forEach(fa => { if (conf[fa] === true && !opt.reemplazarConfirmadas) omitidas.push(fa); else reemp[fa] = true; });
  const fo = await foPorFase_(); ant.forEach(r => { const fa = clean(r[0]); if (clean(r[19]) && !fo[fa]) fo[fa] = clean(r[19]); });
  const sinFO = [];
  nuevas.forEach(r => { const fa = clean(r[0]); r[0] = fa;
    const f = fo[fa] || (opt.fo ? clean(opt.fo) : ''); r[19] = f ? String(f) : ''; if (!f && sinFO.indexOf(fa) < 0 && reemp[fa]) sinFO.push(fa); });
  const rows = nuevas.filter(r => reemp[clean(r[0])]).map(r => r.map((v, j) => (j >= 8 && j <= 10) ? (Number(v) || 0) : String(v == null ? '' : v).trim()));
  await db.tx(async d => { await lock_(d); for (const fa of Object.keys(reemp)) await d.q('delete from picking where fase=$1', [fa]); await ins(d, 'picking', PICK_DB, rows); });
  return { cargadas: Object.keys(reemp), omitidas, sinFO };
}
async function cargarStock_(filas) {
  const H = filas[0].map(nrm_), ix = f => H.findIndex(f);
  const iEnt = ix(x => x === 'ENTREGA'); if (iEnt < 0) throw new Error('No encuentro la columna Entrega en el archivo.');
  const iMat = ix(x => x === 'MATERIAL'), iDen = ix(x => x.indexOf('DENOMINACION') === 0), iCan = ix(x => x === 'CANTIDAD ENTREGA'), iPes = ix(x => x === 'PESO TOTAL'),
    iUm = ix(x => x === 'UN.MEDIDA VENTA'), iFo = ix(x => x === 'FO'), iFa = ix(x => x === 'FASE'), usados = [iEnt, iMat, iDen, iCan, iPes, iUm, iFo, iFa];
  const g = (r, i) => i >= 0 && r[i] != null ? r[i] : '';
  const rows = filas.slice(1).filter(r => String(r[iEnt]).trim() !== '').map(r => {
    const ex = {}; filas[0].forEach((h, j) => { if (usados.indexOf(j) < 0 && String(h).trim()) ex[String(h).trim()] = r[j] == null ? '' : r[j]; });
    return [clean(r[iEnt]), clean(g(r, iMat)), String(g(r, iDen)), num_(g(r, iCan)), String(g(r, iPes)).trim(), String(g(r, iUm)).trim(), clean(g(r, iFo)), clean(g(r, iFa)), JSON.stringify(ex)];
  });
  const ents = {}; rows.forEach(r => ents[r[0]] = true);
  await db.tx(async d => { await lock_(d); await d.q('delete from stock_entregas');
    await ins(d, 'stock_entregas', ['entrega', 'material', 'denominacion', 'cantidad_entrega', 'peso_total', 'un_medida_venta', 'fo', 'fase', 'extra'], rows, { extra: '::text::jsonb' }); });
  return { entregas: Object.keys(ents).length, filas: rows.length, sinFO: iFo < 0 ? rows.length : 0 };
}
/** Borra la FO de la app: registros, estados de validación, resultados y comentarios. NO toca PICKING / STOCK / MONITOR. */
async function adminBorrarFO(t, fo) {
  await adm_(t); fo = String(fo); let filas = 0;
  await db.tx(async d => {
    await lock_(d);
    for (const tb of ['registros', 'estados', 'resultados', 'comentarios_codigo', 'ajustes', 'diferencias_info']) filas += (await d.q(`delete from ${tb} where fo=$1 returning 1 as x`, [fo])).length;
  });
  return { filas };
}

async function calcCruceHU_(fo) {
  fo = String(fo);
  const ALL = await leerPickD_(), P = ALL.filter(r => clean(r[19]) === fo && String(r[3]).trim().toUpperCase() !== 'A');
  const pm = {};
  (await leerRegistros_(db, fo)).filter(r => clean(r[1]) === fo).forEach(r => {
    const fa = clean(r[2]), n = Number(r[5]) || 0, p = pm[fa + '|' + n] = pm[fa + '|' + n] || { fase: fa, pal: n, huReg: huN_(r[10]) || 'SN', items: {}, desc: {} };
    const c = clean(r[6]); p.items[c] = (p.items[c] || 0) + (Number(r[8]) || 0); p.desc[c] = String(r[7]);
  });
  const paletas = Object.values(pm).sort((a, b) => a.fase.localeCompare(b.fase) || a.pal - b.pal);
  if (!P.length) return { sinPicking: true, paletas: paletas.length };
  const COM = await comMap_(fo), pv = {};
  P.forEach(r => (pv[clean(r[0])] = pv[clean(r[0])] || []).push(Number(r[8]) || 0));
  const H = {}, porFase = {};
  P.forEach(r => {
    const hu = String(r[5]).trim(); if (!hu) return;
    const fa = clean(r[0]), f = facSap_(pv[fa]), st = String(r[3]).trim().toUpperCase(), k = fa + '|' + huKey_(hu);
    if (!H[k]) { H[k] = { hu, fase: fa, items: {}, users: {}, abiertas: 0, paletas: [] }; (porFase[fa] = porFase[fa] || []).push(H[k]); }
    const o = H[k];
    const c = clean(r[6]), it = o.items[c] = o.items[c] || { desc: String(r[7]), esp: 0, reg: 0, rem: 0, por: '', fecha: '', hora: '' };
    const q = Math.round((st === 'C' ? Number(r[10]) || 0 : Number(r[8]) || 0) / f); it.esp += q; it.rem += q;
    if (st === 'C') { if (!it.por) { it.por = String(r[14]).trim(); it.fecha = String(r[15]).trim(); it.hora = String(r[16]).trim(); } } else o.abiertas++;
    const u = String(r[14]).trim(); if (u) o.users[u] = 1;
  });
  const asignar = (p, o, take) => { Object.keys(take).forEach(c => { o.items[c].reg += take[c]; o.items[c].rem -= take[c]; });
    if (o.paletas.indexOf(p) < 0) o.paletas.push(p); if (p.hus.indexOf(o) < 0) p.hus.push(o); };
  // 1) etiqueta
  paletas.forEach(p => {
    p.hus = []; p.tipo = p.huReg === 'SN' ? 'SN' : '';
    if (p.tipo) return;
    const k = huKey_(p.huReg); let o = H[p.fase + '|' + k], otra = false;
    if (!o) { const alt = Object.keys(H).find(x => x.split('|')[1] === k); if (alt) { o = H[alt]; otra = true; } }
    if (!o) { p.tipo = 'FANTASMA'; return; }
    if (!Object.keys(p.items).every(c => o.items[c])) { p.tipo = 'ETIQ_NO_CUADRA'; return; }
    p.tipo = otra ? 'OTRA_FASE' : 'ETIQ'; asignar(p, o, p.items);
  });
  // 2) por contenido
  const tot = p => Object.keys(p.items).reduce((t, c) => t + p.items[c], 0), remT = o => Object.keys(o.items).reduce((t, c) => t + o.items[c].rem, 0);
  paletas.filter(p => !p.hus.length).sort((a, b) => tot(b) - tot(a)).forEach(p => {
    const cand = porFase[p.fase] || [], cods = Object.keys(p.items);
    const cubre = o => cods.every(c => o.items[c] && o.items[c].rem >= p.items[c]);
    let o = cand.find(x => cubre(x) && Object.keys(x.items).filter(c => x.items[c].rem > 0).length === cods.length && cods.every(c => x.items[c].rem === p.items[c]));
    if (!o) o = cand.filter(cubre).sort((a, b) => remT(a) - remT(b))[0];
    if (o) return asignar(p, o, p.items);
    const tomas = {}; let ok = cods.length > 0;
    cods.forEach(c => { let falta = p.items[c];
      cand.forEach(x => { if (falta <= 0 || !x.items[c] || x.items[c].rem <= 0) return; const t = Math.min(falta, x.items[c].rem), k = x.fase + '|' + huKey_(x.hu);
        (tomas[k] = tomas[k] || {})[c] = t; falta -= t; });
      if (falta > 0) ok = false; });
    if (ok) { Object.keys(tomas).forEach(k => asignar(p, H[k], tomas[k])); p.varios = Object.keys(tomas).length > 1; return; }
    o = cand.filter(x => cods.every(c => x.items[c])).sort((a, b) => remT(b) - remT(a))[0];     // mismos códigos pero más cantidad que el HU
    if (o) { p.excede = true; return asignar(p, o, p.items); }
    p.sinReal = true;
  });
  // HU de OTRO viaje: la etiqueta existe en el picking de otra FO, o (paleta sin HU) su contenido coincide con un HU de otra FO
  const cand_ = paletas.filter(p => p.tipo === 'FANTASMA' || p.sinReal);
  if (cand_.length) {
    const OT = {}, pvO = {}, noA = r => String(r[3]).trim().toUpperCase() !== 'A' && clean(r[19]) !== fo;
    ALL.forEach(r => { if (noA(r)) (pvO[clean(r[0])] = pvO[clean(r[0])] || []).push(Number(r[8]) || 0); });
    ALL.forEach(r => { const hu = String(r[5]).trim(), st = String(r[3]).trim().toUpperCase(); if (!hu || !noA(r)) return;
      const fa = clean(r[0]), k = clean(r[19]) + '|' + fa + '|' + huKey_(hu), f = facSap_(pvO[fa]);
      const o = OT[k] = OT[k] || { fo: clean(r[19]), fase: fa, hu, items: {}, user: '' };
      const c = clean(r[6]); o.items[c] = (o.items[c] || 0) + Math.round((st === 'C' ? Number(r[10]) || 0 : Number(r[8]) || 0) / f);
      if (!o.user) o.user = String(r[14]).trim(); });
    const lst = Object.values(OT);
    cand_.forEach(p => { let o = null;
      if (p.tipo === 'FANTASMA') o = lst.find(x => huKey_(x.hu) === huKey_(p.huReg));
      else { const cs = Object.keys(p.items); o = lst.find(x => Object.keys(x.items).length === cs.length && cs.every(c => x.items[c] === p.items[c])); }
      if (o) { p.otro = { fo: o.fo, fase: o.fase, hu: o.hu, user: o.user }; p.sinReal = false; } });
  }
  // resultado por paleta
  const pOut = paletas.map(p => {
    const o = p.hus[0], nPal = o ? o.paletas.length : 0, idx = o ? o.paletas.indexOf(p) + 1 : 0, c = [], ob = [];
    if (p.tipo === 'SN') { c.push('SIN HU'); ob.push('Paleta sin etiqueta' + (o ? '; HU real identificado por contenido' : '')); }
    if (p.tipo === 'FANTASMA' && !p.otro) { c.push('HU FANTASMA'); ob.push('El HU ' + p.huReg + ' no existe en el PICKING de la FO'); }
    if (p.otro) { c.push('HU DE OTRO VIAJE'); ob.push('Pertenece a la FO ' + p.otro.fo + ' · fase ' + p.otro.fase + (p.otro.user ? ' (picó: ' + p.otro.user + ')' : '') + ': es sobrante en este viaje'); }
    if (p.tipo === 'ETIQ_NO_CUADRA') { c.push('HU NO CUADRA'); ob.push('El HU existe pero sus códigos no corresponden a lo registrado'); }
    if (p.tipo === 'OTRA_FASE') { c.push('HU DE OTRA FASE'); ob.push('El HU pertenece a la fase ' + (o ? o.fase : '')); }
    if (p.varios) { c.push('VARIOS HU'); ob.push('La paleta mezcla ' + p.hus.length + ' HU'); }
    if (p.excede) { c.push('CANTIDAD MAYOR AL HU'); ob.push('Se registró más de lo que tiene el HU'); }
    if (p.sinReal) { c.push('SIN HU REAL'); ob.push('No se pudo identificar a qué HU del picking corresponde'); }
    if (nPal > 1) { c.push('NO CORTARON TARIMA'); ob.push('El HU se armó en ' + nPal + ' paletas (esta es la ' + idx + ' de ' + nPal + ')'); }
    return { otro: p.otro || null, pal: p.pal, fase: p.fase, huReg: p.huReg, hus: p.hus.map(x => x.hu), huReal: p.hus.map(x => x.hu).join(' + '), tipo: p.tipo, idx, nPal,
      users: o ? Object.keys(o.users).join(', ') : '', caso: c.join(' / '), obs: ob.join(' · '), sinReal: !!p.sinReal, varios: !!p.varios,
      items: Object.keys(p.items).map(k => ({ codigo: k, desc: p.desc[k], cant: p.items[k] })) };
  });
  const hus = Object.values(H).map(o => {
    const dif = Object.keys(o.items).map(c => { const i = o.items[c];
      return { codigo: c, desc: i.desc, esp: i.esp, reg: i.reg, dif: i.reg - i.esp, por: i.por, fecha: i.fecha, hora: i.hora, com: COM[o.fase + '|' + c] || '' }; });
    const n = o.paletas.length, mal = dif.some(d => d.dif !== 0), faltan = dif.some(d => d.dif < 0), ob = [];
    if (!n) ob.push('No se registró ninguna paleta con este HU: si no aparece en el viaje, revise si quedó en su ubicación de picking');
    else if (faltan) ob.push('Hay faltante: revise si el resto sigue en su ubicación de picking');
    if (o.abiertas) ob.push('Picking sin confirmar (' + o.abiertas + ' tareas abiertas): se compara con lo previsto');
    return { hu: o.hu, fase: o.fase, n, users: Object.keys(o.users).join(', '), paletas: o.paletas.map(p => p.pal), abiertas: o.abiertas,
      status: !n ? 'SIN REGISTRAR' : mal ? 'CON DIFERENCIAS' : 'CUADRADO', caso: n > 1 ? 'NO CORTARON TARIMA' : '', obs: ob.join(' · '), dif };
  }).sort((a, b) => a.fase.localeCompare(b.fase) || ((a.paletas[0] || 1e9) - (b.paletas[0] || 1e9)) || a.hu.localeCompare(b.hu));
  const cnt = f => pOut.filter(f).length;
  return { sinPicking: false, paletas: pOut, hus,
    resumen: { hus: hus.length, cuadrados: hus.filter(h => h.status === 'CUADRADO').length, conDif: hus.filter(h => h.status === 'CON DIFERENCIAS').length,
      sinReg: hus.filter(h => h.status === 'SIN REGISTRAR').length, multi: hus.filter(h => h.n > 1).length, sn: cnt(p => p.tipo === 'SN'),
      fantasma: cnt(p => p.tipo === 'FANTASMA'), varios: cnt(p => p.varios), noId: cnt(p => p.sinReal) } };
}

async function adminCruceHU(t, fo) { await adm_(t); return getCruceHU(String(fo)); }


/* ====================== HOJA DEL VIAJE (FO) ====================== */
async function picMap_() {
  const m = {}; (await db.q('select usuario, nombre, supervisor from picadores')).forEach(r => { const k = String(r.usuario).trim().toUpperCase(); if (k) m[k] = { nombre: String(r.nombre || '').trim(), sup: String(r.supervisor || '').trim() }; });
  return m;
}
/** Cajas por paleta de cada código (MARA: CONVERSION PAL / PQT) */
async function palMap_() {
  const m = {}; (await db.q('select codigo, pal_pqt from mara')).forEach(r => { const c = clean(r.codigo); if (c) m[c] = Number(r.pal_pqt) || 0; });
  return m;
}

const numTxt_ = v => { if (typeof v === 'number') return v; const n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isNaN(n) ? 0 : n; };
async function teorico_(fo, esp, PAL) {
  PAL = PAL || await palMap_();
  if (!esp) { const F = (await esperado_(String(fo))).F; esp = {}; Object.keys(F).forEach(fa => Object.keys(F[fa]).forEach(c => { esp[c] = (esp[c] || 0) + F[fa][c].esp; })); }
  let tot = 0, ent = 0; const ref = {};
  Object.keys(esp).forEach(c => { const q = esp[c], pq = PAL[c] || 0; if (!(q > 0) || !(pq > 0)) return; const r = q / pq; ref[c] = r; tot += r; ent += Math.floor(r + 1e-9); });
  const saldos = tot - ent, m = saldos > 0.01 ? Math.max(1, Math.round(saldos)) : 0;
  return { tot: Math.round(tot * 100) / 100, ent, saldos: Math.round(saldos * 100) / 100, m, sug: ent + m, ref };
}
async function adminTeorico(t, fo) { await adm_(t); const r = await teorico_(fo); return { tot: r.tot, ent: r.ent, saldos: r.saldos, m: r.m, sug: r.sug }; }

function estadoViaje_(r) {
  const dif = r.reg - r.esp, nova = r.aj > 0 && r.esp > 0 && r.aj >= r.esp;
  if (r.status === 'CUADRADO') return 'OK';
  if (nova) return 'NO VA';
  if (r.status === 'AJUSTE') return 'AJUSTE (no se cargó ' + r.aj + ')';
  if (r.status === 'PENDIENTE') return 'FALTA';
  if (r.status === 'FALTANTE') return 'FALTA ' + (-dif);
  if (r.status === 'SOBRANTE') return 'SOBRA ' + dif;
  if (r.status === 'EN OTRA FASE') return 'EN OTRA FASE';
  if (r.status === 'DE OTRA FASE') return 'DE OTRA FASE';
  return r.status;
}
/** Hoja del viaje (FO): como el "Picking por Transporte" de SAP + lo validado, diferencia y estado. */
async function adminViaje(t, fo) {
  await adm_(t); fo = String(fo);
  const fases = await fasesDeFO_(fo), A = await Promise.all(fases.map(async fa => ({ fase: fa, d: await getAcumulado(fa, fo) })));
  const base = A.length ? A[0].d : { vo: [], lines: [] }, PAL = await palMap_();
  const st = await T_STOCK(), a = st.k, W = {};
  st.rows.forEach(r => { if (clean(r[a.fo]) !== fo) return; const c = clean(r[a.mat]); if (!c || isNaN(Number(c))) return;
    const w = W[c] = W[c] || { peso: 0, cant: 0, um: '' }; w.peso += numTxt_(r[a.peso]); w.cant += numTxt_(r[a.cant]); w.um = w.um || String(r[a.um] || '').trim(); });
  const ord = (x, y) => String(x.codigo).localeCompare(String(y.codigo), undefined, { numeric: true });
  const esp = {}; base.vo.forEach(r => { if (r.esp > 0) esp[r.codigo] = r.esp; });
  const T = await teorico_(fo, esp, PAL);
  const rows = base.vo.filter(r => r.esp > 0 || r.reg > 0).sort(ord).map(r => {
    const w = W[r.codigo], pq = PAL[r.codigo] || 0;
    return { codigo: r.codigo, desc: r.desc, um: w ? w.um : '', ref: (r.esp > 0 && pq > 0) ? Math.round(r.esp / pq * 100) / 100 : '', esp: r.esp, reg: r.reg, dif: r.reg - r.esp, aj: r.aj || 0,
      peso: (w && w.cant > 0 && r.esp > 0) ? Math.round(w.peso * r.esp * (w.cant >= r.esp * 500 ? 1000 : 1) / w.cant * 1000) / 1000 : '', estado: estadoViaje_(r), com: r.com || '' };
  });
  const porFase = A.map(x => ({ fase: x.fase, rows: x.d.vf.filter(r => r.esp > 0 || r.reg > 0).sort(ord).map(r => ({ codigo: r.codigo, desc: r.desc, esp: r.esp, reg: r.reg, dif: r.reg - r.esp, aj: r.aj || 0, estado: estadoViaje_(r), com: r.com || '' })) }));
  // paletas reales: ENT = un solo código con cantidad de paleta completa; el resto M
  const P = {}; base.lines.forEach(l => { const k = l.fase + '|' + l.pal, p = P[k] = P[k] || {}; p[l.codigo] = (p[l.codigo] || 0) + l.cant; });
  let rEnt = 0, rM = 0;
  Object.keys(P).forEach(k => { const cs = Object.keys(P[k]), pq = cs.length === 1 ? (PAL[cs[0]] || 0) : 0; if (cs.length === 1 && pq > 0 && P[k][cs[0]] >= pq) rEnt++; else rM++; });
  return { fo, rows, porFase, teorico: { tot: T.tot, ent: T.ent, saldos: T.saldos, m: T.m, sug: T.sug }, real: { pal: Object.keys(P).length, ent: rEnt, m: rM }, lim: (await limMap_())[fo] || 0 };
}

async function adminCruce(t, fo, fase) {
  await adm_(t); fo = String(fo);
  const fases = fase ? [String(fase)] : await fasesDeFO_(fo), vf = [];
  for (const fa of fases) vf.push({ fase: fa, rows: (await getAcumulado(fa, fo)).vf });
  const base = fases.length ? await getAcumulado(fases[0], fo) : { vo: [], lines: [] };
  let hu = null; try { hu = await getCruceHU(fo); } catch (e) { hu = null; }
  return { vf, vo: base.vo, lines: base.lines.filter(l => !fase || l.fase === String(fase)), hu, canal: await canal_(), pic: await picMap_() };
}


/* ---------- DRIVE: cliente, gestión, transportista, placa, rampa, cita (por FO) ---------- */
async function driveInfo_(fo) {
  const out = { gestion: '', cliente: '', transportista: '', placa: '', rampa: '', cita: '' };
  const d = await sel(db, 'drive_viajes', ['gestion', 'fo_real', 'cliente', 'transportista', 'placa', 'rampa', 'fecha_cita', 'hora_cita']);
  const put = (k, v) => { if (!out[k] && v !== undefined && String(v).trim() !== '') out[k] = String(v).trim(); };
  let ges = '';
  d.forEach(r => {
    const g = String(r[0]).trim();
    if (g) ges = /^(TOTAL|SUMA)/.test(nrm_(g)) ? '' : g;          // la gestión solo viene en la 1ª fila del grupo
    if (clean(r[1]) !== String(fo)) return;
    put('gestion', ges); put('cliente', r[2]); put('transportista', r[3]); put('placa', r[4]); put('rampa', r[5]);
    if (!out.cita && String(r[6]).trim()) out.cita = String(r[6]).trim().replace(/\s+0?0:00:00$/, '') + (String(r[7]).trim() ? ' ' + String(r[7]).trim() : '');
  });
  return out;
}
/* ---------- Despachador por FO ---------- */
async function viajeInfo_(fo) {
  const r = await db.q('select despachador from viajes where fo=$1', [String(fo)]);
  return { despachador: r.length ? String(r[0].despachador || '').trim() : '' };
}
async function adminSetDespachador(t, fo, nombre) {
  await adm_(t); fo = clean(fo); nombre = String(nombre || '').trim();
  if (!/^\d{6,}$/.test(fo)) return { ok: false, msg: 'FO inválida.' };
  if (!nombre) { await db.q('delete from viajes where fo=$1', [fo]); return { ok: true }; }
  await db.q(`insert into viajes (fo,despachador,usuario,f_y_h) values ($1,$2,'(administrador)',$3) on conflict (fo) do update set despachador=excluded.despachador, usuario=excluded.usuario, f_y_h=excluded.f_y_h`, [fo, nombre, now()]);
  return { ok: true };
}

const PUNTO_EXP = '1054 · CD LATAM 400';
const TURNO_DIA = [6, 18];            // horas del turno DIA (6:00 a 17:59). El resto = NOCHE. Cámbielo si su turno cambia.
const HOJA_USU = 'USUARIOS';          // colaboradores: SUPERVISOR | USUARIO ASIGNADO | APELLIDO | NOMBRE | CARGO | GRUPO
const HOJA_VIA = 'VIAJES';            // despachador de cada FO (la app la crea sola)
const VIA_HDR = ['FO', 'DESPACHADOR', 'USUARIO', 'F Y H'];

const fechaTxt_ = v => { v = String(v || '').trim(); if (!v) return ''; if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(v)) return v.slice(0, 10); const d = dia_(v); return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : ''; };
async function adminConstancia(t, fo) {
  await adm_(t); fo = String(fo);
  const v = await adminViaje(t, fo), di = await driveInfo_(fo), vj = await viajeInfo_(fo), F = [];
  (await leerEst_()).forEach(r => { if (clean(r[1]) === fo)
    F.push({ fase: clean(r[0]), est: txt_(r[2]), val: txt_(r[3]), ini: txt_(r[4]), fin: txt_(r[5]), sis: txt_(r[7]), fis: txt_(r[8]), cono: txt_(r[9]), finMod: txt_(r[16]), tMod: r[20] }); });
  F.sort((a, b) => a.fase.localeCompare(b.fase));
  const uniq = a => a.filter((x, i) => x && a.indexOf(x) === i);
  const ord = f => F.map(x => x[f]).filter(x => ts_(x)).sort((a, b) => ts_(a) - ts_(b));
  const ini = ord('ini')[0] || '', fins = ord('fin'), fin = fins.length ? fins[fins.length - 1] : '', mods = ord('finMod'), finMod = mods.length ? mods[mods.length - 1] : '';
  const mn = (a, b) => (ts_(a) && ts_(b) && ts_(b) >= ts_(a)) ? Math.round((ts_(b) - ts_(a)) / 60000) : '';
  const tm = F.map(x => x.tMod).find(x => x !== '' && x != null);
  const cerrada = v.porFase.length > 0 && v.porFase.every(p => { const e = F.find(x => x.fase === String(p.fase)); return e && e.est === 'CERRADO'; });
  const info = {
    fo, punto: PUNTO_EXP, cliente: di.cliente, gestion: di.gestion, transportista: di.transportista, placa: di.placa, rampa: di.rampa, cita: di.cita,
    fecha: fechaTxt_(ini) || fechaTxt_(fin), fases: F.map(x => ({ fase: x.fase, sis: x.sis, fis: x.fis })), val: uniq(F.map(x => x.val)), cono: uniq(F.map(x => x.cono)),
    ini, fin, finMod, tVal: mn(ini, fin), tMod: tm !== undefined ? Number(tm) : mn(ini, finMod), despachador: vj.despachador, cerrada,
    generado: now()
  };
  return Object.assign({}, v, { info });
}


/* ---------- Colaboradores (USUARIOS) ---------- */
/** { 'E_KVILCHEZZ': [ {nombre, sup, grupo, cargo}, ... ] }  (un usuario puede estar compartido por 2 personas) */
async function usuMap_() {
  const m = {};
  (await db.q('select supervisor, usuario_asignado, apellido, nombre, cargo, grupo from usuarios order by ord')).forEach(r => {
    const u = String(r.usuario_asignado || '').trim().toUpperCase(); if (!u || u === 'SIN USUARIO') return;
    const ap = String(r.apellido || '').trim().split(/\s+/)[0], no = String(r.nombre || '').trim().split(/\s+/)[0]; if (!ap && !no) return;
    (m[u] = m[u] || []).push({ nombre: (no + ' ' + ap).trim().toUpperCase(), sup: String(r.supervisor || '').trim(), grupo: String(r.grupo || '').trim().toUpperCase(), cargo: String(r.cargo || '').trim() });
  });
  return m;
}
const turnoDe_ = hora => { const m = String(hora || '').match(/^(\d{1,2}):/); if (!m) return ''; const h = +m[1]; return (h >= TURNO_DIA[0] && h < TURNO_DIA[1]) ? 'DIA' : 'NOCHE'; };
/** usuario(s) de picking -> nombre y grupo. Usuario compartido: se elige por el turno de la hora de confirmación (necesita GRUPO en USUARIOS). */
function resp_(users, hora, U) {
  const us = String(users || '').split(',').map(x => x.trim()).filter(Boolean), out = [], g = {}, turno = turnoDe_(hora);
  us.forEach(u => {
    const L = U[u.toUpperCase()];
    if (!L) { out.push(u); if (turno) g[turno] = 1; return; }
    if (L.length === 1) { out.push(L[0].nombre); g[L[0].grupo || turno] = 1; return; }
    const m = L.filter(x => x.grupo && turno && x.grupo.indexOf(turno) >= 0);
    if (m.length === 1) { out.push(m[0].nombre); g[m[0].grupo] = 1; } else { out.push(L.map(x => x.nombre).join(' / ')); if (turno) g[turno] = 1; }
  });
  return { nombre: out.join(', '), grupo: Object.keys(g).filter(Boolean).map(x => /GRUPO/.test(x) ? x : 'GRUPO ' + x).join(' / ') };
}

/** Carga el archivo de colaboradores. Conserva el GRUPO que ya puso a mano. */
async function adminCargarUsuarios(t, filas) {
  await adm_(t);
  if (!filas || filas.length < 2) throw new Error('El archivo no trae filas.');
  const h = filas[0].map(nrm_), ix = f => h.findIndex(f);
  const iS = ix(x => x === 'SUPERVISOR'), iU = ix(x => x.indexOf('USUARIO') === 0), iA = ix(x => x === 'APELLIDO'), iN = ix(x => x === 'NOMBRE'), iC = ix(x => x === 'CARGO'), iG = ix(x => x === 'GRUPO');
  if (iU < 0 || iA < 0 || iN < 0) throw new Error('El archivo debe traer las columnas USUARIO ASIGNADO, APELLIDO y NOMBRE (y opcional SUPERVISOR, CARGO, GRUPO).');
  const g0 = {}; (await db.q('select apellido, nombre, grupo from usuarios')).forEach(r => { if (String(r.grupo || '').trim()) g0[nrm_(r.apellido) + '|' + nrm_(r.nombre)] = String(r.grupo).trim(); });
  const rows = filas.slice(1).filter(r => String(r[iU]).trim() !== '' || String(r[iA]).trim() !== '').map(r => [
    String(iS >= 0 ? r[iS] : '').trim(), String(r[iU]).trim(), String(r[iA]).trim(), String(r[iN]).trim(), String(iC >= 0 ? r[iC] : '').trim(),
    (iG >= 0 && String(r[iG]).trim()) ? String(r[iG]).trim() : (g0[nrm_(r[iA]) + '|' + nrm_(r[iN])] || '')]);
  await db.tx(async d => { await lock_(d); await d.q('delete from usuarios'); await ins(d, 'usuarios', ['supervisor', 'usuario_asignado', 'apellido', 'nombre', 'cargo', 'grupo'], rows); });
  const comp = {}; rows.forEach(r => { const u = String(r[1]).trim().toUpperCase(); if (u && u !== 'SIN USUARIO') comp[u] = (comp[u] || 0) + 1; });
  return { msg: 'USUARIOS: ' + rows.length + ' colaboradores cargados. Usuarios compartidos por 2+ personas: ' + Object.keys(comp).filter(u => comp[u] > 1).length
    + '.\nPara que el sistema sepa quién era en cada turno, complete la columna GRUPO (GRUPO DIA / GRUPO NOCHE) en la tabla usuarios.' };
}

function lev_(a, b) {
  const m = a.length, n = b.length, d = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
/** STATUS HU: una fila por paleta con problema de HU (no cortaron tarea, sin HU, HU vacío/fantasma, error de digitación...) */
function auditHU_(fo, cr, ges, U, out) {
  const L = [];
  cr.paletas.forEach(p => {
    const noCorto = p.nPal > 1, malo = p.tipo !== 'ETIQ' || p.sinReal || p.varios || p.excede;
    if (!noCorto && !malo) return;
    const hu0 = p.hus && p.hus.length === 1 ? p.hus[0] : '';
    const H = hu0 ? cr.hus.find(x => huKey_(x.hu) === huKey_(hu0)) : null, fc = H ? (H.dif.find(d => d.fecha) || {}) : {};
    let dig = false;
    if (p.tipo === 'FANTASMA' && hu0) { const a = huKey_(p.huReg).slice(-8), b = huKey_(hu0).slice(-8); dig = a !== b && a.length >= 3 && lev_(a, b) <= 2; }
    const nc = noCorto ? ' / NO CORTARON TAREA' : '';
    let obs;
    if (p.sinReal) obs = 'SIN HU REAL (no se pudo identificar)';
    else if (p.tipo === 'SN') obs = 'SIN HU' + nc;
    else if (p.tipo === 'FANTASMA') obs = dig ? 'ERROR DIGITACION HU' : 'HU VACIO' + nc;
    else if (p.tipo === 'OTRA_FASE') obs = 'HU DE OTRA FASE' + nc;
    else if (p.tipo === 'ETIQ_NO_CUADRA') obs = 'HU NO CUADRA' + nc;
    else obs = 'CON HU' + nc;
    if (p.varios) obs += ' / VARIOS HU';
    if (p.excede) obs += ' / CANTIDAD MAYOR AL HU';
    const R = resp_(H ? H.users : p.users, fc.hora, U), real = p.huReal || p.huReg;
    L.push({ k: fo + '|' + (p.huReal ? real : real + '#' + p.fase + '#' + p.pal), hu: real, fecha: fc.fecha || '', gestion: ges,
      pal: (dig || !p.hus.length || p.varios) ? '--' : 'P' + p.idx, obs, resp: R.nombre, grupo: R.grupo, fo, fase: p.fase, ord: p.idx || 0 });
  });
  L.sort((a, b) => a.k.localeCompare(b.k) || a.ord - b.ord).forEach(r => out.push(r));
}
/** STATUS ERI_ERU: faltantes y sobrantes a nivel FO (la mezcla entre fases de la misma FO NO es error), atribuidos al HU que los causó */
async function auditERI_(fo, cr, canal, U, out, avisos) {
  const fases = await fasesDeFO_(fo); if (!fases.length) return;
  const d0 = await getAcumulado(fases[0], fo), EST = {};
  (await leerEst_()).forEach(r => { EST[clean(r[0])] = txt_(r[2]); });
  const cerrada = fases.every(fa => EST[fa] === 'CERRADO');
  if (!cerrada) avisos.push('FO ' + fo + ': la validación aún no está cerrada; los códigos sin registrar no se cuentan como faltante.');
  const hus = cr.hus, fecha0 = (hus.map(h => (h.dif.find(d => d.fecha) || {}).fecha).find(Boolean)) || '', rows = [];
  d0.vo.forEach(a => {
    let st = a.status; if (st === 'PENDIENTE' && cerrada) st = 'FALTANTE';
    if (st !== 'FALTANTE' && st !== 'SOBRANTE' && st !== 'NO PERTENECE') return;       // AJUSTE (capacidad) y CUADRADO no son error
    const falta = st === 'FALTANTE', total = Math.abs(a.reg - a.esp); if (!total) return;
    const cand = [];
    hus.forEach(h => h.dif.forEach(d => { if (d.codigo === a.codigo && (falta ? d.dif < 0 : d.dif > 0)) cand.push({ h, d, q: Math.abs(d.dif) }); }));
    let rest = total;
    cand.sort((x, y) => y.q - x.q).forEach(c => { if (rest <= 0) return; const q = Math.min(c.q, rest); rest -= q;
      rows.push({ fo, fase: c.h.fase, hu: c.h.hu, codigo: a.codigo, desc: a.desc, status: falta ? 'FALTANTE' : 'SOBRANTE', dif: falta ? -q : q, por: c.d.por, fecha: c.d.fecha, hora: c.d.hora }); });
    if (rest > 0) {
      const h1 = hus.find(h => h.dif.some(d => d.codigo === a.codigo)), fl = d0.lines.find(l => l.codigo === a.codigo);
      const po = !falta && (cr.paletas || []).find(p => p.otro && p.items.some(i => i.codigo === a.codigo));
      rows.push({ fo, fase: (cand[0] && cand[0].h.fase) || (h1 && h1.fase) || (fl && fl.fase) || fases[0], hu: po ? po.huReg : (falta ? '—' : 'NO ENCONTRADO'), codigo: a.codigo, desc: a.desc,
        status: falta ? 'FALTANTE' : 'SOBRANTE', dif: falta ? -rest : rest, por: po ? po.otro.user : '', otro: po ? po.otro : null, fecha: fecha0, hora: '' });
    }
  });
  // CODIGO X OTRO: un código falta y otro sobra con la misma cantidad dentro de la misma fase
  rows.filter(r => r.status === 'FALTANTE').forEach(x => {
    const y = rows.find(z => z.status === 'SOBRANTE' && !z.par && z.fase === x.fase && Math.abs(z.dif) === Math.abs(x.dif) && z.codigo !== x.codigo);
    if (y) { x.par = true; y.par = true; }
  });
  rows.sort((a, b) => String(a.fase).localeCompare(String(b.fase)) || String(a.hu).localeCompare(String(b.hu)) || String(a.codigo).localeCompare(String(b.codigo))).forEach(r => {
    const R = r.por ? resp_(r.por, r.hora, U) : { nombre: '', grupo: '' }, cn = canal[String(r.fase)] || {};
    out.push({ k: fo + '|' + r.fase + '|' + r.hu, fecha: r.fecha, fase: r.fase, hu: r.hu, codigo: r.codigo, desc: r.desc, status: r.status, tipo: r.otro ? 'HU DE OTRO VIAJE' : r.par ? 'CODIGO X OTRO' : 'ERROR DE PICKING',
      sistema: cn.fis || cn.sis || '', encontrado: '', resp: R.nombre, grupo: R.grupo, accion: '', dif: r.dif, fo, por: r.por || '', otro: r.otro || null });
  });
}
/** Cruce de una o varias FO para el administrador. Devuelve filas de STATUS HU y STATUS ERI_ERU. */
async function adminAuditoria(t, fos) {
  await adm_(t); fos = (Array.isArray(fos) ? fos : [fos]).map(clean).filter(Boolean);
  const U = await usuMap_(), canal = await canal_(), hu = [], eri = [], avisos = [];
  for (const fo of fos) {
    let cr; try { cr = await getCruceHU(fo); } catch (e) { avisos.push('FO ' + fo + ': no se pudo cruzar (' + e.message + ')'); continue; }
    if (cr.sinPicking) { avisos.push('FO ' + fo + ': todavía no tiene PICKING cargado, no se puede auditar por HU.'); continue; }
    let ges = ''; try { ges = (await driveInfo_(fo)).gestion; } catch (e) { /* sin gestión */ }
    auditHU_(fo, cr, ges, U, hu);
    await auditERI_(fo, cr, canal, U, eri, avisos);
  }
  return { hu, eri, avisos, usuarios: Object.keys(U).length };
}


/* ====================== CUENTAS, SESIONES Y PERMISOS ======================
 *  Las cuentas viven en la tabla `cuentas` (contraseña con PBKDF2 + sal). La primera cuenta que se crea es la administradora.
 *  Roles: admin (todo) · asistente (funciones de administración, sin gestionar personas) · validador (solo captura).
 *  Sesión: token firmado (HMAC) con vencimiento de 12 h; la clave de firma se genera sola y se guarda en la tabla `config`. */
const hex_ = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex_ = s => new Uint8Array((s.match(/../g) || []).map(x => parseInt(x, 16)));
const ROLES_ = ['admin', 'asistente', 'validador'];
const SESION_MS = 12 * 3600000;
let SECRET_ = null;
async function secret_() {
  if (SECRET_) return SECRET_;
  const e = envGet('ADMIN_TOKEN_SECRET'); if (e) return (SECRET_ = e);
  let r = await db.q("select valor from config where clave='token_secret'");
  if (!r.length) { await db.q("insert into config(clave,valor) values('token_secret',$1) on conflict (clave) do nothing", [hex_(crypto.getRandomValues(new Uint8Array(32)))]); r = await db.q("select valor from config where clave='token_secret'"); }
  return (SECRET_ = r[0].valor);
}
async function sign_(msg) {
  const enc = new TextEncoder(), k = await crypto.subtle.importKey('raw', enc.encode(await secret_()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex_(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
async function hashClave_(clave, saltHex) {
  const salt = saltHex ? unhex_(saltHex) : crypto.getRandomValues(new Uint8Array(16)), enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(String(clave)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256);
  return { salt: hex_(salt), hash: hex_(bits) };
}
/* La administradora puede ver las contraseñas que asignó: se guardan además cifradas (AES-GCM) con la clave del servidor. */
async function llaveClave_() { return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode('claves:' + await secret_())), 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function cifrar_(txt) { const iv = crypto.getRandomValues(new Uint8Array(12)); return hex_(iv) + ':' + hex_(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await llaveClave_(), new TextEncoder().encode(txt))); }
async function descifrar_(s) { try { const [iv, c] = String(s || '').split(':'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unhex_(iv) }, await llaveClave_(), unhex_(c))); } catch (e) { return null; } }
const igual_ = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function tokenDe_(c) {
  const p = c.usuario + '|' + c.rol + '|' + (Date.now() + SESION_MS);
  return btoa(p).replace(/=+$/, '') + '.' + await sign_(p);
}
/** Valida el token (firma + vencimiento). Devuelve { usuario, rol } o lanza «Sesión…» */
export async function verificar(t) {
  const [b, s] = String(t || '').split('.');
  let p = ''; try { p = atob(b || ''); } catch (e) { /* token mal formado */ }
  const [usuario, rol, exp] = p.split('|');
  if (!usuario || !s || !(+exp > Date.now()) || !igual_(s, await sign_(p))) throw new Error('Sesión vencida. Ingrese de nuevo.');
  return { usuario, rol };
}
const adm_ = async t => {
  const s = await verificar(t);
  if (s.rol !== 'admin' && s.rol !== 'asistente') throw new Error('Sesión sin permiso de administración. Ingrese de nuevo.');
  const r = await db.q('select activo from cuentas where usuario=$1', [s.usuario]);
  if (!r.length || !r[0].activo) throw new Error('Sesión cerrada: la cuenta está desactivada.');
  return s;
};
const soloAdmin_ = async t => { const s = await adm_(t); if (s.rol !== 'admin') throw new Error('Solo la administradora puede hacer esto.'); return s; };
const yo_ = c => ({ usuario: c.usuario, nombre: c.nombre, cargo: c.cargo || '', rol: c.rol });
const usuarioOk_ = u => { u = String(u || '').trim().toLowerCase(); if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw new Error('El usuario debe tener de 3 a 30 caracteres (letras, números, punto, guion).'); return u; };
const claveOk_ = c => { if (String(c || '').length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.'); return String(c); };

async function authEstado() { return { hayCuentas: (await db.q('select 1 from cuentas limit 1')).length > 0 }; }
async function authCrearPrimera(usuario, nombre, clave) {
  usuario = usuarioOk_(usuario); clave = claveOk_(clave); nombre = String(nombre || '').trim(); if (!nombre) throw new Error('Escriba su nombre.');
  const h = await hashClave_(clave), cif = await cifrar_(clave);
  await db.tx(async d => {
    await lock_(d);
    if ((await d.q('select 1 from cuentas limit 1')).length) throw new Error('Ya existe una cuenta. Pídale a la administradora que cree la suya.');
    await d.q("insert into cuentas(usuario,nombre,cargo,rol,salt,clave_hash,clave_cifrada,activo,creado) values($1,$2,'Administradora','admin',$3,$4,$5,true,$6)", [usuario, nombre.toUpperCase(), h.salt, h.hash, cif, now()]);
  });
  return authLogin(usuario, clave);
}
async function authLogin(usuario, clave) {
  const u = String(usuario || '').trim().toLowerCase(), r = u ? await db.q('select * from cuentas where usuario=$1', [u]) : [];
  const c = r[0], h = await hashClave_(clave || '', c ? c.salt : undefined);
  if (!c || !igual_(h.hash, c.clave_hash)) { await new Promise(ok => setTimeout(ok, 400)); return { ok: false, msg: 'Usuario o contraseña incorrectos.' }; }
  if (!c.activo) return { ok: false, msg: 'Esta cuenta está desactivada. Consulte con la administradora.' };
  return { ok: true, token: await tokenDe_(c), yo: yo_(c) };
}
/** Compatibilidad con la pantalla «Acceso administrador» de la app de canales */
async function adminLogin(u, p) {
  const r = await authLogin(u, p); if (!r.ok) return r;
  if (r.yo.rol === 'validador') return { ok: false, msg: 'Esta cuenta no tiene acceso de administración.' };
  return { ok: true, token: r.token };
}
async function authYo(t) {
  const s = await verificar(t), r = await db.q('select * from cuentas where usuario=$1', [s.usuario]);
  if (!r.length || !r[0].activo) throw new Error('Sesión cerrada: la cuenta no está activa.');
  return yo_(r[0]);
}
async function cuentasListar(t) {
  await soloAdmin_(t);
  const rows = await db.q('select usuario,nombre,cargo,rol,activo,creado,clave_cifrada from cuentas order by case rol when \'admin\' then 0 when \'asistente\' then 1 else 2 end, nombre'), out = [];
  for (const c of rows) out.push({ ...yo_(c), activo: !!c.activo, creado: c.creado, clave: c.clave_cifrada ? await descifrar_(c.clave_cifrada) : null });
  return out;
}
async function ultimoAdmin_(d, usuario) { return (await d.q("select usuario from cuentas where rol='admin' and activo and usuario<>$1", [usuario])).length === 0; }
async function guardarCuenta_(d, c, yoU) {
  const u = usuarioOk_(c.usuario), rol = String(c.rol || 'validador'), nombre = String(c.nombre || '').trim().toUpperCase();
  if (ROLES_.indexOf(rol) < 0) throw new Error('Rol no válido.'); if (!nombre) throw new Error('Escriba el nombre.');
  const activo = c.activo !== false, ex = (await d.q('select * from cuentas where usuario=$1', [u]))[0];
  if (ex) {
    if ((rol !== 'admin' || !activo) && ex.rol === 'admin' && await ultimoAdmin_(d, u)) throw new Error('Debe quedar al menos una administradora activa.');
    if (u === yoU && (rol !== ex.rol || !activo)) throw new Error('No puede cambiar su propio rol ni desactivarse.');
    await d.q('update cuentas set nombre=$1, cargo=$2, rol=$3, activo=$4 where usuario=$5', [nombre, String(c.cargo || '').trim(), rol, activo, u]);
    if (c.clave) { const h = await hashClave_(claveOk_(c.clave)); await d.q('update cuentas set salt=$1, clave_hash=$2, clave_cifrada=$3 where usuario=$4', [h.salt, h.hash, await cifrar_(String(c.clave)), u]); }
    return 'actualizada';
  }
  const h = await hashClave_(claveOk_(c.clave));
  await d.q('insert into cuentas(usuario,nombre,cargo,rol,salt,clave_hash,clave_cifrada,activo,creado) values($1,$2,$3,$4,$5,$6,$7,$8,$9)', [u, nombre, String(c.cargo || '').trim(), rol, h.salt, h.hash, await cifrar_(String(c.clave)), activo, now()]);
  return 'creada';
}
async function cuentasGuardar(t, c) { const s = await soloAdmin_(t); let r; await db.tx(async d => { await lock_(d); r = await guardarCuenta_(d, c || {}, s.usuario); }); return { ok: true, msg: 'Cuenta ' + r + '.' }; }
/** Lote: [{usuario, nombre, clave, rol?}] — ideal para dar de alta a muchos validadores */
async function cuentasLote(t, filas) {
  const s = await soloAdmin_(t); const res = { ok: 0, errores: [] };
  for (const f of (filas || [])) { try { await db.tx(async d => { await lock_(d); await guardarCuenta_(d, { rol: 'validador', ...f }, s.usuario); }); res.ok++; } catch (e) { res.errores.push((f.usuario || '?') + ': ' + e.message); } }
  return res;
}
async function cuentasEliminar(t, usuario) {
  const s = await soloAdmin_(t), u = String(usuario || '').toLowerCase();
  if (u === s.usuario) throw new Error('No puede eliminar su propia cuenta.');
  await db.tx(async d => { await lock_(d); const ex = (await d.q('select rol from cuentas where usuario=$1', [u]))[0]; if (!ex) throw new Error('No existe esa cuenta.');
    if (ex.rol === 'admin' && await ultimoAdmin_(d, u)) throw new Error('Debe quedar al menos una administradora activa.'); await d.q('delete from cuentas where usuario=$1', [u]); });
  return { ok: true };
}

/* ---------- ajustes de la plataforma (enlaces del Drive, guardados en la base) ---------- */
const AJUSTES_ = ['DRIVE_CSV_L400', 'DRIVE_CSV_DINAMICA', 'DRIVE_CSV_MARA'];
async function cfg_(k) { const e = envGet(k); if (e) return e; const r = await db.q('select valor from config where clave=$1', [k]); return r.length ? String(r[0].valor || '') : ''; }
async function platConfigGet(t) {
  await soloAdmin_(t); const o = {}; for (const k of AJUSTES_) o[k] = await cfg_(k);
  const s = await db.q("select clave, valor from config where clave in ('drive_sync','mara_sync','drive_error')"), m = {}; s.forEach(x => { m[x.clave] = x.valor; });
  o.ultima_sync = Number(m.drive_sync || 0); o.mara_sync = Number(m.mara_sync || 0); o.error = m.drive_error || ''; return o;
}
async function platConfigSet(t, o) {
  await soloAdmin_(t);
  for (const k of AJUSTES_) if (o && k in o) { const v = String(o[k] || '').trim(); if (v && !/^https:\/\//i.test(v)) throw new Error('El enlace de ' + k + ' debe empezar con https://');
    await db.q('insert into config(clave,valor) values($1,$2) on conflict (clave) do update set valor=excluded.valor', [k, v]); }
  await db.q("delete from config where clave in ('drive_sync','mara_sync','drive_error')");
  return { ok: true };
}

/* ====================== DRIVE DE DESPACHO EN VIVO ======================
 *  Lee las hojas publicadas del Drive (CSV) y deja al día dinamica_drive (fase, FO, canales, cono) y drive_viajes
 *  (cliente, transportista, placa, cita). Se refresca solo (cada 2 min) al abrir la lista de viajes.
 *  Los enlaces (Publicar en la web → CSV, uno por pestaña) se guardan en Ajustes de la plataforma. */
function csvParse_(txt) {
  const out = []; let r = [], c = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; r.push(c); c = ''; out.push(r); r = []; }
    else c += ch;
  }
  if (c !== '' || r.length) { r.push(c); out.push(r); }
  return out;
}
async function bajarCsv_(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('El Drive respondió ' + res.status + '. ¿Sigue publicada la hoja?');
  const t = await res.text();
  if (/^\s*<(!doctype|html)/i.test(t)) throw new Error('El enlace del Drive no devuelve un CSV (usa Archivo → Compartir → Publicar en la web → pestaña → CSV).');
  return csvParse_(t.replace(/^\uFEFF/, ''));
}
/** Busca la fila de títulos (la que trae FASE) y devuelve { H: títulos normalizados, rows } */
function hojaDrive_(filas) {
  const i = filas.slice(0, 15).findIndex(r => r.map(nrm_).indexOf('FASE') >= 0);
  if (i < 0) throw new Error('No encuentro la columna FASE en la hoja del Drive.');
  return { H: filas[i].map(nrm_), rows: filas.slice(i + 1) };
}
const colD_ = (H, ...fns) => { for (const f of fns) { const i = H.findIndex(f); if (i >= 0) return i; } return -1; };
const celdaD_ = (r, i) => (i >= 0 && r[i] != null ? String(r[i]).trim() : '');
const faseValida_ = v => /^\d{5,}$/.test(v);

async function sincronizarDrive_() {
  const U1 = await cfg_('DRIVE_CSV_L400'), U2 = await cfg_('DRIVE_CSV_DINAMICA');
  if (!U2) throw new Error('Falta el enlace de la hoja DINAMICA (Ajustes de la plataforma): de ahí salen las fases CONFIRMADA / EN PROCESO.');
  const viajesAll = [], dinMap = {}, foDeFase = {};
  const [csv1, csv2] = await Promise.all([U1 ? bajarCsv_(U1) : null, bajarCsv_(U2)]);
  if (U1) {   // L400: VIAJE REAL por fase + datos del viaje (cliente, transportista, placa…)
    const { H, rows } = hojaDrive_(csv1);
    const iG = colD_(H, x => x === 'GESTION'), iFo = colD_(H, x => x === 'VIAJE REAL', x => x === 'FO REAL', x => x === 'FO'), iF = colD_(H, x => x === 'FASE'),
      iCl = colD_(H, x => x === 'CLIENTE'), iTr = colD_(H, x => x.indexOf('TRANSPORTISTA') === 0), iPl = colD_(H, x => x === 'PLACA'), iRa = colD_(H, x => x === 'RAMPA'),
      iFc = colD_(H, x => x === 'FECHA DE CITA'), iHc = colD_(H, x => x === 'HORA DE CITA'), iS = colD_(H, x => x === 'CANAL SISTEMA'), iP = colD_(H, x => x.indexOf('CANAL FISICO') === 0), iK = colD_(H, x => x === 'CONO');
    if (iFo < 0) throw new Error('La hoja L400 no trae la columna VIAJE REAL.');
    rows.forEach(r => {
      const fo = clean(celdaD_(r, iFo)); if (!/^\d{6,}$/.test(fo)) return;
      viajesAll.push([celdaD_(r, iG), fo, celdaD_(r, iCl), celdaD_(r, iTr), celdaD_(r, iPl), celdaD_(r, iRa), celdaD_(r, iFc), celdaD_(r, iHc)]);
      const fa = clean(celdaD_(r, iF)); if (faseValida_(fa)) foDeFase[fa] = { fo, sis: celdaD_(r, iS), fis: celdaD_(r, iP), cono: celdaD_(r, iK) };
    });
  }
  {   // DINAMICA: solo las fases CONFIRMADA o EN PROCESO (el FO sale de L400 por la fase)
    const { H, rows } = hojaDrive_(csv2);
    const iF = colD_(H, x => x === 'FASE'), iFo = colD_(H, x => x === 'VIAJE REAL', x => x === 'FO REAL', x => x === 'FO'), iS = colD_(H, x => x === 'CANAL SISTEMA'),
      iP = colD_(H, x => x.indexOf('CANAL FISICO') === 0), iK = colD_(H, x => x === 'CONO' || (x.indexOf('COLOR') === 0 && x.indexOf('CONO') > 0)), iSt = colD_(H, x => x === 'STATUS');
    if (iF < 0 || iSt < 0) throw new Error('La hoja DINAMICA no trae las columnas FASE y STATUS.');
    rows.forEach(r => {
      const fa = clean(celdaD_(r, iF)); if (!faseValida_(fa)) return;
      const o = dinMap[fa] || (dinMap[fa] = { fo: '', fase: fa, sis: '', fis: '', status: '', cono: '' });
      const fo = clean(celdaD_(r, iFo)); if (/^\d{6,}$/.test(fo)) o.fo = fo;
      const put = (k, v) => { if (v) o[k] = v; };
      put('sis', celdaD_(r, iS)); put('fis', celdaD_(r, iP)); put('cono', celdaD_(r, iK)); put('status', celdaD_(r, iSt));
    });
  }
  const activo = s => { const x = nrm_(s || ''); return x.indexOf('CONFIRMAD') === 0 || x.indexOf('EN PROCES') === 0; };
  const din = Object.values(dinMap).filter(o => activo(o.status));
  din.forEach(o => { const l = foDeFase[o.fase]; if (l) { if (!o.fo) o.fo = l.fo; if (!o.sis) o.sis = l.sis; if (!o.fis) o.fis = l.fis; if (!o.cono) o.cono = l.cono; } });
  if (!Object.keys(dinMap).length) throw new Error('La hoja DINAMICA no devolvió filas; no se cambió nada.');
  const fos = new Set(din.map(o => o.fo).filter(Boolean)), viajes = viajesAll.filter(v => fos.has(v[1]));
  await db.tx(async d => {
    await lock_(d);
    await d.q('delete from dinamica_drive');
    if (din.length) await ins(d, 'dinamica_drive', ['fo_real', 'fase', 'canal_sistema', 'canal_fisico', 'status', 'cono', 'stock_cargado'], din.map(o => [o.fo, o.fase, o.sis, o.fis, o.status, o.cono, '']));
    if (U1) { await d.q('delete from drive_viajes'); if (viajes.length) await ins(d, 'drive_viajes', ['gestion', 'fo_real', 'cliente', 'transportista', 'placa', 'rampa', 'fecha_cita', 'hora_cita'], viajes); }
    // limpieza: fases históricas sin ningún movimiento ni carga que ya no están CONFIRMADA / EN PROCESO
    await d.q(`delete from estados e where e.estado='PENDIENTE' and coalesce(e.validador,'')=''
      and not exists (select 1 from registros r where r.fase=e.fase) and not exists (select 1 from picking p where p.fase=e.fase)
      and not exists (select 1 from stock_entregas s where s.fase=e.fase) and not exists (select 1 from dinamica_drive x where x.fase=e.fase)`);
    await d.q("insert into config(clave,valor) values('drive_sync',$1) on conflict (clave) do update set valor=excluded.valor", [String(Date.now())]);
  });
  if (U1) try {      // L400 es la base de la que nace DINAMICA: guardamos canal sistema / físico / cono de TODAS sus fases para cuando una fase ya no esté en DINAMICA
    const lf = Object.keys(foDeFase).map(fa => [fa, foDeFase[fa].fo, foDeFase[fa].sis, foDeFase[fa].fis, foDeFase[fa].cono]).filter(x => x[2] || x[3] || x[4]);
    await db.tx(async d => { await d.q('delete from drive_fases'); if (lf.length) await ins(d, 'drive_fases', ['fase', 'fo_real', 'canal_sistema', 'canal_fisico', 'cono'], lf); });
  } catch (e) { /* si la migración 20260108 aún no se desplegó, se ignora */ }
  return { fases: din.length, viajes: viajes.length };
}
/** MARA (maestro de códigos) desde su pestaña publicada. Reemplaza el catálogo solo si la hoja trae CÓDIGO y DESCRIPCIÓN. */
async function sincronizarMara_() {
  const U = await cfg_('DRIVE_CSV_MARA'); if (!U) return 0;
  const filas = (await bajarCsv_(U)).filter(r => r.some(c => String(c).trim() !== '')), h = (filas[0] || []).map(nrm_);
  if (!h.some(x => x.indexOf('CODIGO') === 0) || !h.some(x => x.indexOf('DESCRIPCION') === 0)) throw new Error('El enlace de MARA no trae las columnas CÓDIGO y DESCRIPCIÓN (¿publicaste la pestaña MARA?).');
  const n = await cargarReferencia_('MARA', filas); if (n < 1) throw new Error('La hoja MARA no trajo códigos; no se cambió el catálogo.');
  await db.q("insert into config(clave,valor) values('mara_sync',$1) on conflict (clave) do update set valor=excluded.valor", [String(Date.now())]);
  return n;
}
const setCfg_ = (k, v) => db.q('insert into config(clave,valor) values($1,$2) on conflict (clave) do update set valor=excluded.valor', [k, String(v)]);
/** Refresco automático. Si ya hay datos guardados, la pantalla NO espera al Drive: se actualiza en segundo plano
 *  (Drive cada 2 min, MARA cada 6 h). Solo la primera vez (sin datos) se espera. Los fallos se guardan para verlos en Ajustes. */
async function driveAuto_(forzar) {
  try {
    const [l, dn, ma] = await Promise.all([cfg_('DRIVE_CSV_L400'), cfg_('DRIVE_CSV_DINAMICA'), cfg_('DRIVE_CSV_MARA')]);
    if (!l && !dn && !ma) return;
    const m = {}; (await db.q("select clave, valor from config where clave in ('drive_sync','drive_sync_ini','mara_sync','mara_sync_ini')")).forEach(x => { m[x.clave] = Number(x.valor); });
    const t = Date.now(), tareas = [];
    const lanza = async (ini, fn, okKey) => { await setCfg_(ini, t); return (async () => { try { await fn(); await db.q("delete from config where clave='drive_error'"); } catch (e) { console.error(ini, e && e.message); await setCfg_('drive_error', (okKey === 'mara' ? 'MARA: ' : 'Drive: ') + (e && e.message)); } })(); };
    if ((l || dn) && (forzar || !m.drive_sync || t - m.drive_sync > 120000) && (forzar || !m.drive_sync_ini || t - m.drive_sync_ini > 60000)) {
      const vacio = (await db.q('select 1 from dinamica_drive limit 1')).length === 0, p = await lanza('drive_sync_ini', sincronizarDrive_, 'drive');
      if (forzar || vacio) tareas.push(p); else if (globalThis.EdgeRuntime && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(p);
    }
    if (ma && (forzar || !m.mara_sync || t - m.mara_sync > 6 * 3600000) && (forzar || !m.mara_sync_ini || t - m.mara_sync_ini > 300000)) {
      const vacio = (await db.q('select 1 from mara limit 1')).length === 0, p = await lanza('mara_sync_ini', sincronizarMara_, 'mara');
      if (forzar || vacio) tareas.push(p); else if (globalThis.EdgeRuntime && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(p);
    }
    await Promise.all(tareas);
  } catch (e) { console.error('driveAuto_:', e && e.message); }
}

/* ====================== ENTREGA → FASE → FO ======================
 *  La entrega manda la estructura: la fase del PICKING debe tener exactamente los códigos de la entrega
 *  (ni más ni menos); las cantidades pueden variar (tareas anuladas por capacidad u otro motivo).
 *  Si una fase agrupa varias entregas, se compara contra la unión de sus códigos.
 *  FO sale de la fase (Drive → DINAMICA / picking). */
async function asignarEntregas_() {
  const pk = await db.q("select fase, producto, status from picking where coalesce(fase,'')<>'' and coalesce(producto,'')<>''");
  const st = await db.q("select entrega, material, fase, extra->>'auto' as auto from stock_entregas");
  if (!pk.length || !st.length) return { asignadas: 0, entregas: 0, ambiguas: [], sinFase: [] };
  const mk = rows => { const m = {}; rows.forEach(([k, c]) => { (m[k] = m[k] || new Set()).add(c); }); return m; };
  const fasesAll = mk(pk.map(r => [clean(r.fase), clean(r.producto)])), fasesSinA = mk(pk.filter(r => String(r.status || '').trim().toUpperCase() !== 'A').map(r => [clean(r.fase), clean(r.producto)]));
  // entregas por resolver: sin fase (venga vacía del archivo) o asignadas antes automáticamente
  const porEnt = {}, fijas = {};
  st.forEach(r => { const e = clean(r.entrega); (porEnt[e] = porEnt[e] || { cods: new Set(), libre: true }).cods.add(clean(r.material)); if (clean(r.fase || '') && r.auto !== '1') porEnt[e].libre = false; });
  const libres = Object.keys(porEnt).filter(e => porEnt[e].libre);
  const key = s => Array.from(s).sort().join('|'), asign = {}, ambiguas = [];
  const sub = (a, b) => { for (const x of a) if (!b.has(x)) return false; return true; };
  for (const F of [fasesAll, fasesSinA]) {     // 1ª pasada con todo el picking; 2ª ignorando tareas anuladas
    const porKey = {}; Object.keys(F).forEach(fa => (porKey[key(F[fa])] = porKey[key(F[fa])] || []).push(fa));
    libres.filter(e => !asign[e]).forEach(e => { const c = porKey[key(porEnt[e].cods)] || []; if (c.length === 1) asign[e] = c[0]; else if (c.length > 1) asign[e] = null; });
    // una fase con varias entregas: las entregas contenidas en la fase cuya unión la completa
    const cand = {};
    libres.filter(e => !asign[e]).forEach(e => { const fs = Object.keys(F).filter(fa => sub(porEnt[e].cods, F[fa])); if (fs.length === 1) (cand[fs[0]] = cand[fs[0]] || []).push(e); });
    Object.keys(cand).forEach(fa => { const u = new Set(); cand[fa].forEach(e => porEnt[e].cods.forEach(c => u.add(c))); if (key(u) === key(F[fa])) cand[fa].forEach(e => { asign[e] = fa; }); });
  }
  libres.forEach(e => { if (asign[e] === null) { ambiguas.push(e); delete asign[e]; } });
  const foDe = {}; (await db.q("select fase, fo_real from dinamica_drive where coalesce(fo_real,'')<>''")).forEach(r => { foDe[clean(r.fase)] = clean(r.fo_real); });
  (await db.q("select fase, fo from picking where coalesce(fo,'')<>''")).forEach(r => { if (!foDe[clean(r.fase)]) foDe[clean(r.fase)] = clean(r.fo); });
  await db.tx(async d => {
    await lock_(d);
    for (const e of libres) {
      const fa = asign[e];
      if (fa) await d.q(`update stock_entregas set fase=$1, fo=$2, extra = extra || '{"auto":"1"}'::jsonb where entrega=$3`, [fa, foDe[fa] || '', e]);
      else await d.q(`update stock_entregas set fase='', fo='', extra = extra - 'auto' where entrega=$1 and extra->>'auto'='1'`, [e]);
    }
  });
  const sinFase = libres.filter(e => !asign[e] && ambiguas.indexOf(e) < 0);
  return { asignadas: Object.keys(asign).length, entregas: libres.length, ambiguas, sinFase };
}
const msgAsig_ = a => a.entregas ? '\nEntregas asignadas a su fase/FO por lista de códigos: ' + a.asignadas + ' de ' + a.entregas + '.'
  + (a.sinFase.length ? '\nSin fase en el picking (códigos distintos o falta subir esa fase): ' + a.sinFase.slice(0, 15).join(', ') + (a.sinFase.length > 15 ? '…' : '') : '')
  + (a.ambiguas.length ? '\nAmbiguas (varias fases con los mismos códigos): ' + a.ambiguas.slice(0, 15).join(', ') : '') : '';

/** Sincroniza el Drive ahora y reasigna entregas */
async function adminSyncDrive(t) {
  await adm_(t); const r = await sincronizarDrive_(); let mara = '';
  try { const n = await sincronizarMara_(); if (n) mara = '\nMARA: ' + n + ' códigos.'; } catch (e) { mara = '\n⚠ ' + e.message; }
  await db.q("delete from config where clave='drive_error'"); const a = await asignarEntregas_();
  return { msg: 'Drive al día: ' + r.fases + ' fases, ' + r.viajes + ' viajes.' + mara + msgAsig_(a) };
}
/** Reasigna entrega → fase → FO con lo que hay cargado */
async function adminAsignarEntregas(t) { await adm_(t); const a = await asignarEntregas_(); return { msg: msgAsig_(a).trim() || 'No hay entregas por asignar.', ...a }; }

/* ====================== CARGAS POR FASE (administradora y asistente) ======================
 *  Qué se cargó de cada fase: entregas (STOCK ENTREGAS), picking y si la estructura de códigos coincide. */
const _fsOk = v => { const s = clean(v || ''); return s !== '' && s.charAt(0) !== '#'; };
async function adminCargasFase(t) {
  await adm_(t); await driveAuto_();
  const [din, st, sinF, pk, cs, cp, es] = await Promise.all([
    db.q('select fase, fo_real, status, canal_sistema, canal_fisico, cono from dinamica_drive'),
    db.q("select fase, count(distinct entrega)::int ent, count(*)::int lin, max(fo) fo from stock_entregas where coalesce(fase,'')<>'' group by fase"),
    db.q("select count(distinct entrega)::int n from stock_entregas where coalesce(fase,'')=''"),
    db.q("select fase, count(*)::int tar, count(*) filter (where upper(trim(status))='C')::int conf, count(*) filter (where upper(trim(status))='A')::int anul, max(fo) fo from picking where coalesce(fase,'')<>'' group by fase"),
    db.q("select distinct fase, material cod from stock_entregas where coalesce(fase,'')<>'' and coalesce(material,'')<>''"),
    db.q("select distinct fase, producto cod from picking where coalesce(fase,'')<>'' and coalesce(producto,'')<>'' and upper(trim(coalesce(status,'')))<>'A'"),
    db.q('select fase, fo, estado, validador, paletas from estados'),
  ]);
  const F = {}, g = fa => F[fa] = F[fa] || { fase: fa, fo: '', drive: '', sis: '', fis: '', cono: '', est: '', val: '', pal: 0, ent: 0, lin: 0, tar: 0, conf: 0, anul: 0, cs: new Set(), cp: new Set() };
  din.forEach(r => { const o = g(clean(r.fase)); o.fo = clean(r.fo_real || ''); o.drive = txt_(r.status); o.sis = txt_(r.canal_sistema); o.fis = txt_(r.canal_fisico); o.cono = txt_(r.cono); });
  st.forEach(r => { const o = g(clean(r.fase)); o.ent = r.ent; o.lin = r.lin; if (!o.fo) o.fo = clean(r.fo || ''); });
  pk.forEach(r => { const o = g(clean(r.fase)); o.tar = r.tar; o.conf = r.conf; o.anul = r.anul; if (!o.fo) o.fo = clean(r.fo || ''); });
  cs.forEach(r => g(clean(r.fase)).cs.add(clean(r.cod))); cp.forEach(r => g(clean(r.fase)).cp.add(clean(r.cod)));
  es.forEach(r => { const o = F[clean(r.fase)]; if (o) { o.est = txt_(r.estado); o.val = txt_(r.validador); o.pal = Number(r.paletas) || 0; if (!o.fo) o.fo = clean(r.fo || ''); } });
  const rk = { 'EN PROCES': 0, 'CONFIRMAD': 1 };
  const out = Object.values(F).filter(o => _fsOk(o.fase)).map(o => {
    const falta = [...o.cs].filter(c => !o.cp.has(c)), sobra = [...o.cp].filter(c => !o.cs.has(c));
    const match = (o.ent && o.tar) ? (falta.length || sobra.length ? 'DIFIERE' : 'COINCIDE') : o.ent ? 'SOLO ENTREGAS' : o.tar ? 'SOLO PICKING' : 'SIN CARGAR';
    return { fase: o.fase, fo: o.fo, drive: o.drive, sis: o.sis, fis: o.fis, cono: o.cono, est: o.est || 'PENDIENTE', val: o.val, pal: o.pal,
      ent: o.ent, lin: o.lin, codsEnt: o.cs.size, tar: o.tar, conf: o.conf, anul: o.anul, codsPk: o.cp.size, match, falta: falta.length, sobra: sobra.length };
  });
  out.sort((a, b) => ((rk[nrm_(a.drive).slice(0, 9)] ?? 2) - (rk[nrm_(b.drive).slice(0, 9)] ?? 2)) || String(a.fo).localeCompare(String(b.fo)) || a.fase.localeCompare(b.fase));
  const res = { SIN_CARGAR: 0, SOLO_ENTREGAS: 0, SOLO_PICKING: 0, COINCIDE: 0, DIFIERE: 0 }; out.forEach(o => { res[o.match.replace(' ', '_')]++; });
  return { fases: out, resumen: res, entregasSinFase: sinF[0] ? sinF[0].n : 0 };
}
async function adminFaseDetalle(t, fase) {
  await adm_(t); fase = clean(fase);
  const [S, P, E] = await Promise.all([
    db.q('select entrega, material, denominacion, cantidad_entrega as cant from stock_entregas where fase=$1', [fase]),
    db.q("select producto, descripcion, status, ctd_prev as prev, ctd_real as realq from picking where fase=$1", [fase]),
    db.q("select entrega, count(*)::int lin, count(distinct material)::int cods, bool_or(extra->>'auto'='1') auto from stock_entregas where fase=$1 group by entrega order by entrega", [fase]),
  ]);
  const fs = facSap_(S.map(r => Number(r.cant) || 0)), pf = facSap_(P.filter(r => String(r.status || '').trim().toUpperCase() !== 'A').map(r => Number(r.prev) || 0));
  const C = {}, k = (c, d) => C[c] = C[c] || { codigo: c, desc: d || '', ent: 0, pkPrev: 0, pkReal: 0, enEnt: false, enPk: false };
  S.forEach(r => { const o = k(clean(r.material), r.denominacion); o.enEnt = true; o.ent += (Number(r.cant) || 0) / fs; if (!o.desc) o.desc = r.denominacion || ''; });
  P.forEach(r => { if (String(r.status || '').trim().toUpperCase() === 'A') return; const o = k(clean(r.producto), r.descripcion); o.enPk = true; o.pkPrev += (Number(r.prev) || 0) / pf; if (String(r.status || '').trim().toUpperCase() === 'C') o.pkReal += (Number(r.realq) || 0) / pf; if (!o.desc) o.desc = r.descripcion || ''; });
  const r1 = n => Math.round(n * 100) / 100;
  const cods = Object.values(C).map(o => ({ codigo: o.codigo, desc: o.desc, ent: r1(o.ent), pkPrev: r1(o.pkPrev), pkReal: r1(o.pkReal),
    estado: o.enEnt && o.enPk ? (r1(o.ent) === r1(o.pkPrev) ? 'OK' : 'CANTIDAD DISTINTA') : o.enEnt ? 'FALTA EN PICKING' : 'SOBRA EN PICKING' }))
    .sort((a, b) => (a.estado === 'OK') - (b.estado === 'OK') || a.codigo.localeCompare(b.codigo));
  return { fase, entregas: E.map(e => ({ entrega: clean(e.entrega), lin: e.lin, cods: e.cods, auto: !!e.auto })), codigos: cods, tareas: P.length, anuladas: P.filter(r => String(r.status || '').trim().toUpperCase() === 'A').length };
}

/* Lecturas ligeras para la lista (getFOs): resúmenes calculados en la base, sin traer filas. */
const regsAgg_ = () => db.q("select fase, count(distinct coalesce(paleta,0))::int pal, coalesce(sum(cantidad),0) bul from registros where coalesce(fase,'')<>'' and coalesce(codigo,'')<>'' group by fase");
const stFases_ = async () => ({ k: { mat: 0, fo: 1, fase: 2 }, rows: (await db.q("select distinct fo, fase from stock_entregas where coalesce(material,'')<>''")).map(r => ['x', r.fo, r.fase]) });
const subAgg_ = async () => { const m = {}; (await db.q("select fase, count(*)::int n from incidentes where situacion='ABIERTO' group by fase")).forEach(r => { m[clean(r.fase)] = r.n; }); return m; };

/* ====================== DIFERENCIAS: tipo de error, reportado, acción y reporte ======================
 *  El validador marca el TIPO DE ERROR de cada diferencia al cerrar el viaje. La asistente / administradora completan
 *  ÁREA, REPORTADO y ACCIÓN y descargan el reporte en Excel (valorizado con el precio de MARA). */
const LISTAS_DEF_ = {
  LISTA_TIPO_ERROR: ['Código x otro (Planta)', 'Paletizado (planta)', 'Etiqueta errada (planta)', 'Error de Picking', 'Error de Extracción', 'Confusión de canal'],
  LISTA_AREA: ['Picking', 'Extracción'],
  LISTA_REPORTADO: ['Supervisor', 'Analista', 'Asistente de despacho', 'Monitor'],
  LISTA_ACCION: ['Se repuso la mercadería', 'Se retiró la mercadería', 'Se movió de canal'],
};
async function listasDif_() {
  const o = {}; for (const k of Object.keys(LISTAS_DEF_)) { const v = await cfg_(k); const L = String(v || '').split('\n').map(x => x.trim()).filter(Boolean); o[k] = L.length ? L : LISTAS_DEF_[k]; }
  return { tipoError: o.LISTA_TIPO_ERROR, area: o.LISTA_AREA, reportado: o.LISTA_REPORTADO, accion: o.LISTA_ACCION };
}
const getListasDif = () => listasDif_();
async function difListasGet(t) { await soloAdmin_(t); const L = await listasDif_(); return { LISTA_TIPO_ERROR: L.tipoError.join('\n'), LISTA_AREA: L.area.join('\n'), LISTA_REPORTADO: L.reportado.join('\n'), LISTA_ACCION: L.accion.join('\n'), PESOS: await pesos_() }; }
async function difListasSet(t, o) {
  await soloAdmin_(t);
  for (const k of Object.keys(LISTAS_DEF_)) if (o && k in o) await db.q('insert into config(clave,valor) values($1,$2) on conflict (clave) do update set valor=excluded.valor', [k, String(o[k] || '').trim()]);
  if (o && o.PESOS) for (const k of Object.keys(PESOS_DEF_)) if (k in o.PESOS) { const n = Number(String(o.PESOS[k]).replace(',', '.')); if (!isFinite(n) || n < 0) throw new Error('El peso ' + k + ' debe ser un número mayor o igual a 0.'); await db.q('insert into config(clave,valor) values($1,$2) on conflict (clave) do update set valor=excluded.valor', [k, String(n)]); }
  return { ok: true };
}
const INFO_COLS_ = ['area', 'tipo_error', 'detalle', 'reportado', 'accion'];
async function difGuardar_(fase, fo, codigo, c, quien, esAdm) {
  const cols = INFO_COLS_.filter(k => c && k in c && (esAdm || k === 'tipo_error' || k === 'detalle' || k === 'accion')), who = esAdm ? 'adm' : 'val';
  const vals = cols.map(k => String(c[k] == null ? '' : c[k]).trim().slice(0, 300));
  const all = ['fase', 'codigo', 'fo'].concat(cols, [who + '_usuario', who + '_fecha']), par = [String(fase), String(codigo), String(fo || '')].concat(vals, [String(quien || ''), now()]);
  await db.q('insert into diferencias_info (' + all.join(',') + ') values (' + all.map((_, i) => '$' + (i + 1)).join(',') + ') on conflict (fase,codigo) do update set ' + all.slice(2).map(k => k + '=excluded.' + k).join(','), par);
}
const ST_INC_ = x => (x === 'SOBRANTE' || x === 'NO PERTENECE') ? 'SOBRANTE' : 'FALTANTE';
/** Registra / actualiza los incidentes de una fase al cerrarla (lo que vf muestra como error real). Un incidente subsanado NO desaparece. */
async function incidentes_(fase, fo, val, vf) {
  fase = String(fase); const ex = {}; (await db.q('select codigo, situacion, dif_actual from incidentes where fase=$1', [fase])).forEach(r => { ex[clean(r.codigo)] = { s: r.situacion, d: Number(r.dif_actual) }; });
  const real = {}; vf.forEach(a => { if (['FALTANTE', 'PENDIENTE', 'SOBRANTE', 'NO PERTENECE'].indexOf(a.status) >= 0 && a.reg - a.esp !== 0) real[clean(a.codigo)] = a; });
  const ahora = now();
  for (const k of Object.keys(real)) {
    const a = real[k], dif = a.reg - a.esp;
    if (!(k in ex)) await db.q('insert into incidentes (fase,codigo,fo,descripcion,status_ini,dif_ini,esperado,registrado_ini,detectado,detectado_por,situacion,dif_actual) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$6)',
      [fase, k, String(fo), a.desc || '', a.status, dif, a.esp, a.reg, ahora, String(val || ''), 'ABIERTO']);
    else if (ex[k].s !== 'DESCARTADO' && !(ex[k].s === 'SUBSANADO' && ex[k].d === dif)) await db.q("update incidentes set situacion='ABIERTO', dif_actual=$3, resuelto=null, resuelto_por=null where fase=$1 and codigo=$2", [fase, k, dif]);
  }
  const mot = {}; (await db.q("select codigo, motivo_reapertura m from incidentes where fase=$1 and situacion='ABIERTO'", [fase])).forEach(r => { mot[clean(r.codigo)] = r.m; });
  for (const k of Object.keys(ex)) if (ex[k].s === 'ABIERTO' && !real[k])     // ya no hay diferencia: si se reabrió por error de conteo NO era diferencia real
    await db.q('update incidentes set situacion=$5, dif_actual=0, resuelto=$3, resuelto_por=$4 where fase=$1 and codigo=$2', [fase, k, ahora, String(val || ''), mot[k] === 'CONTEO' ? 'DESCARTADO' : 'SUBSANADO']);
  await db.q("update incidentes set motivo_reapertura=null where fase=$1", [fase]);
}
/** Incidentes de una fase (para que el validador marque el tipo de error, también de los ya subsanados) */
async function getDifViaje(fase, fo) {
  const inf = {};
  (await db.q('select codigo, tipo_error, detalle from diferencias_info where fase=$1', [String(fase)])).forEach(r => { inf[clean(r.codigo)] = r; });
  const items = (await db.q("select codigo, descripcion, status_ini, dif_ini, situacion from incidentes where fase=$1 and situacion<>'DESCARTADO' order by codigo", [String(fase)]))
    .map(r => ({ codigo: clean(r.codigo), desc: r.descripcion, status: ST_INC_(r.status_ini), dif: Number(r.dif_ini) || 0, situacion: r.situacion === 'SUBSANADO' ? 'SUBSANADO' : 'PENDIENTE',
      tipo: (inf[clean(r.codigo)] || {}).tipo_error || '', detalle: (inf[clean(r.codigo)] || {}).detalle || '' }));
  return { items, listas: await listasDif_() };
}
/* ---------- SUBSANAR DIFERENCIAS (después de cerrar; la validación NO se reabre) ---------- */
const lima_ = s => { const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)) + 5 * 3600000 : 0; };
const minDesde_ = s => { const t = lima_(s); return t ? Math.max(0, Math.round((Date.now() - t) / 60000)) : 0; };
/** Rehace la foto de RESULTADOS con las cantidades actuales (tras corregir paletas al subsanar). No toca los incidentes: lo detectado se sigue reportando. */
async function refrescarResultados_(fase, fo, d) {
  fase = String(fase); d = d || await getAcumulado(fase, fo);
  const p = (await db.q('select fecha_cierre, validador, canal_sistema, canal_fisico, cono from resultados where fase=$1 limit 1', [fase]))[0] || {};
  await db.tx(async t => {
    await t.q('delete from resultados where fase=$1', [fase]);
    await ins(t, 'resultados', ['fecha_cierre', 'validador', 'fo', 'fase', 'canal_sistema', 'canal_fisico', 'codigo', 'descripcion', 'esperado', 'registrado', 'diferencia', 'status', 'cono'],
      d.vf.map(a => [p.fecha_cierre || now(), p.validador || '', String(fo), fase, p.canal_sistema || '', p.canal_fisico || '', String(a.codigo), a.desc, a.esp, a.reg, a.reg - a.esp, a.status, p.cono || '']));
  });
}
const esPick_ = c => /^PICK/i.test(String(c || '').trim());
const areaDeCola_ = c => !String(c || '').trim() || esPick_(c) ? 'Picking' : 'Extracción';      // sin cola en el archivo: se asume Picking
/** Área sugerida: según la COLA del HU (o, si no se conoce el HU, la del código en el picking de la fase). Cola que empieza con PICK = Picking; el resto = Extracción. */
async function areaSug_(fase, codigo, extraHus, extraFases) {
  fase = String(fase); const fases = [fase].concat(extraFases || []).filter((x, i, a) => x && a.indexOf(x) === i);
  const P = await db.q("select fase, hu, producto, cola from picking where fase = any($1::text[]) and upper(trim(coalesce(status,'')))<>'A'", [fases]);
  if (!P.length) return 'Picking';
  const hus = new Set((await db.q('select distinct hu from registros where fase=$1 and codigo=$2', [fase, String(codigo)])).map(r => huKey_(r.hu)).concat((extraHus || []).map(huKey_)).filter(x => x && x !== 'SN'));
  const porHu = P.find(r => r.hu && hus.has(huKey_(r.hu)));
  if (porHu) return areaDeCola_(porHu.cola);
  const porCod = P.filter(r => r.fase === fase && clean(r.producto) === clean(codigo));
  if (porCod.length) return porCod.some(r => areaDeCola_(r.cola) === 'Picking') ? 'Picking' : 'Extracción';
  return 'Picking';
}
/** Paletas que faltan en este viaje y que OTRO validador ya registró en su viaje (se reconocen por HU y por contenido): el cruce de HU de la otra FO las marca «de otro viaje» = esta FO. Solo paletas, no bultos sueltos. */
async function hallados_(fo, fase, codigo) {
  try {
    const fs = (await db.q('select distinct fase from registros where codigo=$1 and fase<>$2', [String(codigo), String(fase)])).map(r => clean(r.fase));
    if (!fs.length) return [];
    const E = await db.q('select fase, fo, validador from estados where fase = any($1::text[])', [fs]), canal = await canal_(), out = [], vistos = {};
    for (const e of E) {
      const foX = clean(e.fo); if (!foX || foX === clean(fo) || vistos[foX]) continue; vistos[foX] = 1; if (Object.keys(vistos).length > 8) break;
      let cr; try { cr = await getCruceHU(foX); } catch (x) { continue; }
      if (!cr || cr.sinPicking) continue;
      (cr.paletas || []).forEach(p => { if (p.otro && clean(p.otro.fo) === clean(fo)) { const it = p.items.find(x => x.codigo === clean(codigo)); if (!it) return;
        const ce = canal[p.fase] || {}, val = (E.find(z => clean(z.fase) === clean(p.fase)) || {}).validador || '';
        out.push({ fo: foX, fase: p.fase, pal: p.pal, huReg: p.huReg, hu: p.otro.hu, cant: it.cant, canal: ce.fis || ce.sis || '', validador: val, completa: p.items.length === 1 }); } });
    }
    return out;
  } catch (e) { return []; }
}
const FICHA_OK_ = r => !!(r && r.area && r.tipo_error && r.reportado && r.accion);
async function getSubsanar(fase, fo) {
  fase = String(fase); const rows = await db.q("select codigo, descripcion, status_ini, dif_ini, detectado from incidentes where fase=$1 and situacion='ABIERTO' order by codigo", [fase]), L = await listasDif_();
  let AC = null; try { AC = await getAcumulado(fase, fo); } catch (e) { AC = null; }
  let cr = null; try { if (rows.some(r => ST_INC_(r.status_ini) === 'SOBRANTE')) cr = await getCruceHU(fo); } catch (e) { cr = null; }
  const INF = {}; (await db.q('select codigo, area, tipo_error, reportado, accion, detalle from diferencias_info where fase=$1', [fase])).forEach(r => { INF[clean(r.codigo)] = r; });
  const items = [];
  for (const r of rows) {
    const st = ST_INC_(r.status_ini), cod = clean(r.codigo), i = INF[cod] || {};
    const po = st === 'SOBRANTE' && cr && !cr.sinPicking ? (cr.paletas || []).find(p => p.otro && p.items.some(x => x.codigo === cod)) : null;
    const area = await areaSug_(fase, cod, po ? [po.otro.hu] : [], po ? [po.otro.fase] : []);
    const sug = { area, tipo: po ? 'Confusión de canal' : area === 'Picking' ? 'Error de Picking' : 'Error de Extracción', reportado: '', accion: po ? 'Se movió de canal' : st === 'FALTANTE' ? 'Se repuso la mercadería' : 'Se retiró la mercadería' };
    const a = AC && AC.vf.find(x => clean(x.codigo) === cod);
    items.push({ codigo: cod, desc: r.descripcion, status: st, dif: Number(r.dif_ini) || 0, ahora: a ? a.reg - a.esp : (AC ? 0 : null),
      pista: po ? 'El HU ' + po.huReg + ' pertenece a la FO ' + po.otro.fo + ' · fase ' + po.otro.fase + ' (picó: ' + (po.otro.user || '—') + ')' : '',
      listo: FICHA_OK_(i), ficha: { area: i.area || '', tipo: i.tipo_error || '', reportado: i.reportado || '', accion: i.accion || '', donde: i.detalle || '' }, sug,
      hallados: st === 'FALTANTE' ? await hallados_(fo, fase, cod) : [] });
  }
  const canales = (await db.q("select distinct canal_fisico c from (select canal_fisico from drive_fases union select canal_fisico from dinamica_drive) x where coalesce(canal_fisico,'')<>'' order by 1 limit 300").catch(() => [])).map(r => r.c);
  return { items, canales, listas: { area: L.area, tipo: L.tipoError, reportado: L.reportado, accion: L.accion }, min: rows.length ? minDesde_(rows[0].detectado) : 0 };
}
/** Datos del reporte de UN código (se llenan al corregir la paleta): área, tipo de error, a quién se reportó y acción. */
async function guardarFichaSub(fase, fo, codigo, f, usuario) {
  const L = await listasDif_(), ok = (v, l) => l.indexOf(String(v || '')) >= 0;
  f = f || {};
  if (!ok(f.area, L.area)) throw new Error('Elija el área.'); if (!ok(f.tipo, L.tipoError)) throw new Error('Elija el tipo de error.');
  if (!ok(f.reportado, L.reportado)) throw new Error('Elija a quién se reportó.'); if (!ok(f.accion, L.accion)) throw new Error('Elija la acción.');
  const ab = await db.q("select 1 from incidentes where fase=$1 and codigo=$2 and situacion='ABIERTO'", [String(fase), clean(codigo)]);
  if (!ab.length) throw new Error('Ese código no tiene una diferencia por subsanar.');
  await db.q(`insert into diferencias_info (fase,codigo,fo,area,tipo_error,reportado,accion,detalle,val_usuario,val_fecha) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict (fase,codigo) do update set area=excluded.area, tipo_error=excluded.tipo_error, reportado=excluded.reportado, accion=excluded.accion, detalle=excluded.detalle, val_usuario=excluded.val_usuario, val_fecha=excluded.val_fecha`,
    [String(fase), clean(codigo), String(fo || ''), f.area, f.tipo, f.reportado, f.accion, String(f.donde || '').trim().slice(0, 120), String(usuario || ''), now()]);
  return true;
}
async function guardarSubsanar(fase, fo, filas, usuario) {
  fase = String(fase); const abiertas = await db.q("select codigo, status_ini, detectado from incidentes where fase=$1 and situacion='ABIERTO'", [fase]), INF = {};
  (await db.q('select codigo, area, tipo_error, reportado, accion from diferencias_info where fase=$1', [fase])).forEach(r => { INF[clean(r.codigo)] = r; });
  const falta = abiertas.filter(r => !FICHA_OK_(INF[clean(r.codigo)])).map(r => clean(r.codigo));
  if (falta.length) throw new Error('Falta completar los datos del reporte de: ' + falta.join(', ') + '.');
  const AC2 = {}; try { (await getAcumulado(fase, fo)).vf.forEach(a => { AC2[clean(a.codigo)] = a.reg - a.esp; }); } catch (e) { }
  for (const r of abiertas) {
    const k = clean(r.codigo), i = INF[k];
    await db.q("update incidentes set situacion='SUBSANADO', motivo=$3, resuelto=$4, resuelto_por=$5, t_sub_min=$6, dif_actual=$7 where fase=$1 and codigo=$2", [fase, k, i.tipo_error + ' · ' + i.accion, now(), String(usuario || ''), minDesde_(r.detectado), AC2[k] == null ? 0 : AC2[k]]);
  }
  try { await refrescarResultados_(fase, fo); } catch (e) { }
  return true;
}
/** Lo ya subsanado de una fase (para «Ver lo subsanado») */
async function getSubsanado(fase, fo) {
  fase = String(fase);
  const inc = await db.q("select codigo, descripcion, status_ini, dif_ini, resuelto, resuelto_por, t_sub_min from incidentes where fase=$1 and situacion='SUBSANADO' order by codigo", [fase]), INF = {}, HEC = {};
  (await db.q('select codigo, area, tipo_error, reportado, accion, detalle from diferencias_info where fase=$1', [fase])).forEach(r => { INF[clean(r.codigo)] = r; });
  (await db.q("select codigo, paleta, antes, despues from ajustes where fase=$1 and motivo like 'Subsanación%' order by ord", [fase])).forEach(a => { (HEC[clean(a.codigo)] = HEC[clean(a.codigo)] || []).push('Paleta ' + a.paleta + ': ' + a.antes + ' → ' + a.despues + (Number(a.despues) === 0 ? ' (quitado)' : Number(a.antes) === 0 ? ' (agregada)' : '')); });
  return { items: inc.map(r => { const k = clean(r.codigo), i = INF[k] || {}; return { codigo: k, desc: r.descripcion, status: ST_INC_(r.status_ini), dif: Number(r.dif_ini) || 0, area: i.area || '', tipo: i.tipo_error || '', reportado: i.reportado || '', accion: i.accion || '',
    resuelto: String(r.resuelto || '').slice(0, 16), por: r.resuelto_por || '', min: r.t_sub_min == null ? '' : Number(r.t_sub_min), hecho: (HEC[k] || []).join(' · ') || 'Sin cambios en paletas', donde: i.detalle || '' }; }) };
}
async function adminIncidenteDescartar(t, fase, codigo) { await adm_(t); await db.q("update incidentes set situacion='DESCARTADO' where fase=$1 and codigo=$2", [String(fase), String(codigo)]); return true; }
async function guardarDifViaje(fase, fo, filas, usuario) {
  for (const f of (Array.isArray(filas) ? filas : [])) if (f && f.codigo) await difGuardar_(fase, fo, f.codigo, { tipo_error: f.tipo, detalle: f.detalle }, usuario, false);
  return true;
}
async function adminDifGuardar(t, fase, fo, codigo, campos) { const s = await adm_(t); await difGuardar_(fase, fo, codigo, campos, s.usuario, true); return true; }

const MESES_ = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const semanaISO_ = iso => { const [y, m, d] = iso.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d)), n = dt.getUTCDay() || 7; dt.setUTCDate(dt.getUTCDate() + 4 - n);
  return Math.ceil(((dt - Date.UTC(dt.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7); };
/** Reporte de diferencias: cada INCIDENTE detectado al cerrar la validación entre dos días (yyyy-mm-dd), aunque después se haya subsanado.
 *  Atribución al colaborador: por HU (auditoría) si la diferencia sigue abierta; si ya se subsanó, por el picking de ese código en la fase. */
async function adminReporteDif(t, desde, hasta, conDescartados) {
  await adm_(t); desde = String(desde || ''); hasta = String(hasta || desde);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new Error('Indique las fechas (desde / hasta).');
  const inc = (await db.q('select * from incidentes' + (conDescartados ? '' : " where situacion<>'DESCARTADO'"))).filter(r => { const d = dia_(r.detectado); return d && d >= desde && d <= hasta; });
  if (!inc.length) return { filas: [], fos: 0, avisos: ['No hay diferencias detectadas en ese rango.'], listas: await listasDif_() };
  const fasesI = [...new Set(inc.map(r => String(r.fase)))], HEC = {};      // qué se corrigió en las paletas al subsanar
  (await db.q("select fase, codigo, paleta, antes, despues from ajustes where motivo like 'Subsanación%' and fase in (" + fasesI.map((x, i) => '$' + (i + 1)).join(',') + ') order by ord', fasesI)).forEach(a => {
    const k = String(a.fase) + '|' + clean(a.codigo); (HEC[k] = HEC[k] || []).push('Paleta ' + a.paleta + ': ' + a.antes + ' → ' + a.despues + (Number(a.despues) === 0 ? ' (quitado)' : Number(a.antes) === 0 ? ' (agregada)' : '')); });
  const fos = [...new Set(inc.map(r => clean(r.fo)).filter(Boolean))], fases = [...new Set(inc.map(r => clean(r.fase)))], avisos = [];
  const abiertas = [...new Set(inc.filter(r => r.situacion === 'ABIERTO').map(r => clean(r.fo)))];
  const eriDe = {}; if (abiertas.length) { const aud = await adminAuditoria(t, abiertas); aud.avisos.forEach(a => avisos.push(a)); aud.eri.forEach(r => { const k = clean(r.fase) + '|' + clean(r.codigo); (eriDe[k] = eriDe[k] || r); }); }
  const U = await usuMap_(), mara = {}, inf = {}, pk = {}, est = {};
  (await db.q('select codigo, uma, precio from mara')).forEach(r => { mara[clean(r.codigo)] = r; });
  (await db.q('select * from diferencias_info where fase = any($1::text[])', [fases])).forEach(r => { inf[clean(r.fase) + '|' + clean(r.codigo)] = r; });
  (await db.q("select fase, producto, confirmado_por from picking where fase = any($1::text[]) and upper(trim(coalesce(status,'')))<>'A' and coalesce(confirmado_por,'')<>''", [fases])).forEach(r => { const k = clean(r.fase) + '|' + clean(r.producto); (pk[k] = pk[k] || new Set()).add(String(r.confirmado_por).trim()); });
  (await db.q('select fase, validador from estados where fase = any($1::text[])', [fases])).forEach(r => { est[clean(r.fase)] = txt_(r.validador); });
  const r2 = n => Math.round(n * 100) / 100, filas = inc.map(r => {
    const fase = clean(r.fase), cod = clean(r.codigo), k = fase + '|' + cod, i = inf[k] || {}, m = mara[cod] || {}, precio = Number(m.precio) || 0, e = eriDe[k];
    const por = e ? String(e.por || '') : [...(pk[k] || [])].join(', '), R = e && e.resp ? { nombre: e.resp } : (por ? resp_(por, '', U) : { nombre: '' });
    const iso = dia_(r.detectado) || desde, [y, mo, dd] = iso.split('-'), u0 = por.split(',')[0].trim().toUpperCase(), L = U[u0] || [];
    const status = ST_INC_(r.status_ini), dif = Number(r.dif_ini) || 0, val = r2(dif * precio), sub = r.situacion === 'SUBSANADO';
    const auto = e && e.tipo === 'CODIGO X OTRO' ? 'Confusión de código' : 'Error de Picking', accAuto = sub ? (status === 'FALTANTE' ? 'Se repuso la mercadería' : 'Se retiró la mercadería') : '';
    return { key: k, fase, fo: clean(r.fo), codigo: cod, desc: r.descripcion, mes: MESES_[+mo - 1] || '', semana: 'SEMANA ' + semanaISO_(iso), fecha: dd + '/' + mo + '/' + y,
      supervisor: (L[0] && L[0].sup) || '', auditor: r.detectado_por || est[fase] || '', area: i.area || 'Picking', usuario: por, colaborador: R.nombre || '',
      cant: Math.abs(dif), uma: String(m.uma || '').trim(), status, precio, valor: val, abs: Math.abs(val),
      tipo: i.tipo_error || auto, tipoAuto: !i.tipo_error, detalle: i.detalle || '', reportado: i.reportado || '', accion: i.accion || accAuto, accionAuto: !i.accion && !!accAuto,
      situacion: r.situacion === 'SUBSANADO' ? 'SUBSANADO' : r.situacion === 'DESCARTADO' ? 'DESCARTADO' : 'PENDIENTE', resuelto: String(r.resuelto || '').slice(0, 16), resueltoPor: r.resuelto_por || '', tsub: r.t_sub_min == null ? '' : Number(r.t_sub_min), motivo: r.motivo || '', hecho: ((HEC[fase + '|' + cod] || []).join(' · ') || (sub ? 'Sin cambios en paletas' : '')) + (sub && i.detalle ? ' · Encontrada en: ' + i.detalle : '') };
  }).sort((a, b) => a.fecha.split('/').reverse().join('').localeCompare(b.fecha.split('/').reverse().join('')) || a.fo.localeCompare(b.fo) || a.fase.localeCompare(b.fase));
  const sinPrecio = [...new Set(filas.filter(f => !f.precio).map(f => f.codigo))];
  if (sinPrecio.length) avisos.push(sinPrecio.length + ' códigos sin precio en MARA (columna PRECIO/VALOR): valor 0.');
  return { filas, fos: fos.length, avisos, listas: await listasDif_() };
}

/* ====================== TRAZABILIDAD DE PICKING (administradora y asistente) ======================
 *  Quién deja paletas sin HU, quién no corta tarea (1 HU en varias paletas) y quién deja paletas en un viaje que no es el suyo.
 *  Todo sale del cruce por HU y por contenido contra el picking de SAP; cada evento suma puntos (castigo) según pesos editables. */
const PESOS_DEF_ = { PESO_SIN_HU: 3, PESO_NO_CORTO: 2, PESO_OTRO_VIAJE: 2 };
async function pesos_() { const o = {}; for (const k of Object.keys(PESOS_DEF_)) { const raw = String(await cfg_(k) || '').trim().replace(',', '.'); o[k] = raw !== '' && isFinite(Number(raw)) ? Number(raw) : PESOS_DEF_[k]; } return o; }
async function adminTrazabilidad(t, desde, hasta) {
  await adm_(t); desde = String(desde || ''); hasta = String(hasta || desde);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) throw new Error('Indique las fechas (desde / hasta).');
  const est = (await db.q("select fase, fo, f_y_h_fin from estados where estado='CERRADO' and coalesce(fo,'')<>''")).filter(e => { const d = dia_(e.f_y_h_fin); return d && d >= desde && d <= hasta; });
  const finDe = {}; est.forEach(e => { finDe[clean(e.fo)] = finDe[clean(e.fo)] || dia_(e.f_y_h_fin); });
  let fos = Object.keys(finDe); const avisos = [], W = await pesos_(), U = await usuMap_(), ev = [];
  if (fos.length > 60) { avisos.push('Hay ' + fos.length + ' FO en el rango: se analizaron las primeras 60. Acorte las fechas.'); fos = fos.slice(0, 60); }
  for (const fo of fos) {
    let cr; try { cr = await getCruceHU(fo); } catch (e) { avisos.push('FO ' + fo + ': ' + e.message); continue; }
    if (cr.sinPicking) { avisos.push('FO ' + fo + ': no tiene picking cargado, no se puede cruzar por HU.'); continue; }
    const [y, m, d] = finDe[fo].split('-'), fecha = d + '/' + m + '/' + y;
    const mk = (evento, fase, hu, users, pal, bultos, obs, pts) => { const us = String(users || '').split(',')[0].trim().toUpperCase(), L = U[us] || [], R = users ? resp_(users, '', U) : { nombre: '' };
      ev.push({ fecha, fo, fase, hu, pal, evento, picador: R.nombre || '(sin identificar)', usuario: String(users || ''), supervisor: (L[0] && L[0].sup) || '', bultos, puntos: pts, obs }); };
    const tot = p => p.items.reduce((s, i) => s + (Number(i.cant) || 0), 0);
    cr.paletas.forEach(p => {
      if (p.tipo === 'SN') mk('PALETA SIN HU', p.fase, p.huReal || (p.otro ? p.otro.hu : '(no identificado)'), p.users || (p.otro ? p.otro.user : ''), p.pal, tot(p), 'Paleta sin etiqueta' + (p.huReal ? ': HU identificado por contenido' : ': no se pudo identificar el HU'), W.PESO_SIN_HU);
      if (p.otro) mk('HU DE OTRO VIAJE', p.fase, p.otro.hu, p.otro.user, p.pal, tot(p), 'Pertenece a la FO ' + p.otro.fo + ' · fase ' + p.otro.fase, W.PESO_OTRO_VIAJE);
    });
    cr.hus.forEach(h => { if (h.n > 1) mk('NO CORTÓ TAREA', h.fase, h.hu, h.users, h.paletas.join(' + '), cr.paletas.filter(p => h.paletas.indexOf(p.pal) >= 0 && p.fase === h.fase).reduce((s, p) => s + tot(p), 0), '1 HU armado en ' + h.n + ' paletas', W.PESO_NO_CORTO * (h.n - 1)); });
  }
  const R = {}; ev.forEach(e => { const o = R[e.picador] = R[e.picador] || { picador: e.picador, supervisor: e.supervisor, sinHu: 0, noCorto: 0, otroViaje: 0, puntos: 0 };
    if (!o.supervisor) o.supervisor = e.supervisor; if (e.evento === 'PALETA SIN HU') o.sinHu++; else if (e.evento === 'NO CORTÓ TAREA') o.noCorto++; else o.otroViaje++; o.puntos += e.puntos; });
  ev.sort((a, b) => b.puntos - a.puntos || a.picador.localeCompare(b.picador) || a.fo.localeCompare(b.fo));
  return { eventos: ev, resumen: Object.values(R).sort((a, b) => b.puntos - a.puntos), avisos, pesos: W, fos: fos.length };
}

/* ====================== CRUCE EN CACHÉ, ESPACIO Y LIMPIEZA ======================
 *  - El cruce por HU de una FO CERRADA se guarda (tabla cruce_cache) y solo se recalcula si cambian sus registros o las cargas de SAP.
 *  - El picking / entregas de SAP de fases cerradas hace más de N días se borran (lo importante queda: registros, resultados, incidentes y reporte).
 *  - Ajustes muestra cuánto espacio se usa y avisa antes de llenarse. */
async function huellaCruce_(fo) {
  const r = (await db.q('select count(*)::int n, coalesce(sum(cantidad),0)::float s, coalesce(max(ord),0)::bigint m from registros where fo=$1', [String(fo)]))[0];
  return [r.n, r.s, String(r.m), await cfg_('cache_ver')].join('|');
}
async function getCruceHU(fo) {
  fo = clean(fo); let h = '', cerrada = false;
  try {
    const e = (await db.q("select count(*)::int n, count(*) filter (where estado<>'CERRADO')::int ab from estados where fo=$1", [fo]))[0]; cerrada = e.n > 0 && e.ab === 0;
    if (cerrada) { h = await huellaCruce_(fo); const c = (await db.q('select huella, datos from cruce_cache where fo=$1', [fo]))[0]; if (c && c.huella === h) return JSON.parse(c.datos); }
  } catch (e) { h = ''; }
  const R = await calcCruceHU_(fo);
  if (h && cerrada && R && !R.sinPicking) { try { await db.q('insert into cruce_cache (fo, huella, calculado, datos) values ($1,$2,$3,$4) on conflict (fo) do update set huella=excluded.huella, calculado=excluded.calculado, datos=excluded.datos', [fo, h, now(), JSON.stringify(R)]); } catch (e) { /* sin tabla: se calcula siempre */ } }
  return R;
}
const MANT_DEF_ = { RETENCION_SAP_DIAS: 90, RETENCION_REG_DIAS: 365, DB_LIMITE_MB: 500 };
async function mantCfg_() { const o = {}; for (const k of Object.keys(MANT_DEF_)) { const n = Number(String(await cfg_(k) || '').replace(',', '.')); o[k] = isFinite(n) && n > 0 ? n : MANT_DEF_[k]; } return o; }
const hace_ = dias => { const d = new Date(Date.now() - 5 * 3600000 - dias * 86400000); return d.toISOString().slice(0, 10); };
/** Limpieza: soloContar = true solo cuenta lo que se liberaría. Máx. 40 fases por pasada para no demorar. */
async function limpiar_(soloContar) {
  const C = await mantCfg_(), est = await db.q("select fase, f_y_h_fin from estados where estado='CERRADO'"), cS = hace_(C.RETENCION_SAP_DIAS), cR = hace_(C.RETENCION_REG_DIAS);
  const vieja = (e, c) => { const d = dia_(e.f_y_h_fin); return !!d && d < c; };
  const fSap = est.filter(e => vieja(e, cS)).map(e => String(e.fase)), fReg = est.filter(e => vieja(e, cR)).map(e => String(e.fase));
  const cuenta = async (tab, fases) => fases.length ? (await db.q('select count(*)::int n from ' + tab + ' where fase = any($1::text[])', [fases]))[0].n : 0;
  const R = { fasesSap: fSap.length, fasesReg: fReg.length, picking: await cuenta('picking', fSap), entregas: await cuenta('stock_entregas', fSap), registros: await cuenta('registros', fReg), borrado: !soloContar };
  if (!soloContar) {
    const a = fSap.slice(0, 40), b = fReg.slice(0, 40);
    if (a.length) { await db.q('delete from picking where fase = any($1::text[])', [a]); await db.q('delete from stock_entregas where fase = any($1::text[])', [a]); }
    if (b.length) for (const tab of ['registros', 'ajustes', 'comentarios_codigo', 'resultados']) await db.q('delete from ' + tab + ' where fase = any($1::text[])', [b]);
    await db.q("delete from cruce_cache where calculado < $1", [cR]).catch(() => { });
    R.restantes = Math.max(0, fSap.length - a.length) + Math.max(0, fReg.length - b.length);
  }
  return R;
}
/** Se corre sola como máximo una vez al día (la primera persona que abre el día no nota casi nada: son pocas fases por pasada). */
async function mantenimientoDiario_() {
  try { const hoy = hace_(0); if (await cfg_('mant_dia') === hoy) return; await db.q("insert into config(clave,valor) values('mant_dia',$1) on conflict (clave) do update set valor=excluded.valor", [hoy]); await limpiar_(false); } catch (e) { /* no frena la app */ }
}
async function adminAlmacenamiento(t) {
  await soloAdmin_(t); const C = await mantCfg_();
  const tot = (await db.q('select pg_database_size(current_database())::float b'))[0].b;
  const tabs = await db.q("select c.relname t, pg_total_relation_size(c.oid)::float b, c.reltuples::bigint n from pg_class c join pg_namespace s on s.oid=c.relnamespace where c.relkind='r' and s.nspname='public' order by b desc limit 8");
  const L = await limpiar_(true);
  return { mb: Math.round(tot / 1048576 * 10) / 10, limiteMB: C.DB_LIMITE_MB, pct: Math.round(tot / 1048576 / C.DB_LIMITE_MB * 100), cfg: C, tablas: tabs.map(r => ({ tabla: r.t, mb: Math.round(Number(r.b) / 1048576 * 10) / 10, filas: Math.max(0, Number(r.n)) })), pendiente: L };
}
async function almacenamientoSet(t, o) {
  await soloAdmin_(t); o = o || {};
  for (const k of Object.keys(MANT_DEF_)) if (k in o) { const n = Number(String(o[k]).replace(',', '.')); if (!isFinite(n) || n <= 0) throw new Error(k + ' debe ser un número mayor que 0.'); await db.q('insert into config(clave,valor) values($1,$2) on conflict (clave) do update set valor=excluded.valor', [k, String(n)]); }
  return true;
}
async function adminLimpiar(t) { await soloAdmin_(t); return await limpiar_(false); }

/* ====================== API (lo que antes se llamaba con google.script.run) ====================== */
export const API = { getValidadores, getMara, buscarCodigo, getFOs, iniciar, guardarPaleta, getAcumulado, finalizar, reabrirFase, guardarComentario, guardarComCod, finModulado, getCruceHU,
  adminLogin, adminFases, adminSugerirFO, adminAsignarFO, adminCerrar, adminReabrir, adminRegistros, adminGuardarPaleta, adminCargar, adminBorrarFO, adminAjustes, adminFinModulado,
  adminSetLimite, adminTeorico, adminViaje, adminCruce, adminCruceHU, adminComCod, adminConstancia, adminSetDespachador, adminCargarUsuarios, adminAuditoria, adminSyncDrive, adminAsignarEntregas, adminCargasFase, adminFaseDetalle, getListasDif, difListasGet, difListasSet, getDifViaje, guardarDifViaje, adminDifGuardar, adminReporteDif, adminIncidenteDescartar, getSubsanar, guardarSubsanar, guardarFichaSub, getSubsanado, adminTrazabilidad, adminAlmacenamiento, almacenamientoSet, adminLimpiar,
  authEstado, authCrearPrimera, authLogin, authYo, cuentasListar, cuentasGuardar, cuentasLote, cuentasEliminar, platConfigGet, platConfigSet };
