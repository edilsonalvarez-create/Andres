import { error, ok } from "../respuestas.js";

export async function trm(app) {
  const adaptador = (await app.listarAdaptadores()).find((a) => a.tipo === "trm");
  if (!adaptador) return error(500, "error_interno", "Fuente de TRM no disponible");
  const r = await app.consultar(adaptador);
  if (!r.datos) return error(503, "trm_no_disponible", "No hay TRM disponible");
  return ok({ ...r.datos, origen: r.origen === "ejemplo" ? "ejemplo" : r.datos.origen ?? r.origen, consultadoEn: r.datos.consultadoEn ?? r.consultadoEn });
}
