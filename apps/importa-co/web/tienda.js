import { h, urlSegura } from './dom.js';
import { normalizarTitulo } from '/compartido/categorias/categorias.js';
import { formatearCop, formatearTrm } from '/compartido/formato/formato.js';
import { codigoCotizacion, enlaceWhatsapp, extraerUrl } from '/compartido/cotizacion/publico.js';
import { agregarItem, cambiarCantidad, guardarCarrito, leerCarrito, lineasCarrito, quitarItem, actualizarCotizacion } from './almacen/carrito.js';

const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const VISTAS = ['inicio', 'ofertas', 'catalogo', 'cotizar', 'carrito'];
const $ = (s) => document.querySelector(s);

const est = {
  categorias: [],
  trm: null,
  trmOrigen: null,
  tienda: { nombre: 'importa-co', whatsapp: null },
  catalogo: [],
  producto: { url: null, imagen: null, tienda: null },
  foto: null,
  fotoUrl: null,
  tipoManual: false,
  codigo: codigoCotizacion(),
  ticket: 0,
};

function poner(el, ...nodos) {
  el.replaceChildren(...nodos.flat().filter((x) => x !== null && x !== undefined && x !== false));
}

function anunciar(texto) {
  $('#anuncio').textContent = texto;
}

function imagenSegura(src) {
  if (typeof src !== 'string' || !src || src === 'null' || src === 'undefined') return null;
  if (/^\/catalogo\/[\w.-]+$/.test(src)) return src;
  return urlSegura(src);
}

function marcador(nombre) {
  return h('div', { class: 'producto-img producto-img-vacia', 'aria-hidden': 'true' }, (nombre || '?').trim().charAt(0).toUpperCase() || '?');
}

function imagenProducto(src, nombre, clase = 'producto-img') {
  const segura = typeof src === 'string' && src.startsWith('blob:') ? src : imagenSegura(src);
  if (!segura) return marcador(nombre);
  const img = h('img', { class: clase, src: segura, alt: nombre || 'Producto', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(marcador(nombre)));
  return img;
}

async function pedir(ruta) {
  const r = await fetch(ruta, { headers: { Accept: 'application/json' } });
  const cuerpo = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error(cuerpo?.error?.mensaje || `Error HTTP ${r.status}`);
    e.codigo = cuerpo?.error?.codigo || `http_${r.status}`;
    throw e;
  }
  return cuerpo;
}

function idCategoria(nombre) {
  const texto = ` ${normalizarTitulo(nombre)} `;
  for (const cat of est.categorias) {
    if (!cat || cat.id === 'otros') continue;
    for (const palabra of cat.palabras || []) {
      const p = normalizarTitulo(palabra);
      if (p && texto.includes(` ${p} `)) return cat.id;
    }
  }
  return 'otros';
}

function poblarTipos() {
  const sel = $('#tipo');
  sel.replaceChildren();
  for (const c of est.categorias) sel.append(h('option', { value: c.id }, c.nombre));
  if ([...sel.options].some((o) => o.value === 'otros')) sel.value = 'otros';
}

function autoTipo() {
  if (est.tipoManual) return;
  const nombre = $('#nombre').value.trim();
  if (!nombre || !$('#tipo').options.length) return;
  $('#tipo').value = idCategoria(nombre);
}

function leerFormulario() {
  const precio = Number($('#precio').value);
  const cantidad = Math.min(6, Math.max(1, Math.trunc(Number($('#cantidad').value) || 1)));
  const categoriaId = $('#tipo').value || 'otros';
  return {
    nombre: $('#nombre').value.trim(),
    precioUsd: Number.isFinite(precio) && precio > 0 ? precio : null,
    cantidad,
    detalles: $('#detalles').value.trim(),
    categoriaId,
  };
}

function textoEntrega(dias) {
  if (!dias?.min || !dias?.max) return null;
  return dias.min === dias.max ? `${dias.min} días hábiles` : `${dias.min} a ${dias.max} días hábiles`;
}

