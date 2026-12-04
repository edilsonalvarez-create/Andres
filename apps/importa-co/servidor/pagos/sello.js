import { createHmac, timingSafeEqual } from "node:crypto";

const HORA_MS = 60 * 60 * 1000;

function llave(env) {
  const base = [env?.PAGOS_SECRETO, env?.PANEL_SECRETO, env?.WOMPI_INTEGRITY_SECRET].find((v) => typeof v === "string" && v.length >= 16);
  return base ? createHmac("sha256", base).update("importa-sello-precio-v1").digest() : null;
}

function firmar(k, carga) {
  return createHmac("sha256", k).update(carga).digest("base64url");
}

export function sellarPrecio(env, { precioUsd, clave, categoriaId = null, horas = 24 }, ahora = Date.now()) {
  const k = llave(env);
  const usd = Math.round(Number(precioUsd) * 100) / 100;
  if (!k || !(usd > 0) || !clave) return null;
  const carga = Buffer.from(JSON.stringify({ u: usd, k: String(clave).slice(0, 300), c: categoriaId, e: ahora + Math.max(1, horas) * HORA_MS })).toString("base64url");
  return `${carga}.${firmar(k, carga)}`;
}

export function abrirSello(env, sello, ahora = Date.now()) {
  const k = llave(env);
  if (!k || typeof sello !== "string" || sello.length > 800) return null;
  const [carga, firma] = sello.split(".");
  if (!carga || !firma) return null;
  const esperada = Buffer.from(firmar(k, carga));
  const dada = Buffer.from(firma);
  if (esperada.length !== dada.length || !timingSafeEqual(esperada, dada)) return null;
  try {
    const d = JSON.parse(Buffer.from(carga, "base64url").toString("utf8"));
    if (!(d.u > 0) || !(d.e > ahora)) return null;
    return { precioUsd: d.u, clave: d.k, categoriaId: d.c ?? null, expira: d.e };
  } catch {
    return null;
  }
}
