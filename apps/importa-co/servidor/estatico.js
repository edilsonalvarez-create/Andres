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

export function crearEstatico({ rutaWeb, rutaCompartido }) {
  async function abrir(raiz, rel) {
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

  return async function servir(pathname) {
    if (pathname === "/") {
      const tienda = await abrir(rutaWeb, "/tienda.html");
      if (tienda.status === 200) return tienda;
      return abrir(rutaWeb, "/index.html");
    }
    if (pathname.startsWith("/compartido/")) return abrir(rutaCompartido, pathname.slice("/compartido/".length));
    return abrir(rutaWeb, pathname);
  };
}
