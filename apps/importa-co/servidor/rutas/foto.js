import { createHash } from "node:crypto";
import { ok, error } from "../respuestas.js";
import { productoDeFoto, ErrorFoto, TIPOS_IMAGEN, MAX_IMAGEN_BYTES } from "../../fuentes/registro.js";

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;

function entero(v, defecto) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : defecto;
}

export function crearLimitador({ porIpHora = 20, porDia = 300, ahora = () => Date.now() } = {}) {
  const ips = new Map();
  let dia = { inicio: ahora(), n: 0 };
  return function permitir(ip) {
    const t = ahora();
    if (t - dia.inicio >= DIA_MS) dia = { inicio: t, n: 0 };
    if (dia.n >= porDia) return "limite_diario";
    const lista = (ips.get(ip) ?? []).filter((x) => t - x < HORA_MS);
    if (lista.length >= porIpHora) {
      ips.set(ip, lista);
      return "limite_ip";
    }
    lista.push(t);
    ips.set(ip, lista);
    if (ips.size > 5000) ips.delete(ips.keys().next().value);
    dia.n++;
    return null;
  };
}

const limitadores = new WeakMap();

function limitadorDe(app) {
  if (!limitadores.has(app)) {
    limitadores.set(app, crearLimitador({ porIpHora: entero(app.env.FOTO_MAX_HORA_IP, 20), porDia: entero(app.env.FOTO_MAX_DIA, 300) }));
  }
  return limitadores.get(app);
}

export function claveApi(app) {
  return String(app.env.ANTHROPIC_API_KEY ?? "").trim();
}

export function fotoDisponible(app) {
  return Boolean(claveApi(app)) && app.env.IMPORTA_SIN_RED !== "1";
}

export async function productoFoto(app, cuerpo, { ip = "?" } = {}) {
  if (!fotoDisponible(app)) return ok({ motivo: "sin_clave" });
  const tipo = typeof cuerpo?.tipo === "string" ? cuerpo.tipo : "";
  const base64 = typeof cuerpo?.imagen === "string" ? cuerpo.imagen : "";
  if (!TIPOS_IMAGEN.has(tipo) || !base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return error(400, "imagen_invalida", "Envía una imagen JPEG, PNG, WEBP o GIF en base64");
  }
  if (Math.floor(base64.length * 3 / 4) > MAX_IMAGEN_BYTES) return error(413, "imagen_grande", "La imagen es demasiado grande");
  const clave = `foto\u0000${createHash("sha256").update(base64).digest("hex")}`;
  const guardado = app.cache.leer(clave, TTL_MS);
  if (guardado?.vigente) return ok(guardado.datos);
  const limite = limitadorDe(app)(ip);
  if (limite) return ok({ motivo: limite });
  const categorias = (app.valores?.categorias?.tabla ?? []).map((c) => c.id).filter((x) => typeof x === "string");
  try {
    const datos = await productoDeFoto({ base64, tipo, apiKey: claveApi(app), modelo: app.env.ANTHROPIC_MODEL, categorias, fetch: app.fetch });
    app.cache.escribir(clave, datos);
    return ok(datos);
  } catch (e) {
    const motivo = e instanceof ErrorFoto ? e.codigo : "ia_no_responde";
    console.error(`Lectura de fotos falló (${motivo}): ${e instanceof ErrorFoto ? e.message : e?.name ?? "error"}`);
    return ok({ motivo });
  }
}
