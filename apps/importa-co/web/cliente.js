import { h, vaciar, urlSegura } from './dom.js';
import { categoriaDe } from '/compartido/categorias/categorias.js';
import { formatearCop, formatearTrm } from '/compartido/formato/formato.js';
import { codigoCotizacion, enlaceWhatsapp, extraerUrl, nombreDesdeUrl } from '/compartido/cotizacion/cotizacion.js';
import * as api from './servicios/cliente.js';
import { crearTienda } from './tienda.js';
import { crearCarrito } from './carrito.js';

const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const LADO_MAX_FOTO = 1568;
const $ = (s) => document.querySelector(s);

const est = {
  condiciones: { categorias: [], entrega: null, limites: null },
  cot: null,
  trm: null,
  tienda: { nombre: 'importa-co', whatsapp: null, leerFotos: false },
  catalogo: [],
  producto: { url: null, imagen: null, tienda: null },
  foto: null,
  referenciaCop: null,
  busqueda: { ofertas: [], nombre: null, elegida: null, turno: 0 },
  fotoUrl: null,
  tipoManual: false,
  codigo: codigoCotizacion(),
};

function poner(el, ...nodos) {
  el.replaceChildren(...nodos.flat().filter((x) => x !== null && x !== undefined && x !== false));
}

function anunciar(texto) {
  $('#anuncio').textContent = texto;
}

function imagenSegura(src) {
  if (typeof src === 'string' && /^\/catalogo\/[\w.-]+$/.test(src)) return src;
  return urlSegura(src);
}

function marcador(nombre) {
  return h('div', { class: 'producto-img producto-img-vacia', 'aria-hidden': 'true' }, (nombre || '?').trim().charAt(0).toUpperCase());
}

