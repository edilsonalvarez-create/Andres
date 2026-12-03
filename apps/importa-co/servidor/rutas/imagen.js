import { error, ok } from "../respuestas.js";
import { hostConImagen as hostPermitido, imagenDePagina } from "../../fuentes/registro.js";

const TTL_MS = 24 * 60 * 60 * 1000;
const TTL_FALLO_MS = 30 * 60 * 1000;
const MAX_URL = 2000;

export async function imagen(app, params) {
  const url = params.get("url");
  if (!url || url.length > MAX_URL || !hostPermitido(url)) return error(400, "url_invalida", "URL no permitida para buscar imagen");
  if (app.env.IMPORTA_SIN_RED === "1") return ok({ url, imagen: null, motivo: "sin_red" });
  const clave = `imagen\u0000${url}`;
  const guardada = app.cache.leer(clave, TTL_MS);
  if (guardada?.vigente && (guardada.datos.imagen || Date.parse(guardada.datos.en) > Date.now() - TTL_FALLO_MS)) {
    return ok({ url, imagen: guardada.datos.imagen });
  }
  let encontrada = null;
  try {
    encontrada = await app.conLimite(() => imagenDePagina(url, { fetch: app.fetch }));
  } catch {
    encontrada = null;
  }
  app.cache.escribir(clave, { imagen: encontrada, en: new Date().toISOString() });
  return ok({ url, imagen: encontrada });
}
