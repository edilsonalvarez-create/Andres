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

const URL_TOKEN = "https://api.mercadolibre.com/oauth/token";
let tokenApp = null;

function lleno(v) {
  return typeof v === "string" && v.trim() !== "";
}

export function reiniciarTokenMeli() {
  tokenApp = null;
}

async function tokenDe(ctx) {
  const env = ctx.env ?? {};
  if (lleno(env.MELI_ACCESS_TOKEN)) return env.MELI_ACCESS_TOKEN.trim();
  if (!lleno(env.MELI_CLIENT_ID) || !lleno(env.MELI_CLIENT_SECRET)) return null;
  if (tokenApp && tokenApp.expira > Date.now()) return tokenApp.valor;
  const cuerpo = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: env.MELI_CLIENT_ID.trim(),
    client_secret: env.MELI_CLIENT_SECRET.trim(),
  }).toString();
  const res = await obtenerConTiempo(URL_TOKEN, {
    fetch: ctx.fetch,
    signal: ctx.signal,
    timeoutMs: 8000,
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: cuerpo,
  });
  if (!res || !res.ok) throw new Error(`MercadoLibre no entregó token (HTTP ${res ? res.status : "sin respuesta"}); revise MELI_CLIENT_ID y MELI_CLIENT_SECRET`);
  const json = await leerJsonAcotado(res, 64 * 1024);
  if (!json || !lleno(json.access_token)) throw new Error("MercadoLibre no devolvió access_token");
  const segundos = Number(json.expires_in);
  tokenApp = { valor: json.access_token, expira: Date.now() + (Number.isFinite(segundos) && segundos > 120 ? segundos - 60 : 3600) * 1000 };
  return tokenApp.valor;
}

export default {
  id: "mercadolibre",
  tipo: "referencia",
  nombre: "Mercado Libre Colombia",
  variables: [],
  variablesOpcionales: ["MELI_CLIENT_ID", "MELI_CLIENT_SECRET", "MELI_ACCESS_TOKEN"],
  get ttlMin() { return 1440; },
  configurada() {
    return true;
  },
  async obtener(ctx) {
    const q = sanearQ(ctx.q);
    const limite = Math.min(50, Math.max(1, Math.trunc(Number(ctx.valores?.referencia?.muestrasMeli) || 20)));
    const url = `https://api.mercadolibre.com/sites/MCO/search?q=${encodeURIComponent(q)}&limit=${limite}`;
    const headers = { Accept: "application/json" };
    const token = await tokenDe(ctx);
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await obtenerConTiempo(url, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000, headers });
    if (res && (res.status === 401 || res.status === 403)) {
      if (token && !lleno(ctx.env?.MELI_ACCESS_TOKEN)) tokenApp = null;
      throw new Error(token
        ? `MercadoLibre rechazó la búsqueda con el token configurado (HTTP ${res.status}); ingrese el precio manualmente`
        : "MercadoLibre requiere token; configure MELI_CLIENT_ID y MELI_CLIENT_SECRET o ingrese el precio manualmente");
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
