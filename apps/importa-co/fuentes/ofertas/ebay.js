import { obtenerConTiempo, obtenerJson, leerJsonAcotado } from "../comun/http.js";
import { aOferta } from "../comun/normalizar.js";

const MAX_OFERTAS = 200;
const URL_TOKEN = "https://api.ebay.com/identity/v1/oauth2/token";
const URL_BUSQUEDA = "https://api.ebay.com/buy/browse/v1/item_summary/search";
const SCOPE = "https://api.ebay.com/oauth/api_scope";
const BUSQUEDA_POR_DEFECTO = "electronics deals";

function lleno(v) {
  return typeof v === "string" && v.trim() !== "";
}

function usd(precio) {
  if (!precio || precio.currency !== "USD") return null;
  const n = Number(precio.value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function obtenerToken(ctx) {
  const credenciales = Buffer.from(`${ctx.env.EBAY_CLIENT_ID.trim()}:${ctx.env.EBAY_CLIENT_SECRET.trim()}`).toString("base64");
  const resp = await obtenerConTiempo(URL_TOKEN, {
    fetch: ctx.fetch,
    signal: ctx.signal,
    timeoutMs: 8000,
    method: "POST",
    headers: { Authorization: `Basic ${credenciales}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=client_credentials&scope=${encodeURIComponent(SCOPE)}`,
  });
  if (!resp || !resp.ok) throw new Error(`HTTP ${resp ? resp.status : "sin respuesta"} al obtener token de eBay`);
  const json = await leerJsonAcotado(resp, 64 * 1024);
  if (!json || !lleno(json.access_token)) throw new Error("eBay no devolvió access_token");
  return json.access_token;
}

export default {
  id: "ebay",
  tipo: "ofertas",
  nombre: "eBay",
  variables: ["EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET"],
  ttlMin: 30,
  configurada(env) {
    return Boolean(env && lleno(env.EBAY_CLIENT_ID) && lleno(env.EBAY_CLIENT_SECRET));
  },
  async obtener(ctx) {
    if (!this.configurada(ctx.env)) throw new Error("eBay no configurada: faltan EBAY_CLIENT_ID o EBAY_CLIENT_SECRET");
    const token = await obtenerToken(ctx);
    const q = lleno(ctx.q) ? ctx.q.trim() : BUSQUEDA_POR_DEFECTO;
    const filtro = "buyingOptions:{FIXED_PRICE},conditions:{NEW},priceCurrency:USD";
    const url = `${URL_BUSQUEDA}?q=${encodeURIComponent(q)}&limit=50&filter=${encodeURIComponent(filtro)}`;
    const json = await obtenerJson(url, {
      fetch: ctx.fetch,
      signal: ctx.signal,
      timeoutMs: 8000,
      headers: { Authorization: `Bearer ${token}`, "X-EBAY-C-MARKETPLACE-ID": "EBAY_US" },
    });
    if (!json || !Array.isArray(json.itemSummaries)) {
      if (json && typeof json.total === "number" && json.total === 0) return [];
      throw new Error("Respuesta de eBay sin itemSummaries");
    }
    const categorias = ctx.valores?.categorias?.tabla;
    const ofertas = [];
    for (const it of json.itemSummaries.slice(0, MAX_OFERTAS)) {
      const precioUsd = usd(it.price);
      if (precioUsd === null) continue;
      const envio = usd(it.shippingOptions?.[0]?.shippingCost);
      const oferta = aOferta(
        {
          titulo: it.title,
          precioUsd,
          precioOriginalUsd: usd(it.marketingPrice?.originalPrice),
          envioUsaUsd: envio ?? 0,
          tienda: "eBay",
          url: it.itemWebUrl,
          imagen: it.image?.imageUrl ?? it.thumbnailImages?.[0]?.imageUrl ?? null,
          publicadoEn: it.itemCreationDate ?? null,
        },
        { fuente: "ebay", origen: "real", consultadoEn: ctx.consultadoEn, categorias },
      );
      if (oferta) ofertas.push(oferta);
    }
    return ofertas;
  },
};
