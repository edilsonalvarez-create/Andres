import { obtenerTexto } from "../comun/http.js";
import { parsearRss } from "../comun/rss.js";
import { aOferta, extraerPrecio } from "../comun/normalizar.js";
import { esProductoImportable } from "../comun/filtro.js";

const MAX_OFERTAS = 200;
const URL_FEED = "https://www.dealnews.com/?rss=1";
const ATRIBUCION = "Ofertas vía DealNews (https://www.dealnews.com/)";
const RE_ORIGINAL = /(?:list price|regularly|reg\.?|was)\s*(?:of\s*)?\$\s?([\d,]+(?:\.\d{2})?)/i;
const RE_TIENDA = /\bat\s+([A-Z][\w&'.-]*(?:\s+[A-Z][\w&'.-]*){0,2})/;

function aNumero(s) {
  const n = Number(String(s).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export default {
  id: "dealnews",
  tipo: "ofertas",
  nombre: "DealNews",
  variables: [],
  ttlMin: 30,
  configurada() {
    return true;
  },
  async obtener(ctx) {
    const xml = await obtenerTexto(URL_FEED, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000 });
    const categorias = ctx.valores?.categorias?.tabla;
    const ofertas = [];
    for (const item of parsearRss(xml)) {
      if (ofertas.length >= MAX_OFERTAS) break;
      if (!esProductoImportable(item.titulo)) continue;
      const precioUsd = extraerPrecio(item.titulo) ?? extraerPrecio(item.descripcion);
      if (precioUsd === null) continue;
      const original = RE_ORIGINAL.exec(`${item.titulo} ${item.descripcion}`);
      const tienda = RE_TIENDA.exec(item.titulo);
      const oferta = aOferta(
        {
          titulo: item.titulo,
          precioUsd,
          precioOriginalUsd: original ? aNumero(original[1]) : null,
          tienda: tienda ? tienda[1] : "DealNews",
          url: item.url,
          imagen: item.imagen,
          publicadoEn: item.publicadoEn,
        },
        { fuente: "dealnews", origen: "real", consultadoEn: ctx.consultadoEn, categorias, atribucion: ATRIBUCION },
      );
      if (oferta) ofertas.push(oferta);
    }
    return ofertas;
  },
};
