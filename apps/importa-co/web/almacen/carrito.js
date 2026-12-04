export const CLAVE_CARRITO = "importa-co:carrito:v1";

function cantidadPositiva(n, defecto = 1) {
  const c = Math.trunc(Number(n));
  return Number.isFinite(c) && c > 0 ? c : defecto;
}

export function normalizarGuardado(item) {
  if (!item || typeof item !== "object") return null;
  if (item.tipo === "catalogo" && typeof item.id === "string" && item.id.trim()) {
    return { tipo: "catalogo", id: item.id.trim().slice(0, 60), cantidad: cantidadPositiva(item.cantidad) };
  }
  if (item.tipo === "cotizacion" && typeof item.nombre === "string" && item.nombre.trim()) {
    const precio = Math.round(Number(item.precioUnitarioCop));
    const id = String(item.id || item.codigo || "").trim().slice(0, 40);
    if (!id || !Number.isFinite(precio) || precio <= 0) return null;
    const usd = Number(item.precioUsd);
    return {
      tipo: "cotizacion",
      id,
      nombre: item.nombre.trim().slice(0, 200),
      precioUnitarioCop: precio,
      cantidad: Math.min(6, cantidadPositiva(item.cantidad)),
      detalles: typeof item.detalles === "string" ? item.detalles.slice(0, 200) : "",
      url: typeof item.url === "string" && item.url ? item.url.slice(0, 2000) : null,
      imagen: typeof item.imagen === "string" && item.imagen && item.imagen !== "null" ? item.imagen : null,
      codigo: typeof item.codigo === "string" && item.codigo ? item.codigo.slice(0, 20) : id,
      precioUsd: Number.isFinite(usd) && usd > 0 ? usd : null,
      categoriaId: typeof item.categoriaId === "string" && item.categoriaId ? item.categoriaId.slice(0, 40) : null,
      sello: typeof item.sello === "string" && item.sello.length <= 800 ? item.sello : null,
    };
  }
  return null;
}

export function leerCarrito() {
  try {
    const crudo = localStorage.getItem(CLAVE_CARRITO);
    const lista = crudo ? JSON.parse(crudo) : [];
    return Array.isArray(lista) ? lista.map(normalizarGuardado).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function guardarCarrito(items) {
  try {
    const limpios = (Array.isArray(items) ? items : []).map(normalizarGuardado).filter(Boolean).slice(0, 30);
    localStorage.setItem(CLAVE_CARRITO, JSON.stringify(limpios));
    return limpios;
  } catch {
    return Array.isArray(items) ? items : [];
  }
}

export function agregarItem(items, nuevo) {
  const lista = (Array.isArray(items) ? items : []).map(normalizarGuardado).filter(Boolean);
  const item = normalizarGuardado(nuevo);
  if (!item) return lista;
  if (item.tipo === "catalogo") {
    const i = lista.findIndex((x) => x.tipo === "catalogo" && x.id === item.id);
    if (i >= 0) lista[i] = { tipo: "catalogo", id: item.id, cantidad: lista[i].cantidad + item.cantidad };
    else lista.push(item);
    return lista;
  }
  const i = lista.findIndex((x) => x.tipo === "cotizacion" && x.id === item.id);
  if (i >= 0) lista[i] = item;
  else lista.push(item);
  return lista;
}

export function cambiarCantidad(items, id, cantidad) {
  const n = Math.trunc(Number(cantidad));
  return (Array.isArray(items) ? items : []).map(normalizarGuardado).filter(Boolean).flatMap((item) => {
    if (item.id !== id) return [item];
    if (!Number.isFinite(n) || n < 1) return [];
    return [{ ...item, cantidad: item.tipo === "cotizacion" ? Math.min(6, n) : n }];
  });
}

export function quitarItem(items, id) {
  return (Array.isArray(items) ? items : []).map(normalizarGuardado).filter((item) => item && item.id !== id);
}

export function actualizarCotizacion(items, id, campos) {
  return (Array.isArray(items) ? items : []).map(normalizarGuardado).filter(Boolean).map((item) => {
    if (item.tipo !== "cotizacion" || item.id !== id) return item;
    return normalizarGuardado({ ...item, ...campos, tipo: "cotizacion", id: item.id });
  }).filter(Boolean);
}

export function lineasCarrito(items, catalogo = []) {
  const porId = new Map((Array.isArray(catalogo) ? catalogo : []).filter((p) => p && p.id).map((p) => [p.id, p]));
  const lineas = [];
  for (const item of (Array.isArray(items) ? items : []).map(normalizarGuardado).filter(Boolean)) {
    if (item.tipo === "catalogo") {
      const p = porId.get(item.id);
      if (!p || !Number.isFinite(p.precioCop) || p.precioCop <= 0) {
        lineas.push({ tipo: "catalogo", id: item.id, nombre: p?.nombre || "Producto no disponible", imagen: p?.imagen || null, cantidad: item.cantidad, precioUnitarioCop: null, subtotal: 0, disponible: false });
        continue;
      }
      const agotado = p.disponibilidad === "stock" && p.unidades === 0;
      const max = p.disponibilidad === "stock" && Number.isFinite(p.unidades) ? p.unidades : 99;
      const cantidad = Math.min(Math.max(1, max), Math.max(1, item.cantidad));
      const precio = agotado ? null : p.precioCop;
      lineas.push({
        tipo: "catalogo",
        id: p.id,
        nombre: p.nombre,
        imagen: p.imagen || null,
        cantidad,
        precioUnitarioCop: precio,
        subtotal: precio ? precio * cantidad : 0,
        disponible: Boolean(precio),
      });
      continue;
    }
    lineas.push({
      tipo: "cotizacion",
      id: item.id,
      nombre: item.nombre,
      imagen: item.imagen || null,
      cantidad: item.cantidad,
      precioUnitarioCop: item.precioUnitarioCop,
      subtotal: item.precioUnitarioCop * item.cantidad,
      disponible: true,
      codigo: item.codigo,
      url: item.url,
      detalles: item.detalles,
      precioUsd: item.precioUsd,
      categoriaId: item.categoriaId,
      sello: item.sello,
    });
  }
  const total = lineas.reduce((s, l) => s + (l.disponible ? l.subtotal : 0), 0);
  return { lineas, total };
}