function mensajeCotizacion(f, cot) {
  const lineas = [`Hola, quiero cotizar este producto (${est.codigo}):`];
  lineas.push(`Producto: ${f.nombre || 'ver foto'}`);
  if (f.detalles) lineas.push(`Detalles: ${f.detalles}`);
  if (est.producto.url) lineas.push(`Link: ${est.producto.url}`);
  lineas.push(`Cantidad: ${f.cantidad}`);
  if (f.precioUsd) lineas.push(`Precio en EE. UU.: USD ${f.precioUsd.toFixed(2)}`);
  if (cot?.valido) {
    lineas.push(`Precio puesto en Colombia: ${formatearCop(cot.precioUnitarioCop)} c/u, total ${formatearCop(cot.totalCop)}`);
    if (est.trm) lineas.push(`TRM usada: ${formatearTrm(est.trm).texto}`);
    lineas.push('Acepto la cotización.');
  } else {
    lineas.push('¿Me puedes dar el precio puesto en Colombia?');
  }
  if (est.foto) lineas.push('Te adjunto la foto del producto.');
  return lineas.join('\n');
}

async function enviarAlChat(texto) {
  const numero = est.tienda.whatsapp;
  if (est.foto && navigator.canShare?.({ files: [est.foto] })) {
    try {
      await navigator.share({ files: [est.foto], text: texto });
      anunciar('Mensaje compartido.');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  if (!numero) {
    try {
      await navigator.clipboard.writeText(texto);
      anunciar('Mensaje copiado. Pégalo en el chat con el vendedor.');
    } catch {
      anunciar('No se pudo copiar el mensaje.');
    }
    return;
  }
  window.open(enlaceWhatsapp(numero, texto), '_blank', 'noopener');
}

function avisoAgregado(nombre) {
  const aviso = $('#aviso-carrito');
  aviso.hidden = false;
  poner(aviso, `Se agregó ${nombre} al carrito. `, h('a', { href: '#/carrito' }, 'Ver carrito'));
  anunciar(`${nombre} agregado al carrito. Ver carrito.`);
  actualizarContador();
}

function actualizarContador() {
  const n = lineasCarrito(leerCarrito(), est.catalogo).lineas.length;
  const enlace = $('#enlace-carrito');
  enlace.textContent = n ? `Carrito (${n})` : 'Carrito';
}

function precioVisible(p) {
  const nodos = [h('strong', null, formatearCop(p.precioCop))];
  if (p.descuentoPct && p.precioAnteriorCop) {
    nodos.push(' ', h('s', { class: 'precio-original', 'data-precio-anterior': String(p.precioAnteriorCop) }, formatearCop(p.precioAnteriorCop)), ' ', h('span', { class: 'descuento', 'data-descuento': String(p.descuentoPct) }, `-${p.descuentoPct}%`));
  }
  return h('p', { class: 'precio' }, nodos);
}

function textoDisponibilidad(p) {
  if (p.disponibilidad === 'pedido_rapido') return p.diasEntrega ? `Pedido rápido: llega en ${p.diasEntrega} días` : 'Pedido rápido';
  if (p.unidades === 0) return 'Agotado';
  return p.unidades ? `En stock: ${p.unidades} disponibles` : 'En stock';
}

function agotado(p) {
  return p.disponibilidad === 'stock' && p.unidades === 0;
}

function mensajeCompra(p) {
  return `Hola, quiero comprar este producto:\n${p.nombre}\nPrecio: ${formatearCop(p.precioCop)}\n${textoDisponibilidad(p)}\nReferencia: ${p.id}`;
}

function tarjetaProducto(p) {
  const sinStock = agotado(p);
  return h('article', { class: 'tarjeta tarjeta-catalogo', 'data-producto-id': p.id },
    imagenProducto(p.imagen, p.nombre, 'producto-img producto-img-catalogo'),
    h('h3', null, p.nombre),
    p.categoria ? h('p', { class: 'meta' }, p.categoria) : null,
    p.descripcion ? h('p', null, p.descripcion) : null,
    precioVisible(p),
    h('p', { class: `disponibilidad disponibilidad-${sinStock ? 'agotado' : p.disponibilidad}` }, textoDisponibilidad(p)),
    p.ejemplo ? h('span', { class: 'insignia insignia-ejemplo' }, 'Producto de ejemplo') : null,
    h('div', { class: 'acciones-producto' },
      h('button', {
        type: 'button', class: 'btn', disabled: sinStock || null, 'data-accion': 'agregar',
        'aria-label': `Agregar al carrito: ${p.nombre}`,
        onclick: () => {
          guardarCarrito(agregarItem(leerCarrito(), { tipo: 'catalogo', id: p.id, cantidad: 1 }));
          avisoAgregado(p.nombre);
        },
      }, 'Agregar al carrito'),
      h('button', {
        type: 'button', class: 'btn btn-secundario', disabled: sinStock || null, 'data-accion': 'comprar-ya',
        'aria-label': `Comprar ya por WhatsApp: ${p.nombre}`,
        onclick: () => enviarAlChat(mensajeCompra(p)),
      }, est.tienda.whatsapp ? 'Comprar ya por WhatsApp' : 'Copiar pedido')));
}

function ofertas() {
  return est.catalogo.filter((p) => p.descuentoPct && p.precioAnteriorCop);
}

function pintarOfertasSemana() {
  const cont = $('#ofertas-semana');
  const items = ofertas();
  if (!items.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, 'Esta semana no hay ofertas. Mira el catálogo o cotiza el producto que quieras.'));
    return;
  }
  cont.replaceChildren(...items.map(tarjetaProducto));
}

