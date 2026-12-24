// Edge Function `api`: reemplaza a google.script.run. El navegador manda { fn, args } y recibe { ok, result } | { ok:false, error }.
import postgres from 'npm:postgres@3';
import { API, setDB, verificar } from './core.js';

// Funciones que se pueden llamar sin sesión (solo para entrar); todo lo demás exige el token de la plataforma.
const PUBLICAS = new Set(['authEstado', 'authCrearPrimera', 'authLogin']);

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 5, prepare: false, idle_timeout: 20 });
// deno-lint-ignore no-explicit-any
const wrap = (s: any): any => ({ q: (t: string, p: unknown[] = []) => s.unsafe(t, p), tx: (fn: (d: unknown) => unknown) => s.begin((t: unknown) => fn(wrap(t))) });
setDB(wrap(sql));

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const t0 = Date.now();
  try {
    const { fn, args, token } = await req.json();
    if (!Object.prototype.hasOwnProperty.call(API, fn)) throw new Error('Función desconocida: ' + fn);
    if (!PUBLICAS.has(fn)) await verificar(token);
    // deno-lint-ignore no-explicit-any
    const result = await (API as any)[fn](...(Array.isArray(args) ? args : []));
    const ms = Date.now() - t0; if (ms > 1500) console.log('lento', fn, ms + 'ms');
    return json({ ok: true, result: result === undefined ? null : result, ms });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: (e as Error).message || String(e) });
  }
});
