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
  if (!t || t === "null" || t === "undefined") return null;
  if (/^\/catalogo\/[\w.-]+\.(?:png|jpe?g|webp|svg)$/i.test(t)) return t;
  try {
    return new URL(t).protocol === "https:" ? t : null;
  } catch {
    return null;
  }
}

function precioAnteriorDe(precio, crudo) {
  const n = Number(crudo);
  if (!Number.isFinite(n)) return { precioAnteriorCop: null, descuentoPct: null };
  const anterior = Math.round(n);
  if (anterior <= precio || anterior > 1e12) return { precioAnteriorCop: null, descuentoPct: null };
  const descuentoPct = Math.round((1 - precio / anterior) * 100);
  if (descuentoPct < 1 || descuentoPct > 99) return { precioAnteriorCop: null, descuentoPct: null };
  return { precioAnteriorCop: anterior, descuentoPct };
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
    const precio = Math.round(precioCop);
    items.push({
      id,
      nombre,
      descripcion: texto(p.descripcion, 600),
      categoria: texto(p.categoria, 60),
      precioCop: precio,
      ...precioAnteriorDe(precio, p.precioAnteriorCop),
      imagen: imagenSegura(p.imagen),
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