function pintarListaOfertas() {
  const cont = $('#lista-ofertas');
  const items = ofertas();
  if (!items.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, 'No hay productos en oferta.'));
    return;
  }
  cont.replaceChildren(...items.map(tarjetaProducto));
}

function pintarCatalogo() {
  const cont = $('#catalogo');
  const q = $('#buscar-catalogo').value.trim().toLowerCase();
  const items = est.catalogo.filter((p) => !q || `${p.nombre} ${p.categoria ?? ''} ${p.descripcion ?? ''}`.toLowerCase().includes(q));
  if (!items.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, est.catalogo.length ? 'No hay productos con esa búsqueda.' : 'Pronto tendremos productos disponibles. Mientras tanto, cotiza el que quieras.'));
    return;
  }
  cont.replaceChildren(...items.map(tarjetaProducto));
}

function pintarCarrito() {
  const cont = $('#carrito');
  const { lineas, total } = lineasCarrito(leerCarrito(), est.catalogo);
  if (!lineas.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, 'El carrito está vacío.'), h('a', { href: '#/catalogo' }, 'Ver catálogo'));
    actualizarContador();
    return;
  }
  cont.replaceChildren(...lineas.map((l) => h('article', { class: 'carrito-linea', 'data-linea': l.id },
    imagenProducto(l.imagen, l.nombre, 'producto-img'),
    h('div', null,
      h('h3', null, l.nombre),
      l.tipo === 'cotizacion' ? h('p', { class: 'meta' }, l.codigo || 'Cotización') : null,
      l.disponible ? h('p', { class: 'precio' }, formatearCop(l.precioUnitarioCop), l.cantidad > 1 ? ` × ${l.cantidad} = ${formatearCop(l.subtotal)}` : '') : h('p', { class: 'disponibilidad-agotado' }, 'Ya no está disponible')),
    h('label', { class: 'campo' }, 'Cantidad',
      h('input', {
        type: 'number', min: '1', max: l.tipo === 'cotizacion' ? '6' : '99', step: '1', value: String(l.cantidad),
        'data-accion': 'cantidad', 'data-linea': l.id, 'aria-label': `Cantidad de ${l.nombre}`,
        onchange: (e) => cambiarLinea(l.id, e.target.value),
      })),
    h('button', { type: 'button', class: 'btn btn-secundario', 'data-accion': 'quitar', 'data-linea': l.id, onclick: () => quitarLinea(l.id) }, 'Quitar'))),
  h('p', { class: 'carrito-total' }, 'Total: ', h('strong', { 'data-campo': 'total' }, formatearCop(total))),
  h('button', {
    type: 'button', class: 'btn btn-grande', 'data-accion': 'finalizar', disabled: total <= 0 || null,
    onclick: () => enviarAlChat(mensajePedido(lineasCarrito(leerCarrito(), est.catalogo))),
  }, est.tienda.whatsapp ? 'Finalizar pedido por WhatsApp' : 'Copiar pedido'));
  actualizarContador();
}

function mensajePedido({ lineas, total }) {
  const rows = lineas.filter((l) => l.disponible).map((l, i) => {
    const extra = l.tipo === 'cotizacion' && l.codigo ? ` (${l.codigo})` : '';
    const detalle = l.detalles ? `\n   ${l.detalles}` : '';
    const link = l.url ? `\n   ${l.url}` : '';
    return `${i + 1}. ${l.nombre}${extra} x${l.cantidad} — ${formatearCop(l.precioUnitarioCop)} — ${formatearCop(l.subtotal)}${detalle}${link}`;
  });
  return [`Hola, quiero hacer este pedido:`, ...rows, `Total: ${formatearCop(total)}`].join('\n');
}

