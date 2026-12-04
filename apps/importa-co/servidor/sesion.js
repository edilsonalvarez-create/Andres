import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const DURACION_MS = 8 * 60 * 60 * 1000;
export const DURACION_S = 8 * 60 * 60;
export const MAX_INTENTOS = 8;
export const BLOQUEO_MS = 15 * 60 * 1000;
export const COOKIE = "sesion";

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 32;

export function secretoValido(secreto) {
  return typeof secreto === "string" && secreto.length >= 16;
}

export function crearHash(clave) {
  const sal = randomBytes(16).toString("base64url");
  return { sal, hash: hashClave(clave, sal) };
}

export function hashClave(clave, sal) {
  const buf = Buffer.isBuffer(sal) ? sal : Buffer.from(String(sal), "base64url");
  return scryptSync(String(clave), buf, KEYLEN, SCRYPT).toString("base64url");
}

export function claveCoincide(clave, usuario) {
  if (!usuario || typeof usuario.hash !== "string" || typeof usuario.sal !== "string") return false;
  let calculado;
  let guardado;
  try {
    calculado = Buffer.from(hashClave(clave, usuario.sal), "base64url");
    guardado = Buffer.from(usuario.hash, "base64url");
  } catch {
    return false;
  }
  if (calculado.length !== guardado.length || calculado.length === 0) return false;
  return timingSafeEqual(calculado, guardado);
}

export function usuariosDe(env) {
  const crudo = env?.PANEL_USUARIOS;
  if (typeof crudo !== "string" || !crudo.trim()) return [];
  let lista;
  try {
    lista = JSON.parse(crudo);
  } catch {
    return [];
  }
  if (!Array.isArray(lista)) return [];
  const vistos = new Set();
  const salida = [];
  for (const u of lista) {
    const usuario = typeof u?.usuario === "string" ? u.usuario.trim() : "";
    if (!/^[a-z0-9._-]{1,40}$/i.test(usuario)) continue;
    if (u.rol !== "admin" && u.rol !== "vendedor") continue;
    if (typeof u.hash !== "string" || typeof u.sal !== "string" || !u.hash || !u.sal) continue;
    if ("clave" in u || "password" in u) continue;
    const id = usuario.toLowerCase();
    if (vistos.has(id)) continue;
    vistos.add(id);
    salida.push({ usuario, rol: u.rol, hash: u.hash, sal: u.sal });
  }
  return salida;
}

export function firmarSesion({ usuario, rol }, secreto, ahora = Date.now()) {
  const cuerpo = Buffer.from(JSON.stringify({ u: usuario, r: rol, exp: ahora + DURACION_MS })).toString("base64url");
  const sig = createHmac("sha256", secreto).update(cuerpo).digest("base64url");
  return `${cuerpo}.${sig}`;
}

export function leerSesion(token, secreto, ahora = Date.now()) {
  if (!secretoValido(secreto) || typeof token !== "string" || token.length < 20 || token.length > 2000) return null;
  const i = token.indexOf(".");
  if (i <= 0 || token.indexOf(".", i + 1) !== -1) return null;
  const cuerpo = token.slice(0, i);
  const sig = token.slice(i + 1);
  const firma = createHmac("sha256", secreto).update(cuerpo).digest();
  let recibida;
  try {
    recibida = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (recibida.length !== firma.length || !timingSafeEqual(recibida, firma)) return null;
  let datos;
  try {
    datos = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!datos || typeof datos.exp !== "number" || !Number.isFinite(datos.exp)) return null;
  if (datos.exp <= ahora) return null;
  if (datos.exp > ahora + DURACION_MS + 60_000) return null;
  if (datos.r !== "admin" && datos.r !== "vendedor") return null;
  if (typeof datos.u !== "string" || !/^[a-z0-9._-]{1,40}$/i.test(datos.u)) return null;
  return { usuario: datos.u, rol: datos.r, exp: datos.exp };
}

export function cookieDe(cabecera, nombre = COOKIE) {
  const re = new RegExp(`(?:^|;\\s*)${nombre}=([^;]*)`);
  const m = String(cabecera ?? "").match(re);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

export function cabeceraCookie(token, { maxAge = DURACION_S, seguro = false, borrar = false } = {}) {
  const partes = [`${COOKIE}=${borrar ? "" : token}`, "HttpOnly", "SameSite=Lax", "Path=/", `Max-Age=${borrar ? 0 : maxAge}`];
  if (seguro && !borrar) partes.push("Secure");
  return partes.join("; ");
}

export function crearIntentos({ max = MAX_INTENTOS, bloqueoMs = BLOQUEO_MS } = {}) {
  const mapa = new Map();
  function vigente(usuario, ahora) {
    const e = mapa.get(usuario);
    if (!e) return null;
    if (e.hasta && e.hasta <= ahora) {
      mapa.delete(usuario);
      return null;
    }
    return e;
  }
  return {
    bloqueado(usuario, ahora) {
      const e = vigente(usuario, ahora);
      return Boolean(e?.hasta && e.hasta > ahora);
    },
    fallo(usuario, ahora) {
      if (this.bloqueado(usuario, ahora)) {
        const e = vigente(usuario, ahora);
        return { bloqueado: true, fallos: e?.fallos ?? max, hasta: e?.hasta ?? ahora };
      }
      const e = vigente(usuario, ahora) ?? { fallos: 0, hasta: 0 };
      e.fallos += 1;
      if (e.fallos >= max) e.hasta = ahora + bloqueoMs;
      mapa.set(usuario, e);
      return { bloqueado: e.fallos >= max, fallos: e.fallos, hasta: e.hasta };
    },
    exito(usuario) {
      mapa.delete(usuario);
    },
  };
}
