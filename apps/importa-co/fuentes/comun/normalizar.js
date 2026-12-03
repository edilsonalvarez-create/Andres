import { createHash } from "node:crypto";
import { normalizarUrl } from "./dedupe.js";
import { estimarPeso } from "../../compartido/categorias/categorias.js";

const RE_MONTO = /\$\s?(\d[\d,]{0,15}(?:\.\d{1,2})?)/g;
const RE_CALIFICADOR_DESPUES = /^\s{0,3}(?:off\b|e?-?gift\s{0,3}card|gc\b|credit|in\s{1,3}(?:gift|credit|kohl|rewards))/i;
const RE_CALIFICADOR_ANTES = /(?:save|saves|saving|up\s+to|extra)\s{0,3}$/i;
const RE_N_POR = /(\d{1,3})\s{0,3}for\s{0,3}$/i;

export function extraerPrecio(texto) {
  const t = String(texto ?? "").slice(0, 5000);
  RE_MONTO.lastIndex = 0;
  let m;
  while ((m = RE_MONTO.exec(t))) {
    const n = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) continue;
    const antes = t.slice(Math.max(0, m.index - 20), m.index);
    const despues = t.slice(m.index + m[0].length, m.index + m[0].length + 25);
    if (RE_CALIFICADOR_DESPUES.test(despues) || RE_CALIFICADOR_ANTES.test(antes)) continue;
    const lote = RE_N_POR.exec(antes);
    if (lote && Number(lote[1]) >= 2) {
      const unit = n / Number(lote[1]);
      return Math.round(unit * 100) / 100;
    }
    return n;
  }
  return null;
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

function urlHttp(u) {
  try {
    const p = new URL(u).protocol;
    return p === "http:" || p === "https:";
  } catch {
    return false;
  }
}

function imagenHttps(u) {
  try {
    return new URL(u).protocol === "https:" ? String(u) : null;
  } catch {
    return null;
  }
}

export function aOferta(crudo, { fuente, origen = "real", consultadoEn, categorias, atribucion = null } = {}) {
  if (!crudo || !fuente) return null;
  const titulo = String(crudo.titulo ?? "").replace(/\s+/g, " ").trim();
  const url = String(crudo.url ?? "").trim();
  const precioUsd = aPrecio(crudo.precioUsd);
  if (!titulo || !url || !urlHttp(url) || precioUsd === null) return null;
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
    imagen: crudo.imagen ? imagenHttps(crudo.imagen) : null,
    fuente,
    origen,
    consultadoEn: consultadoEn ?? new Date().toISOString(),
    publicadoEn: publicado && !Number.isNaN(publicado.getTime()) ? publicado.toISOString() : null,
    atribucion: atribucion ?? crudo.atribucion ?? null,
    peso: estimarPesoLocal(titulo, categorias),
  };
}