function imagenProducto(src, nombre, clase = 'producto-img') {
  const segura = src && src.startsWith('blob:') ? src : imagenSegura(src);
  if (!segura) return marcador(nombre);
  const img = h('img', { class: clase, src: segura, alt: nombre || 'Producto', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(marcador(nombre)));
  return img;
}

function categorias() {
  return est.condiciones.categorias;
}

function poblarTipos() {
  const sel = $('#tipo');
  vaciar(sel);
  for (const c of categorias()) sel.append(h('option', { value: c.id }, c.nombre));
  sel.value = 'otros';
}

function categoriaSeleccionada() {
  return categorias().find((c) => c.id === $('#tipo').value) ?? categorias().find((c) => c.id === 'otros');
}

function autoTipo() {
  if (est.tipoManual) return;
  const nombre = $('#nombre').value.trim();
  if (!nombre) return;
  const cat = categoriaDe(nombre, categorias());
  if (cat) $('#tipo').value = cat.id;
}

function leerFormulario() {
  const precio = Number($('#precio').value);
  const cantidad = Math.min(6, Math.max(1, Math.trunc(Number($('#cantidad').value) || 1)));
  return {
    nombre: $('#nombre').value.trim(),
    precioUsd: Number.isFinite(precio) && precio > 0 ? precio : null,
    cantidad,
    detalles: $('#detalles').value.trim(),
    categoria: categoriaSeleccionada(),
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
  if (est.producto.tienda) lineas.push(`Tienda en EE. UU.: ${est.producto.tienda}`);
  if (est.producto.url) lineas.push(`Link: ${est.producto.url}`);
  lineas.push(`Cantidad: ${f.cantidad}`);
  if (f.precioUsd) lineas.push(`Precio en EE. UU.: USD ${f.precioUsd.toFixed(2)}`);
  if (cot?.valido) {
    lineas.push(`Precio puesto en Colombia: ${formatearCop(cot.precioUnitarioCop)} c/u, total ${formatearCop(cot.totalCop)}`);
    lineas.push(`TRM usada: ${formatearTrm(cot.trm?.valor).texto}`);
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
      anunciar('Cotización compartida.');
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  if (!numero) {
    try {
      await navigator.clipboard.writeText(texto);
      anunciar('Cotización copiada. Pégala en el chat con el vendedor.');
    } catch {
      anunciar('No se pudo copiar la cotización.');
    }
    return;
  }
  window.open(enlaceWhatsapp(numero, texto), '_blank', 'noopener');
}

function actualizarProgreso(f, listo) {
  const hechos = { producto: Boolean(f.nombre || est.foto || est.producto.url), precio: Boolean(f.precioUsd), cotizacion: listo };
  let actualMarcado = false;
  for (const li of document.querySelectorAll('#progreso li')) {
    const hecho = hechos[li.dataset.paso];
    const actual = !hecho && !actualMarcado;
    if (actual) actualMarcado = true;
    li.className = hecho ? 'hecho' : actual ? 'actual' : '';
    if (actual) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  }
}

function resumenPedido(f, cot) {
  const productoCop = Math.round(f.precioUsd * f.cantidad * cot.trm.valor);
  const resto = cot.totalCop - productoCop;
  if (!(resto > 0)) return null;
  return h('table', { class: 'desglose resumen-pedido', 'data-campo': 'resumen-pedido' },
    h('caption', { class: 'solo-lector' }, 'Resumen del pedido'),
    h('tbody', null,
      h('tr', null, h('th', { scope: 'row' }, `Producto en EE. UU. (USD ${(f.precioUsd * f.cantidad).toFixed(2)})`), h('td', null, formatearCop(productoCop))),
      h('tr', null, h('th', { scope: 'row' }, 'Envío, impuestos (EE. UU. y Colombia) y gestión'), h('td', null, formatearCop(resto))),
      h('tr', { class: 'total' }, h('th', { scope: 'row' }, 'Total puesto en Colombia'), h('td', null, formatearCop(cot.totalCop)))));
}

function pintarResultado() {
  const cuerpo = $('#resultado-cuerpo');
  const f = leerFormulario();
  const hayAlgo = f.nombre || f.precioUsd || est.foto || est.producto.url;
  const cotPrevia = cotizacionVigente(f);
  actualizarProgreso(f, Boolean(cotPrevia?.valido));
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

  const comparacion = est.referenciaCop
    ? h('p', { class: 'nota', 'data-campo': 'referencia-cop' }, `En ${est.referenciaCop.tienda} (Colombia) lo venden a ${formatearCop(est.referenciaCop.valor)}.`)
    : null;
  if (!f.precioUsd) {
    const falta = [!f.nombre ? 'el nombre' : null, 'el precio en dólares que ves en la tienda'].filter(Boolean).join(' y ');
    poner(cuerpo, cabecera,
      h('p', { class: 'aviso', 'data-campo': 'falta-precio' }, `Para darte el precio al instante escribe ${falta} en el formulario. Si no lo tienes, pídenos la cotización por chat.`),
      comparacion,
      botonEnviar(f, null));
    return;
  }
  const cot = cotizacionVigente(f);
  if (!cot) {
    poner(cuerpo, cabecera, h('p', { class: 'nota', role: 'status' }, 'Calculando tu precio en pesos…'), comparacion);
    programarCotizacion(f);
    return;
  }
  if (!cot.valido) {
    const texto = cot.motivo === 'trm_no_disponible'
      ? 'No pudimos obtener la tasa de cambio de hoy. Envíanos el producto y te cotizamos por chat.'
      : 'No pudimos calcular este producto automáticamente. Envíalo y te cotizamos por chat.';
    poner(cuerpo, cabecera, h('p', { class: 'aviso' }, texto), botonEnviar(f, null));
    return;
  }
  const entrega = textoEntrega(cot.diasEntrega);
  const avisos = [];
  if (cot.trm.origen === 'ejemplo') avisos.push('Tasa de cambio de referencia: el valor exacto se confirma por chat.');
  if (cot.superaLimites) avisos.push('Este pedido supera los límites de envío por courier; lo revisamos contigo por chat.');
  poner(cuerpo, cabecera,
    h('div', { class: 'precio-final' },
      h('span', { class: 'etiqueta' }, f.cantidad > 1 ? `Precio por unidad puesto en Colombia` : 'Precio puesto en Colombia'),
      h('strong', { 'data-campo': 'precio-cotizado' }, formatearCop(cot.precioUnitarioCop)),
      f.cantidad > 1 ? h('span', { class: 'total' }, `Total ${f.cantidad} unidades: `, h('strong', null, formatearCop(cot.totalCop))) : null),
    resumenPedido(f, cot),
    h('ul', { class: 'incluye' },
      h('li', null, 'Incluye el producto, el envío a Colombia, los impuestos de importación y nuestra gestión.'),
      entrega ? h('li', null, `Entrega estimada: ${entrega}.`) : null,
      h('li', null, `Calculado con la TRM de hoy: ${formatearTrm(cot.trm.valor).texto}.`)),
    est.referenciaCop
      ? h('p', { class: 'ahorro', 'data-campo': 'referencia-cop' }, est.referenciaCop.valor > cot.precioUnitarioCop
        ? `Ahorras ${formatearCop(est.referenciaCop.valor - cot.precioUnitarioCop)} frente a ${est.referenciaCop.tienda} (${formatearCop(est.referenciaCop.valor)}).`
        : `En ${est.referenciaCop.tienda} (Colombia) está a ${formatearCop(est.referenciaCop.valor)}.`)
      : null,
    avisos.length ? h('ul', { class: 'avisos' }, avisos.map((a) => h('li', null, a))) : null,
    h('p', { class: 'nota' }, `Cotización ${est.codigo}. Peso estimado ${cot.pesoEstimadoLb} lb; si el producto pesa más, te avisamos antes de comprarlo.`),
    botonEnviar(f, cot));
}

function agregarCotizacionAlCarrito(f, cot) {
  const ok = carrito.agregar({
    tipo: 'cotizacion',
    codigo: est.codigo,
    nombre: [f.nombre || 'Producto de EE. UU.', f.detalles].filter(Boolean).join(' · '),
    url: est.producto.url,
    tienda: est.producto.tienda,
    imagen: est.producto.imagen,
    precioUsd: f.precioUsd,
    precioUnitarioCop: cot.precioUnitarioCop,
    cantidad: f.cantidad,
  });
  if (ok) avisarCarrito(f.nombre || 'Tu producto');
}

function botonEnviar(f, cot) {
  const etiqueta = cot?.valido ? 'Aceptar y enviar por WhatsApp' : 'Pedir cotización por WhatsApp';
  const sinNumero = !est.tienda.whatsapp;
  return h('div', { class: 'acciones' },
    cot?.valido && f.nombre ? h('button', {
      type: 'button', class: 'btn btn-grande', 'data-accion': 'agregar-cotizacion',
      onclick: () => agregarCotizacionAlCarrito(leerFormulario(), cotizacionVigente() ?? cot),
    }, 'Agregar al carrito') : null,
    h('button', {
      type: 'button', class: cot?.valido && f.nombre ? 'btn btn-grande btn-secundario' : 'btn btn-grande', 'data-accion': 'enviar-cotizacion',
      onclick: () => enviarAlChat(mensajeCotizacion(leerFormulario(), cot?.valido ? cotizacionVigente() : null)),
    }, sinNumero ? 'Copiar cotización' : etiqueta),
    est.foto && !navigator.canShare?.({ files: [est.foto] }) && !sinNumero ? h('p', { class: 'nota' }, 'Al abrir el chat, adjunta la foto del producto.') : null,
    sinNumero ? h('p', { class: 'nota' }, 'El vendedor aún no configuró su WhatsApp; copia la cotización y envíasela.') : null);
}

function claveCotizacion(f) {
  return f.precioUsd ? `${f.precioUsd}|${f.cantidad}|${f.categoria?.id ?? 'otros'}` : null;
}

function cotizacionVigente(f = leerFormulario()) {
  const clave = claveCotizacion(f);
  return clave && est.cot?.clave === clave ? est.cot.datos : null;
}

let temporizadorCot = null;

function programarCotizacion(f) {
  const clave = claveCotizacion(f);
  clearTimeout(temporizadorCot);
  temporizadorCot = setTimeout(async () => {
    let datos;
    try {
      datos = await api.calcularPrecio({ precioUsd: f.precioUsd, cantidad: f.cantidad, categoriaId: f.categoria?.id ?? null });
    } catch {
      datos = { valido: false, motivo: 'error' };
    }
    if (claveCotizacion(leerFormulario()) !== clave) return;
    est.cot = { clave, datos };
    pintarResultado();
  }, 200);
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

function rescatarDesdeLink(url, mensaje) {
  const estado = $('#link-estado');
  const nombre = $('#nombre').value.trim() || nombreDesdeUrl(url);
  if (!nombre || $('#precio').value) {
    estado.textContent = mensaje;
    return;
  }
  $('#nombre').value = nombre;
  est.tipoManual = false;
  autoTipo();
  if (est.tienda.leerFotos) {
    estado.textContent = 'La tienda no nos dejó ver el precio, así que tomamos el nombre del link y buscamos el menor precio en tiendas de EE. UU.';
    buscarMejorPrecio();
  } else {
    estado.textContent = 'La tienda no nos dejó ver el precio. Tomamos el nombre del link; escribe el precio en dólares que ves en la tienda.';
    $('#precio').focus();
  }
}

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
  if (url === ultimoLeido && $('#btn-buscar-precio').getAttribute('aria-disabled') === 'true') {
    estado.textContent = 'Seguimos buscando el precio de este producto. Espera unos segundos, no hace falta volver a leerlo.';
    return;
  }
  ultimoLeido = url;
  reiniciarBusqueda();
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = 'Leyendo…';
  estado.textContent = 'Consultando la tienda…';
  try {
    const p = await api.getProductoCotizacion(url);
    est.producto = { url: p.url || url, imagen: p.imagen || null, tienda: p.tienda || null };
    if (p.titulo) $('#nombre').value = p.titulo;
    if (p.precioUsd) $('#precio').value = String(p.precioUsd);
    est.tipoManual = false;
    autoTipo();
    if (p.motivo === 'tienda_no_soportada' || p.motivo === 'url_invalida') estado.textContent = MENSAJES_LINK[p.motivo];
    else if (p.motivo) rescatarDesdeLink(est.producto.url, MENSAJES_LINK[p.motivo] ?? MENSAJES_LINK.sin_datos);
    else if (!p.precioUsd && est.tienda.leerFotos && p.titulo) {
      estado.textContent = 'Encontramos el producto, pero no el precio. Lo buscamos en otras tiendas de EE. UU.';
      buscarMejorPrecio();
    } else if (!p.precioUsd) estado.textContent = 'Encontramos el producto, pero no el precio. Escríbelo en dólares.';
    else estado.textContent = 'Producto encontrado. Revisa los datos.';
  } catch (e) {
    est.producto = { url, imagen: null, tienda: null };
    if (e.codigo === 'tienda_no_soportada' || e.codigo === 'url_invalida') estado.textContent = MENSAJES_LINK[e.codigo];
    else rescatarDesdeLink(url, MENSAJES_LINK[e.codigo] ?? e.message);
  } finally {
    btn.removeAttribute('aria-disabled');
    btn.textContent = 'Leer producto';
    pintarResultado();
    if (linkEnEspera) {
      pendiente = { link: linkEnEspera };
      linkEnEspera = null;
      mostrarCotizar();
    }
  }
}

const MENSAJES_BUSQUEDA = {
  limite_ip: 'Ya hiciste varias búsquedas en la última hora. Escribe el precio en dólares o pídenos la cotización por chat.',
  limite_diario: 'Hoy ya no podemos hacer más búsquedas automáticas. Escribe el precio en dólares o pídenos la cotización por chat.',
  ia_ocupada: 'El buscador está ocupado. Intenta de nuevo en un momento.',
  sin_clave: 'La búsqueda automática de precios no está disponible.',
};

function usarOferta(o) {
  $('#precio').value = String(o.precioUsd);
  est.producto = { ...est.producto, url: o.url, tienda: o.tienda };
  est.busqueda.elegida = o.url;
  pintarPrecios();
  pintarResultado();
}

function pintarPrecios() {
  const lista = $('#precios-usa');
  const { ofertas, elegida } = est.busqueda;
  const menor = ofertas[0]?.precioUsd;
  poner(lista, ofertas.map((o, i) => h('li', { class: o.url === elegida ? 'oferta-usa elegida' : 'oferta-usa', 'data-oferta': String(i) },
    h('span', { class: 'oferta-tienda' }, o.tienda, i === 0 ? h('span', { class: 'etiqueta-mejor' }, 'Menor precio') : null),
    h('span', { class: 'oferta-precio' },
      h('strong', null, `USD ${o.precioUsd.toFixed(2)}`),
      i > 0 && o.precioUsd > menor ? h('small', { class: 'oferta-dif' }, `+USD ${(o.precioUsd - menor).toFixed(2)}`) : null),
    o.titulo ? h('span', { class: 'oferta-titulo' }, o.titulo) : null,
    h('a', { href: urlSegura(o.url) ?? '#', target: '_blank', rel: 'noopener noreferrer' }, 'Ver en la tienda'),
    o.url === elegida
      ? h('span', { class: 'oferta-usada' }, 'En uso')
      : h('button', { type: 'button', class: 'btn btn-pequeno', 'data-accion': 'usar-oferta', onclick: () => usarOferta(o) }, 'Usar este precio'))));
}

async function buscarMejorPrecio() {
  const estado = $('#busqueda-estado');
  const btn = $('#btn-buscar-precio');
  const nombre = $('#nombre').value.trim();
  if (nombre.length < 3) {
    estado.textContent = 'Escribe primero el nombre del producto.';
    $('#nombre').focus();
    return;
  }
  if (btn.getAttribute('aria-disabled') === 'true') return;
  const turno = ++est.busqueda.turno;
  btn.setAttribute('aria-disabled', 'true');
  btn.textContent = 'Buscando…';
  estado.textContent = 'Buscando el producto en Amazon, Walmart, Target, Best Buy y otras tiendas de EE. UU. Puede tardar hasta 30 segundos.';
  est.busqueda = { ...est.busqueda, ofertas: [], elegida: null };
  pintarPrecios();
  try {
    const r = await api.buscarPrecio(nombre);
    if (turno !== est.busqueda.turno) return;
    if (r.motivo) {
      estado.textContent = MENSAJES_BUSQUEDA[r.motivo] ?? 'No pudimos buscar el precio automáticamente. Pídenos la cotización por WhatsApp con el botón de tu cotización (no tiene costo), o escribe el precio en dólares que ves en la tienda.';
      return;
    }
    est.busqueda = { ...est.busqueda, ofertas: r.ofertas ?? [], nombre: r.nombreBusqueda ?? nombre };
    if (!est.busqueda.ofertas.length) {
      estado.textContent = 'No encontramos este producto con precio en tiendas de EE. UU. Pídenos la cotización por WhatsApp con el botón de tu cotización (no tiene costo), o escribe el precio en dólares que ves en la tienda.';
      pintarPrecios();
      return;
    }
    const mejor = est.busqueda.ofertas[0];
    const tituloBusqueda = r.nombreBusqueda && r.nombreBusqueda !== nombre ? ` como "${r.nombreBusqueda}"` : '';
    estado.textContent = `Lo buscamos${tituloBusqueda}. Menor precio: ${mejor.tienda}, USD ${mejor.precioUsd.toFixed(2)}. Precios tomados de las tiendas hoy; los confirmamos por chat antes de comprar.`;
    usarOferta(mejor);
  } catch (e) {
    if (turno === est.busqueda.turno) estado.textContent = MENSAJES_BUSQUEDA[e.codigo] ?? 'No pudimos buscar el precio automáticamente. Pídenos la cotización por WhatsApp con el botón de tu cotización (no tiene costo), o escribe el precio en dólares que ves en la tienda.';
  } finally {
    if (turno === est.busqueda.turno) {
      btn.removeAttribute('aria-disabled');
      btn.textContent = 'Buscar el menor precio en EE. UU.';
    }
  }
}

function reiniciarBusqueda() {
  est.busqueda = { ofertas: [], nombre: null, elegida: null, turno: est.busqueda.turno + 1 };
  $('#busqueda-estado').textContent = '';
  const btn = $('#btn-buscar-precio');
  btn.removeAttribute('aria-disabled');
  btn.textContent = 'Buscar el menor precio en EE. UU.';
  pintarPrecios();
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

const MENSAJES_FOTO = {
  limite_ip: 'Ya analizamos varias fotos tuyas en la última hora. Escribe el nombre y el precio, o pídenos la cotización por chat.',
  limite_diario: 'Hoy ya no podemos leer más fotos automáticamente. Escribe el nombre y el precio.',
  ia_ocupada: 'El lector de fotos está ocupado. Intenta de nuevo en un momento o escribe el nombre y el precio.',
  ia_sin_datos: 'No pudimos reconocer el producto en la foto. Escribe el nombre y el precio.',
  imagen_grande: 'La foto es muy grande. Prueba con una captura de pantalla.',
};

async function fotoParaEnviar(archivo) {
  try {
    const bmp = await createImageBitmap(archivo);
    const escala = Math.min(1, LADO_MAX_FOTO / Math.max(bmp.width, bmp.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(bmp.width * escala);
    lienzo.height = Math.round(bmp.height * escala);
    const ctx = lienzo.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
    bmp.close?.();
    const url = lienzo.toDataURL('image/jpeg', 0.85);
    return { tipo: 'image/jpeg', imagen: url.slice(url.indexOf(',') + 1) };
  } catch {
    return null;
  }
}

async function analizarFoto(archivo) {
  const estado = $('#foto-estado');
  if (!est.tienda.leerFotos) return;
  const datos = await fotoParaEnviar(archivo);
  if (!datos || est.foto !== archivo) return;
  estado.textContent = 'Leyendo la foto…';
  try {
    const p = await api.leerFoto(datos.imagen, datos.tipo);
    if (est.foto !== archivo) return;
    if (p.motivo) {
      estado.textContent = MENSAJES_FOTO[p.motivo] ?? 'No pudimos leer la foto. Escribe el nombre y el precio.';
    } else if (p.esProducto === false) {
      estado.textContent = 'La foto no parece mostrar un producto. Prueba con una captura de la página del producto.';
    } else {
      const nombre = [p.marca && p.nombre && !p.nombre.toLowerCase().includes(p.marca.toLowerCase()) ? p.marca : null, p.nombre].filter(Boolean).join(' ');
      if (nombre && !$('#nombre').value.trim()) $('#nombre').value = nombre;
      if (p.precioUsd && !$('#precio').value.trim()) $('#precio').value = String(p.precioUsd);
      if (p.detalles && !$('#detalles').value.trim()) $('#detalles').value = p.detalles;
      if (p.tienda && !est.producto.tienda) est.producto = { ...est.producto, tienda: p.tienda };
      if (!est.tipoManual && p.categoria && categorias().some((c) => c.id === p.categoria)) {
        $('#tipo').value = p.categoria;
      } else {
        autoTipo();
      }
      est.referenciaCop = p.precioCop ? { valor: p.precioCop, tienda: p.tienda || 'una tienda en Colombia' } : null;
      if (p.precioUsd) estado.textContent = 'Leímos la foto. Revisa el nombre y el precio antes de enviar.';
      else if (p.precioCop) estado.textContent = `Esta captura es de ${est.referenciaCop.tienda} en Colombia (${formatearCop(p.precioCop)}). Para traerlo de EE. UU. escribe el precio en dólares o pega el link de una tienda de EE. UU.; te mostramos cuánto ahorras.`;
      else if (p.otraMoneda) estado.textContent = 'El precio de la foto no está en dólares. Escribe el precio en dólares de la tienda de EE. UU.';
      else estado.textContent = 'Reconocimos el producto, pero no vemos el precio en la foto. Escríbelo en dólares.';
    }
  } catch (e) {
    if (est.foto === archivo) estado.textContent = MENSAJES_FOTO[e.codigo] ?? 'No pudimos leer la foto. Escribe el nombre y el precio.';
  } finally {
    if (est.foto === archivo) {
      pintarResultado();
      if (!leerFormulario().precioUsd && $('#nombre').value.trim().length >= 3) buscarMejorPrecio();
      else enfocarFaltante();
    }
  }
}

function onFoto(e) {
  const archivo = e.target.files?.[0] ?? null;
  if (est.fotoUrl) URL.revokeObjectURL(est.fotoUrl);
  est.foto = null;
  est.fotoUrl = null;
  est.referenciaCop = null;
  reiniciarBusqueda();
  if (archivo) {
    if (!archivo.type.startsWith('image/') || archivo.size > MAX_FOTO_BYTES) {
      anunciar('La foto debe ser una imagen de máximo 8 MB.');
      e.target.value = '';
    } else {
      est.foto = archivo;
      est.fotoUrl = URL.createObjectURL(archivo);
    }
  }
  $('#foto-estado').textContent = '';
  pintarResultado();
  if (est.foto && est.tienda.leerFotos) analizarFoto(est.foto);
  else if (est.foto) enfocarFaltante();
}

function pintarFaq() {
  const entrega = textoEntrega(est.condiciones.entrega);
  if (entrega) $('#faq-entrega').textContent = `Estimamos ${entrega} desde que confirmas el pedido. Depende de la tienda y del envío; te lo confirmamos por chat.`;
  const a = est.condiciones.limites;
  if (a?.maxValorEnvioUsd && a?.maxUnidadesMismaClase && a?.maxPesoKg) {
    $('#faq-limites').textContent = `Por courier se pueden traer hasta USD ${a.maxValorEnvioUsd.toLocaleString('es-CO')} por envío, ${a.maxPesoKg} kg y ${a.maxUnidadesMismaClase} unidades del mismo producto. Si tu pedido supera esos límites, lo revisamos contigo por chat.`;
  }
}

let tienda = null;
let temporizadorAviso = null;

const carrito = crearCarrito({
  alCambiar: () => {
    pintarContadorCarrito();
    tienda?.carritoCambiado();
  },
});

function pintarContadorCarrito() {
  const n = carrito.unidades();
  const el = $('#carrito-cantidad');
  el.textContent = String(n);
  el.setAttribute('aria-label', `${n} producto${n === 1 ? '' : 's'}`);
  el.classList.toggle('carrito-con-items', n > 0);
}

function avisarCarrito(nombre) {
  const aviso = $('#aviso-carrito');
  poner(aviso, h('span', { class: 'aviso-carrito-texto' }, h('strong', null, 'Agregado a tu carrito'), h('span', { class: 'aviso-carrito-nombre' }, nombre)), h('a', { href: '#/carrito', class: 'btn btn-pequeno' }, 'Ver carrito'));
  aviso.hidden = false;
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => { aviso.hidden = true; }, 6000);
}

let pendiente = null;
let linkEnEspera = null;

function limpiarCotizador() {
  if (est.fotoUrl) URL.revokeObjectURL(est.fotoUrl);
  est.foto = null;
  est.fotoUrl = null;
  est.referenciaCop = null;
  est.producto = { url: null, imagen: null, tienda: null };
  est.tipoManual = false;
  est.codigo = codigoCotizacion();
  for (const id of ['#link', '#foto', '#nombre', '#precio', '#detalles']) $(id).value = '';
  $('#cantidad').value = '1';
  for (const id of ['#link-estado', '#foto-estado']) $(id).textContent = '';
  reiniciarBusqueda();
}

function mostrarCotizar() {
  const p = pendiente;
  pendiente = null;
  if (!p || (!p.link && !p.nombre)) return false;
  if (p.link && $('#btn-leer').getAttribute('aria-disabled') === 'true') {
    linkEnEspera = p.link;
    $('#link').value = p.link;
    return false;
  }
  limpiarCotizador();
  if (p.link) {
    $('#link').value = p.link;
    leerLink();
    return false;
  }
  $('#nombre').value = p.nombre;
  autoTipo();
  pintarResultado();
  if (p.buscar && est.tienda.leerFotos) {
    buscarMejorPrecio();
    return false;
  }
  $('#link-estado').textContent = 'Escribe el precio en dólares que ves en la tienda, o pega el link del producto.';
  $('#precio').focus();
  return true;
}

function irACotizar(opciones = {}) {
  pendiente = opciones;
  if (location.hash === '#/cotizar') mostrarCotizar();
  else location.hash = '#/cotizar';
}

async function iniciar() {
  const [rParam, rTrm, rTienda, rCatalogo] = await Promise.allSettled([api.getCondiciones(), api.getTrm(), api.getTienda(), api.getCatalogo()]);
  if (rParam.status === 'fulfilled') est.condiciones = { ...est.condiciones, ...rParam.value };
  if (rTrm.status === 'fulfilled') est.trm = rTrm.value;
  if (rTienda.status === 'fulfilled') est.tienda = rTienda.value;
  if (rCatalogo.status === 'fulfilled') est.catalogo = rCatalogo.value.productos ?? [];
  $('#tienda-nombre').textContent = est.tienda.nombre;
  if (est.tienda.leerFotos) {
    $('#buscador-precios').hidden = false;
    $('#foto-ayuda').textContent = 'Leemos la foto automáticamente con inteligencia artificial para llenar el nombre y el precio. No guardamos la imagen.';
    $('label[for="foto"]').textContent = 'O sube una foto o captura del producto y te lo cotizamos';
  }
  pintarFaq();
  poblarTipos();

  $('#btn-leer').addEventListener('click', leerLink);
  $('#link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); leerLink(); } });
  $('#link').addEventListener('paste', leerAlPegar);
  $('#link').addEventListener('change', leerAlPegar);
  $('#foto').addEventListener('change', onFoto);
  $('#btn-buscar-precio').addEventListener('click', buscarMejorPrecio);
  $('#nombre').addEventListener('input', () => { autoTipo(); pintarResultado(); });
  $('#tipo').addEventListener('change', () => { est.tipoManual = true; pintarResultado(); });
  for (const id of ['#precio', '#cantidad', '#detalles']) $(id).addEventListener('input', pintarResultado);
  pintarResultado();
  pintarContadorCarrito();
  window.addEventListener('hashchange', () => { $('#aviso-carrito').hidden = true; });
  tienda = crearTienda({ est, imagenProducto, enviarAlChat, mostrarCotizar, irACotizar, carrito, avisarCarrito });
  tienda.iniciar();
}

iniciar();