async function cambiarLinea(id, valor) {
  const n = Math.trunc(Number(valor));
  let items = n >= 1 ? cambiarCantidad(leerCarrito(), id, n) : quitarItem(leerCarrito(), id);
  const linea = items.find((x) => x.id === id && x.tipo === 'cotizacion');
  if (linea?.precioUsd && linea.categoriaId) {
    try {
      const q = await pedir(`/api/cotizar?precioUsd=${encodeURIComponent(linea.precioUsd)}&cantidad=${linea.cantidad}&categoria=${encodeURIComponent(linea.categoriaId)}`);
      if (q?.valido) items = actualizarCotizacion(items, id, { precioUnitarioCop: q.precioUnitarioCop, cantidad: linea.cantidad });
    } catch { /* conserva el precio cotizado */ }
  }
  guardarCarrito(items);
  pintarCarrito();
}

function quitarLinea(id) {
  guardarCarrito(quitarItem(leerCarrito(), id));
  pintarCarrito();
  anunciar('Producto quitado del carrito.');
}

async function cotizarRemoto(f) {
  if (!f.precioUsd) return null;
  const q = new URLSearchParams({ precioUsd: String(f.precioUsd), cantidad: String(f.cantidad), categoria: f.categoriaId || 'otros' });
  return pedir(`/api/cotizar?${q}`);
}

function botonEnviar(f, cot) {
  const etiqueta = cot?.valido ? 'Aceptar y enviar por WhatsApp' : 'Pedir cotización por WhatsApp';
  const sinNumero = !est.tienda.whatsapp;
  return h('div', { class: 'acciones' },
    cot?.valido ? h('button', {
      type: 'button', class: 'btn btn-grande', 'data-accion': 'agregar-cotizacion',
      onclick: () => {
        const actual = leerFormulario();
        guardarCarrito(agregarItem(leerCarrito(), {
          tipo: 'cotizacion',
          id: est.codigo,
          codigo: est.codigo,
          nombre: actual.nombre || 'Producto cotizado',
          precioUnitarioCop: cot.precioUnitarioCop,
          cantidad: actual.cantidad,
          detalles: actual.detalles,
          url: est.producto.url,
          imagen: est.producto.imagen,
          precioUsd: actual.precioUsd,
          categoriaId: actual.categoriaId,
        }));
        avisoAgregado(actual.nombre || 'La cotización');
      },
    }, 'Agregar al carrito') : null,
    h('button', {
      type: 'button', class: cot?.valido ? 'btn btn-secundario' : 'btn btn-grande', 'data-accion': 'enviar-cotizacion',
      onclick: () => enviarAlChat(mensajeCotizacion(leerFormulario(), cot?.valido ? cot : null)),
    }, sinNumero ? 'Copiar cotización' : etiqueta),
    est.foto && !navigator.canShare?.({ files: [est.foto] }) && !sinNumero ? h('p', { class: 'nota' }, 'Al abrir el chat, adjunta la foto del producto.') : null,
    sinNumero ? h('p', { class: 'nota' }, 'El vendedor aún no configuró su WhatsApp; copia la cotización y envíasela.') : null);
}

