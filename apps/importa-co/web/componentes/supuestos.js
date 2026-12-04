import { h, vaciar } from '../dom.js';

const GRUPOS = {
  cambio: 'Cambio de divisas',
  aduana: 'Aduana e importación',
  compraUsa: 'Compra en EE. UU.',
  courier: 'Casillero y courier',
  venta: 'Venta en Colombia',
  mercadolibre: 'MercadoLibre',
  tiendaPropia: 'Tienda propia (pasarelas)',
  fiscal: 'Parámetros fiscales',
  referencia: 'Precio de referencia',
  cache: 'Caché del servidor',
  riesgo: 'Riesgo y simulación',
  ofertasExclusivas: 'Ofertas exclusivas',
  referenciaIa: 'Investigador de precios con IA',
  categorias: 'Categorías de peso',
};

const esHoja = (x) => x && typeof x === 'object' && !Array.isArray(x) && Object.prototype.hasOwnProperty.call(x, 'valor');

const OCULTOS = new Set(['meta', 'cache', 'referencia']);

function aplanar(config) {
  const grupos = [];
  for (const [clave, nodo] of Object.entries(config)) {
    if (OCULTOS.has(clave) || !nodo || typeof nodo !== 'object') continue;
    const hojas = [];
    (function rec(n, ruta) {
      for (const [k, v] of Object.entries(n)) {
        if (esHoja(v)) hojas.push({ ruta: `${ruta}${k}`, hoja: v });
        else if (v && typeof v === 'object' && !Array.isArray(v)) rec(v, `${ruta}${k}.`);
      }
    })(nodo, `${clave}.`);
    if (hojas.length) grupos.push({ clave, hojas });
  }
  return grupos;
}

function insigniaConfianza(hoja) {
  const baja = hoja.confianza === 'baja';
  const txt = baja ? 'Confianza baja (no verificado)' : `Confianza ${hoja.confianza || 'n/d'}`;
  return h('span', { class: `confianza confianza-${hoja.confianza || 'nd'}`, 'data-confianza': hoja.confianza || 'nd' }, txt);
}

export function pintarSupuestos(contenedor, config, valores, onCambio, onRestablecer) {
  vaciar(contenedor);
  const aviso = h('p', { class: 'aviso-fijo', 'data-aviso': 'estimacion' },
    'Estimación. Verifique tarifas con su casillero y normativa con la DIAN.');
  const btn = h('button', { type: 'button', class: 'btn btn-secundario', id: 'restablecer', onclick: onRestablecer }, 'Restablecer');
  contenedor.append(aviso, h('p', null, btn));
  const mensajes = h('p', { id: 'supuestos-errores', class: 'errores', role: 'status' });

  for (const g of aplanar(config)) {
    const set = h('fieldset', { class: 'grupo', 'data-grupo': g.clave },
      h('legend', null, GRUPOS[g.clave] || g.clave));
    for (const { ruta, hoja } of g.hojas) {
      const id = `s-${ruta.replace(/\./g, '-')}`;
      const actual = ruta.split('.').reduce((a, k) => a?.[k], valores);
      const tip = [hoja.fuente ? `Fuente: ${hoja.fuente}` : null, hoja.nota].filter(Boolean).join(' · ');
      const idTip = `${id}-tip`;
      const fila = h('div', { class: `supuesto${hoja.confianza === 'baja' ? ' supuesto-baja' : ''}`, 'data-ruta': ruta });
      const etiqueta = `${hoja.etiqueta || ruta}${hoja.unidad ? ` (${hoja.unidad})` : ''}`;
      let control = null;

      if (Array.isArray(hoja.valor)) {
        fila.append(h('span', { class: 'supuesto-etiqueta' }, hoja.etiqueta || ruta),
          h('small', { class: 'nota' }, ' Tabla de solo lectura en este panel; se edita en config/parametros.default.json.'));
      } else if (typeof hoja.valor === 'boolean') {
        control = h('input', { id, type: 'checkbox', checked: actual === true || null, 'aria-describedby': idTip,
          onchange: (e) => onCambio(ruta, e.target.checked) });
        fila.append(h('label', { for: id }, etiqueta), h('div', { class: 'control' }, control));
      } else if (Array.isArray(hoja.opciones)) {
        control = h('select', { id, 'aria-describedby': idTip, onchange: (e) => {
          const crudo = e.target.value;
          const op = hoja.opciones.find((x) => String(x) === crudo);
          onCambio(ruta, op);
        } }, hoja.opciones.map((op) => h('option', { value: String(op), selected: op === actual || null }, String(op))));
        fila.append(h('label', { for: id }, etiqueta), h('div', { class: 'control' }, control));
      } else if (typeof hoja.valor === 'number') {
        control = h('input', { id, type: 'number', inputmode: 'decimal', value: String(actual), min: hoja.min ?? null, max: hoja.max ?? null,
          step: hoja.paso ?? 'any', 'aria-describedby': idTip,
          onchange: (e) => {
            const n = e.target.value === '' ? NaN : Number(e.target.value);
            onCambio(ruta, n);
          } });
        const rango = hoja.min !== undefined || hoja.max !== undefined
          ? h('small', { class: 'rango' }, `Rango ${hoja.min ?? '…'} a ${hoja.max ?? '…'}`) : null;
        fila.append(h('label', { for: id }, etiqueta), h('div', { class: 'control' }, control, rango));
      } else {
        fila.append(h('span', null, etiqueta));
      }
      fila.append(insigniaConfianza(hoja), h('span', { id: idTip, class: 'tip' }, tip));
      if (tip) fila.setAttribute('title', tip);
      set.append(fila);
    }
    contenedor.append(set);
  }
  contenedor.append(mensajes);
}

export function mostrarErroresSupuestos(contenedor, errores) {
  const el = contenedor.querySelector('#supuestos-errores');
  if (!el) return;
  el.textContent = errores && errores.length ? errores.map((e) => `${e.ruta}: ${e.mensaje}`).join(' | ') : '';
}

export function sincronizarSupuestos(contenedor, valores) {
  for (const fila of contenedor.querySelectorAll('[data-ruta]')) {
    const ctl = fila.querySelector('input, select');
    if (!ctl) continue;
    const v = fila.dataset.ruta.split('.').reduce((a, k) => a?.[k], valores);
    if (ctl.type === 'checkbox') ctl.checked = v === true;
    else ctl.value = String(v);
  }
}
