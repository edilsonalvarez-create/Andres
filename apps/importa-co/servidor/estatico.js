import { readFile, realpath, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

export const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export const CABECERAS_SEGURIDAD = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export function resolverSeguro(raiz, relativa) {
  let decodificada;
  try {
    decodificada = decodeURIComponent(relativa);
  } catch {
    return { estado: 400 };
  }
  if (decodificada.includes("\0") || decodificada.includes("\\")) return { estado: 403 };
  if (decodificada.split("/").some((seg) => seg.startsWith("."))) return { estado: 404 };
  const base = resolve(raiz);
  const destino = resolve(base, "." + sep + decodificada.replace(/^[/]+/, ""));
  if (destino !== base && !destino.startsWith(base + sep)) return { estado: 403 };
  return { ruta: destino };
}

function respuestaError(status, codigo, mensaje) {
  return { status, tipo: "application/json; charset=utf-8", cuerpo: JSON.stringify({ error: { codigo, mensaje } }) };
}
const noEncontrado = () => respuestaError(404, "no_encontrado", "No encontrado");
const prohibido = () => respuestaError(403, "prohibido", "Acceso denegado");

export async function leerArchivo(raiz, rel) {
  const r = resolverSeguro(raiz, rel);
  if (r.estado === 403) return prohibido();
  if (r.estado) return noEncontrado();
  const tipo = TIPOS[extname(r.ruta).toLowerCase()];
  if (!tipo) return noEncontrado();
  try {
    const real = await realpath(r.ruta);
    const base = await realpath(raiz);
    if (!real.startsWith(base + sep)) return noEncontrado();
    const info = await stat(real);
    if (!info.isFile()) return noEncontrado();
    return { status: 200, tipo, cuerpo: await readFile(real) };
  } catch {
    return noEncontrado();
  }
}

const COMPARTIDO_PUBLICO = [/^formato\//, /^catalogo\//, /^categorias\//, /^cotizacion\/cotizacion\.js$/];

export function compartidoPublico(rel) {
  return COMPARTIDO_PUBLICO.some((re) => re.test(rel));
}

export function crearEstatico({ rutaWeb, rutaCompartido, rutaAdmin }) {
  return async function servir(pathname, { sesion = null, puede = () => false } = {}) {
    if (pathname === "/cotizar" || pathname === "/cotizar/") return { status: 308, redireccion: "/" };
    if (pathname.startsWith("/compartido/")) {
      const rel = pathname.slice("/compartido/".length);
      if (!compartidoPublico(rel) && !puede("costos")) return noEncontrado();
      return leerArchivo(rutaCompartido, rel);
    }
    if (pathname === "/admin" || pathname === "/admin/") {
      return { ...(await leerArchivo(rutaAdmin, sesion && puede("panel") ? "/index.html" : "/ingreso.html")), privado: true };
    }
    if (pathname.startsWith("/admin/")) {
      const rel = pathname.slice("/admin".length);
      if (rel !== "/ingreso.js" && !puede("panel")) return { ...noEncontrado(), privado: true };
      return { ...(await leerArchivo(rutaAdmin, rel)), privado: true };
    }
    return leerArchivo(rutaWeb, pathname === "/" ? "/index.html" : pathname);
  };
}
