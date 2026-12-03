import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cargarAdaptadores, ejemploDe, obtenerConRespaldo } from "../fuentes/registro.js";
import { crearCache } from "../fuentes/comun/cache.js";
import { resolverValores } from "../compartido/parametros/parametros.js";

const AQUI = dirname(fileURLToPath(import.meta.url));
export const RAIZ = join(AQUI, "..");

export function crearContexto({ env = {}, fetch: fetchInyectado, dirCache, ahora = () => new Date() } = {}) {
  const config = JSON.parse(readFileSync(join(RAIZ, "config", "parametros.default.json"), "utf8"));
  const valores = resolverValores(config);
  const cache = crearCache({ dir: dirCache ?? join(RAIZ, "data", "cache") });
  let adaptadores = null;
  const ultimos = new Map();

  async function listarAdaptadores() {
    if (!adaptadores) adaptadores = cargarAdaptadores();
    return adaptadores;
  }

  const enVuelo = new Map();
  const MAX_SALIENTES = 4;
  let activos = 0;
  const esperando = [];

  async function conSemaforo(fn) {
    if (activos >= MAX_SALIENTES) await new Promise((r) => esperando.push(r));
    activos++;
    try {
      return await fn();
    } finally {
      activos--;
      esperando.shift()?.();
    }
  }

  function consultar(adaptador, extra = {}) {
    const clave = extra.q ? `${adaptador.id}\u0000${String(extra.q).toLowerCase()}` : adaptador.id;
    if (enVuelo.has(clave)) return enVuelo.get(clave);
    const p = conSemaforo(() => consultarSinDedupe(adaptador, extra)).finally(() => enVuelo.delete(clave));
    enVuelo.set(clave, p);
    return p;
  }

  async function consultarSinDedupe(adaptador, extra) {
    const consultadoEn = ahora().toISOString();
    const ctx = {
      fetch: fetchInyectado ?? globalThis.fetch,
      env,
      signal: AbortSignal.timeout(20000),
      valores,
      consultadoEn,
      ...extra,
    };
    const r = await obtenerConRespaldo(adaptador, ctx, { cache, ejemplo: ejemploDe });
    if (!extra.q) ultimos.set(adaptador.id, { estado: r.estado, origen: r.origen, mensaje: r.mensaje, en: consultadoEn });
    return { ...r, consultadoEn };
  }

  return { env, config, valores, cache, ultimos, ahora, listarAdaptadores, consultar };
}
