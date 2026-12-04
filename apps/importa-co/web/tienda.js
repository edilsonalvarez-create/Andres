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
  tienda: { nombre: 'importa-co', whatsapp: null, mediosPago: [] },
  base: { umbralExencionUsd: null, diasEntrega: null, vigenciaHoras: null },
  cotActual: null,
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

function comprarProducto(p) {
  guardarCarrito(agregarItem(leerCarrito(), { tipo: 'catalogo', id: p.id, cantidad: 1 }));
  actualizarContador();
  location.hash = '#/carrito';
  anunciar(`${p.nombre} agregado al carrito.`);
}

function tarjetaProducto(p) {
  const sinStock = agotado(p);
  return h('article', { class: 'tarjeta tarjeta-catalogo', 'data-producto-id': p.id },
    imagenProducto(p.imagen, p.nombre, 'producto-img producto-img-catalogo'),
    h('h3', null, p.nombre),
    precioVisible(p),
    h('p', { class: `disponibilidad disponibilidad-${sinStock ? 'agotado' : p.disponibilidad}` }, textoDisponibilidad(p)),
    p.ejemplo ? h('span', { class: 'insignia insignia-ejemplo' }, 'Producto de ejemplo') : null,
    h('button', {
      type: 'button', class: 'btn btn-grande', disabled: sinStock || null, 'data-accion': 'comprar',
      'aria-label': `Comprar: ${p.nombre}`,
      onclick: () => comprarProducto(p),
    }, sinStock ? 'Agotado' : 'Comprar'));
}

function pintarProductosInicio() {
  const cont = $('#productos-inicio');
  const items = [...est.catalogo].sort((a, b) => Number(agotado(a)) - Number(agotado(b))).slice(0, 8);
  if (!items.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, 'Pronto tendremos productos disponibles. Mientras tanto, pega el link del que quieras.'));
    return;
  }
  poner(cont, items.map(tarjetaProducto),
    est.catalogo.length > items.length ? h('p', { class: 'ver-todos' }, h('a', { href: '#/catalogo' }, `Ver los ${est.catalogo.length} productos`)) : null);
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
  pintarExclusivasVista();
  $('#lista-ofertas').replaceChildren(...ofertas().map(tarjetaProducto));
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
    cont.replaceChildren(...[est.avisoPago, h('p', { class: 'nota' }, 'El carrito está vacío.'), h('a', { href: '#/catalogo' }, 'Ver catálogo')].filter(Boolean));
    actualizarContador();
    return;
  }
  cont.replaceChildren(...lineas.map((l) => h('article', { class: 'carrito-linea', 'data-linea': l.id },
    imagenProducto(l.imagen, l.nombre, 'producto-img'),
    h('div', null,
      h('h3', null, l.nombre),
      l.tipo === 'cotizacion' ? h('p', { class: 'meta' }, l.codigo || 'Cotización') : null,
      est.tienda.pagoEnLinea && !pagable(l) && l.disponible ? h('p', { class: 'nota nota-pago' }, 'Precio por confirmar: lo validamos por WhatsApp antes de cobrarlo.') : null,
      l.disponible ? h('p', { class: 'precio' }, formatearCop(l.precioUnitarioCop), l.cantidad > 1 ? ` × ${l.cantidad} = ${formatearCop(l.subtotal)}` : '') : h('p', { class: 'disponibilidad-agotado' }, 'Ya no está disponible')),
    h('label', { class: 'campo' }, 'Cantidad',
      h('input', {
        type: 'number', min: '1', max: l.tipo === 'cotizacion' ? '6' : '99', step: '1', value: String(l.cantidad),
        'data-accion': 'cantidad', 'data-linea': l.id, 'aria-label': `Cantidad de ${l.nombre}`,
        onchange: (e) => cambiarLinea(l.id, e.target.value),
      })),
    h('button', { type: 'button', class: 'btn btn-secundario', 'data-accion': 'quitar', 'data-linea': l.id, onclick: () => quitarLinea(l.id) }, 'Quitar'))),
  h('p', { class: 'carrito-total' }, 'Total: ', h('strong', { 'data-campo': 'total' }, formatearCop(total))),
  ...bloquePago(lineas, total),
  h('button', {
    type: 'button', class: est.tienda.pagoEnLinea ? 'btn btn-secundario' : 'btn btn-grande', 'data-accion': 'finalizar', disabled: total <= 0 || null,
    onclick: () => enviarAlChat(mensajePedido(lineasCarrito(leerCarrito(), est.catalogo))),
  }, est.tienda.whatsapp ? 'Finalizar pedido por WhatsApp' : 'Copiar pedido'));
  if (est.avisoPago) cont.prepend(est.avisoPago);
  actualizarContador();
}

const CLAVE_PAGO = 'importa-co:pago:v1';
const MENSAJES_PAGO = {
  no_configurado: 'El pago en línea no está disponible en este momento. Finaliza tu pedido por WhatsApp.',
  carrito_vacio: 'El carrito está vacío.',
  trm_no_disponible: 'No pudimos confirmar la tasa de cambio de hoy. Intenta de nuevo en unos minutos.',
  lineas_no_pagables: 'Algunos productos necesitan confirmación de precio antes de pagarse en línea.',
  monto_invalido: 'El total no es válido para pagar en línea.',
  precio_actualizado: 'Actualizamos los precios del carrito con la tasa de cambio de hoy. Revisa el nuevo total y vuelve a presionar Pagar.',
};

function pagable(l) {
  return l.disponible && (l.tipo === 'catalogo' || Boolean(l.sello));
}

