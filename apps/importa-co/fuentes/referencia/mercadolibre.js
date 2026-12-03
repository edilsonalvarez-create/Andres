const TIMEOUT_MS = 8000;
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

async function pedir(ctx, url, headers) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  const externo = ctx.signal;
  const alAbortar = () => ac.abort();
  if (externo) {
    if (externo.aborted) ac.abort();
    else externo.addEventListener("abort", alAbortar, { once: true });
  }
  try {
    return await ctx.fetch(url, { headers, signal: ac.signal });
  } catch (e) {
    if (ac.signal.aborted) throw new Error("MercadoLibre: tiempo de espera agotado");
    throw new Error(`MercadoLibre: error de red (${e && e.message ? e.message : e})`);
  } finally {
    clearTimeout(t);
    if (externo) externo.removeEventListener("abort", alAbortar);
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

    const res = await pedir(ctx, url, headers);
    if (res.status === 401 || res.status === 403) {
      throw new Error("MercadoLibre requiere token; ingrese el precio manualmente");
    }
    if (!res.ok) throw new Error(`MercadoLibre respondió HTTP ${res.status}`);
    let cuerpo;
    try {
      cuerpo = await res.json();
    } catch {
      throw new Error("MercadoLibre devolvió una respuesta que no es JSON");
    }
    const todos = (Array.isArray(cuerpo?.results) ? cuerpo.results : []).filter(
      (r) => r && Number.isFinite(Number(r.price)) && Number(r.price) > 0,
    );
    const nuevos = todos.filter((r) => r.condition === "new");
    let items = nuevos.length > 0 || todos.every((r) => r.condition === undefined) ? (nuevos.length ? nuevos : todos) : todos.filter((r) => r.condition === undefined);
    if (items.length === 0) throw new Error("MercadoLibre no devolvió resultados con precio");

    const m0 = mediana(items.map((r) => Number(r.price)));
    const filtrados = items.filter((r) => Number(r.price) >= 0.25 * m0 && Number(r.price) <= 4 * m0);
    if (filtrados.length === 0) throw new Error("MercadoLibre no devolvió resultados utilizables");
    const precios = filtrados.map((r) => Number(r.price));
    const med = Math.round(mediana(precios));
    const muestras = [...filtrados]
      .sort((a, b) => Math.abs(a.price - med) - Math.abs(b.price - med))
      .filter((r) => typeof r.permalink === "string" && r.permalink.startsWith("https://"))
      .slice(0, 3)
      .map((r) => ({ titulo: String(r.title ?? ""), precioCop: Math.round(Number(r.price)), url: r.permalink }));

    return {
      q,
      precioCop: med,
      n: filtrados.length,
      rangoCop: { min: Math.round(Math.min(...precios)), max: Math.round(Math.max(...precios)) },
      muestras,
      fuente: "mercadolibre",
      url: `https://api.mercadolibre.com/sites/MCO/search?q=${encodeURIComponent(q)}`,
      origen: "real",
      consultadoEn: ctx.consultadoEn || new Date().toISOString(),
    };
  },
};
