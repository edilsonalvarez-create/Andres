import { h, vaciar, urlSegura } from './dom.js';
import { resolverValores } from '/compartido/parametros/parametros.js';
import { estimarPeso } from '/compartido/categorias/categorias.js';
import { formatearCop, formatearTrm } from '/compartido/formato/formato.js';
import { cotizarProducto, codigoCotizacion, enlaceWhatsapp, extraerUrl } from '/compartido/cotizacion/cotizacion.js';
import * as api from './servicios/cliente.js';

const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const LADO_MAX_FOTO = 1568;
const $ = (s) => document.querySelector(s);

const est = {
  valores: null,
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
  return est.valores?.categorias?.tabla ?? [];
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
  const r = estimarPeso(nombre, categorias());
  if (r.categoriaId) $('#tipo').value = r.categoriaId;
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
    lineas.push(`TRM usada: ${formatearTrm(est.trm?.valor).texto}`);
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
  const productoCop = Math.round(f.precioUsd * f.cantidad * est.trm.valor);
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
  const cotPrevia = f.precioUsd && est.trm?.valor ? cotizarActual() : null;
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

  if (!est.trm?.valor) {
    poner(cuerpo, cabecera, h('p', { class: 'aviso' }, 'No pudimos obtener la tasa de cambio de hoy. Envíanos el producto y te cotizamos por chat.'), botonEnviar(f, null));
    return;
  }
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
  const cot = cotizarProducto({ precioUsd: f.precioUsd, cantidad: f.cantidad, pesoLbUnidad: f.categoria?.pesoLb ?? 3, trm: est.trm.valor }, est.valores);
  if (!cot.valido) {
    poner(cuerpo, cabecera, h('p', { class: 'aviso' }, 'No pudimos calcular este producto automáticamente. Envíalo y te cotizamos por chat.'), botonEnviar(f, null));
    return;
  }
  const entrega = textoEntrega(cot.diasEntrega);
  const avisos = [];
  if (est.trm.origen === 'ejemplo') avisos.push('Tasa de cambio de referencia: el valor exacto se confirma por chat.');
  if (cot.advertencias.some((a) => ['valor_max', 'unidades_max', 'peso_max'].includes(a.codigo))) avisos.push('Este pedido supera los límites de envío por courier; lo revisamos contigo por chat.');
  poner(cuerpo, cabecera,
    h('div', { class: 'precio-final' },
      h('span', { class: 'etiqueta' }, f.cantidad > 1 ? `Precio por unidad puesto en Colombia` : 'Precio puesto en Colombia'),
      h('strong', { 'data-campo': 'precio-cotizado' }, formatearCop(cot.precioUnitarioCop)),
      f.cantidad > 1 ? h('span', { class: 'total' }, `Total ${f.cantidad} unidades: `, h('strong', null, formatearCop(cot.totalCop))) : null),
    resumenPedido(f, cot),
    h('ul', { class: 'incluye' },
      h('li', null, 'Incluye el producto, el envío a Colombia, los impuestos de importación y nuestra gestión.'),
      entrega ? h('li', null, `Entrega estimada: ${entrega}.`) : null,
      h('li', null, `Calculado con la TRM de hoy: ${formatearTrm(est.trm.valor).texto}.`)),
    est.referenciaCop
      ? h('p', { class: 'ahorro', 'data-campo': 'referencia-cop' }, est.referenciaCop.valor > cot.precioUnitarioCop
        ? `Ahorras ${formatearCop(est.referenciaCop.valor - cot.precioUnitarioCop)} frente a ${est.referenciaCop.tienda} (${formatearCop(est.referenciaCop.valor)}).`
        : `En ${est.referenciaCop.tienda} (Colombia) está a ${formatearCop(est.referenciaCop.valor)}.`)
      : null,
    avisos.length ? h('ul', { class: 'avisos' }, avisos.map((a) => h('li', null, a))) : null,
    h('p', { class: 'nota' }, `Cotización ${est.codigo}. Peso estimado ${Math.round((f.categoria?.pesoLb ?? 3) * f.cantidad * 10) / 10} lb; si el producto pesa más, te avisamos antes de comprarlo.`),
    botonEnviar(f, cot));
}

function botonEnviar(f, cot) {
  const etiqueta = cot?.valido ? 'Aceptar y enviar por WhatsApp' : 'Pedir cotización por WhatsApp';
  const sinNumero = !est.tienda.whatsapp;
  return h('div', { class: 'acciones' },
    h('button', {
      type: 'button', class: 'btn btn-grande', 'data-accion': 'enviar-cotizacion',
      onclick: () => enviarAlChat(mensajeCotizacion(leerFormulario(), cot?.valido ? cotizarActual() : null)),
    }, sinNumero ? 'Copiar cotización' : etiqueta),
    est.foto && !navigator.canShare?.({ files: [est.foto] }) && !sinNumero ? h('p', { class: 'nota' }, 'Al abrir el chat, adjunta la foto del producto.') : null,
    sinNumero ? h('p', { class: 'nota' }, 'El vendedor aún no configuró su WhatsApp; copia la cotización y envíasela.') : null);
}

