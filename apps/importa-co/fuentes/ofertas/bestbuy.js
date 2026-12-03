import { obtenerJson } from "../comun/http.js";
import { aOferta } from "../comun/normalizar.js";

const MAX_OFERTAS = 200;
const BASE = "https://api.bestbuy.com/v1/products(onSale=true)";
const CAMPOS = "sku,name,salePrice,regularPrice,url,image,categoryPath.name,shippingWeight,depth,height,width";

function positivo(v) {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export default {
  id: "bestbuy",
  tipo: "ofertas",
  nombre: "Best Buy",
  variables: ["BESTBUY_API_KEY"],
  ttlMin: 30,
  configurada(env) {
    return Boolean(env && typeof env.BESTBUY_API_KEY === "string" && env.BESTBUY_API_KEY.trim());
  },
  async obtener(ctx) {
    if (!this.configurada(ctx.env)) throw new Error("Best Buy no configurada: falta BESTBUY_API_KEY");
    const url = `${BASE}?apiKey=${encodeURIComponent(ctx.env.BESTBUY_API_KEY.trim())}&format=json&show=${CAMPOS}&pageSize=50`;
    const json = await obtenerJson(url, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000 });
    if (!json || !Array.isArray(json.products)) throw new Error("Respuesta de Best Buy sin lista de productos");
    const categorias = ctx.valores?.categorias?.tabla;
    const ofertas = [];
    for (const p of json.products.slice(0, MAX_OFERTAS)) {
      const oferta = aOferta(
        {
          titulo: p.name,
          precioUsd: p.salePrice,
          precioOriginalUsd: p.regularPrice,
          tienda: "Best Buy",
          url: p.url,
          imagen: p.image,
        },
        { fuente: "bestbuy", origen: "real", consultadoEn: ctx.consultadoEn, categorias },
      );
      if (!oferta) continue;
      const pesoLb = positivo(p.shippingWeight);
      if (pesoLb !== null) {
        const largoIn = positivo(p.depth);
        const anchoIn = positivo(p.width);
        const altoIn = positivo(p.height);
        const dimsCompletas = largoIn !== null && anchoIn !== null && altoIn !== null;
        oferta.peso = {
          categoriaId: oferta.peso?.categoriaId ?? null,
          pesoLb,
          dims: dimsCompletas ? { largoIn, anchoIn, altoIn } : (oferta.peso?.dims ?? null),
          estimado: !dimsCompletas,
        };
      }
      ofertas.push(oferta);
    }
    return ofertas;
  },
};
