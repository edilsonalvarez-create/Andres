import { h, vaciar, formatearFecha, urlSegura } from '../dom.js';
import { formatearTrm } from '/compartido/formato/formato.js';

const ETIQUETA_ESTADO = { ok: 'ok', 'no configurada': 'no configurada', error: 'error', 'sin red': 'sin red' };

export function pintarTrm(contenedor, trm, errorTrm) {
  vaciar(contenedor);
  if (!trm) {
    contenedor.append(h('span', { class: 'etiqueta' }, 'TRM'), h('span', { class: 'trm-valor' }, 'No disponible'));
    if (errorTrm) contenedor.append(h('span', { class: 'trm-meta' }, errorTrm));
    return;
  }
  const f = formatearTrm(trm);
  const url = urlSegura(trm.url);
  contenedor.append(
    h('span', { class: 'etiqueta' }, 'TRM'),
    h('span', { class: 'trm-valor', 'data-campo': 'trm' }, f.texto),
    h('span', { class: 'trm-meta' }, 'Fuente: ', url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, f.fuente || 'desconocida') : (f.fuente || 'desconocida'),
      ' · Vigente desde ', formatearFecha(f.fecha)),
  );
  if (trm.origen === 'ejemplo') {
    contenedor.append(h('span', { class: 'insignia insignia-ejemplo', 'data-origen': 'ejemplo' }, 'TRM de ejemplo'));
  }
}

export function pintarFuentes(contenedor, estado, errorEstado) {
  vaciar(contenedor);
  if (!estado) {
    contenedor.append(h('li', { class: 'fuente fuente-error' }, errorEstado || 'Estado de fuentes no disponible'));
    return;
  }
  for (const f of estado.fuentes || []) {
    const clase = String(f.estado || 'error').replace(/\s+/g, '-');
    const li = h('li', { class: `fuente fuente-${clase}`, 'data-fuente': f.id, title: f.mensaje || '' },
      h('span', { class: 'fuente-id' }, f.id), ' ',
      h('span', { class: 'fuente-estado' }, ETIQUETA_ESTADO[f.estado] || f.estado));
    contenedor.append(li);
  }
  const sinClaves = (estado.fuentes || []).filter((f) => f.estado === 'no configurada');
  if (sinClaves.length) {
    contenedor.append(h('li', { class: 'fuente-aviso', 'data-campo': 'fuentes-sin-claves' },
      `Sin datos reales de ${sinClaves.map((f) => f.id).join(', ')}: ${sinClaves.map((f) => f.mensaje).filter(Boolean).join('; ')}. Solo se muestran ofertas de ejemplo de esas fuentes si ninguna otra fuente entrega datos reales.`));
  }
}

export function pintarInsignia(contenedor, hayEjemplo) {
  vaciar(contenedor);
  contenedor.hidden = !hayEjemplo;
  if (hayEjemplo) {
    contenedor.append(h('span', { class: 'insignia insignia-ejemplo', 'data-origen': 'ejemplo' }, 'Datos de ejemplo'));
  }
}