async function pintarResultado() {
  const mi = ++est.ticket;
  const cuerpo = $('#resultado-cuerpo');
  const f = leerFormulario();
  const hayAlgo = f.nombre || f.precioUsd || est.foto || est.producto.url;
  if (!hayAlgo) {
    poner(cuerpo, h('p', { class: 'nota' }, 'Pega un link o sube una foto para empezar.'));
    return;
  }
  const imagen = est.fotoUrl || est.producto.imagen;
  const cabecera = h('div', { class: 'resultado-cab' },
    imagenProducto(imagen, f.nombre, 'producto-img producto-img-grande'),
    h('div', null,
      h('h3', null, f.nombre || 'Producto sin nombre'),
      est.producto.tienda ? h('p', { class: 'meta' }, est.producto.tienda) : null,
      f.detalles ? h('p', { class: 'meta' }, f.detalles) : null));
  if (!f.precioUsd) {
    const falta = [!f.nombre ? 'el nombre' : null, 'el precio en dólares que ves en la tienda'].filter(Boolean).join(' y ');
    poner(cuerpo, cabecera,
      h('p', { class: 'aviso', 'data-campo': 'falta-precio' }, `Para darte el precio al instante escribe ${falta} en el formulario. Si no lo tienes, pídenos la cotización por chat.`),
      botonEnviar(f, null));
    return;
  }
  poner(cuerpo, cabecera, h('p', { class: 'nota' }, 'Calculando el precio puesto en Colombia…'));
  let cot = null;
  try {
    cot = await cotizarRemoto(f);
  } catch {
    cot = null;
  }
  if (mi !== est.ticket) return;
  if (cot?.trm) est.trm = cot.trm;
  if (!cot?.valido) {
    const msg = cot?.motivo === 'trm_no_disponible'
      ? 'No pudimos obtener la tasa de cambio de hoy. Envíanos el producto y te cotizamos por chat.'
      : 'No pudimos calcular este producto automáticamente. Envíalo y te cotizamos por chat.';
    poner(cuerpo, cabecera, h('p', { class: 'aviso' }, msg), botonEnviar(f, null));
    return;
  }
  const entrega = textoEntrega(cot.diasEntrega);
  const avisos = [];
  if (est.trmOrigen === 'ejemplo' || cot.trmOrigen === 'ejemplo') avisos.push('Tasa de cambio de referencia: el valor exacto se confirma por chat.');
  if (cot.revisar) avisos.push('Este pedido supera los límites de envío por courier; lo revisamos contigo por chat.');
  poner(cuerpo, cabecera,
    h('div', { class: 'precio-final' },
      h('span', { class: 'etiqueta' }, f.cantidad > 1 ? 'Precio por unidad puesto en Colombia' : 'Precio puesto en Colombia'),
      h('strong', { 'data-campo': 'precio-cotizado' }, formatearCop(cot.precioUnitarioCop)),
      f.cantidad > 1 ? h('span', { class: 'total' }, `Total ${f.cantidad} unidades: `, h('strong', null, formatearCop(cot.totalCop))) : null),
    h('ul', { class: 'incluye' },
      h('li', null, 'Incluye el producto, el envío a Colombia, los impuestos de importación y nuestra gestión.'),
      entrega ? h('li', null, `Entrega estimada: ${entrega}.`) : null,
      est.trm ? h('li', null, `Calculado con la TRM de hoy: ${formatearTrm(est.trm).texto}.`) : null),
    avisos.length ? h('ul', { class: 'avisos' }, avisos.map((a) => h('li', null, a))) : null,
    h('p', { class: 'nota' }, `Cotización ${est.codigo}. Peso estimado ${cot.pesoEstimadoLb ?? '—'} lb; si el producto pesa más, te avisamos antes de comprarlo.`),
    botonEnviar(f, cot));
}

const MENSAJES_LINK = {
  tienda_no_soportada: 'Esa tienda no está en nuestra lista. Sube una foto y escribe el precio.',
  url_invalida: 'No encontramos un link válido. Copia la dirección completa del producto (por ejemplo https://www.amazon.com/...).',
  tienda_no_responde: 'La tienda no respondió. Escribe el nombre y el precio, o sube una foto.',
  tienda_bloquea: 'Esta tienda no deja leer sus productos automáticamente. Escribe el nombre y el precio, o sube una foto.',
  sin_datos: 'No pudimos leer el producto. Escribe el nombre y el precio.',
  sin_red: 'Sin conexión con la tienda. Escribe el nombre y el precio.',
};

let ultimoLeido = null;

async function leerLink() {
  const campo = $('#link');
  const estado = $('#link-estado');
  const btn = $('#btn-leer');
  const texto = campo.value.trim();
  if (!texto) {
    estado.textContent = est.foto
      ? 'Con la foto ya puedes cotizar: escribe abajo el nombre y el precio en dólares. El link es opcional.'
      : 'Pega primero el link del producto.';
    if (est.foto) enfocarFaltante();
    return;
  }
  const url = extraerUrl(texto);
  if (!url) {
    estado.textContent = MENSAJES_LINK.url_invalida;
    return;
  }
  campo.value = url;
  if (btn.getAttribute('aria-disabled') === 'true') return;
  ultimoLeido = url;
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = 'Leyendo…';
  estado.textContent = 'Consultando la tienda…';
  try {
    const p = await pedir(`/api/cotizacion/producto?url=${encodeURIComponent(url)}`);
    est.producto = { url: p.url || url, imagen: p.imagen || null, tienda: p.tienda || null };
    if (p.titulo) $('#nombre').value = p.titulo;
    if (p.precioUsd) $('#precio').value = String(p.precioUsd);
    est.tipoManual = false;
    autoTipo();
    if (p.motivo) estado.textContent = MENSAJES_LINK[p.motivo] ?? MENSAJES_LINK.sin_datos;
    else if (!p.precioUsd) estado.textContent = 'Encontramos el producto, pero no el precio. Escríbelo en dólares.';
    else estado.textContent = 'Producto encontrado. Revisa los datos.';
  } catch (e) {
    est.producto = { url, imagen: null, tienda: null };
    estado.textContent = MENSAJES_LINK[e.codigo] ?? e.message;
  } finally {
    btn.removeAttribute('aria-disabled');
    btn.textContent = 'Leer producto';
    pintarResultado();
  }
}

