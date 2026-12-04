import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { ok } from "../respuestas.js";
import { RAIZ } from "../contexto.js";

const MAX_ITEMS = 500;
const DISPONIBILIDAD = new Set(["stock", "pedido_rapido"]);
let memoria = { ruta: null, mtime: 0, items: [] };

function texto(v, max) {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;
}

function imagenSegura(v) {
  const t = texto(v, 2000);
  if (!t) return null;
  if (/^\/catalogo\/[\w.-]+\.(?:png|jpe?g|webp|svg)$/i.test(t)) return t;
  try {
    return new URL(t).protocol === "https:" ? t : null;
  } catch {
    return null;
  }
}

const MAX_CARACTERISTICAS = 12;
const MAX_IMAGENES = 6;

function caracteristicas(v) {
  if (!Array.isArray(v)) return [];
  const r = [];
  for (const c of v.slice(0, MAX_CARACTERISTICAS)) {
    if (typeof c === "string") {
      const valor = texto(c, 160);
      if (valor) r.push({ nombre: null, valor });
    } else if (c && typeof c === "object") {
      const valor = texto(String(c.valor ?? ""), 160);
      if (valor) r.push({ nombre: texto(c.nombre, 60), valor });
    }
  }
  return r;
}

function imagenes(principal, extra) {
  const todas = [principal, ...(Array.isArray(extra) ? extra : [])].map(imagenSegura).filter(Boolean);
  return [...new Set(todas)].slice(0, MAX_IMAGENES);
}

export function normalizarCatalogo(crudo) {
  const lista = Array.isArray(crudo) ? crudo : Array.isArray(crudo?.productos) ? crudo.productos : [];
  const vistos = new Set();
  const items = [];
  for (const p of lista.slice(0, MAX_ITEMS)) {
    const id = texto(p?.id, 60);
    const nombre = texto(p?.nombre, 200);
    const precioCop = Number(p?.precioCop);
    if (!id || !nombre || vistos.has(id) || !Number.isFinite(precioCop) || precioCop <= 0) continue;
    if (p.activo === false) continue;
    vistos.add(id);
    const disponibilidad = DISPONIBILIDAD.has(p.disponibilidad) ? p.disponibilidad : "stock";
    const dias = Number(p.diasEntrega);
    const unidades = Number(p.unidades);
    const fotos = imagenes(p.imagen, p.imagenes);
    const anterior = Number(p.precioAnteriorCop);
    items.push({
      id,
      nombre,
      marca: texto(p.marca, 60),
      descripcion: texto(p.descripcion, 600),
      categoria: texto(p.categoria, 60),
      precioCop: Math.round(precioCop),
      precioAnteriorCop: Number.isFinite(anterior) && anterior > precioCop ? Math.round(anterior) : null,
      imagen: fotos[0] ?? null,
      imagenes: fotos,
      caracteristicas: caracteristicas(p.caracteristicas),
      disponibilidad,
      diasEntrega: Number.isFinite(dias) && dias > 0 ? Math.round(dias) : null,
      unidades: Number.isFinite(unidades) && unidades >= 0 ? Math.floor(unidades) : null,
      ejemplo: p.ejemplo === true,
    });
  }
  return items;
}

export async function catalogo(app) {
  const ruta = app.env.IMPORTA_CATALOGO || join(RAIZ, "data", "catalogo.json");
  try {
    const info = await stat(ruta);
    if (memoria.ruta !== ruta || memoria.mtime !== info.mtimeMs) {
      memoria = { ruta, mtime: info.mtimeMs, items: normalizarCatalogo(JSON.parse(await readFile(ruta, "utf8"))) };
    }
    return ok({ productos: memoria.items });
  } catch {
    return ok({ productos: [], motivo: "sin_catalogo" });
  }
}
