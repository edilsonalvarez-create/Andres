import { TIENDAS, tiendaPermitida, nombreTienda } from "./producto.js";

const URL_API = "https://api.anthropic.com/v1/messages";
const MODELO_DEFECTO = "claude-opus-5-5";
const TIMEOUT_MS = 55000;
const MAX_CONTINUACIONES = 2;
const EXCLUIDAS = new Set(["a.co", "amzn.to", "slickdeals.net", "dealnews.com"]);
export const DOMINIOS_BUSQUEDA = TIENDAS.filter((d) => !EXCLUIDAS.has(d));

const ESQUEMA = {
  type: "object",
  properties: {
    nombre_busqueda: { type: "string" },
    ofertas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          tienda: { type: "string" },
          titulo: { type: "string" },
          precio_usd: { type: "number" },
          url: { type: "string" },
          nuevo: { type: "boolean" },
          mismo_producto: { type: "boolean" },
        },
        required: ["tienda", "titulo", "precio_usd", "url", "nuevo", "mismo_producto"],
        additionalProperties: false,
      },
    },
  },
  required: ["nombre_busqueda", "ofertas"],
  additionalProperties: false,
};

const INSTRUCCIONES = [
  "Eres un buscador de precios para un importador que trae productos de tiendas de Estados Unidos a Colombia.",
  "Primero convierte el nombre recibido al nombre comercial con el que se vende en Estados Unidos, en inglés y sin errores de escritura (por ejemplo \"Consola Switch 2 Bunlde + Mario Kart World Negro\" pasa a \"Nintendo Switch 2 + Mario Kart World Bundle\"). Guárdalo en nombre_busqueda y busca con ese nombre.",
  "Reporta en ofertas el precio actual de venta en USD de cada tienda donde aparezca el producto en los resultados de búsqueda.",
  "Usa solo precios que aparezcan en los resultados: nunca los estimes ni los inventes. No uses precios tachados, precios anteriores, cuotas, precios de membresía ni rangos \"desde\" de vendedores terceros.",
  "nuevo=false si es usado, reacondicionado o de caja abierta. mismo_producto=false si es otra versión, otro tamaño, otro bundle, un accesorio o un producto distinto.",
  "url debe ser la página del producto en la tienda, tal como aparece en los resultados.",
  "Si no encuentras precios confiables, devuelve ofertas vacío.",
].join("\n");

export class ErrorBusqueda extends Error {
  constructor(codigo, mensaje) {
    super(mensaje);
    this.codigo = codigo;
  }
}

function limpiarUrl(v) {
  try {
    const u = new URL(String(v).replace(/&amp;/g, "&"));
    if (u.protocol !== "https:") return null;
    for (const p of [...u.searchParams.keys()]) if (/^(utm_|aff|ref|tag|clickid|irclick)/i.test(p)) u.searchParams.delete(p);
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

export function normalizarOfertas(datos, maximo = 5) {
  const vistas = new Set();
  const ofertas = [];
  for (const o of Array.isArray(datos?.ofertas) ? datos.ofertas : []) {
    if (!o || o.nuevo !== true || o.mismo_producto !== true) continue;
    const precio = typeof o.precio_usd === "number" && Number.isFinite(o.precio_usd) && o.precio_usd > 0 && o.precio_usd < 100000
      ? Math.round(o.precio_usd * 100) / 100 : null;
    const url = limpiarUrl(o.url);
    if (!precio || !url || !tiendaPermitida(url)) continue;
    const clave = url.split("?")[0];
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    ofertas.push({
      tienda: nombreTienda(url) || String(o.tienda ?? "").slice(0, 40),
      titulo: String(o.titulo ?? "").trim().slice(0, 200),
      precioUsd: precio,
      url,
    });
  }
  ofertas.sort((a, b) => a.precioUsd - b.precioUsd);
  const porTienda = new Set();
  const unicas = ofertas.filter((o) => {
    const k = o.tienda.toLowerCase();
    if (porTienda.has(k)) return false;
    porTienda.add(k);
    return true;
  });
  const nombre = typeof datos?.nombre_busqueda === "string" ? datos.nombre_busqueda.trim().slice(0, 200) : "";
  return { nombreBusqueda: nombre || null, ofertas: unicas.slice(0, maximo) };
}

async function llamar({ cuerpo, apiKey, fetch, signal }) {
  let r;
  try {
    r = await fetch(URL_API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify(cuerpo),
      signal,
    });
  } catch (e) {
    throw new ErrorBusqueda("ia_no_responde", `El buscador de precios no respondió (${e?.name ?? "error"})`);
  }
  if (r.status === 401 || r.status === 403) throw new ErrorBusqueda("ia_clave_invalida", "Clave del buscador inválida");
  if (r.status === 429 || r.status === 529) throw new ErrorBusqueda("ia_ocupada", "Buscador de precios ocupado");
  if (!r.ok) throw new ErrorBusqueda("ia_no_responde", `Buscador de precios respondió ${r.status}`);
  return r.json();
}

export async function buscarPrecios({ nombre, apiKey, modelo, fetch, signal }) {
  if (!apiKey) throw new ErrorBusqueda("sin_clave", "Búsqueda de precios no configurada");
  const texto = String(nombre ?? "").trim().slice(0, 300);
  if (texto.length < 3) throw new ErrorBusqueda("nombre_invalido", "Falta el nombre del producto");
  const control = AbortSignal.timeout(TIMEOUT_MS);
  const senal = signal ? AbortSignal.any([signal, control]) : control;
  const cuerpo = {
    model: modelo || MODELO_DEFECTO,
    max_tokens: 8000,
    output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
    fallbacks: "default",
    tools: [{
      type: "web_search_20260209",
      name: "web_search",
      max_uses: 4,
      allowed_domains: DOMINIOS_BUSQUEDA,
      user_location: { type: "approximate", country: "US" },
    }],
    system: INSTRUCCIONES,
    messages: [{ role: "user", content: `Producto: ${texto}` }],
  };
  let msg = await llamar({ cuerpo, apiKey, fetch, signal: senal });
  for (let i = 0; i < MAX_CONTINUACIONES && msg.stop_reason === "pause_turn"; i++) {
    cuerpo.messages = [...cuerpo.messages.slice(0, 1), { role: "assistant", content: msg.content }];
    msg = await llamar({ cuerpo, apiKey, fetch, signal: senal });
  }
  if (msg.stop_reason === "refusal" || msg.stop_reason === "pause_turn") throw new ErrorBusqueda("ia_sin_datos", "No se pudo completar la búsqueda");
  const bloque = (msg.content ?? []).filter((b) => b.type === "text").at(-1);
  let datos;
  try {
    datos = JSON.parse(bloque?.text ?? "");
  } catch {
    throw new ErrorBusqueda("ia_sin_datos", "Respuesta sin precios");
  }
  return normalizarOfertas(datos);
}
