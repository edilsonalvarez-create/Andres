import { ok, error } from "../respuestas.js";
import { buscarMenorPrecio } from "../../fuentes/busqueda/menor-precio.js";
import { productoDeLink, tiendaPermitida } from "../../fuentes/cotizacion/producto.js";
import { aOferta } from "../../fuentes/comun/normalizar.js";

const HORA_MS = 60 * 60 * 1000;
export const VIGENCIA_MS = 6 * HORA_MS;
// Cuánto tiempo el investigador de precios en Colombia (referencia-ia) puede encontrar
// una oferta que salió de esta búsqueda.
export const VIGENCIA_OFERTA_MS = 7 * 24 * HORA_MS;
export const FUENTE = "busqueda";
const VERIFICAR = 3;

function config(valores) {
  const c = valores?.busquedaPrecio ?? {};
  const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
  return { porDia: num(c.maxDia, 60), busquedas: num(c.maxBusquedas, 5) };
}

export function normalizarConsulta(q) {
  return String(q ?? "").normalize("NFKC").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export const claveOferta = (id) => `busq-oferta\u0000${id}`;

async function verificar(app, r) {
  if (!tiendaPermitida(r.url)) return r;
  try {
    const p = await app.conLimite(() => productoDeLink(r.url, { fetch: app.fetch, signal: AbortSignal.timeout(6000) }));
    if (!p || p.bloqueado || !(p.precioUsd > 0)) return r;
    return { ...r, precioUsd: p.precioUsd, imagen: r.imagen ?? p.imagen ?? null, precioVerificado: true };
  } catch {
    return r;
  }
}

export async function buscarPrecio(app, params, cupo) {
  const apiKey = app.env.ANTHROPIC_API_KEY;
  if (typeof apiKey !== "string" || !apiKey.trim()) return ok({ disponible: false, ofertas: [] });
  const consulta = normalizarConsulta(params.get("q"));
  if (consulta.length < 3) return error(400, "consulta_invalida", "Escriba el producto a buscar (mínimo 3 caracteres)");

  const clave = `busq\u0000${consulta.toLowerCase()}`;
  const guardado = app.cache.leer(clave, VIGENCIA_MS);
  if (guardado?.vigente) return ok({ ...guardado.datos, desdeCache: true });

  const cfg = config(app.valores);
  if (cupo.tomar(1, cfg.porDia) < 1) return ok({ disponible: true, consulta, ofertas: [], motivo: "limite_diario" });

  let r;
  try {
    r = await buscarMenorPrecio({ consulta, apiKey, fetch: app.fetch, maxBusquedas: cfg.busquedas });
  } catch (e) {
    console.error(`Buscar precio: fallo del servicio (${e?.status ?? e?.name ?? "desconocido"})`);
    return ok({ disponible: true, consulta, ofertas: [], motivo: "servicio_no_responde" });
  }

  const encontrados = r.resultados;
  const verificados = await Promise.all(encontrados.slice(0, VERIFICAR).map((x) => verificar(app, x)));
  const lista = [...verificados, ...encontrados.slice(VERIFICAR)].sort((a, b) => a.precioUsd - b.precioUsd);

  const consultadoEn = app.ahora().toISOString();
  const categorias = app.valores?.categorias?.tabla ?? [];
  const ofertas = [];
  for (const x of lista) {
    const o = aOferta(x, { fuente: FUENTE, consultadoEn, categorias });
    if (!o) continue;
    const extra = { ...o, coincidencia: x.coincidencia, detalle: x.detalle, precioVerificado: Boolean(x.precioVerificado), consulta };
    ofertas.push(extra);
    app.cache.escribir(claveOferta(o.id), extra);
  }
  const datos = {
    disponible: true,
    consulta,
    ofertas,
    menorId: ofertas[0]?.id ?? null,
    nota: r.nota,
    motivo: r.estado !== "ok" ? r.estado : ofertas.length ? null : "sin_resultados",
    consultadoEn,
  };
  if (r.estado === "ok") app.cache.escribir(clave, datos);
  return ok(datos);
}
