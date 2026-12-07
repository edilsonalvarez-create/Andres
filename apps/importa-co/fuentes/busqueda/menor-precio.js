// Buscador de menor precio en EE. UU.: el vendedor escribe un producto ("Jordan 1 Retro High")
// y la IA, con búsqueda web limitada a tiendas de EE. UU. (de descuento y grandes cadenas),
// devuelve las publicaciones de producto NUEVO ordenadas de menor a mayor precio.
import { consultarConHerramienta, urlHttpSegura } from "../comun/claude.js";

// Tiendas de descuento primero (outlets y "off-price"), luego cadenas grandes y tiendas de marca.
export const TIENDAS_BUSQUEDA = [
  "6pm.com", "zappos.com", "nordstromrack.com", "saksoff5th.com", "dsw.com", "famousfootwear.com",
  "shoecarnival.com", "rackroomshoes.com", "tjmaxx.tjx.com", "marshalls.com", "burlington.com", "ross-simons.com",
  "footlocker.com", "champssports.com", "finishline.com", "jdsports.com", "hibbett.com", "dickssportinggoods.com", "academy.com",
  "nike.com", "adidas.com", "newbalance.com", "puma.com", "underarmour.com",
  "macys.com", "nordstrom.com", "kohls.com", "jcpenney.com",
  "amazon.com", "walmart.com", "target.com", "costco.com", "bestbuy.com", "newegg.com", "bhphotovideo.com",
  "sephora.com", "ulta.com", "homedepot.com", "lowes.com",
];

const NOMBRES = {
  "6pm.com": "6PM", "tjmaxx.tjx.com": "TJ Maxx", "nordstromrack.com": "Nordstrom Rack", "saksoff5th.com": "Saks Off 5th",
  "dsw.com": "DSW", "jdsports.com": "JD Sports", "bhphotovideo.com": "B&H", "jcpenney.com": "JCPenney", "bestbuy.com": "Best Buy",
};

export function tiendaDeBusqueda(url) {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return TIENDAS_BUSQUEDA.find((d) => h === d || h.endsWith(`.${d}`)) ?? null;
  } catch {
    return null;
  }
}

export function nombreDeTienda(dominio) {
  if (!dominio) return null;
  if (NOMBRES[dominio]) return NOMBRES[dominio];
  const raiz = dominio.split(".")[0];
  return raiz.charAt(0).toUpperCase() + raiz.slice(1);
}

const SISTEMA = `Eres el comprador de un importador colombiano. Te dan el nombre de un producto y debes encontrar dónde se vende más barato HOY en tiendas de EE. UU., nuevo.
Reglas:
- Revisa primero las tiendas de descuento (6PM, Zappos, Nordstrom Rack, Saks Off 5th, DSW, TJ Maxx, Marshalls, Famous Footwear, Shoe Carnival) y luego las cadenas grandes y la tienda oficial de la marca.
- Solo producto NUEVO. Descarta usados, reacondicionados, reventa (StockX, GOAT, eBay de particulares), réplicas y precios de otros países.
- Toma el precio de venta actual en USD, sin impuestos ni envío. Si la página muestra un precio anterior tachado, repórtalo como precioOriginalUsd.
- Usa la URL directa de la página del producto en la tienda (no de un buscador, de una categoría ni de un agregador).
- Marca coincidencia "exacto" si es el mismo modelo pedido y "similar" si es una variante cercana (otro color o versión del mismo modelo).
- Entrega hasta 8 publicaciones, de distintas tiendas cuando se pueda. Nunca inventes precios ni URLs; si no encuentras nada confiable, entrega la lista vacía.
Al terminar llama una sola vez a entregar_precios.`;

const HERRAMIENTA = {
  name: "entregar_precios",
  description: "Entrega las publicaciones encontradas del producto en tiendas de EE. UU., con su precio actual.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["resultados", "nota"],
    properties: {
      resultados: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["titulo", "tienda", "precioUsd", "precioOriginalUsd", "url", "imagen", "coincidencia", "detalle"],
          properties: {
            titulo: { type: "string", description: "Nombre del producto como aparece en la tienda" },
            tienda: { type: "string" },
            precioUsd: { type: "number", description: "Precio actual en USD, sin impuestos ni envío" },
            precioOriginalUsd: { type: ["number", "null"], description: "Precio anterior tachado, si la página lo muestra" },
            url: { type: "string", description: "URL directa de la página del producto" },
            imagen: { type: ["string", "null"], description: "URL https de la foto del producto, si la conoces" },
            coincidencia: { type: "string", enum: ["exacto", "similar"] },
            detalle: { type: ["string", "null"], description: "Dato útil corto: tallas o colores disponibles, si es oferta limitada" },
          },
        },
      },
      nota: { type: "string", description: "Una frase en español sobre lo encontrado o lo que faltó" },
    },
  },
};

const texto = (v, max) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);

function precio(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 20000 ? Math.round(n * 100) / 100 : null;
}

function imagenHttps(v) {
  const u = urlHttpSegura(v);
  return u && u.startsWith("https://") ? u : null;
}

// Valida y ordena lo que entregó la IA: solo tiendas de la lista, precios plausibles,
// sin URLs repetidas; de menor a mayor precio (los "exacto" ganan en empate).
export function normalizarResultados(entrada) {
  const crudos = Array.isArray(entrada?.resultados) ? entrada.resultados : [];
  const vistos = new Set();
  const salida = [];
  for (const r of crudos) {
    const url = urlHttpSegura(r?.url);
    const dominio = url ? tiendaDeBusqueda(url) : null;
    const precioUsd = precio(r?.precioUsd);
    const titulo = texto(r?.titulo, 200);
    if (!url || !dominio || precioUsd === null || !titulo) continue;
    const clave = url.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    const original = precio(r?.precioOriginalUsd);
    salida.push({
      titulo,
      tienda: nombreDeTienda(dominio),
      dominio,
      precioUsd,
      precioOriginalUsd: original !== null && original > precioUsd ? original : null,
      url,
      imagen: imagenHttps(r?.imagen),
      coincidencia: r?.coincidencia === "similar" ? "similar" : "exacto",
      detalle: texto(r?.detalle, 160),
    });
  }
  salida.sort((a, b) => a.precioUsd - b.precioUsd || (a.coincidencia === "exacto" ? -1 : 1) - (b.coincidencia === "exacto" ? -1 : 1));
  return salida.slice(0, 8);
}

export async function buscarMenorPrecio({ consulta, apiKey, fetch, maxBusquedas = 5, effort = "low", consultar = consultarConHerramienta }) {
  const r = await consultar({
    apiKey, fetch, effort,
    sistema: SISTEMA,
    contenido: [{ type: "text", text: `Producto a buscar: ${consulta}` }],
    herramienta: HERRAMIENTA,
    busqueda: { max_uses: maxBusquedas, allowed_domains: TIENDAS_BUSQUEDA, user_location: { type: "approximate", country: "US" } },
    timeoutMs: 42_000,
  });
  return {
    estado: r.estado,
    resultados: r.estado === "ok" ? normalizarResultados(r.entrada) : [],
    nota: r.estado === "ok" ? texto(r.entrada?.nota, 300) : null,
    uso: r.uso,
  };
}
