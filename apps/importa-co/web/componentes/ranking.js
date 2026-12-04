import { h, vaciar, formatearFecha, urlSegura } from '../dom.js';
import { formatearCop, formatearUsd, formatearPct } from '/compartido/formato/formato.js';
import { clasificarMargen } from '/compartido/motor/ranking.js';
import { bloqueRiesgo, tornado } from './decision.js';

const TEXTO_MARGEN = {
  positivo: 'Margen positivo',
  neutro: 'Margen neutro',
  negativo: 'Margen negativo',
  sin_referencia: 'Sin referencia',
};

export function filaDesglose(etiqueta, valor, clase) {
  return h('tr', { class: clase || null }, h('th', { scope: 'row' }, etiqueta), h('td', null, valor));
}

export function tablaDesglose(d, { mostrarVenta = true } = {}) {
  const t = h('table', { class: 'desglose' }, h('caption', { class: 'solo-lector' }, 'Desglose de costos'));
  const cuerpo = h('tbody');
  cuerpo.append(
    filaDesglose('Compra (con sales tax y envío EE. UU.)', formatearCop(d.compraCop)),
    filaDesglose('Envío a Colombia (flete y seguro)', formatearCop(d.envioCop)),
    filaDesglose(d.exento ? 'Impuestos de importación (exento)' : 'Impuestos de importación (arancel e IVA)', formatearCop(d.impuestosImportacionCop)),
    filaDesglose('Comisión de venta', formatearCop(d.comisionCop)),
    filaDesglose('Otros costos de venta', formatearCop(d.otrosVentaCop)),
    filaDesglose('Costo total', d.costoTotalCop === null ? 'Requiere precio de venta' : formatearCop(d.costoTotalCop), 'total'),
  );
  if (mostrarVenta) {
    cuerpo.append(
      filaDesglose('Precio de venta', formatearCop(d.precioVentaTotalCop)),
      filaDesglose('Utilidad', formatearCop(d.utilidadCop)),
      filaDesglose('Margen', formatearPct(d.margenPct)),
    );
  }
  cuerpo.append(
    filaDesglose('Peso facturable', `${d.pesoFacturableLb} lb`),
    filaDesglose('Precio mínimo de venta para el margen objetivo', formatearCop(d.precioMinimoVentaCop)),
  );
  t.append(cuerpo);
  return t;
}

export function listaAdvertencias(adv) {
  if (!adv || !adv.length) return null;
  return h('ul', { class: 'advertencias' }, adv.map((a) => h('li', { 'data-advertencia': a.codigo }, a.mensaje)));
}

function insigniaOrigen(origen) {
  return origen === 'ejemplo'
    ? h('span', { class: 'insignia insignia-ejemplo', 'data-origen': 'ejemplo' }, 'Datos de ejemplo')
    : h('span', { class: 'insignia insignia-real', 'data-origen': 'real' }, 'Dato real');
}

