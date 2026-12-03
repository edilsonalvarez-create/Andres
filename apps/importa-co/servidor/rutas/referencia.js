import { error, ok } from "../respuestas.js";

export const Q_MIN = 2;
export const Q_MAX = 100;

export function validarQ(q) {
  if (typeof q !== "string") return null;
  const t = q.trim();
  if (t.length < Q_MIN || t.length > Q_MAX) return null;
  if (/[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}

export async function referencia(app, params) {
  const q = validarQ(params.get("q"));
  if (q === null) return error(400, "q_invalido", `El parámetro q es obligatorio y debe tener entre ${Q_MIN} y ${Q_MAX} caracteres`);
  const adaptador = (await app.listarAdaptadores()).find((a) => a.tipo === "referencia");
  if (!adaptador) return error(500, "error_interno", "Fuente de referencia no disponible");
  const r = await app.consultar(adaptador, { q });
  if (!r.datos) {
    const motivo = r.estado === "error" ? "error" : "sin_resultados";
    return ok({ q, precioCop: null, n: 0, muestras: [], origen: "ninguno", motivo, mensaje: motivo === "error" ? r.mensaje ?? null : null });
  }
  if (r.datos.precioCop === null || r.datos.precioCop === undefined) {
    return ok({ q, precioCop: null, n: 0, muestras: [], origen: "ninguno", motivo: r.datos.motivo ?? "sin_resultados" });
  }
  return ok({ ...r.datos, q: r.datos.q ?? q, origen: r.origen === "ejemplo" ? "ejemplo" : r.datos.origen ?? r.origen, consultadoEn: r.datos.consultadoEn ?? r.consultadoEn });
}
