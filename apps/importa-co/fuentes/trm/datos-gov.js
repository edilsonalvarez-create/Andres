const URL_BASE = "https://www.datos.gov.co/resource/32sa-8pi3.json";
const URL_CONSULTA = `${URL_BASE}?$order=vigenciadesde%20DESC&$limit=1`;
const TIMEOUT_MS = 8000;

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
    if (ac.signal.aborted) throw new Error("datos.gov.co: tiempo de espera agotado");
    throw new Error(`datos.gov.co: error de red (${e && e.message ? e.message : e})`);
  } finally {
    clearTimeout(t);
    if (externo) externo.removeEventListener("abort", alAbortar);
  }
}

export default {
  id: "datos-gov",
  tipo: "trm",
  nombre: "TRM oficial (datos.gov.co)",
  variables: [],
  get ttlMin() { return 360; },
  configurada() {
    return true;
  },
  async obtener(ctx) {
    const headers = { Accept: "application/json" };
    const token = ctx.env && ctx.env.DATOS_GOV_APP_TOKEN;
    if (token) headers["X-App-Token"] = token;
    const res = await pedir(ctx, URL_CONSULTA, headers);
    if (!res.ok) throw new Error(`datos.gov.co respondió HTTP ${res.status}`);
    let cuerpo;
    try {
      cuerpo = await res.json();
    } catch {
      throw new Error("datos.gov.co devolvió una respuesta que no es JSON");
    }
    if (!Array.isArray(cuerpo) || cuerpo.length === 0) {
      throw new Error("datos.gov.co no devolvió registros de TRM");
    }
    const fila = cuerpo[0];
    const valor = Number(String(fila && fila.valor).trim());
    if (!Number.isFinite(valor) || valor <= 1000 || valor >= 20000) {
      throw new Error(`TRM fuera de rango plausible: ${fila && fila.valor}`);
    }
    if (!fila.vigenciadesde || Number.isNaN(Date.parse(fila.vigenciadesde))) {
      throw new Error("TRM sin vigenciadesde válida");
    }
    return {
      valor,
      vigenciaDesde: fila.vigenciadesde,
      fuente: "datos.gov.co",
      url: URL_BASE,
      origen: "real",
      consultadoEn: ctx.consultadoEn || new Date().toISOString(),
    };
  },
};
