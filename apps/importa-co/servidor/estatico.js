import { readFile, stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";

export const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

export const CABECERAS_SEGURIDAD = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' https: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
};

export function resolverSeguro(raiz, relativa) {
  let decodificada;
  try {
    decodificada = decodeURIComponent(relativa);
  } catch {
    return { estado: 400 };
  }
  if (decodificada.includes("\0") || decodificada.includes("\\")) return { estado: 403 };
  const base = resolve(raiz);
  const destino = resolve(base, "." + sep + decodificada.replace(/^[/]+/, ""));
  if (destino !== base && !destino.startsWith(base + sep)) return { estado: 403 };
  return { ruta: destino };
}

function noEncontrado() {
  return { status: 404, tipo: "application/json; charset=utf-8", cuerpo: JSON.stringify({ error: { codigo: "no_encontrado", mensaje: "No encontrado" } }) };
}

function prohibido() {
  return { status: 403, tipo: "application/json; charset=utf-8", cuerpo: JSON.stringify({ error: { codigo: "prohibido", mensaje: "Acceso denegado" } }) };
}

export function crearEstatico({ rutaWeb, rutaCompartido }) {
  return async function servir(pathname) {
    let raiz = rutaWeb;
    let rel = pathname;
    if (pathname.startsWith("/compartido/")) {
      raiz = rutaCompartido;
      rel = pathname.slice("/compartido/".length);
    } else if (pathname === "/") {
      rel = "/index.html";
    }
    const r = resolverSeguro(raiz, rel);
    if (r.estado === 403) return prohibido();
    if (r.estado) return noEncontrado();
    const tipo = TIPOS[extname(r.ruta).toLowerCase()];
    if (!tipo) return noEncontrado();
    try {
      const info = await stat(r.ruta);
      if (!info.isFile()) return noEncontrado();
      return { status: 200, tipo, cuerpo: await readFile(r.ruta) };
    } catch {
      return noEncontrado();
    }
  };
}
