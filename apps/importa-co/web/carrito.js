const CLAVE = 'importa-co:carrito:v1';
export const MAX_UNIDADES = 6;
const MAX_LINEAS = 30;

function leerCrudo(almacen) {
  try {
    const v = JSON.parse(almacen?.getItem(CLAVE) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function cantidadValida(n) {
  const c = Math.trunc(Number(n));
  return Number.isFinite(c) ? Math.min(MAX_UNIDADES, Math.max(1, c)) : 1;
}

function lineaValida(l) {
  if (l?.tipo === 'catalogo' && typeof l.id === 'string' && l.id) return { tipo: 'catalogo', id: l.id.slice(0, 60), cantidad: cantidadValida(l.cantidad) };
  if (l?.tipo === 'cotizacion' && typeof l.codigo === 'string' && typeof l.nombre === 'string' && Number.isFinite(l.precioUnitarioCop) && l.precioUnitarioCop > 0) {
    return {
      tipo: 'cotizacion',
      codigo: l.codigo.slice(0, 20),
      nombre: l.nombre.slice(0, 200),
      url: typeof l.url === 'string' ? l.url.slice(0, 2000) : null,
      tienda: typeof l.tienda === 'string' ? l.tienda.slice(0, 60) : null,
      imagen: typeof l.imagen === 'string' && !l.imagen.startsWith('blob:') ? l.imagen.slice(0, 2000) : null,
      precioUsd: Number.isFinite(l.precioUsd) ? l.precioUsd : null,
      precioUnitarioCop: Math.round(l.precioUnitarioCop),
      cantidad: cantidadValida(l.cantidad),
    };
  }
  return null;
}

export function claveLinea(l) {
  return l.tipo === 'catalogo' ? `c:${l.id}` : `q:${l.codigo}`;
}

function almacenSeguro() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function crearCarrito({ almacen = almacenSeguro(), alCambiar = () => {} } = {}) {
  let lineas = leerCrudo(almacen).map(lineaValida).filter(Boolean).slice(0, MAX_LINEAS);

  function guardar() {
    try { almacen?.setItem(CLAVE, JSON.stringify(lineas)); } catch { /* sin almacenamiento: el carrito vive en memoria */ }
    alCambiar(lineas);
  }

  return {
    lineas: () => lineas.map((l) => ({ ...l })),
    unidades: () => lineas.reduce((n, l) => n + l.cantidad, 0),
    agregar(linea, { maximo = MAX_UNIDADES } = {}) {
      const nueva = lineaValida(linea);
      if (!nueva) return false;
      const existente = lineas.find((l) => claveLinea(l) === claveLinea(nueva));
      if (existente) existente.cantidad = Math.min(maximo, MAX_UNIDADES, existente.cantidad + nueva.cantidad);
      else if (lineas.length < MAX_LINEAS) lineas.push({ ...nueva, cantidad: Math.min(maximo, nueva.cantidad) });
      else return false;
      guardar();
      return true;
    },
    cambiarCantidad(clave, cantidad) {
      const l = lineas.find((x) => claveLinea(x) === clave);
      if (!l) return;
      l.cantidad = cantidadValida(cantidad);
      guardar();
    },
    quitar(clave) {
      lineas = lineas.filter((l) => claveLinea(l) !== clave);
      guardar();
    },
    vaciar() {
      lineas = [];
      guardar();
    },
  };
}

export function resolverLineas(lineas, catalogo) {
  return lineas.map((l) => {
    if (l.tipo === 'cotizacion') return { ...l, clave: claveLinea(l), disponible: true, subtotalCop: l.precioUnitarioCop * l.cantidad };
    const p = catalogo.find((x) => x.id === l.id);
    const sinStock = !p || (p.disponibilidad === 'stock' && p.unidades === 0);
    const maximo = p?.disponibilidad === 'stock' && p.unidades ? Math.min(p.unidades, MAX_UNIDADES) : MAX_UNIDADES;
    const cantidad = Math.min(l.cantidad, maximo);
    return {
      ...l,
      clave: claveLinea(l),
      producto: p ?? null,
      nombre: p?.nombre ?? 'Producto no disponible',
      imagen: p?.imagen ?? null,
      precioUnitarioCop: p?.precioCop ?? null,
      cantidad,
      maximo,
      disponible: !sinStock,
      subtotalCop: !sinStock ? p.precioCop * cantidad : 0,
    };
  });
}

export function totalCarrito(resueltas) {
  return resueltas.reduce((t, l) => t + (l.disponible ? l.subtotalCop : 0), 0);
}
