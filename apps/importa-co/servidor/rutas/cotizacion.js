import { ok } from "../respuestas.js";
import { tiendaPermitida, productoDeLink } from "../../fuentes/registro.js";
import { extraerUrl } from "../../compartido/cotizacion/cotizacion.js";
import { sellarPrecio } from "../pagos/sello.js";

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_URL = 2000;

export async function productoCotizacion(app, params) {
  const crudo = String(params.get("url") ?? "").trim();
  const url = crudo.length > MAX_URL ? null : extraerUrl(crudo);
  if (!url) return ok({ url: crudo, titulo: null, precioUsd: null, imagen: null, tienda: null, motivo: "url_invalida" });
  if (!tiendaPermitida(url)) return ok({ url, titulo: null, precioUsd: null, imagen: null, tienda: null, motivo: "tienda_no_soportada" });
  if (app.env.IMPORTA_SIN_RED === "1") return ok({ url, titulo: null, precioUsd: null, imagen: null, tienda: null, motivo: "sin_red" });
  const clave = `cotizacion\u0000${url}`;
  const guardado = app.cache.leer(clave, TTL_MS);
  const conSello = (d) => (d.precioUsd > 0 ? { ...d, sello: sellarPrecio(app.env, { precioUsd: d.precioUsd, clave: url, horas: app.valores?.cotizador?.vigenciaHoras }) } : d);
  if (guardado?.vigente) return ok(conSello(guardado.datos));
  let producto = null;
  let motivo = null;
  try {
    producto = await app.conLimite(() => productoDeLink(url, { fetch: app.fetch }));
    if (!producto) motivo = "sin_datos";
    else if (producto.bloqueado) {
      motivo = "tienda_bloquea";
      producto = { url, titulo: null, precioUsd: null, imagen: null, tienda: producto.tienda };
    }
  } catch {
    motivo = "tienda_no_responde";
  }
  const datos = producto ?? { url, titulo: null, precioUsd: null, imagen: null, tienda: null };
  if (motivo) datos.motivo = motivo;
  else app.cache.escribir(clave, datos);
  return ok(conSello(datos));
}