function imagenProducto(o) {
  const src = urlSegura(o.imagen);
  const inicial = (o.titulo || '?').trim().charAt(0).toUpperCase();
  const marcador = h('div', { class: 'producto-img producto-img-vacia', 'aria-hidden': 'true' }, inicial);
  if (!src) return marcador;
  const img = h('img', { class: 'producto-img', src, alt: o.titulo, loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', width: '96', height: '96' });
  img.addEventListener('error', () => img.replaceWith(marcador));
  return img;
}

function tarjeta(fila, ctx) {
  const { oferta: o, desglose: d, referencia: ref } = fila;
  const id = o.id;
  const clase = d.valido ? clasificarMargen(d.margenPct) : 'invalido';
  const abierta = ctx.abiertos.has(id);
  const urlOferta = urlSegura(o.url);

  const descuento = o.precioOriginalUsd > o.precioUsd ? Math.round((1 - o.precioUsd / o.precioOriginalUsd) * 100) : null;

  const precio = h('p', { class: 'precio' },
    h('strong', null, formatearUsd(o.precioUsd)),
    o.precioOriginalUsd > o.precioUsd ? [' ', h('s', { class: 'precio-original' }, formatearUsd(o.precioOriginalUsd)), ' ', h('span', { class: 'descuento' }, `-${descuento}%`)] : null,
    o.envioUsaUsd > 0 ? h('span', { class: 'envio-usa' }, ` + ${formatearUsd(o.envioUsaUsd)} envío EE. UU.`) : null);

  const pesoLb = fila.pesoLb;
  const idPeso = `peso-${id.replace(/[^a-z0-9]/gi, '_')}`;
  const idRef = `ref-${id.replace(/[^a-z0-9]/gi, '_')}`;
  const inputPeso = h('input', {
    id: idPeso, type: 'number', min: '0.1', step: '0.1', inputmode: 'decimal', value: String(pesoLb),
    'data-campo': 'pesoLb',
    onchange: (e) => ctx.onPeso(id, e.target.value),
  });
  const inputRef = h('input', {
    id: idRef, type: 'number', min: '1', step: '1000', inputmode: 'numeric', placeholder: 'COP',
    value: fila.refManual ? String(fila.refManual) : '',
    'data-campo': 'refManual',
    onchange: (e) => ctx.onRefManual(id, e.target.value),
  });
  const buscando = ctx.buscando.has(id);
  const btnBuscar = h('button', {
    type: 'button', class: 'btn btn-secundario', 'data-accion': 'buscar-referencia',
    'aria-disabled': buscando ? 'true' : null, 'aria-label': `Buscar en MercadoLibre: ${o.titulo}`, onclick: () => ctx.onBuscarRef(id),
  }, buscando ? 'Buscando…' : 'Buscar en MercadoLibre');
  const investigando = ctx.investigando?.has(id);
  const btnIa = h('button', {
    type: 'button', class: 'btn btn-secundario', 'data-accion': 'investigar-ia',
    'aria-disabled': investigando ? 'true' : null, 'aria-label': `Investigar precio en Colombia con IA: ${o.titulo}`, onclick: () => ctx.onInvestigarUna?.(id),
  }, investigando ? 'Investigando…' : 'Investigar con IA');

  const origenRef = ref
    ? h('p', { class: 'ref-info', 'data-campo': 'referencia-origen' },
      ref.tipo === 'manual' ? 'Referencia manual (guardada en este navegador).' : ref.tipo === 'ia' ? [
        `Referencia IA: ${formatearCop(ref.precioCop)} en ${ref.fuente || 'tiendas colombianas'}`,
        ref.comparable === 'similar' ? ' (producto similar' : ' (mismo producto',
        ref.n ? `, ${ref.n} publicaciones)` : ')',
        ref.productoEncontrado ? `: ${ref.productoEncontrado}. ` : '. ',
        ref.url && urlSegura(ref.url) ? h('a', { href: urlSegura(ref.url), target: '_blank', rel: 'noopener noreferrer', 'data-accion': 'ver-fuente', 'aria-label': `Ver fuente de la referencia de ${o.titulo} (se abre en una pestaña nueva)` }, 'Ver fuente') : null,
      ] : [
        `Referencia MercadoLibre: ${formatearCop(ref.precioCop)} (mediana de ${ref.n} publicaciones). `,
        ref.origen === 'ejemplo' ? insigniaOrigen('ejemplo') : null,
        ref.url && urlSegura(ref.url) ? [' ', h('a', { href: urlSegura(ref.url), target: '_blank', rel: 'noopener noreferrer', 'data-accion': 'ver-fuente', 'aria-label': `Ver fuente de la referencia de ${o.titulo} (se abre en una pestaña nueva)` }, 'Ver fuente')] : null,
      ])
    : null;
  const msgRef = buscando ? h('p', { class: 'ref-info ref-buscando', 'data-estado-ref': 'buscando' }, 'Buscando referencia…') : ctx.mensajesRef[id] ? h('p', { class: 'ref-info ref-aviso', 'data-estado-ref': 'sin' }, ctx.mensajesRef[id]) : null;

  let resultado;
  if (!d.valido) {
    resultado = h('div', { class: 'resultado margen-invalido' },
      h('p', null, 'No se puede calcular:'),
      h('ul', null, d.errores.map((e) => h('li', null, `${e.campo}: ${e.mensaje}`))));
  } else if (d.margenPct === null) {
    resultado = h('div', { class: 'resultado margen-sin-referencia' },
      h('p', { class: 'minimo', 'data-campo': 'precioMinimo' },
        `Precio mínimo de venta para ${ctx.margenObjetivo}% de margen: `, h('strong', null, formatearCop(d.precioMinimoVentaCop))),
      h('p', { class: 'nota' }, 'Sin precio de referencia en Colombia: ingrese uno o búsquelo.'));
  } else {
    resultado = h('div', { class: `resultado margen-${clase}` },
      h('p', { class: 'margen-cifra' },
        h('span', { class: 'etiqueta' }, 'Margen'), ' ',
        h('strong', { 'data-campo': 'margenPct', class: `margen-${clase}` }, formatearPct(d.margenPct)),
        h('span', { class: 'solo-lector' }, ` (${TEXTO_MARGEN[clase]})`)),
      h('p', { class: 'utilidad' }, 'Utilidad: ', h('strong', null, formatearCop(d.utilidadCop)), ' sobre venta de ', formatearCop(d.precioVentaTotalCop)));
  }

  const analisis = () => {
    const a = ctx.analisis(id);
    return a ? tornado(a.factores, a.precioSeguro, ctx.margenObjetivo) : null;
  };
  const conSim = Boolean(fila.sim?.conReferencia);
  const detalle = h('details', { class: 'detalle', 'data-detalle': id, open: abierta || null },
    h('summary', null, conSim ? 'Desglose de costos y análisis de riesgo' : 'Desglose de costos'),
    d.valido ? tablaDesglose(d) : null,
    abierta && conSim ? analisis() : null);
  detalle.addEventListener('toggle', () => {
    if (detalle.open) {
      ctx.abiertos.add(id);
      if (conSim && !detalle.querySelector('.tornado')) {
        const t = analisis();
        if (t) detalle.append(t);
      }
    } else {
      ctx.abiertos.delete(id);
    }
  });
  const puesto = Number.isInteger(fila.puestoBase) && Number.isInteger(fila.puesto) && fila.puestoBase !== fila.puesto
    ? h('p', { class: `puesto ${fila.puesto < fila.puestoBase ? 'puesto-sube' : 'puesto-baja'}`, 'data-campo': 'puesto' },
      fila.puesto < fila.puestoBase ? `Sube del puesto ${fila.puestoBase} al ${fila.puesto} en este escenario` : `Baja del puesto ${fila.puestoBase} al ${fila.puesto} en este escenario`)
    : null;

  return h('article', { class: `tarjeta margen-borde-${clase}`, id: `oferta-${idPeso.slice(5)}`, tabindex: '-1', 'data-oferta-id': id, 'data-origen': o.origen, 'aria-labelledby': `t-${idPeso}` },
    h('header', { class: 'tarjeta-cab' },
      imagenProducto(o),
      h('h3', { id: `t-${idPeso}` }, o.titulo),
      h('p', { class: 'meta' },
        h('span', null, o.tienda || 'Tienda desconocida'), ' · ', h('span', { class: 'fuente-nombre' }, o.fuente), ' ',
        insigniaOrigen(o.origen))),
    precio,
    h('p', { class: 'meta' },
      urlOferta ? h('a', { href: urlOferta, target: '_blank', rel: 'noopener noreferrer', 'data-accion': 'ver-oferta', 'aria-label': `Ver oferta: ${o.titulo} (se abre en una pestaña nueva)` }, 'Ver oferta') : null,
      ' · Consultado: ', formatearFecha(o.consultadoEn),
      o.atribucion ? [' · ', String(o.atribucion)] : null),
    h('div', { class: 'campos' },
      h('div', { class: 'campo' }, h('label', { for: idPeso }, 'Peso estimado (lb)'), inputPeso,
        h('small', null, fila.pesoEditado ? 'Editado por usted' : 'Estimado por categoría')),
      h('div', { class: 'campo' }, h('label', { for: idRef }, 'Precio de referencia en Colombia (COP, unitario)'), inputRef, btnBuscar, btnIa)),
    origenRef, msgRef,
    resultado,
    bloqueRiesgo(fila.sim, ctx.margenObjetivo),
    puesto,
    d.valido ? listaAdvertencias(d.advertencias) : null,
    detalle);
}

export function pintarRanking(contenedor, filas, ctx) {
  if (!filas.length) {
    contenedor.replaceChildren(h('p', { class: 'vacio', role: 'status' }, ctx.hayOfertas
      ? 'Ninguna oferta coincide con los filtros actuales.'
      : 'No hay ofertas disponibles por ahora.'));
    return;
  }
  contenedor.replaceChildren(...filas.map((f) => tarjeta(f, ctx)));
}