function bloquePago(lineas, total) {
  if (!est.tienda.pagoEnLinea) return [];
  const disponibles = lineas.filter((l) => l.disponible);
  const listo = total > 0 && disponibles.length > 0 && disponibles.every(pagable);
  const estado = h('p', { class: 'nota', id: 'estado-pago', role: 'status' },
    listo ? 'Pagas exactamente el total que ves arriba, en la pasarela segura de Wompi.' : 'Para pagar en línea, quita los productos con precio por confirmar o finaliza el pedido por WhatsApp.');
  return [h('button', { type: 'button', class: 'btn btn-grande', 'data-accion': 'pagar', disabled: listo ? null : true, onclick: (e) => pagarWompi(e.currentTarget) }, 'Pagar ahora con Wompi'), estado];
}

async function pagarWompi(btn) {
  const items = leerCarrito();
  const { lineas, total } = lineasCarrito(items, est.catalogo);
  btn.disabled = true;
  btn.textContent = 'Preparando el pago…';
  let r = null;
  try {
    const resp = await fetch('/api/pago/iniciar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        totalCop: total,
        items: items.filter((it) => lineas.some((l) => l.id === it.id && l.disponible)).map((it) => ({ tipo: it.tipo, id: it.id, cantidad: it.cantidad, nombre: it.nombre ?? null, categoriaId: it.categoriaId ?? null, sello: it.sello ?? null })),
      }),
    });
    r = await resp.json().catch(() => null);
  } catch {
    r = null;
  }
  if (r?.ok && r.url) {
    try {
      localStorage.setItem(CLAVE_PAGO, JSON.stringify({ referencia: r.referencia, totalCop: r.totalCop, lineas: r.lineas, creado: Date.now() }));
    } catch { /* sin almacenamiento, el pago sigue */ }
    btn.textContent = 'Abriendo Wompi…';
    location.href = r.url;
    return;
  }
  if (Array.isArray(r?.lineas)) aplicarPreciosServidor(r.lineas);
  pintarCarrito();
  const nuevo = $('#estado-pago');
  if (nuevo) nuevo.textContent = MENSAJES_PAGO[r?.motivo] ?? 'No pudimos iniciar el pago. Intenta de nuevo o finaliza por WhatsApp.';
  if (nuevo) anunciar(nuevo.textContent);
}

function aplicarPreciosServidor(lineasServidor) {
  let items = leerCarrito();
  for (const l of lineasServidor) {
    const it = items.find((x) => x.id === l.id);
    if (!it) continue;
    if (l.motivo === 'precio_sin_verificar' && it.tipo === 'cotizacion') items = actualizarCotizacion(items, it.id, { sello: null });
    if (!l.motivo && it.tipo === 'cotizacion') items = actualizarCotizacion(items, it.id, { precioUnitarioCop: l.precioUnitarioCop, cantidad: l.cantidad });
    if (!l.motivo && it.tipo === 'catalogo') {
      const p = est.catalogo.find((x) => x.id === l.id);
      if (p) p.precioCop = l.precioUnitarioCop;
    }
  }
  guardarCarrito(items);
}

const ESTADOS_PAGO = {
  APPROVED: ['ok', 'Pago aprobado'],
  PENDING: ['espera', 'Pago en proceso'],
  DECLINED: ['error', 'El pago fue rechazado'],
  VOIDED: ['error', 'El pago fue anulado'],
  ERROR: ['error', 'El pago no se pudo completar'],
};

async function verificarRetornoPago() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id || !/^[\w-]{4,80}$/.test(id)) return;
  history.replaceState(null, '', '/#/carrito');
  est.avisoPago = h('div', { class: 'aviso-pago', role: 'status' }, 'Verificando tu pago con Wompi…');
  mostrarVista();
  let r = null;
  try { r = await pedir(`/api/pago/estado?id=${encodeURIComponent(id)}`); } catch { r = null; }
  let pendiente = null;
  try { pendiente = JSON.parse(localStorage.getItem(CLAVE_PAGO) || 'null'); } catch { pendiente = null; }
  if (!r?.ok) {
    est.avisoPago = h('div', { class: 'aviso-pago', 'data-tipo': 'espera', role: 'status' },
      h('strong', null, 'No pudimos confirmar el estado del pago.'),
      h('p', null, `Guarda este número de transacción: ${id}. Si se hizo el cobro, escríbenos y lo verificamos.`));
    pintarCarrito();
    return;
  }
  const [tipo, titulo] = ESTADOS_PAGO[r.estado] ?? ESTADOS_PAGO.PENDING;
  const coincide = pendiente?.referencia === r.referencia;
  const mensaje = [
    `Hola, acabo de pagar mi pedido en línea.`,
    `Referencia: ${r.referencia}`,
    `Transacción Wompi: ${r.id}`,
    `Valor pagado: ${formatearCop(r.totalCop)}`,
    ...(coincide && Array.isArray(pendiente.lineas) ? pendiente.lineas.map((l, i) => `${i + 1}. ${l.nombre} x${l.cantidad} — ${formatearCop(l.subtotal)}`) : []),
  ].join('\n');
  if (r.estado === 'APPROVED' && coincide) {
    guardarCarrito([]);
    try { localStorage.removeItem(CLAVE_PAGO); } catch { /* nada que limpiar */ }
  }
  est.avisoPago = h('div', { class: 'aviso-pago', 'data-tipo': tipo, role: 'status' },
    h('strong', null, titulo),
    h('p', null, `Referencia ${r.referencia} · ${formatearCop(r.totalCop)}`),
    r.estado === 'APPROVED' ? h('p', null, 'Te contactamos para confirmar la compra y el envío. Envíanos el comprobante para agilizarlo.') : null,
    r.estado === 'PENDING' ? h('button', { type: 'button', class: 'btn btn-secundario', onclick: () => { location.search = `?id=${encodeURIComponent(r.id)}`; } }, 'Consultar de nuevo') : null,
    r.estado === 'APPROVED' ? h('button', { type: 'button', class: 'btn', onclick: () => enviarAlChat(mensaje) }, est.tienda.whatsapp ? 'Enviar comprobante por WhatsApp' : 'Copiar comprobante') : null);
  pintarCarrito();
  if (r.estado === 'APPROVED' && !coincide) anunciar(titulo);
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

