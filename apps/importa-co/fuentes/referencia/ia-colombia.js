import { consultarConHerramienta, urlHttpSegura } from "../comun/claude.js";

export const DOMINIOS_CO = [
  "mercadolibre.com.co", "falabella.com.co", "exito.com", "alkosto.com", "ktronix.com",
  "homecenter.com.co", "olimpica.com", "panamericana.com.co", "tiendasjumbo.co", "dafiti.com.co",
];

const SISTEMA = `Eres analista de precios para un importador colombiano. Para cada producto de la lista (vendido hoy en EE. UU.), averigua a qué precio se vende NUEVO hoy en Colombia, en pesos colombianos (COP), en tiendas colombianas.
Reglas:
- Busca el mismo producto (marca y modelo). Si no existe en Colombia, puedes usar el equivalente más cercano de la misma marca y gama, y marcarlo como "similar".
- Usa precios de producto nuevo vendido en Colombia. Ignora usados, reacondicionados, repuestos y accesorios del producto.
- Si hay varias publicaciones, usa un precio típico (la mediana de las que veas), no el más bajo atípico.
- Da la URL de la publicación o página de la que sale el precio.
- Si no encuentras un precio confiable, marca encontrado=false. Nunca inventes precios ni URLs.
Al terminar, llama una sola vez a entregar_referencias con un resultado por cada id recibido.`;

const HERRAMIENTA = {
  name: "entregar_referencias",
  description: "Entrega el precio de venta en Colombia de cada producto recibido.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["resultados"],
    properties: {
      resultados: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "encontrado", "precioCop", "comparable", "fuente", "url", "productoEncontrado", "publicaciones"],
          properties: {
            id: { type: "string" },
            encontrado: { type: "boolean" },
            precioCop: { type: ["number", "null"], description: "Precio típico de venta en Colombia, en COP" },
            comparable: { type: "string", enum: ["mismo", "similar", "ninguno"] },
            fuente: { type: ["string", "null"], description: "Tienda colombiana de donde sale el precio" },
            url: { type: ["string", "null"] },
            productoEncontrado: { type: ["string", "null"], description: "Nombre del producto encontrado en Colombia" },
            publicaciones: { type: "integer", description: "Cuántas publicaciones o tiendas se compararon" },
          },
        },
      },
    },
  },
};

function normalizarItem(r, precioUsd, trm) {
  const precio = Number(r?.precioCop);
  const url = urlHttpSegura(r?.url);
  const host = url ? new URL(url).hostname.replace(/^www\./, "") : null;
  const dominioValido = host ? DOMINIOS_CO.some((d) => host === d || host.endsWith(`.${d}`)) : false;
  const piso = Number.isFinite(trm) && precioUsd > 0 ? precioUsd * trm * 0.3 : 1000;
  const valido = r?.encontrado === true && r?.comparable !== "ninguno" && Number.isFinite(precio) && precio >= piso && precio < 200_000_000 && dominioValido;
  return {
    encontrado: valido,
    precioCop: valido ? Math.round(precio) : null,
    comparable: valido ? r.comparable : "ninguno",
    fuente: valido && typeof r.fuente === "string" ? r.fuente.slice(0, 60) : null,
    url: valido ? url : null,
    productoEncontrado: valido && typeof r.productoEncontrado === "string" ? r.productoEncontrado.slice(0, 200) : null,
    publicaciones: valido && Number.isInteger(r.publicaciones) && r.publicaciones > 0 ? Math.min(r.publicaciones, 99) : null,
  };
}

export async function investigarPreciosColombia({ items, apiKey, fetch, trm, maxBusquedas = 8, effort = "low" }) {
  const lista = items.map((o) => ({ id: o.id, producto: o.titulo.slice(0, 200), precioUsdEnEEUU: o.precioUsd }));
  const r = await consultarConHerramienta({
    apiKey, fetch, effort,
    sistema: SISTEMA,
    contenido: [{ type: "text", text: `Productos (JSON):\n${JSON.stringify(lista)}` }],
    herramienta: HERRAMIENTA,
    busqueda: { max_uses: maxBusquedas, allowed_domains: DOMINIOS_CO, user_location: { type: "approximate", country: "CO" } },
  });
  const salida = {};
  const resultados = Array.isArray(r.entrada?.resultados) ? r.entrada.resultados : [];
  for (const o of items) {
    const encontrado = resultados.find((x) => x?.id === o.id);
    salida[o.id] = normalizarItem(encontrado, o.precioUsd, trm);
  }
  return { estado: r.estado, resultados: salida, uso: r.uso };
}
