import { h, vaciar } from '../dom.js';
import { calcularCosto } from '/compartido/motor/costos.js';
import { formatearCop, formatearPct } from '/compartido/formato/formato.js';
import { tablaDesglose, listaAdvertencias } from './ranking.js';

const CAMPOS = [
  { id: 'precioUsd', etiqueta: 'Precio unitario (USD)', min: '0.01', step: '0.01', defecto: '' },
  { id: 'cantidad', etiqueta: 'Cantidad', min: '1', step: '1', defecto: '1' },
  { id: 'envioUsaUsd', etiqueta: 'Envío en EE. UU. (USD)', min: '0', step: '0.01', defecto: '0' },
  { id: 'pesoLb', etiqueta: 'Peso del paquete (lb)', min: '0.1', step: '0.1', defecto: '' },
  { id: 'largoIn', etiqueta: 'Largo (in, opcional)', min: '0.1', step: '0.1', defecto: '' },
  { id: 'anchoIn', etiqueta: 'Ancho (in, opcional)', min: '0.1', step: '0.1', defecto: '' },
  { id: 'altoIn', etiqueta: 'Alto (in, opcional)', min: '0.1', step: '0.1', defecto: '' },
  { id: 'precioVentaCop', etiqueta: 'Precio de venta unitario (COP, opcional)', min: '1', step: '1000', defecto: '' },
];

const NOMBRES = {
  precioUsd: 'Precio unitario', cantidad: 'Cantidad', envioUsaUsd: 'Envío en EE. UU.', pesoLb: 'Peso',
  dims: 'Dimensiones', trm: 'TRM', precioVentaCop: 'Precio de venta', canal: 'Canal',
};

export function crearCalculadora(contenedor, ctx) {
  vaciar(contenedor);
  const form = h('form', { novalidate: true, autocomplete: 'off', onsubmit: (e) => e.preventDefault() });
  const entradas = {};
  const grid = h('div', { class: 'campos-grid' });
  for (const c of CAMPOS) {
    const inp = h('input', { id: `calc-${c.id}`, name: c.id, type: 'number', inputmode: 'decimal', min: c.min, step: c.step, value: c.defecto, 'aria-describedby': 'calc-errores' });
    entradas[c.id] = inp;
    grid.append(h('div', { class: 'campo' }, h('label', { for: `calc-${c.id}` }, c.etiqueta), inp));
  }
  const selCanal = h('select', { id: 'calc-canal', name: 'canal' },
    [['meli_clasica', 'MercadoLibre clásica'], ['meli_premium', 'MercadoLibre premium'], ['wompi', 'Wompi (tienda propia)'], ['mercadopago', 'Mercado Pago (tienda propia)']]
      .map(([v, t]) => h('option', { value: v }, t)));
  grid.append(h('div', { class: 'campo' }, h('label', { for: 'calc-canal' }, 'Canal de venta'), selCanal));
  form.append(grid);
  const errores = h('div', { id: 'calc-errores', class: 'errores', role: 'alert' });
  const salida = h('div', { id: 'calc-resultado', 'aria-live': 'polite' });
  contenedor.append(form, errores, salida);

  function num(id) {
    const v = entradas[id].value.trim();
    return v === '' ? null : Number(v);
  }

  let tocado = false;
  function recalcular() {
    const valores = ctx.valores();
    const trm = ctx.trm();
    const msgs = [];
    const precioUsd = num('precioUsd');
    const pesoLb = num('pesoLb');
    const dimsCampos = ['largoIn', 'anchoIn', 'altoIn'].map(num);
    const algunaDim = dimsCampos.some((x) => x !== null);
    const todasDims = dimsCampos.every((x) => x !== null);
    if (precioUsd === null) msgs.push('Ingrese el precio en USD.');
    if (pesoLb === null) msgs.push('Ingrese el peso en libras.');
    if (algunaDim && !todasDims) msgs.push('Para usar dimensiones complete largo, ancho y alto.');
    if (!trm) msgs.push('La TRM aún no está disponible.');
    for (const [id, v] of Object.entries({ cantidad: num('cantidad') })) {
      if (v !== null && (!Number.isInteger(v) || v < 1)) msgs.push('La cantidad debe ser un entero de 1 o más.');
    }
    vaciar(salida);
    if (msgs.length) {
      mostrar(tocado ? msgs : []);
      if (!tocado) salida.append(h('p', { class: 'nota' }, 'Complete precio y peso para ver el desglose.'));
      return;
    }
    const entrada = {
      precioUsd, cantidad: num('cantidad') ?? 1, envioUsaUsd: num('envioUsaUsd') ?? 0, pesoLb,
      dims: todasDims ? { largoIn: dimsCampos[0], anchoIn: dimsCampos[1], altoIn: dimsCampos[2] } : null,
      trm, precioVentaCop: num('precioVentaCop'), canal: selCanal.value,
    };
    const d = calcularCosto(entrada, valores);
    if (!d.valido) {
      mostrar(d.errores.map((e) => `${NOMBRES[e.campo] || e.campo}: ${e.mensaje}`));
      return;
    }
    mostrar([]);
    const clase = d.margenPct === null ? 'sin-referencia' : d.margenPct > 0 ? 'positivo' : d.margenPct < 0 ? 'negativo' : 'neutro';
    salida.append(
      d.margenPct === null
        ? h('p', { class: 'minimo' }, `Precio mínimo de venta para ${valores.venta.margenObjetivoPct}% de margen: `, h('strong', { 'data-campo': 'precioMinimo' }, formatearCop(d.precioMinimoVentaCop)))
        : h('p', { class: 'margen-cifra' }, 'Margen: ', h('strong', { class: `margen-${clase}`, 'data-campo': 'margenPct' }, formatearPct(d.margenPct)),
          ' · Utilidad: ', h('strong', null, formatearCop(d.utilidadCop))),
      tablaDesglose(d), listaAdvertencias(d.advertencias));
  }

  function mostrar(msgs) {
    vaciar(errores);
    if (msgs.length) errores.append(h('ul', null, msgs.map((m) => h('li', null, m))));
    for (const inp of Object.values(entradas)) inp.removeAttribute('aria-invalid');
  }

  form.addEventListener('input', () => { tocado = true; recalcular(); });
  selCanal.addEventListener('change', () => { tocado = true; recalcular(); });
  recalcular();
  return { recalcular, fijarCanal(c) { if ([...selCanal.options].some((o) => o.value === c)) { selCanal.value = c; recalcular(); } } };
}