function cotizarActual() {
  const f = leerFormulario();
  if (!f.precioUsd || !est.trm?.valor) return null;
  return cotizarProducto({ precioUsd: f.precioUsd, cantidad: f.cantidad, pesoLbUnidad: f.categoria?.pesoLb ?? 3, trm: est.trm.valor }, est.valores);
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
    if (p.motivo) estado.textContent = MENSAJES_LINK[p.motivo] ?? MENSAJES_LINK.sin_datos;
    else if (!p.precioUsd && est.tienda.leerFotos && p.titulo) {
      estado.textContent = 'Encontramos el producto, pero no el precio. Lo buscamos en otras tiendas de EE. UU.';
      buscarMejorPrecio();
    } else if (!p.precioUsd) estado.textContent = 'Encontramos el producto, pero no el precio. Escríbelo en dólares.';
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
      estado.textContent = MENSAJES_BUSQUEDA[r.motivo] ?? 'No pudimos buscar el precio ahora. Escríbelo en dólares o pídenos la cotización por chat.';
      return;
    }
    est.busqueda = { ...est.busqueda, ofertas: r.ofertas ?? [], nombre: r.nombreBusqueda ?? nombre };
    if (!est.busqueda.ofertas.length) {
      estado.textContent = 'No encontramos este producto con precio en tiendas de EE. UU. Escribe el precio en dólares o pídenos la cotización por chat.';
      pintarPrecios();
      return;
    }
    const mejor = est.busqueda.ofertas[0];
    const tituloBusqueda = r.nombreBusqueda && r.nombreBusqueda !== nombre ? ` como "${r.nombreBusqueda}"` : '';
    estado.textContent = `Lo buscamos${tituloBusqueda}. Menor precio: ${mejor.tienda}, USD ${mejor.precioUsd.toFixed(2)}. Precios tomados de las tiendas hoy; los confirmamos por chat antes de comprar.`;
    usarOferta(mejor);
  } catch (e) {
    if (turno === est.busqueda.turno) estado.textContent = MENSAJES_BUSQUEDA[e.codigo] ?? 'No pudimos buscar el precio ahora. Escríbelo en dólares o pídenos la cotización por chat.';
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

function textoDisponibilidad(p) {
  if (p.disponibilidad === 'pedido_rapido') return p.diasEntrega ? `Pedido rápido: llega en ${p.diasEntrega} días` : 'Pedido rápido';
  if (p.unidades === 0) return 'Agotado';
  return p.unidades ? `En stock: ${p.unidades} disponibles` : 'En stock';
}

function pintarCatalogo() {
  const cont = $('#catalogo');
  const q = $('#buscar-catalogo').value.trim().toLowerCase();
  const items = est.catalogo.filter((p) => !q || `${p.nombre} ${p.marca ?? ''} ${p.categoria ?? ''} ${p.descripcion ?? ''} ${(p.caracteristicas ?? []).map((c) => c.valor).join(' ')}`.toLowerCase().includes(q));
  if (!items.length) {
    cont.replaceChildren(h('p', { class: 'nota' }, est.catalogo.length ? 'No hay productos con esa búsqueda.' : 'Pronto tendremos productos disponibles. Mientras tanto, cotiza el que quieras.'));
    return;
  }
  cont.replaceChildren(...items.map(tarjetaCatalogo));
}

const CARACT_VISIBLES = 4;

function filaCaracteristica(c) {
  return h('li', null, c.nombre ? h('span', { class: 'caract-nombre' }, `${c.nombre}: `) : null, c.valor);
}

function galeriaProducto(p) {
  const fotos = p.imagenes?.length ? p.imagenes : p.imagen ? [p.imagen] : [];
  const marco = h('div', { class: 'catalogo-foto' }, imagenProducto(fotos[0], p.nombre, 'producto-img producto-img-catalogo'),
    p.categoria ? h('span', { class: 'catalogo-categoria' }, p.categoria) : null);
  if (fotos.length < 2) return marco;
  const miniaturas = h('div', { class: 'catalogo-miniaturas', role: 'group', 'aria-label': `Fotos de ${p.nombre}` },
    fotos.map((src, i) => {
      const btn = h('button', { type: 'button', class: 'miniatura', 'aria-label': `Ver foto ${i + 1} de ${fotos.length}`, 'aria-pressed': String(i === 0) },
        imagenProducto(src, p.nombre, 'miniatura-img'));
      btn.addEventListener('click', () => {
        marco.firstChild.replaceWith(imagenProducto(src, p.nombre, 'producto-img producto-img-catalogo'));
        for (const m of miniaturas.children) m.setAttribute('aria-pressed', String(m === btn));
      });
      return btn;
    }));
  return h('div', null, marco, miniaturas);
}

function tarjetaCatalogo(p) {
  const agotado = p.disponibilidad === 'stock' && p.unidades === 0;
  const caract = p.caracteristicas ?? [];
  const resto = caract.slice(CARACT_VISIBLES);
  const lineas = [p.nombre, p.marca ? `Marca: ${p.marca}` : null, ...caract.map((c) => (c.nombre ? `${c.nombre}: ${c.valor}` : c.valor))].filter(Boolean);
  return h('article', { class: 'tarjeta tarjeta-catalogo', 'data-producto-id': p.id },
    galeriaProducto(p),
    h('div', { class: 'catalogo-info' },
      p.marca ? h('p', { class: 'meta catalogo-marca' }, p.marca) : null,
      h('h3', null, p.nombre),
      p.descripcion ? h('p', { class: 'catalogo-desc' }, p.descripcion) : null,
      caract.length ? h('ul', { class: 'caracteristicas', 'aria-label': 'Características' }, caract.slice(0, CARACT_VISIBLES).map(filaCaracteristica)) : null,
      resto.length ? h('details', { class: 'caract-mas' },
        h('summary', null, `Ver ${resto.length} característica${resto.length > 1 ? 's' : ''} más`),
        h('ul', { class: 'caracteristicas' }, resto.map(filaCaracteristica))) : null,
      h('p', { class: 'precio' }, h('strong', null, formatearCop(p.precioCop))),
      h('p', { class: `disponibilidad disponibilidad-${agotado ? 'agotado' : p.disponibilidad}` }, textoDisponibilidad(p)),
      p.ejemplo ? h('span', { class: 'insignia insignia-ejemplo' }, 'Producto de ejemplo') : null,
      h('button', {
        type: 'button', class: 'btn', disabled: agotado || null, 'data-accion': 'lo-quiero',
        'aria-label': `Lo quiero: ${p.nombre}`,
        onclick: () => enviarAlChat(`Hola, quiero este producto disponible:\n${lineas.join('\n')}\nPrecio: ${formatearCop(p.precioCop)}\n${textoDisponibilidad(p)}\nReferencia: ${p.id}`),
      }, est.tienda.whatsapp ? 'Lo quiero' : 'Copiar pedido')));
}

function activarPestana(id) {
  for (const t of document.querySelectorAll('[role="tab"]')) {
    const activa = t.id === id;
    t.setAttribute('aria-selected', String(activa));
    t.tabIndex = activa ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !activa;
  }
  try { history.replaceState(null, '', id === 'tab-disponibles' ? '#disponibles' : '#cotizar'); } catch { /* sin historial */ }
}

function enlazarPestanas() {
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  for (const t of tabs) {
    t.addEventListener('click', () => activarPestana(t.id));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = tabs.indexOf(t);
      const sig = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      activarPestana(sig.id);
      sig.focus();
    });
  }
  if (location.hash === '#disponibles') activarPestana('tab-disponibles');
}

