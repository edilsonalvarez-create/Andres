import { obtenerConTiempo, leerJsonAcotado } from "../comun/http.js";

const Q_MAX = 100;

function mediana(nums) {
  const o = [...nums].sort((a, b) => a - b);
  const m = o.length >> 1;
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

function sanearQ(q) {
  if (typeof q !== "string") throw new Error("q inválido: se esperaba texto");
  const limpio = q.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (limpio.length < 2) throw new Error("q inválido: mínimo 2 caracteres");
  if (limpio.length > Q_MAX) throw new Error(`q inválido: máximo ${Q_MAX} caracteres`);
  return limpio;
}

function imagenMeli(r) {
  const crudo = typeof r.secure_thumbnail === "string" && r.secure_thumbnail ? r.secure_thumbnail : r.thumbnail;
  if (typeof crudo !== "string" || !crudo) return null;
  try {
    const u = new URL(crudo);
    if (u.protocol === "http:") u.protocol = "https:";
    if (u.protocol !== "https:") return null;
    u.pathname = u.pathname.replace(/-I(\.\w+)$/, "-O$1");
    return u.href;
  } catch {
    return null;
  }
}

export default {
  id: "mercadolibre",
  tipo: "referencia",
  nombre: "Mercado Libre Colombia",
  variables: [],
  get ttlMin() { return 1440; },
  configurada() {
    return true;
  },
  async obtener(ctx) {
    const q = sanearQ(ctx.q);
    const limite = Math.min(50, Math.max(1, Math.trunc(Number(ctx.valores?.referencia?.muestrasMeli) || 20)));
    const url = `https://api.mercadolibre.com/sites/MCO/search?q=${encodeURIComponent(q)}&limit=${limite}`;
    const headers = { Accept: "application/json" };
    const token = ctx.env && ctx.env.MELI_ACCESS_TOKEN;
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await obtenerConTiempo(url, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000, headers });
    if (res && (res.status === 401 || res.status === 403)) {
      throw new Error("MercadoLibre requiere token; ingrese el precio manualmente");
    }
    if (!res || !res.ok) throw new Error(`MercadoLibre respondió HTTP ${res ? res.status : "sin respuesta"}`);
    let cuerpo;
    try {
      cuerpo = await leerJsonAcotado(res);
    } catch (e) {
      throw new Error(`MercadoLibre: ${e.message}`);
    }
    const consultadoEn = ctx.consultadoEn || new Date().toISOString();
    const sinResultados = {
      q,
      precioCop: null,
      n: 0,
      muestras: [],
      fuente: "mercadolibre",
      url: null,
      origen: "real",
      consultadoEn,
      motivo: "sin_resultados",
    };
    const todos = (Array.isArray(cuerpo?.results) ? cuerpo.results : []).filter(
      (r) => r && Number.isFinite(Number(r.price)) && Number(r.price) > 0,
    );
    const nuevos = todos.filter((r) => r.condition === "new");
    const items = nuevos.length ? nuevos : todos.filter((r) => r.condition === undefined);
    if (items.length === 0) return sinResultados;

    const m0 = mediana(items.map((r) => Number(r.price)));
    const filtrados = items.filter((r) => Number(r.price) >= 0.25 * m0 && Number(r.price) <= 4 * m0);
    if (filtrados.length === 0) return sinResultados;
    const precios = filtrados.map((r) => Number(r.price));
    const med = Math.round(mediana(precios));
    const muestras = [...filtrados]
      .sort((a, b) => Math.abs(a.price - med) - Math.abs(b.price - med))
      .filter((r) => typeof r.permalink === "string" && r.permalink.startsWith("https://"))
      .slice(0, 3)
      .map((r) => ({ titulo: String(r.title ?? ""), precioCop: Math.round(Number(r.price)), url: r.permalink, imagen: imagenMeli(r) }));

    return {
      q,
      precioCop: med,
      n: filtrados.length,
      rangoCop: { min: Math.round(Math.min(...precios)), max: Math.round(Math.max(...precios)) },
      muestras,
      fuente: "mercadolibre",
      url: muestras.length ? muestras[0].url : null,
      origen: "real",
      consultadoEn,
    };
  },
};
