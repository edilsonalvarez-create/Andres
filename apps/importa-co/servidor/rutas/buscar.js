import { ok, error } from "../respuestas.js";
import { buscarPrecios, ErrorBusqueda } from "../../fuentes/registro.js";
import { crearLimitador, fotoDisponible, claveApi } from "./foto.js";

const TTL_MS = 12 * 60 * 60 * 1000;

function entero(v, defecto) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : defecto;
}

const limitadores = new WeakMap();

function limitadorDe(app) {
  if (!limitadores.has(app)) {
    limitadores.set(app, crearLimitador({ porIpHora: entero(app.env.BUSQUEDA_MAX_HORA_IP, 10), porDia: entero(app.env.BUSQUEDA_MAX_DIA, 150) }));
  }
  return limitadores.get(app);
}

export function normalizarNombre(v) {
  return String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 300);
}

export async function buscarPrecioUsa(app, cuerpo, { ip = "?" } = {}) {
  if (!fotoDisponible(app)) return ok({ motivo: "sin_clave" });
  const nombre = normalizarNombre(cuerpo?.nombre);
  if (nombre.length < 3) return error(400, "nombre_invalido", "Escribe el nombre del producto");
  const clave = `busqueda\u0000${nombre.toLowerCase()}`;
  const guardado = app.cache.leer(clave, TTL_MS);
  if (guardado?.vigente) return ok(guardado.datos);
  const limite = limitadorDe(app)(ip);
  if (limite) return ok({ motivo: limite });
  try {
    const datos = await buscarPrecios({ nombre, apiKey: claveApi(app), modelo: app.env.ANTHROPIC_MODEL_BUSQUEDA || app.env.ANTHROPIC_MODEL, fetch: app.fetch });
    const respuesta = { ...datos, consultado: app.ahora ? app.ahora().toISOString() : new Date().toISOString() };
    if (datos.ofertas.length) app.cache.escribir(clave, respuesta);
    return ok(respuesta);
  } catch (e) {
    const motivo = e instanceof ErrorBusqueda ? e.codigo : "ia_no_responde";
    console.error(`Búsqueda de precios falló (${motivo}): ${e instanceof ErrorBusqueda ? e.message : e?.name ?? "error"}`);
    return ok({ motivo });
  }
}
