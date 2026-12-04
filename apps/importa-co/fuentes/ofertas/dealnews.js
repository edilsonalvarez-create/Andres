import { obtenerTexto } from "../comun/http.js";
import { parsearRss, decodificarEntidades } from "../comun/rss.js";
import { aOferta, extraerPrecio } from "../comun/normalizar.js";
import { esProductoImportable } from "../comun/filtro.js";
import { analizarDescuento, esOfertaDeProducto } from "../comun/descuento.js";

const MAX_OFERTAS = 400;
const BASE = "https://www.dealnews.com";
const ATRIBUCION = "Ofertas vía DealNews (https://www.dealnews.com/)";
const TIENDAS = ["Amazon", "Walmart", "Best Buy", "Target", "Lowe's", "Home Depot", "eBay", "Woot", "Joe's New Balance Outlet", "Kohl's", "Macy's", "Nike", "adidas", "Newegg", "B&H", "Costco", "Sam's Club", "Dell", "Lenovo", "HP", "Samsung", "Apple", "Wayfair", "Old Navy", "Gap", "J.Crew", "Levi's", "Under Armour", "Reebok", "Puma", "Columbia", "REI", "Dick's Sporting Goods", "Ulta", "Sephora", "lululemon", "Crocs", "Skechers", "Office Depot", "Staples", "GameStop", "Adorama", "Belk", "JCPenney", "Nordstrom Rack", "Zappos"];
const RE_TIENDA = new RegExp(`\\b(?:at|from|via)\\s+(${TIENDAS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i");

export function clave(url) {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}`.toLowerCase();
  } catch {
    return String(url);
  }
}

function tiendaDe(...textos) {
  for (const t of textos) {
    const m = RE_TIENDA.exec(t);
    if (m) return TIENDAS.find((x) => x.toLowerCase() === m[1].toLowerCase()) ?? m[1];
  }
  return null;
}

export const FEEDS = [
  { ruta: "/?rss=1", segmento: null },
  { ruta: "/c142/Electronics/?rss=1", segmento: "tecnologia" },
  { ruta: "/c39/Computers/?rss=1", segmento: "tecnologia" },
  { ruta: "/c202/Clothing-Accessories/?rss=1", segmento: "moda" },
  { ruta: "/c196/Home-Garden/?rss=1", segmento: "hogar" },
  { ruta: "/c756/Health-Beauty/?rss=1", segmento: "belleza" },
  { ruta: "/c41/Sports-Fitness/?rss=1", segmento: "deportes" },
  { ruta: "/c186/Toys-Hobbies/?rss=1", segmento: "juguetes" },
];

export function resumenDe(html) {
  const s = String(html ?? "");
  const attr = /class="snippet[^"]*"\s+title="([^"]{0,4000})"/i.exec(s);
  const cuerpo = s.replace(/<[^>]{0,2000}>/g, " ");
  return decodificarEntidades(`${attr ? attr[1] : ""} ${cuerpo}`).replace(/\s+/g, " ").trim();
}

export function itemAOferta(item, { segmento = null, ctx = {} } = {}) {
  if (!esProductoImportable(item.titulo)) return null;
  const resumen = resumenDe(item.descripcion);
  const precioUsd = extraerPrecio(item.titulo) ?? extraerPrecio(resumen);
  if (precioUsd === null) return null;
  const descuento = esOfertaDeProducto(item.titulo, resumen) ? analizarDescuento(resumen, precioUsd) : null;
  const oferta = aOferta(
    {
      titulo: item.titulo,
      precioUsd,
      precioOriginalUsd: descuento?.originalUsd ?? null,
      tienda: tiendaDe(item.titulo, resumen) ?? "DealNews",
      url: item.url,
      imagen: item.imagen,
      publicadoEn: item.publicadoEn,
    },
    { fuente: "dealnews", origen: "real", consultadoEn: ctx.consultadoEn, categorias: ctx.valores?.categorias?.tabla, atribucion: ATRIBUCION },
  );
  if (!oferta) return null;
  return {
    ...oferta,
    descuentoPct: oferta.precioOriginalUsd ? descuento.descuentoPct : null,
    verificacion: oferta.precioOriginalUsd ? { metodo: descuento.metodo, confirmaciones: descuento.confirmaciones, senales: descuento.senales } : null,
    segmentoFuente: segmento,
  };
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
    const respuestas = await Promise.allSettled(
      FEEDS.map((f) => obtenerTexto(`${BASE}${f.ruta}`, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000 })),
    );
    if (respuestas.every((r) => r.status === "rejected")) throw respuestas[0].reason;
    const porUrl = new Map();
    respuestas.forEach((r, i) => {
      if (r.status !== "fulfilled") return;
      for (const item of parsearRss(r.value)) {
        if (porUrl.size >= MAX_OFERTAS) return;
        const k = clave(item.url);
        if (porUrl.get(k)?.segmentoFuente) continue;
        const oferta = itemAOferta(item, { segmento: FEEDS[i].segmento, ctx });
        if (oferta) porUrl.set(k, oferta);
      }
    });
    return [...porUrl.values()];
  },
};