function enfocarFaltante() {
  const f = leerFormulario();
  const campo = !f.nombre ? $('#nombre') : !f.precioUsd ? $('#precio') : null;
  campo?.focus();
}

function leerAlPegar() {
  setTimeout(() => {
    const url = extraerUrl($('#link').value);
    if (url && url !== ultimoLeido) leerLink();
  }, 0);
}

function onFoto(e) {
  const archivo = e.target.files?.[0] ?? null;
  if (est.fotoUrl) URL.revokeObjectURL(est.fotoUrl);
  est.foto = null;
  est.fotoUrl = null;
  if (archivo) {
    if (!archivo.type.startsWith('image/') || archivo.size > MAX_FOTO_BYTES) {
      anunciar('La foto debe ser una imagen de máximo 8 MB.');
      e.target.value = '';
    } else {
      est.foto = archivo;
      est.fotoUrl = URL.createObjectURL(archivo);
    }
  }
  pintarResultado();
  if (est.foto) enfocarFaltante();
}

function vistaActual() {
  const id = location.hash.replace(/^#\/?/, '').split(/[/?#]/)[0] || 'inicio';
  if (id === 'disponibles') return 'catalogo';
  return VISTAS.includes(id) ? id : 'inicio';
}

function mostrarVista() {
  const vista = vistaActual();
  for (const id of VISTAS) {
    const sec = document.getElementById(`vista-${id}`);
    if (sec) sec.hidden = id !== vista;
  }
  for (const a of document.querySelectorAll('#menu a')) {
    const activa = a.dataset.vista === vista;
    if (activa) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (vista === 'carrito') pintarCarrito();
  if (vista === 'ofertas') pintarListaOfertas();
  if (vista === 'inicio') pintarOfertasSemana();
  if (vista === 'catalogo') pintarCatalogo();
}

function enlazarMenu() {
  const links = [...document.querySelectorAll('#menu a')];
  for (const a of links) {
    a.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = links.indexOf(a);
      const sig = links[(i + (e.key === 'ArrowRight' ? 1 : links.length - 1)) % links.length];
      location.hash = sig.getAttribute('href');
      sig.focus();
    });
  }
}

async function iniciar() {
  enlazarMenu();
  $('#form-cotizar').addEventListener('submit', (e) => e.preventDefault());
  const [rBase, rTienda, rCatalogo] = await Promise.allSettled([pedir('/api/cotizar'), pedir('/api/tienda'), pedir('/api/catalogo')]);
  if (rBase.status === 'fulfilled') {
    est.categorias = rBase.value.categorias ?? [];
    est.trm = rBase.value.trm ?? null;
    est.trmOrigen = rBase.value.trmOrigen ?? null;
  }
  if (rTienda.status === 'fulfilled') est.tienda = rTienda.value;
  if (rCatalogo.status === 'fulfilled') est.catalogo = rCatalogo.value.productos ?? [];
  $('#tienda-nombre').textContent = est.tienda.nombre;
  document.title = est.tienda.nombre;
  if (est.trm) $('#pie-trm').textContent = `Precios aproximados según la TRM de hoy (${formatearTrm(est.trm).texto}). El valor final se confirma por chat antes de pagar.`;
  poblarTipos();
  pintarOfertasSemana();
  pintarListaOfertas();
  pintarCatalogo();
  pintarCarrito();
  mostrarVista();

  $('#btn-leer').addEventListener('click', leerLink);
  $('#link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); leerLink(); } });
  $('#link').addEventListener('paste', leerAlPegar);
  $('#link').addEventListener('change', leerAlPegar);
  $('#foto').addEventListener('change', onFoto);
  $('#nombre').addEventListener('input', () => { autoTipo(); pintarResultado(); });
  $('#tipo').addEventListener('change', () => { est.tipoManual = true; pintarResultado(); });
  for (const id of ['#precio', '#cantidad', '#detalles']) $(id).addEventListener('input', pintarResultado);
  $('#buscar-catalogo').addEventListener('input', pintarCatalogo);
  window.addEventListener('hashchange', mostrarVista);
  pintarResultado();
}

iniciar();