function agregarCotizacion(cot) {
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
    sello: est.producto.sello && actual.precioUsd === est.producto.precioUsd ? est.producto.sello : null,
  }));
  avisoAgregado(actual.nombre || 'La cotización');
}

function pintarBarraMovil() {
  const barra = $('#barra-movil');
  const cot = est.cotActual;
  const visible = vistaActual() === 'cotizar' && cot?.valido;
  barra.hidden = !visible;
  document.body.classList.toggle('con-barra', Boolean(visible));
  if (visible) $('#barra-movil-precio').textContent = formatearCop(cot.totalCop);
}

function vigenciaHasta(horas) {
  if (!Number.isFinite(horas) || horas <= 0) return null;
  const d = new Date(Date.now() + horas * 3600 * 1000);
  return new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(d);
}

function tablaDesglose(cot) {
  const d = cot.desglose;
  if (!d) return null;
  const fila = (etiqueta, valor, nota, clase) => h('tr', { class: clase || null },
    h('th', { scope: 'row' }, etiqueta, nota ? h('small', { class: 'desglose-nota' }, nota) : null),
    h('td', null, valor));
  return h('table', { class: 'desglose desglose-cliente', 'data-campo': 'desglose' },
    h('caption', { class: 'solo-lector' }, 'Desglose del precio final'),
    h('tbody', null,
      fila('Producto', formatearCop(d.productoCop), 'Precio en la tienda con impuesto de venta de EE. UU.'),
      fila('Envío a Colombia', formatearCop(d.envioCop), 'Flete internacional y seguro'),
      fila(cot.ivaExcluido && !cot.exento ? 'Arancel (sin IVA: bien excluido)' : 'Impuestos de importación', cot.exento ? 'Exento' : formatearCop(d.impuestosCop),
        cot.exento && Number.isFinite(cot.umbralExencionUsd) && cot.umbralExencionUsd > 0 ? `Compras de hasta USD ${cot.umbralExencionUsd} no pagan arancel ni IVA` : 'Arancel e IVA'),
      fila('Servicio, compra y pago', formatearCop(d.servicioCop), 'Compramos por ti, pago en pesos y acompañamiento'),
      fila('Total puesto en tu casa', formatearCop(d.totalCop), null, 'total')));
}

