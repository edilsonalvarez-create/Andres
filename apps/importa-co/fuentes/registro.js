import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizarTitulo } from "../compartido/categorias/categorias.js";

const AQUI = dirname(fileURLToPath(import.meta.url));
export const DIR_EJEMPLO = join(AQUI, "..", "data", "ejemplo");

export const RUTAS_ADAPTADORES = [
  "./ofertas/slickdeals.js",
  "./ofertas/dealnews.js",
  "./ofertas/bestbuy.js",
  "./ofertas/ebay.js",
  "./trm/datos-gov.js",
  "./referencia/mercadolibre.js",
];

export async function cargarAdaptadores(rutas = RUTAS_ADAPTADORES) {
  const modulos = await Promise.all(rutas.map((r) => import(r)));
  return modulos.map((m) => m.default);
}

export function claveCache(adaptador, ctx = {}) {
  if (adaptador.tipo === "referencia" && ctx.q) return `${adaptador.id}-${normalizarTitulo(ctx.q)}`;
  return adaptador.id;
}

export function ttlMsDe(adaptador, ctx = {}) {
  const v = ctx.valores?.cache;
  const porTipo = { ofertas: v?.ttlOfertasMin, trm: v?.ttlTrmMin, referencia: v?.ttlReferenciaMin };
  const delTipo = porTipo[adaptador.tipo];
  const min = Number.isFinite(delTipo) && delTipo > 0 ? delTipo : adaptador.ttlMin;
  return Number.isFinite(min) && min > 0 ? min * 60 * 1000 : undefined;
}

export function marcarEjemplo(datos) {
  if (Array.isArray(datos)) return datos.map((d) => ({ ...d, origen: "ejemplo" }));
  if (datos && typeof datos === "object") return { ...datos, origen: "ejemplo" };
  return datos;
}

function leerJson(nombre, dir) {
  try {
    return JSON.parse(readFileSync(join(dir, nombre), "utf8"));
  } catch {
    return null;
  }
}

export function ejemploDe(adaptador, ctx = {}, { dir = DIR_EJEMPLO } = {}) {
  if (adaptador.tipo === "ofertas") {
    const todas = leerJson("ofertas.json", dir);
    if (!Array.isArray(todas)) return null;
    return todas.filter((o) => o.fuente === adaptador.id);
  }
  if (adaptador.tipo === "trm") return leerJson("trm.json", dir);
  if (adaptador.tipo === "referencia") {
    const ref = leerJson("referencia.json", dir);
    const q = normalizarTitulo(ctx.q);
    if (!ref || !Array.isArray(ref.entradas) || !q) return null;
    const palabrasQ = new Set(q.split(" "));
    let entrada = null;
    let mejor = 0;
    for (const e of ref.entradas) {
      const conjuntos = [e.palabras, ...(e.alternativas || [])];
      for (const c of conjuntos) {
        const ps = (c || []).map(normalizarTitulo).join(" ").split(" ").filter(Boolean);
        if (ps.length > mejor && ps.every((p) => palabrasQ.has(p))) {
          mejor = ps.length;
          entrada = e;
        }
      }
    }
    return entrada ? { ...entrada.datos, q: ctx.q } : null;
  }
  return null;
}

export function ocultarSecretos(texto, adaptador, env = {}) {
  let t = String(texto ?? "");
  for (const v of [...(adaptador?.variables ?? []), ...(adaptador?.variablesOpcionales ?? [])]) {
    const valor = env?.[v];
    if (typeof valor !== "string" || valor.length < 1) continue;
    for (const forma of new Set([valor, valor.trim(), encodeURIComponent(valor)])) {
      if (forma) t = t.split(forma).join("***");
    }
  }
  return t.replace(/\b(api[_-]?key|apikey|access[_-]?token|token|client[_-]?secret|secret|password)=[^&\s"']+/gi, "$1=***");
}

export async function obtenerConRespaldo(adaptador, ctx, { cache, ejemplo } = {}) {
  const env = ctx?.env ?? {};
  const clave = claveCache(adaptador, ctx);
  const ttl = ttlMsDe(adaptador, ctx);
  const sinRed = env.IMPORTA_SIN_RED === "1";

  if (!sinRed) {
    const vigente = cache?.leer(clave, ttl);
    if (vigente?.vigente) {
      return { datos: vigente.datos, estado: "ok", origen: "real", mensaje: null };
    }
  }

  let estado;
  let mensaje;
  if (!adaptador.configurada(env)) {
    estado = "no configurada";
    mensaje = "Faltan variables de entorno";
  } else if (sinRed) {
    estado = "sin red";
    mensaje = "Modo sin red (IMPORTA_SIN_RED=1)";
  } else {
    try {
      const datos = await adaptador.obtener(ctx);
      if (datos?.origen === "ejemplo" || (Array.isArray(datos) && datos.some((d) => d?.origen === "ejemplo"))) {
        throw new Error("El adaptador devolvió datos de ejemplo");
      }
      cache?.escribir(clave, datos);
      return { datos, estado: "ok", origen: "real", mensaje: null };
    } catch (e) {
      estado = "error";
      mensaje = ocultarSecretos(e instanceof Error ? e.message : String(e), adaptador, env);
    }
  }

  const vencida = sinRed ? null : cache?.leer(clave, ttl);
  if (vencida) {
    return { datos: vencida.datos, estado, origen: "real", mensaje };
  }

  const crudo = typeof ejemplo === "function" ? ejemplo(adaptador, ctx) : ejemplo;
  if (crudo === undefined || crudo === null) {
    return { datos: null, estado, origen: "ninguno", mensaje };
  }
  return { datos: marcarEjemplo(crudo), estado, origen: "ejemplo", mensaje };
}
export { hostPermitido as hostConImagen, imagenDePagina } from "./imagenes/pagina.js";
export { tiendaPermitida, productoDeLink, TIENDAS } from "./cotizacion/producto.js";
export { productoDeFoto, ErrorFoto, TIPOS_IMAGEN, MAX_IMAGEN_BYTES } from "./cotizacion/foto.js";
export { buscarPrecios, ErrorBusqueda } from "./cotizacion/buscar.js";
