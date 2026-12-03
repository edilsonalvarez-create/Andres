import { createHash } from "node:crypto";
import { normalizarUrl } from "./dedupe.js";
import { estimarPeso } from "../../compartido/categorias/categorias.js";

const RE_PRECIO = /\$\s?([\d,]+(?:\.\d{2})?)/;

export function extraerPrecio(texto) {
  const m = RE_PRECIO.exec(String(texto ?? ""));
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function aPrecio(v) {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v === "string") {
    const n = Number(v.replace(/[$,\s]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return null;
}

export function idDeOferta(fuente, url) {
  const hex = createHash("sha1").update(normalizarUrl(url)).digest("hex").slice(0, 8);
  return `${fuente}:${hex}`;
}

export function estimarPesoLocal(titulo, categorias) {
  const tabla = Array.isArray(categorias) ? categorias : [];
  const r = estimarPeso(titulo, tabla);
  if (r.categoriaId === "otros" && !tabla.some((c) => c?.id === "otros")) return null;
  return r;
}

export function aOferta(crudo, { fuente, origen = "real", consultadoEn, categorias, atribucion = null } = {}) {
  if (!crudo || !fuente) return null;
  const titulo = String(crudo.titulo ?? "").replace(/\s+/g, " ").trim();
  const url = String(crudo.url ?? "").trim();
  const precioUsd = aPrecio(crudo.precioUsd);
  if (!titulo || !url || precioUsd === null) return null;
  const original = aPrecio(crudo.precioOriginalUsd);
  const envio = Number(crudo.envioUsaUsd);
  const publicado = crudo.publicadoEn ? new Date(crudo.publicadoEn) : null;
  return {
    id: idDeOferta(fuente, url),
    titulo,
    precioUsd,
    precioOriginalUsd: original !== null && original > precioUsd ? original : null,
    envioUsaUsd: Number.isFinite(envio) && envio > 0 ? envio : 0,
    tienda: crudo.tienda ? String(crudo.tienda) : null,
    url,
    imagen: crudo.imagen ? String(crudo.imagen) : null,
    fuente,
    origen,
    consultadoEn: consultadoEn ?? new Date().toISOString(),
    publicadoEn: publicado && !Number.isNaN(publicado.getTime()) ? publicado.toISOString() : null,
    atribucion: atribucion ?? crudo.atribucion ?? null,
    peso: estimarPesoLocal(titulo, categorias),
  };
}
