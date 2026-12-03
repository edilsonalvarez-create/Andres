import { obtenerConTiempo, leerJsonAcotado } from "../comun/http.js";

const URL_BASE = "https://www.datos.gov.co/resource/32sa-8pi3.json";
const URL_CONSULTA = `${URL_BASE}?$order=vigenciadesde%20DESC&$limit=1`;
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
    let res = null;
    for (let intento = 0; intento < 3; intento++) {
      try {
        res = await obtenerConTiempo(URL_CONSULTA, { fetch: ctx.fetch, signal: ctx.signal, timeoutMs: 8000, headers });
      } catch (e) {
        if (intento === 2 || ctx.signal?.aborted) throw e;
        res = null;
      }
      if (res && (res.ok || res.status < 500)) break;
      if (intento < 2) await new Promise((r) => setTimeout(r, 500 * (intento + 1)));
    }
    if (!res || !res.ok) throw new Error(`datos.gov.co respondió HTTP ${res ? res.status : "sin respuesta"}`);
    let cuerpo;
    try {
      cuerpo = await leerJsonAcotado(res);
    } catch (e) {
      throw new Error(`datos.gov.co: ${e.message}`);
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