function pintarFaq() {
  const c = est.valores?.cotizador;
  const entrega = textoEntrega({ min: c?.diasEntregaMin, max: c?.diasEntregaMax });
  if (entrega) $('#faq-entrega').textContent = `Estimamos ${entrega} desde que confirmas el pedido. Depende de la tienda y del envío; te lo confirmamos por chat.`;
  const a = est.valores?.aduana;
  if (a?.maxValorEnvioUsd && a?.maxUnidadesMismaClase && a?.maxPesoKg) {
    $('#faq-limites').textContent = `Por courier se pueden traer hasta USD ${a.maxValorEnvioUsd.toLocaleString('es-CO')} por envío, ${a.maxPesoKg} kg y ${a.maxUnidadesMismaClase} unidades del mismo producto. Si tu pedido supera esos límites, lo revisamos contigo por chat.`;
  }
}

async function iniciar() {
  enlazarPestanas();
  const [rParam, rTrm, rTienda, rCatalogo] = await Promise.allSettled([api.getParametros(), api.getTrm(), api.getTienda(), api.getCatalogo()]);
  if (rParam.status === 'fulfilled') est.valores = resolverValores(rParam.value);
  if (rTrm.status === 'fulfilled') est.trm = rTrm.value;
  if (rTienda.status === 'fulfilled') est.tienda = rTienda.value;
  if (rCatalogo.status === 'fulfilled') est.catalogo = rCatalogo.value.productos ?? [];
  $('#tienda-nombre').textContent = est.tienda.nombre;
  if (est.tienda.leerFotos) {
    $('#buscador-precios').hidden = false;
    $('#foto-ayuda').textContent = 'Leemos la foto automáticamente con inteligencia artificial para llenar el nombre y el precio. No guardamos la imagen.';
    $('label[for="foto"]').textContent = 'O sube una foto o captura del producto y te lo cotizamos';
  }
  document.title = `${est.tienda.nombre} · Cotiza tu producto de EE. UU.`;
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
  $('#buscar-catalogo').addEventListener('input', pintarCatalogo);
  pintarResultado();
  pintarCatalogo();
}

iniciar();
