import { ok, error } from "../respuestas.js";
import { trm } from "./trm.js";
import { investigarPreciosColombia } from "../../fuentes/referencia/ia-colombia.js";
import { claveOferta, VIGENCIA_OFERTA_MS } from "./buscar-precio.js";

const DIA_MS = 24 * 60 * 60 * 1000;
const VIGENCIA_MS = 7 * DIA_MS;
const RE_ID = /^[a-z0-9-]{2,30}:[a-f0-9]{6,40}$/i;

function config(valores) {
  const c = valores?.referenciaIa ?? {};
  const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
  return { porLote: num(c.porLote, 3), porDia: num(c.maxDia, 200), busquedas: num(c.maxBusquedas, 6) };
}

export function crearCupoDiario(ahora = () => Date.now()) {
  let dia = { inicio: ahora(), n: 0 };
  return {
    tomar(n, max) {
      const t = ahora();
      if (t - dia.inicio > DIA_MS) dia = { inicio: t, n: 0 };
      const libres = Math.max(0, max - dia.n);
      const dados = Math.min(n, libres);
      dia.n += dados;
      return dados;
    },
  };
}

async function ofertasPorId(app) {
  const adaptadores = (await app.listarAdaptadores()).filter((a) => a.tipo === "ofertas");
  const resultados = await Promise.allSettled(adaptadores.map((a) => app.consultar(a)));
  const mapa = new Map();
  for (const r of resultados) {
    if (r.status !== "fulfilled" || !Array.isArray(r.value.datos)) continue;
    for (const o of r.value.datos) if (o?.id) mapa.set(o.id, o);
  }
  return mapa;
}

export async function referenciaIa(app, params, cupo) {
  const apiKey = app.env.ANTHROPIC_API_KEY;
  if (typeof apiKey !== "string" || !apiKey.trim()) return ok({ disponible: false, resultados: {} });
  const cfg = config(app.valores);
  const ids = [...new Set(String(params.get("ids") ?? "").split(",").map((x) => x.trim()).filter((x) => RE_ID.test(x)))];
  if (!ids.length) return error(400, "ids_invalidos", "Indique entre 1 y " + cfg.porLote + " ofertas");
  if (ids.length > cfg.porLote) return error(400, "demasiados_ids", `Máximo ${cfg.porLote} ofertas por consulta`);

  const resultados = {};
  const pendientes = [];
  for (const id of ids) {
    const g = app.cache.leer(`refia\u0000${id}`, VIGENCIA_MS);
    if (g?.vigente) resultados[id] = { ...g.datos, desdeCache: true };
    else pendientes.push(id);
  }
  if (pendientes.length) {
    const mapa = await ofertasPorId(app);
    for (const id of pendientes) {
      if (mapa.has(id)) continue;
      const g = app.cache.leer(claveOferta(id), VIGENCIA_OFERTA_MS);
      if (g?.vigente && g.datos?.id === id) mapa.set(id, g.datos);
    }
    const items = pendientes.map((id) => mapa.get(id)).filter((o) => o && o.precioUsd > 0 && o.titulo);
    for (const id of pendientes) if (!mapa.has(id)) resultados[id] = { encontrado: false, motivo: "oferta_no_disponible" };
    const permitidos = cupo.tomar(items.length, cfg.porDia);
    for (const o of items.slice(permitidos)) resultados[o.id] = { encontrado: false, motivo: "limite_diario" };
    const lote = items.slice(0, permitidos);
    if (lote.length) {
      const rTrm = await trm(app);
      const tasa = rTrm.status === 200 ? rTrm.cuerpo?.valor : null;
      try {
        const r = await investigarPreciosColombia({ items: lote, apiKey, fetch: app.fetch, trm: tasa, maxBusquedas: Math.min(cfg.busquedas, 3 * lote.length) });
        const en = app.ahora().toISOString();
        for (const o of lote) {
          const datos = { ...r.resultados[o.id], consultadoEn: en };
          resultados[o.id] = datos;
          app.cache.escribir(`refia\u0000${o.id}`, datos);
        }
      } catch (e) {
        console.error(`Referencia IA: fallo del servicio (${e?.status ?? e?.name ?? "desconocido"})`);
        for (const o of lote) resultados[o.id] = { encontrado: false, motivo: "servicio_no_responde" };
      }
    }
  }
  return ok({ disponible: true, resultados });
}
