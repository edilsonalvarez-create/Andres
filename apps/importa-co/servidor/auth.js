import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const COOKIE = "importa_panel";
export const DURACION_S = 8 * 60 * 60;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const LARGO_CLAVE = 32;
const MIN_SECRETO = 32;

export const PERMISOS_POR_ROL = Object.freeze({
  admin: Object.freeze(["panel", "costos", "sistema"]),
  vendedor: Object.freeze(["panel", "costos"]),
});

export function hashClave(clave, sal = randomBytes(16)) {
  const h = scryptSync(String(clave).normalize("NFKC"), sal, LARGO_CLAVE, SCRYPT);
  return `scrypt$${sal.toString("base64url")}$${h.toString("base64url")}`;
}

const HASH_FALSO = hashClave(randomBytes(12).toString("hex"));

function verificarHash(clave, guardado) {
  const [alg, salB64, hB64] = String(guardado ?? "").split("$");
  if (alg !== "scrypt" || !salB64 || !hB64) return false;
  const esperado = Buffer.from(hB64, "base64url");
  if (esperado.length !== LARGO_CLAVE) return false;
  const calculado = scryptSync(String(clave).normalize("NFKC"), Buffer.from(salB64, "base64url"), LARGO_CLAVE, SCRYPT);
  return timingSafeEqual(calculado, esperado);
}

export function leerUsuarios(env = {}) {
  let lista;
  try {
    lista = JSON.parse(String(env.PANEL_USUARIOS ?? ""));
  } catch {
    return new Map();
  }
  const mapa = new Map();
  for (const u of Array.isArray(lista) ? lista : []) {
    const usuario = typeof u?.usuario === "string" ? u.usuario.trim().toLowerCase() : "";
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario) || !Object.hasOwn(PERMISOS_POR_ROL, u.rol) || typeof u.clave !== "string") continue;
    mapa.set(usuario, { usuario, rol: u.rol, clave: u.clave });
  }
  return mapa;
}

function secreto(env) {
  const s = String(env.PANEL_SECRETO ?? "");
  return s.length >= MIN_SECRETO ? s : null;
}

export function panelConfigurado(env = {}) {
  return Boolean(secreto(env)) && leerUsuarios(env).size > 0;
}

function firmar(datos, clave) {
  return createHmac("sha256", clave).update(datos).digest("base64url");
}

export function crearToken({ usuario, rol }, env, ahora = Date.now()) {
  const clave = secreto(env);
  if (!clave) throw new Error("panel_no_configurado");
  const datos = Buffer.from(JSON.stringify({ u: usuario, r: rol, exp: Math.floor(ahora / 1000) + DURACION_S })).toString("base64url");
  return `${datos}.${firmar(datos, clave)}`;
}

export function verificarToken(token, env, ahora = Date.now()) {
  const clave = secreto(env);
  if (!clave || typeof token !== "string" || token.length > 1000) return null;
  const [datos, firma, extra] = token.split(".");
  if (!datos || !firma || extra !== undefined) return null;
  const a = Buffer.from(firma);
  const b = Buffer.from(firmar(datos, clave));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let p;
  try {
    p = JSON.parse(Buffer.from(datos, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!Number.isFinite(p?.exp) || p.exp * 1000 <= ahora) return null;
  const actual = leerUsuarios(env).get(p.u);
  if (!actual || actual.rol !== p.r) return null;
  return { usuario: actual.usuario, rol: actual.rol, permisos: [...PERMISOS_POR_ROL[actual.rol]] };
}

export function autenticar(usuario, clave, env) {
  const u = leerUsuarios(env).get(String(usuario ?? "").trim().toLowerCase());
  const ok = verificarHash(String(clave ?? ""), u?.clave ?? HASH_FALSO);
  return ok && u ? { usuario: u.usuario, rol: u.rol } : null;
}

export function tienePermiso(sesion, permiso) {
  return Boolean(sesion?.permisos?.includes(permiso));
}

export function leerCookie(cabecera, nombre = COOKIE) {
  for (const parte of String(cabecera ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return null;
}

export function cookieSesion(token, { segura = true } = {}) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DURACION_S}${segura ? "; Secure" : ""}`;
}

export function cookieBorrada({ segura = true } = {}) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${segura ? "; Secure" : ""}`;
}

export function crearLimitadorIngreso({ intentos = 8, ventanaMs = 15 * 60 * 1000, ahora = () => Date.now() } = {}) {
  const fallos = new Map();
  const vigentes = (k) => (fallos.get(k) ?? []).filter((t) => ahora() - t < ventanaMs);
  return {
    bloqueado: (claves) => claves.some((k) => vigentes(k).length >= intentos),
    fallo(claves) {
      for (const k of claves) {
        fallos.set(k, [...vigentes(k), ahora()]);
        if (fallos.size > 5000) fallos.delete(fallos.keys().next().value);
      }
    },
    exito: (claves) => claves.forEach((k) => fallos.delete(k)),
  };
}
