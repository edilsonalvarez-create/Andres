import { createHash } from "node:crypto";
import { ok, error } from "../respuestas.js";
import { identificarFoto, validarImagen } from "../../fuentes/cotizacion/foto.js";
import { productoDeLink, tiendaPermitida, nombreTienda } from "../../fuentes/cotizacion/producto.js";
import { sellarPrecio } from "../pagos/sello.js";

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
export const MAX_CUERPO_FOTO = 3 * 1024 * 1024;
const MAX_IMAGEN_BYTES = 2 * 1024 * 1024;

function config(valores) {
  const c = valores?.cotizador ?? {};
  const num = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);
  return {
    porHora: num(c.fotoMaxPorHora, 6),
    porDia: num(c.fotoMaxDia, 300),
    busquedas: num(c.fotoMaxBusquedas, 4),
  };
}

export function crearLimitador(ahora = () => Date.now()) {
  const porIp = new Map();
  let dia = { inicio: ahora(), n: 0 };
  return {
    permitir(ip, { porHora, porDia }) {
      const t = ahora();
      if (t - dia.inicio > DIA_MS) dia = { inicio: t, n: 0 };
      if (dia.n >= porDia) return "limite_diario";
      const lista = (porIp.get(ip) ?? []).filter((x) => t - x < HORA_MS);
      if (lista.length >= porHora) {
        porIp.set(ip, lista);
        return "limite_ip";
      }
      lista.push(t);
      porIp.set(ip, lista);
      if (porIp.size > 5000) porIp.delete(porIp.keys().next().value);
      dia.n++;
      return null;
    },
  };
}

async function verificarEnTienda(app, url) {
  if (!url || !tiendaPermitida(url)) return null;
  try {
    const p = await app.conLimite(() => productoDeLink(url, { fetch: app.fetch, signal: AbortSignal.timeout(8000) }));
    if (!p || p.bloqueado || !(p.precioUsd > 0)) return null;
    return p;
  } catch {
    return null;
  }
}

export async function cotizarFoto(app, datos, ip, limitador) {
  const apiKey = app.env.ANTHROPIC_API_KEY;
  if (typeof apiKey !== "string" || !apiKey.trim()) return ok({ valido: false, motivo: "no_disponible" });
  const imagen = typeof datos?.imagen === "string" ? datos.imagen : "";
  const tipo = typeof datos?.tipo === "string" ? datos.tipo : "";
  if (!validarImagen(imagen, tipo, MAX_IMAGEN_BYTES)) return error(400, "imagen_invalida", "La imagen no es válida o es muy grande");
  const pista = typeof datos?.pista === "string" ? datos.pista.replace(/\s+/g, " ").trim().slice(0, 200) : "";

  const clave = `foto\u0000${createHash("sha256").update(imagen).update("\u0000").update(pista).digest("hex")}`;
  const guardado = app.cache.leer(clave, DIA_MS);
  const conSello = (d) => (d.valido && d.precioUsd > 0 ? { ...d, sello: sellarPrecio(app.env, { precioUsd: d.precioUsd, clave: `foto:${d.nombre}`, horas: app.valores?.cotizador?.vigenciaHoras }) } : d);
  if (guardado?.vigente) return ok(conSello(guardado.datos));

  const cfg = config(app.valores);
  const bloqueo = limitador.permitir(ip || "anonimo", cfg);
  if (bloqueo) return ok({ valido: false, motivo: bloqueo });

  const tabla = app.valores?.categorias?.tabla ?? [];
  const categorias = tabla.map((c) => c?.id).filter((id) => typeof id === "string");
  let r;
  try {
    r = await identificarFoto({ imagen, tipo, pista, categorias, apiKey, fetch: app.fetch, maxBusquedas: cfg.busquedas });
  } catch (e) {
    console.error(`Cotizar foto: fallo del servicio (${e?.status ?? e?.name ?? "desconocido"})`);
    return ok({ valido: false, motivo: "servicio_no_responde" });
  }
  if (r.estado !== "ok" || !r.resultado) return ok({ valido: false, motivo: r.estado });

  const res = r.resultado;
  const tienda = await verificarEnTienda(app, res.urlTienda);
  const precioUsd = tienda?.precioUsd ?? (res.confianza === "baja" ? null : res.precioUsd);
  const respuesta = {
    valido: res.identificado && precioUsd !== null,
    identificado: res.identificado,
    nombre: res.nombre,
    marca: res.marca,
    modelo: res.modelo,
    categoriaId: res.categoriaId,
    precioUsd,
    precioVerificado: Boolean(tienda),
    urlTienda: res.urlTienda,
    tienda: tienda?.tienda ?? res.tienda ?? (res.urlTienda ? nombreTienda(res.urlTienda) : null),
    imagenTienda: tienda?.imagen ?? null,
    confianza: res.confianza,
    nota: res.nota,
    motivo: !res.identificado ? "no_identificado" : precioUsd === null ? "sin_precio" : null,
  };
  app.cache.escribir(clave, respuesta);
  return ok(conSello(respuesta));
}
