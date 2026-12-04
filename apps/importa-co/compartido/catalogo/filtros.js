export const ORDENES = ['relevancia', 'menor_precio', 'mayor_precio'];
export const DISPONIBILIDADES = ['stock', 'pedido_rapido'];

export function normalizarTexto(v) {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function slug(v) {
  const t = normalizarTexto(v);
  const s = t.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return s || (t ? `c-${[...t].map((c) => c.codePointAt(0).toString(36)).join('')}`.slice(0, 60) : '');
}

export function descuentoPct(p) {
  const a = p?.precioAnteriorCop;
  return Number.isFinite(a) && a > p.precioCop ? Math.round((1 - p.precioCop / a) * 100) : 0;
}

export function agotado(p) {
  return p.disponibilidad === 'stock' && p.unidades === 0;
}

function textoProducto(p) {
  return normalizarTexto([p.nombre, p.marca, p.categoria, p.descripcion, ...(p.caracteristicas ?? []).map((c) => `${c.nombre ?? ''} ${c.valor}`)].join(' '));
}

function puntaje(p, palabras) {
  const nombre = normalizarTexto(p.nombre);
  const todo = textoProducto(p);
  let s = 0;
  for (const w of palabras) {
    if (!todo.includes(w)) return 0;
    s += nombre.includes(w) ? 3 : 1;
  }
  return s;
}

function numero(v) {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 ? n : null;
}

export function leerFiltros(params) {
  const g = (k) => (params?.get ? params.get(k) : params?.[k]) ?? null;
  const orden = g('orden');
  const disp = g('disp');
  let min = numero(g('min'));
  let max = numero(g('max'));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  return {
    q: String(g('q') ?? '').trim().slice(0, 120),
    categoria: g('cat') ? String(g('cat')).slice(0, 60) : null,
    disponibilidad: DISPONIBILIDADES.includes(disp) ? disp : null,
    min,
    max,
    orden: ORDENES.includes(orden) ? orden : 'relevancia',
    ofertas: g('of') === '1',
  };
}

export function filtrosAParams(f) {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.categoria) p.set('cat', f.categoria);
  if (f.disponibilidad) p.set('disp', f.disponibilidad);
  if (f.min !== null && f.min !== undefined) p.set('min', String(f.min));
  if (f.max !== null && f.max !== undefined) p.set('max', String(f.max));
  if (f.ofertas) p.set('of', '1');
  if (f.orden && f.orden !== 'relevancia') p.set('orden', f.orden);
  return p.toString();
}

export function categoriasDe(items) {
  const mapa = new Map();
  for (const p of items) {
    if (!p.categoria) continue;
    const id = slug(p.categoria);
    const c = mapa.get(id) ?? { id, nombre: p.categoria, cantidad: 0 };
    c.cantidad++;
    mapa.set(id, c);
  }
  return [...mapa.values()].sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre, 'es'));
}

export function filtrarCatalogo(items, filtros) {
  const f = { ...leerFiltros({}), ...filtros };
  const palabras = normalizarTexto(f.q).split(' ').filter(Boolean);
  const base = items
    .map((p, i) => ({ p, i, s: palabras.length ? puntaje(p, palabras) : 1 }))
    .filter(({ s }) => s > 0);
  const porFacetas = (r, sin) => r.filter(({ p }) =>
    (sin === 'categoria' || !f.categoria || slug(p.categoria) === f.categoria)
    && (sin === 'disponibilidad' || !f.disponibilidad || (p.disponibilidad === f.disponibilidad && !agotado(p)))
    && (!f.ofertas || descuentoPct(p) > 0)
    && (f.min === null || p.precioCop >= f.min)
    && (f.max === null || p.precioCop <= f.max));
  const resultado = porFacetas(base);
  const orden = {
    relevancia: (a, b) => Number(agotado(a.p)) - Number(agotado(b.p)) || b.s - a.s || a.i - b.i,
    menor_precio: (a, b) => Number(agotado(a.p)) - Number(agotado(b.p)) || a.p.precioCop - b.p.precioCop || a.i - b.i,
    mayor_precio: (a, b) => Number(agotado(a.p)) - Number(agotado(b.p)) || b.p.precioCop - a.p.precioCop || a.i - b.i,
  }[f.orden] ?? (() => 0);
  resultado.sort(orden);
  const contar = (lista, clave) => {
    const m = {};
    for (const { p } of lista) {
      const k = clave(p);
      if (k) m[k] = (m[k] ?? 0) + 1;
    }
    return m;
  };
  return {
    productos: resultado.map(({ p }) => p),
    facetas: {
      categorias: contar(porFacetas(base, 'categoria'), (p) => (p.categoria ? slug(p.categoria) : null)),
      disponibilidad: contar(porFacetas(base, 'disponibilidad'), (p) => (agotado(p) ? null : p.disponibilidad)),
    },
  };
}

export function relacionados(items, producto, maximo = 4) {
  const cat = slug(producto.categoria);
  return items
    .filter((p) => p.id !== producto.id && !agotado(p))
    .map((p, i) => ({ p, i, s: (slug(p.categoria) === cat ? 2 : 0) + (p.marca && p.marca === producto.marca ? 1 : 0) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, maximo)
    .map(({ p }) => p);
}

export function leerRuta(hash) {
  const crudo = String(hash ?? '').replace(/^#/, '');
  if (crudo === 'disponibles') return { vista: 'buscar', params: new URLSearchParams() };
  if (crudo === 'cotizar') return { vista: 'cotizar', params: new URLSearchParams() };
  if (crudo === '') return { vista: 'inicio' };
  if (crudo === '/carrito') return { vista: 'carrito' };
  if (!crudo.startsWith('/')) return { vista: null };
  const [ruta, qs = ''] = crudo.slice(1).split('?');
  const [seccion, id] = ruta.split('/');
  if (seccion === 'buscar') return { vista: 'buscar', params: new URLSearchParams(qs) };
  if (seccion === 'cotizar') return { vista: 'cotizar', params: new URLSearchParams(qs) };
  if (seccion === 'producto' && id) {
    try {
      return { vista: 'producto', id: decodeURIComponent(id) };
    } catch {
      return { vista: 'inicio' };
    }
  }
  return { vista: 'inicio' };
}