function botonEnviar(f, cot) {
  const etiqueta = cot?.valido ? 'Aceptar y enviar por WhatsApp' : 'Pedir cotización por WhatsApp';
  const sinNumero = !est.tienda.whatsapp;
  return h('div', { class: 'acciones' },
    cot?.valido ? h('button', {
      type: 'button', class: 'btn btn-grande', 'data-accion': 'agregar-cotizacion',
      onclick: () => agregarCotizacion(cot),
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
  est.cotActual = null;
  pintarBarraMovil();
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
  est.cotActual = cot?.valido ? cot : null;
  pintarBarraMovil();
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
    cot.exento ? h('p', { class: 'sello-exento', 'data-campo': 'exento' }, 'Sin arancel ni IVA de importación') : null,
    cot.desglose ? h('details', { class: 'rapido-incluye' }, h('summary', null, 'Qué incluye'), tablaDesglose(cot)) : null,
    h('ul', { class: 'incluye' },
      h('li', null, 'Todo incluido: producto, envío, impuestos de importación y nuestro servicio.'),
      vigenciaHasta(cot.vigenciaHoras) ? h('li', { 'data-campo': 'vigencia' }, `Cotización válida hasta el ${vigenciaHasta(cot.vigenciaHoras)}; si la tienda cambia el precio antes de comprar, te avisamos antes de cobrar.`) : null,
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
    est.producto = { url: p.url || url, imagen: p.imagen || null, tienda: p.tienda || null, precioUsd: p.precioUsd || null, sello: p.sello || null };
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

function textoDias(d) {
  if (!d?.min || !d?.max) return null;
  return d.min === d.max ? `${d.min} días hábiles` : `entre ${d.min} y ${d.max} días hábiles`;
}

function pintarFaq() {
  const b = est.base;
  const dias = textoDias(b.diasEntrega);
  const umbral = Number.isFinite(b.umbralExencionUsd) ? b.umbralExencionUsd : null;
  const preguntas = [
    ['¿El precio incluye todo?', 'Sí. El precio final incluye el producto, el impuesto de venta de EE. UU., el envío a Colombia, los impuestos de importación cuando aplican y nuestro servicio. Lo ves completo antes de pagar.'],
    ['¿Necesito tarjeta internacional o cuenta en Amazon?', 'No. Nosotros compramos el producto por ti y tú pagas en pesos.'],
    umbral ? ['¿Cuándo pago impuestos de importación?', `Las compras de hasta USD ${umbral} (valor del producto) no pagan arancel ni IVA por el régimen de envíos courier. Por encima de ese valor se paga arancel e IVA, y ya vienen incluidos en tu precio final.`] : null,
    dias ? ['¿Cuánto tarda en llegar?', `Normalmente ${dias} desde que compramos el producto en la tienda. Es una estimación: depende de la tienda y del despacho.`] : null,
    Number.isFinite(b.vigenciaHoras) ? ['¿Por cuánto tiempo vale la cotización?', `${b.vigenciaHoras} horas. Los precios de las tiendas cambian rápido; si el precio sube antes de comprar, te avisamos antes de cobrar.`] : null,
    ['¿Y si el producto pesa más de lo estimado?', 'El peso se estima por tipo de producto. Si al revisarlo pesa más, te avisamos antes de comprar.'],
    ['¿De qué tiendas puedo comprar?', 'Amazon, Walmart, Target, Nike, Sephora, Ulta, Best Buy, eBay y otras tiendas de EE. UU. Si tu tienda no lee el link, escribe el nombre y el precio o envíanos una foto.'],
  ].filter(Boolean);
  $('#faq').replaceChildren(...preguntas.map(([q, r]) => h('details', { class: 'faq-item' }, h('summary', null, q), h('p', null, r))));
}

function pintarConfianza() {
  const b = est.base;
  const dias = textoEntrega(b.diasEntrega);
  if (dias) $('#paso-entrega').textContent = `Puesto en tu casa. Llega en ${dias}.`;
  const medios = est.tienda.mediosPago || [];
  $('#bloque-pagos').hidden = !medios.length;
  $('#medios-pago').replaceChildren(...medios.map((m) => h('li', null, m)));
  const wa = $('#whatsapp-flotante');
  if (est.tienda.whatsapp) {
    wa.href = enlaceWhatsapp(est.tienda.whatsapp, 'Hola, quiero comprar un producto de Estados Unidos.');
    wa.hidden = false;
  }
}

const rapido = { ticket: 0, producto: null, cot: null, carga: null };
const TIENDAS_DESTACADAS = ['Amazon', 'Walmart', 'Target', 'Best Buy', 'eBay', 'Nike', 'Apple'];
const reducirMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function tituloCorto(t) {
  const limpio = String(t || '').replace(/\s+/g, ' ').trim();
  return limpio.length > 90 ? `${limpio.slice(0, 87).trimEnd()}…` : limpio;
}

const SENALES = {
  minimo_historico: 'Precio más bajo registrado',
  mejor_precio: 'Mejor precio del mercado',
  bajo_promedio: 'Por debajo de su promedio de 90 días',
};
const MAX_EXCLUSIVAS_INICIO = 8;
const exc = { ofertas: [], segmentos: [], descuentoMinPct: 50, generadoEn: null, cargado: false, filtroInicio: 'todas', filtroVista: 'todas' };

function nombreOferta(t) {
  const base = String(t || '').replace(/\s+for\s+(?:about\s+)?\$[\d,.]+.*$/i, '').replace(/\s+/g, ' ').trim();
  return tituloCorto(base || t);
}

function agregarExclusiva(o) {
  guardarCarrito(agregarItem(leerCarrito(), {
    tipo: 'cotizacion',
    id: `of-${o.id}`.slice(0, 40),
    codigo: est.codigo,
    nombre: nombreOferta(o.titulo),
    precioUnitarioCop: o.precioCop,
    cantidad: 1,
    url: o.url,
    imagen: o.imagen,
    precioUsd: o.precioUsd,
    categoriaId: o.categoriaId,
    sello: o.sello || null,
  }));
  est.codigo = codigoCotizacion();
  actualizarContador();
  location.hash = '#/carrito';
  anunciar(`${nombreOferta(o.titulo)} agregado al carrito.`);
}

function tarjetaExclusiva(o) {
  const nombre = nombreOferta(o.titulo);
  const senal = o.senales.map((s) => SENALES[s]).find(Boolean);
  return h('article', { class: 'tarjeta tarjeta-catalogo tarjeta-oferta', 'data-oferta-id': o.id, 'data-segmento': o.segmento },
    h('div', { class: 'oferta-media' },
      imagenProducto(o.imagen, nombre, 'producto-img producto-img-catalogo'),
      h('span', { class: 'oferta-badge', 'data-descuento': String(o.descuentoPct) }, `-${o.descuentoPct}%`)),
    h('h3', { title: o.titulo }, nombre),
    h('p', { class: 'oferta-precio' },
      h('strong', null, formatearCop(o.precioCop)),
      ' ', h('s', { class: 'precio-original' }, formatearCop(o.precioAntesCop))),
    h('p', { class: 'oferta-ahorro' }, `Ahorras ${formatearCop(o.ahorroCop)}`),
    senal ? h('p', { class: 'oferta-senal' }, senal) : null,
    h('button', {
      type: 'button', class: 'btn btn-grande', 'data-accion': 'lo-quiero',
      'aria-label': `Lo quiero: ${nombre}`,
      onclick: () => agregarExclusiva(o),
    }, 'Lo quiero'));
}

function pintarTabs(cont, activo, alElegir) {
  const total = exc.ofertas.length;
  const opciones = [{ id: 'todas', nombre: 'Todas', n: total }, ...exc.segmentos];
  poner(cont, opciones.map((s) => h('button', {
    type: 'button', role: 'tab', class: 'segmento', 'data-segmento': s.id,
    'aria-selected': s.id === activo ? 'true' : 'false',
    onclick: () => alElegir(s.id),
  }, s.nombre, ' ', h('span', { class: 'segmento-n' }, String(s.n)))));
}

function filtrarExclusivas(seg) {
  return seg === 'todas' ? exc.ofertas : exc.ofertas.filter((o) => o.segmento === seg);
}

function textoPieExclusivas() {
  const hora = exc.generadoEn ? new Date(exc.generadoEn).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  return `Precios puestos en Colombia con envío, impuestos y servicio. Descuento calculado contra el precio anterior publicado por la tienda (fuente: DealNews). Sujeto a disponibilidad; lo confirmamos por chat antes de pagar.${hora ? ` Actualizado: ${hora.replace(/\.$/, '')}.` : ''}`;
}

function pintarExclusivasInicio() {
  const bloque = $('#bloque-exclusivas');
  if (!exc.ofertas.length) {
    bloque.hidden = true;
    return;
  }
  bloque.hidden = false;
  $('#exclusivas-sub').textContent = `Productos con descuentos reales de ${exc.descuentoMinPct}% o más en tiendas de EE. UU., del mayor al menor descuento.`;
  pintarTabs($('#exclusivas-tabs'), exc.filtroInicio, (id) => { exc.filtroInicio = id; pintarExclusivasInicio(); });
  const items = filtrarExclusivas(exc.filtroInicio);
  poner($('#exclusivas-inicio'), items.slice(0, MAX_EXCLUSIVAS_INICIO).map(tarjetaExclusiva));
  const ver = $('#exclusivas-ver');
  ver.hidden = items.length <= MAX_EXCLUSIVAS_INICIO;
  ver.firstChild.textContent = `Ver las ${items.length} ofertas`;
  $('#exclusivas-pie').textContent = textoPieExclusivas();
}

function pintarExclusivasVista() {
  const cont = $('#lista-exclusivas');
  if (!exc.cargado) {
    poner(cont, h('p', { class: 'nota' }, 'Buscando las mejores ofertas...'));
    return;
  }
  if (!exc.ofertas.length) {
    $('#ofertas-tabs').replaceChildren();
    poner(cont, h('p', { class: 'nota' }, `Hoy no encontramos productos con ${exc.descuentoMinPct}% o más de descuento verificado. Vuelve más tarde o cotiza el producto que quieras.`));
    $('#ofertas-pie').textContent = '';
    return;
  }
  pintarTabs($('#ofertas-tabs'), exc.filtroVista, (id) => { exc.filtroVista = id; pintarExclusivasVista(); });
  poner(cont, filtrarExclusivas(exc.filtroVista).map(tarjetaExclusiva));
  $('#ofertas-pie').textContent = textoPieExclusivas();
}

async function cargarExclusivas() {
  try {
    const r = await pedir('/api/ofertas-exclusivas');
    exc.ofertas = Array.isArray(r.ofertas) ? r.ofertas.filter((o) => o && o.precioCop > 0 && o.precioAntesCop > o.precioCop) : [];
    exc.segmentos = Array.isArray(r.segmentos) ? r.segmentos : [];
    exc.descuentoMinPct = r.descuentoMinPct ?? 50;
    exc.generadoEn = r.generadoEn ?? null;
  } catch {
    exc.ofertas = [];
  }
  exc.cargado = true;
  pintarExclusivasInicio();
  pintarExclusivasVista();
}

function sumarDiasHabiles(fecha, dias) {
  const d = new Date(fecha);
  let n = 0;
  while (n < dias) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n++;
  }
  return d;
}

function fechaEstimada(dias) {
  if (!dias?.min || !dias?.max) return null;
  const f = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'long' });
  const hoy = new Date();
  const a = f.format(sumarDiasHabiles(hoy, dias.min));
  const b = f.format(sumarDiasHabiles(hoy, dias.max));
  return a === b ? a : `${a} a ${b}`;
}

const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

function modoCotizador(modo) {
  const ocultar = modo === 'cargando' || modo === 'resultado' || modo === 'foto';
  $('#form-hero').hidden = ocultar;
  $('#hero-tiendas').hidden = ocultar;
  $('#hero-foto').hidden = ocultar;
}

function fotoHero(e) {
  const archivo = e.target.files?.[0] ?? null;
  e.target.value = '';
  if (!archivo) return;
  if (!archivo.type.startsWith('image/') || archivo.size > MAX_FOTO_BYTES) {
    anunciar('La foto debe ser una imagen de máximo 8 MB.');
    return;
  }
  if (est.fotoUrl) URL.revokeObjectURL(est.fotoUrl);
  est.foto = archivo;
  est.fotoUrl = URL.createObjectURL(archivo);
  rapido.cot = null;
  rapido.producto = { url: null, titulo: '', imagen: est.fotoUrl, precioUsd: null, categoriaId: null, foto: true, encontrado: null };
  identificarFoto(archivo);
}

async function reducirFoto(archivo, lado = 1280, calidad = 0.82) {
  const bmp = await createImageBitmap(archivo);
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(bmp.width * escala));
  lienzo.height = Math.max(1, Math.round(bmp.height * escala));
  lienzo.getContext('2d').drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
  bmp.close?.();
  const url = lienzo.toDataURL('image/jpeg', calidad);
  return { imagen: url.slice(url.indexOf(',') + 1), tipo: 'image/jpeg' };
}

const MENSAJES_FOTO = {
  no_identificado: 'No logramos reconocer el producto en la foto. Escribe qué es y cuánto cuesta, o envíanos la foto por WhatsApp.',
  sin_precio: 'Reconocimos el producto, pero no encontramos un precio confiable en tiendas de EE. UU. Escríbelo si lo conoces o envíanos la foto.',
  limite_ip: 'Ya hiciste varias cotizaciones con foto en la última hora. Escribe el precio o envíanos la foto por WhatsApp.',
  limite_diario: 'La búsqueda automática por foto está ocupada en este momento. Escribe el precio o envíanos la foto por WhatsApp.',
};

async function identificarFoto(archivo) {
  const mi = ++rapido.ticket;
  modoCotizador('cargando');
  const fin = mostrarCarga(0, FASES_FOTO, 0.012);
  let r = null;
  try {
    const cuerpo = await reducirFoto(archivo);
    const resp = await fetch('/api/cotizar/foto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    r = await resp.json().catch(() => null);
  } catch {
    r = null;
  }
  if (mi !== rapido.ticket) return;
  const p = rapido.producto;
  if (r?.nombre) {
    p.titulo = r.nombre;
    p.categoriaId = r.categoriaId || idCategoria(r.nombre);
  }
  if (r?.valido && r.precioUsd > 0) {
    p.url = r.urlTienda || null;
    if (r.imagenTienda) p.imagen = r.imagenTienda;
    p.encontrado = { tienda: r.tienda, verificado: Boolean(r.precioVerificado) };
    p.sello = r.sello || null;
    p.precioSellado = r.precioUsd;
    detenerCarga();
    await precioRapido(r.precioUsd, 90);
    return;
  }
  fin();
  detenerCarga();
  pintarFotoHero(MENSAJES_FOTO[r?.motivo] ?? 'Escribe qué producto es y cuánto cuesta en la tienda, o envíanos la foto por WhatsApp.');
}

function pintarFotoHero(aviso = '') {
  modoCotizador('foto');
  const nombre = h('input', { id: 'nombre-foto', type: 'text', maxlength: '200', placeholder: 'Ej.: Tenis Nike Air Max 90 talla 42', value: rapido.producto.titulo || '' });
  const precio = h('input', { id: 'precio-foto', type: 'number', inputmode: 'decimal', min: '0.01', step: '0.01', placeholder: 'Ej.: 89.99', value: rapido.producto.precioUsd ? String(rapido.producto.precioUsd) : '' });
  const wa = est.tienda.whatsapp;
  pintarRapido(h('form', { class: 'cot-tarjeta cot-precio cot-foto', novalidate: true, 'data-estado': 'foto', onsubmit: (e) => {
    e.preventDefault();
    const n = Number(precio.value);
    if (!(Number.isFinite(n) && n > 0)) {
      precio.focus();
      anunciar('Escribe el precio en dólares que ves en la tienda.');
      return;
    }
    rapido.producto.titulo = nombre.value.trim();
    rapido.producto.categoriaId = idCategoria(rapido.producto.titulo);
    rapido.producto.encontrado = null;
    precioRapido(n);
  } },
  h('div', { class: 'cot-cab' },
    imagenProducto(est.fotoUrl, 'Foto del producto', 'producto-img cot-img'),
    h('div', { class: 'cot-cab-texto' },
      h('p', { class: 'cot-titulo' }, rapido.producto.titulo ? tituloCorto(rapido.producto.titulo) : 'Tu foto'),
      h('button', { type: 'button', class: 'btn-enlace', onclick: () => $('#foto-hero').click() }, 'Cambiar foto'))),
  aviso ? h('p', { class: 'cot-aviso-texto', role: 'status' }, aviso) : null,
  h('label', { for: 'nombre-foto' }, '¿Qué producto es? (opcional)'),
  nombre,
  h('label', { for: 'precio-foto' }, '¿Cuánto cuesta en la tienda? (USD)'),
  h('div', { class: 'fila-link' }, precio, h('button', { type: 'submit', class: 'btn' }, 'Calcular')),
  h('div', { class: 'cot-acciones' },
    h('button', { type: 'button', class: 'btn btn-secundario', onclick: () => {
      const n = nombre.value.trim();
      enviarAlChat(`Hola, quiero cotizar este producto (${est.codigo}):\nProducto: ${n || 'ver foto'}\n¿Me puedes dar el precio puesto en Colombia?\nTe adjunto la foto del producto.`);
    } }, wa ? 'No sé el precio: enviar foto por WhatsApp' : 'No sé el precio: copiar mensaje para el chat'),
    h('button', { type: 'button', class: 'btn btn-secundario', onclick: cotizarOtro }, 'Volver al link')),
  wa && !navigator.canShare?.({ files: [est.foto] }) ? h('p', { class: 'cot-aviso-texto cot-nota-foto' }, 'Al abrir el chat, adjunta la foto.') : null));
  precio.focus();
}

function detenerCarga() {
  if (rapido.carga) clearInterval(rapido.carga);
  rapido.carga = null;
}

const FASES_LINK = [[0, 'Buscando producto…'], [35, 'Leyendo precio y peso…'], [65, 'Calculando envío e impuestos…'], [88, 'Casi listo…']];
const FASES_FOTO = [[0, 'Analizando tu foto…'], [15, 'Identificando marca y modelo…'], [35, 'Buscando el precio en tiendas de EE. UU.…'], [70, 'Verificando el precio en la tienda…'], [88, 'Calculando envío e impuestos…']];

function mostrarCarga(inicio = 0, fases = FASES_LINK, ritmo = 0.05) {
  detenerCarga();
  const texto = h('p', { class: 'carga-texto' }, fases[0][1]);
  const relleno = h('span', { class: 'carga-relleno' });
  const pct = h('span', { class: 'carga-pct' }, '0%');
  const barra = h('div', { class: 'carga-barra', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-label': 'Progreso de la cotización' }, relleno);
  pintarRapido(h('div', { class: 'cot-tarjeta cot-carga', 'data-estado': 'cargando' },
    h('span', { class: 'carga-anillo', 'aria-hidden': 'true' }), texto, barra, pct));
  let p = inicio;
  const pintarPct = () => {
    relleno.style.width = `${p}%`;
    pct.textContent = `${Math.round(p)}%`;
    barra.setAttribute('aria-valuenow', String(Math.round(p)));
    texto.textContent = fases.filter(([desde]) => p >= desde).pop()[1];
  };
  rapido.carga = setInterval(() => {
    p = Math.min(95, p + (95 - p) * ritmo + 0.3 * (ritmo / 0.05));
    pintarPct();
  }, 120);
  pintarPct();
  return () => {
    p = 100;
    pintarPct();
    detenerCarga();
  };
}

function cotizarOtro() {
  rapido.ticket++;
  detenerCarga();
  pintarRapido();
  modoCotizador('inicio');
  $('#link-hero').value = '';
  $('#link-hero').focus();
}

function agregarRapido() {
  const { producto: p, cot } = rapido;
  if (!p || !cot?.valido) return false;
  guardarCarrito(agregarItem(leerCarrito(), {
    tipo: 'cotizacion',
    id: est.codigo,
    codigo: est.codigo,
    nombre: tituloCorto(p.titulo) || 'Producto cotizado',
    precioUnitarioCop: cot.precioUnitarioCop,
    cantidad: 1,
    url: p.url,
    imagen: p.foto ? null : p.imagen,
    detalles: p.foto ? 'Cotizado con foto' : '',
    precioUsd: p.precioUsd,
    categoriaId: p.categoriaId,
    sello: p.sello && p.precioSellado === p.precioUsd ? p.sello : null,
  }));
  est.codigo = codigoCotizacion();
  actualizarContador();
  return true;
}

function pintarRapido(...nodos) {
  poner($('#rapido'), ...nodos);
}

function avisoTienda() {
  const wa = est.tienda.whatsapp;
  modoCotizador('error');
  pintarRapido(h('div', { class: 'cot-tarjeta cot-aviso', 'data-estado': 'tienda-no-soportada', role: 'alert' },
    h('p', { class: 'cot-aviso-titulo' }, 'Todavía no cotizamos automáticamente desde esa tienda.'),
    h('p', { class: 'cot-aviso-texto' }, 'Búscalo en una de estas tiendas, cotízalo con una foto o escríbenos y lo revisamos contigo.'),
    h('ul', { class: 'cot-chips' }, TIENDAS_DESTACADAS.map((t) => h('li', null, t))),
    h('div', { class: 'cot-acciones' },
      h('a', { class: 'btn', href: '#/cotizar' }, 'Cotizar con foto'),
      wa ? h('a', { class: 'btn btn-secundario', href: enlaceWhatsapp(wa, `Hola, quiero cotizar este producto: ${rapido.producto?.url ?? ''}`), target: '_blank', rel: 'noopener' }, 'Escribir por WhatsApp') : null)));
}

function pedirPrecio(texto) {
  modoCotizador('error');
  const input = h('input', { id: 'precio-rapido', type: 'number', inputmode: 'decimal', min: '0.01', step: '0.01', placeholder: 'Ej.: 89.99' });
  const p = rapido.producto;
  pintarRapido(h('form', { class: 'cot-tarjeta cot-precio', novalidate: true, 'data-estado': 'falta-precio', onsubmit: (e) => {
    e.preventDefault();
    const n = Number(input.value);
    if (Number.isFinite(n) && n > 0) precioRapido(n);
    else input.focus();
  } },
  p.titulo ? h('div', { class: 'cot-cab' }, imagenProducto(p.imagen, p.titulo, 'producto-img cot-img'), h('p', { class: 'cot-titulo' }, tituloCorto(p.titulo))) : null,
  h('p', { class: 'cot-aviso-texto' }, texto),
  h('label', { for: 'precio-rapido' }, '¿Cuánto cuesta en la tienda? (USD)'),
  h('div', { class: 'fila-link' }, input, h('button', { type: 'submit', class: 'btn' }, 'Calcular'))));
  input.focus();
}

async function precioRapido(precioUsd, inicio = 0) {
  const mi = ++rapido.ticket;
  const p = rapido.producto;
  p.precioUsd = precioUsd;
  modoCotizador('cargando');
  const fin = mostrarCarga(inicio);
  let cot = null;
  try {
    cot = await pedir(`/api/cotizar?${new URLSearchParams({ precioUsd: String(precioUsd), cantidad: '1', categoria: p.categoriaId })}`);
  } catch { cot = null; }
  if (mi !== rapido.ticket) return;
  fin();
  if (!cot?.valido) {
    modoCotizador('error');
    pintarRapido(h('div', { class: 'cot-tarjeta cot-aviso', role: 'alert' },
      h('p', { class: 'cot-aviso-titulo' }, 'No pudimos calcular este producto.'),
      h('p', { class: 'cot-aviso-texto' }, cot?.motivo === 'trm_no_disponible' ? 'No tenemos la tasa de cambio de hoy. Inténtalo en unos minutos o escríbenos.' : 'Escríbenos y lo cotizamos contigo.'),
      h('div', { class: 'cot-acciones' }, h('a', { class: 'btn', href: '#/cotizar' }, 'Cotizar manualmente'))));
    return;
  }
  rapido.cot = cot;
  const fecha = fechaEstimada(cot.diasEntrega);
  const totalUsd = cot.trm ? cot.precioUnitarioCop / cot.trm : null;
  const fila = (a, b, clase) => h('div', { class: `cot-fila${clase ? ` ${clase}` : ''}` }, h('span', null, a), h('span', null, b));
  const listo = () => {
    modoCotizador('resultado');
    pintarRapido(h('article', { class: 'cot-tarjeta cot-resultado', 'data-campo': 'rapido' },
      h('div', { class: 'cot-cab' },
        imagenProducto(p.imagen, p.titulo, 'producto-img cot-img'),
        h('div', { class: 'cot-cab-texto' },
          h('p', { class: 'cot-titulo' }, tituloCorto(p.titulo) || 'Tu producto'),
          h('p', { class: 'cot-meta' }, `Precio: ${usd(precioUsd)}`),
          p.encontrado ? h('p', { class: 'cot-meta' }, p.encontrado.verificado ? `Precio verificado en ${p.encontrado.tienda || 'la tienda'}` : `Precio encontrado en ${p.encontrado.tienda || 'una tienda de EE. UU.'}`, p.url ? ' · ' : null, p.url ? h('a', { href: p.url, target: '_blank', rel: 'noopener noreferrer' }, 'ver producto') : null) : null,
          Number.isFinite(cot.pesoEstimadoLb) ? h('p', { class: 'cot-meta' }, `Peso estimado: ${cot.pesoEstimadoLb} lb`) : null,
          fecha ? h('p', { class: 'cot-pastilla' }, `Fecha estimada: ${fecha}`) : null)),
      h('div', { class: 'cot-filas' },
        fila('Valor del producto', usd(precioUsd), 'cot-fila-fuerte'),
        totalUsd ? fila('Envío, impuestos y servicio', usd(Math.max(0, totalUsd - precioUsd))) : null,
        totalUsd ? fila('Total USD', usd(totalUsd), 'cot-fila-total') : null,
        cot.trm ? fila('TRM actual', `${formatearCop(Math.round(cot.trm))} / USD`, 'cot-fila-suave') : null,
        cot.exento ? fila('Impuestos de importación', 'Exento', 'cot-fila-suave') : null,
        !cot.exento && cot.ivaExcluido ? fila('IVA de importación', 'Excluido', 'cot-fila-suave') : null),
      fecha ? h('div', { class: 'cot-fecha' }, h('span', null, 'Fecha estimada'), h('span', null, fecha)) : null,
      h('div', { class: 'cot-final' },
        h('p', { class: 'cot-final-etiqueta' }, 'Precio final en COP'),
        h('p', { class: 'cot-final-valor', 'data-campo': 'precio-rapido' }, formatearCop(cot.precioUnitarioCop)),
        h('p', { class: 'cot-final-nota' }, 'Incluye envío internacional, seguro, impuestos de importación y nuestro servicio.')),
      h('div', { class: 'cot-botones' },
        h('button', { type: 'button', class: 'cot-btn cot-btn-secundario', 'data-accion': 'agregar-rapido', onclick: () => {
          if (agregarRapido()) avisoAgregado(tituloCorto(p.titulo) || 'El producto');
        } }, 'Agregar al carrito'),
        h('button', { type: 'button', class: 'cot-btn cot-btn-primario', 'data-accion': 'comprar-rapido', onclick: () => {
          if (agregarRapido()) location.hash = '#/carrito';
        } }, 'Continuar y comprar')),
      p.encontrado ? h('button', { type: 'button', class: 'cot-otro', onclick: () => pintarFotoHero('Corrige el nombre o el precio y recalculamos.') }, '¿No es este producto? Corregir') : null,
      h('button', { type: 'button', class: 'cot-otro', onclick: cotizarOtro }, 'Cotizar otro producto')));
    $('#rapido').scrollIntoView({ block: 'nearest', behavior: reducirMovimiento() ? 'auto' : 'smooth' });
  };
  if (reducirMovimiento()) listo();
  else setTimeout(() => { if (mi === rapido.ticket) listo(); }, 250);
}

async function cotizarRapido(texto) {
  const mi = ++rapido.ticket;
  rapido.cot = null;
  const url = extraerUrl(texto);
  if (!url) {
    modoCotizador('error');
    pintarRapido(h('div', { class: 'cot-tarjeta cot-aviso', role: 'alert' },
      h('p', { class: 'cot-aviso-titulo' }, 'Ese no parece un link de producto.'),
      h('p', { class: 'cot-aviso-texto' }, 'Copia la dirección completa del producto, por ejemplo https://www.amazon.com/...')));
    return;
  }
  modoCotizador('cargando');
  const fin = mostrarCarga();
  let p = null;
  let error = null;
  try { p = await pedir(`/api/cotizacion/producto?url=${encodeURIComponent(url)}`); } catch (e) { error = e; }
  if (mi !== rapido.ticket) return;
  rapido.producto = {
    url: p?.url || url, titulo: p?.titulo || '', imagen: p?.imagen || null,
    precioUsd: p?.precioUsd || null, categoriaId: idCategoria(p?.titulo || ''),
    sello: p?.sello || null, precioSellado: p?.precioUsd || null,
  };
  if (rapido.producto.precioUsd) {
    detenerCarga();
    await precioRapido(rapido.producto.precioUsd, 55);
    return;
  }
  fin();
  detenerCarga();
  const motivo = error?.codigo ?? p?.motivo ?? null;
  if (motivo === 'tienda_no_soportada') {
    avisoTienda();
    return;
  }
  pedirPrecio(rapido.producto.titulo
    ? 'Encontramos el producto, pero la tienda no mostró el precio. Escríbelo y te damos el valor puesto en Colombia.'
    : 'No pudimos leer esa página. Escribe el precio que ves en la tienda y te damos el valor puesto en Colombia.');
}

function enlazarHero() {
  $('#form-hero').addEventListener('submit', (e) => {
    e.preventDefault();
    const texto = $('#link-hero').value.trim();
    if (!texto) {
      $('#link-hero').focus();
      return;
    }
    cotizarRapido(texto);
  });
  $('#link-hero').addEventListener('paste', () => setTimeout(() => {
    if (extraerUrl($('#link-hero').value)) $('#form-hero').requestSubmit();
  }, 0));
  $('#btn-foto-hero').addEventListener('click', () => $('#foto-hero').click());
  $('#foto-hero').addEventListener('change', fotoHero);
  $('#barra-movil-btn').addEventListener('click', () => { if (est.cotActual) agregarCotizacion(est.cotActual); });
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
  if (vista === 'inicio') pintarProductosInicio();
  if (vista === 'catalogo') pintarCatalogo();
  pintarBarraMovil();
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
    est.base = {
      umbralExencionUsd: rBase.value.umbralExencionUsd ?? null,
      diasEntrega: rBase.value.diasEntrega ?? null,
      vigenciaHoras: rBase.value.vigenciaHoras ?? null,
    };
  }
  if (rTienda.status === 'fulfilled') est.tienda = { ...est.tienda, ...rTienda.value };
  if (rCatalogo.status === 'fulfilled') est.catalogo = rCatalogo.value.productos ?? [];
  $('#tienda-nombre').textContent = est.tienda.nombre;
  document.title = est.tienda.nombre;
  if (est.trm) $('#pie-trm').textContent = est.tienda.pagoEnLinea
    ? `Precios en pesos según la TRM de hoy (${formatearTrm(est.trm).texto}). Al pagar en línea se cobra exactamente el total del carrito.`
    : `Precios aproximados según la TRM de hoy (${formatearTrm(est.trm).texto}). El valor final se confirma por chat antes de pagar.`;
  poblarTipos();
  pintarConfianza();
  pintarFaq();
  enlazarHero();
  pintarOfertasSemana();
  pintarProductosInicio();
  pintarListaOfertas();
  pintarCatalogo();
  pintarCarrito();
  mostrarVista();
  cargarExclusivas();
  verificarRetornoPago();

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
