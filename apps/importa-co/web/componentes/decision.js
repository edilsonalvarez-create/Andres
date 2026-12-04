import { h, vaciar } from '../dom.js';
import { formatearCop, formatearPct } from '/compartido/formato/formato.js';
import { ESCENARIOS } from '/compartido/motor/riesgo.js';

const SVG = 'http://www.w3.org/2000/svg';

function s(tag, attrs, ...hijos) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  for (const c of hijos.flat()) if (c !== null && c !== undefined) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}

export const TEXTO_VEREDICTO = { comprar: 'Comprar', vigilar: 'Vigilar', descartar: 'Descartar' };

const pct0 = (p) => `${Math.round(p * 100)}%`;
const copCorto = (n) => {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e9) return `${n < 0 ? '−' : ''}$${(a / 1e9).toFixed(1)} mil M`;
  if (a >= 1e6) return `${n < 0 ? '−' : ''}$${(a / 1e6).toFixed(1)} M`;
  if (a >= 1e3) return `${n < 0 ? '−' : ''}$${Math.round(a / 1e3)} mil`;
  return formatearCop(n);
};

export function insigniaVeredicto(sim) {
  if (!sim?.conReferencia) return null;
  return h('span', { class: `veredicto veredicto-${sim.veredicto}`, 'data-veredicto': sim.veredicto }, TEXTO_VEREDICTO[sim.veredicto]);
}

export function abanicoMargen(sim, objetivo) {
  const lo = Math.min(-30, Math.floor(sim.margen.p5 / 10) * 10);
  const hi = Math.max(60, Math.ceil(sim.margen.p95 / 10) * 10);
  const x = (v) => ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * 100;
  const etiqueta = `Margen probable entre ${formatearPct(sim.margen.p5)} y ${formatearPct(sim.margen.p95)} (90% de los escenarios), mediana ${formatearPct(sim.margen.p50)}`;
  return h('figure', { class: 'abanico' },
    s('svg', { viewBox: '0 0 100 18', preserveAspectRatio: 'none', role: 'img', 'aria-label': etiqueta, class: 'abanico-svg' },
      s('rect', { x: 0, y: 7, width: 100, height: 4, class: 'abanico-pista' }),
      s('rect', { x: x(sim.margen.p5), y: 4, width: Math.max(0.8, x(sim.margen.p95) - x(sim.margen.p5)), height: 10, rx: 2, class: sim.margen.p5 < 0 ? 'abanico-banda abanico-riesgo' : 'abanico-banda' }),
      s('line', { x1: x(0), x2: x(0), y1: 1, y2: 17, class: 'abanico-cero' }),
      s('line', { x1: x(objetivo), x2: x(objetivo), y1: 1, y2: 17, class: 'abanico-objetivo' }),
      s('rect', { x: x(sim.margen.p50) - 0.6, y: 2, width: 1.2, height: 14, class: 'abanico-mediana' })),
    h('figcaption', { class: 'abanico-leyenda' },
      h('span', null, formatearPct(sim.margen.p5)),
      h('span', null, 'Mediana ', h('strong', null, formatearPct(sim.margen.p50))),
      h('span', null, formatearPct(sim.margen.p95))));
}

export function bloqueRiesgo(sim, objetivo) {
  if (!sim?.conReferencia) return null;
  return h('div', { class: 'riesgo', 'data-campo': 'riesgo' },
    h('div', { class: 'riesgo-cab' },
      insigniaVeredicto(sim),
      h('span', { class: 'riesgo-prob' }, h('strong', { 'data-campo': 'probObjetivo' }, pct0(sim.probObjetivo)), ` de lograr ${objetivo}%`),
      h('span', { class: 'riesgo-prob' }, h('strong', null, pct0(sim.probPositivo)), ' sin pérdida')),
    abanicoMargen(sim, objetivo),
    h('p', { class: 'riesgo-meta' },
      'Utilidad esperada ', h('strong', null, formatearCop(sim.utilidad.media)),
      ' · Peor 5%: ', h('strong', { class: sim.utilidad.p5 < 0 ? 'margen-negativo' : null }, formatearCop(sim.utilidad.p5)),
      ' · Retorno sobre capital ', h('strong', null, formatearPct(sim.retornoEsperadoPct))));
}

export function tornado(factores, precioSeguro, objetivo) {
  if (!factores?.length) return null;
  const centro = factores[0].centro;
  const maxDelta = Math.max(1, ...factores.flatMap((f) => [Math.abs(f.bajo - centro), Math.abs(f.alto - centro)]));
  const barra = (v, lado) => {
    const el = h('span', { class: `tornado-barra tornado-${lado}` });
    el.style.width = `${((Math.abs(v - centro) / maxDelta) * 100).toFixed(2)}%`;
    return el;
  };
  return h('div', { class: 'tornado', 'data-campo': 'sensibilidad' },
    h('p', { class: 'tornado-titulo' }, 'Qué mueve el margen (escenario pesimista vs. optimista, percentil 10 a 90)'),
    h('ul', { class: 'tornado-lista' }, factores.map((f) => h('li', { class: 'tornado-fila', 'data-factor': f.id },
      h('span', { class: 'tornado-nombre' }, f.nombre),
      h('span', { class: 'tornado-pista', role: 'img', 'aria-label': `${f.nombre}: margen de ${formatearPct(f.bajo)} a ${formatearPct(f.alto)}` },
        h('span', { class: 'tornado-mitad tornado-izq' }, barra(f.bajo, 'neg')),
        h('span', { class: 'tornado-mitad tornado-der' }, barra(f.alto, 'pos'))),
      h('span', { class: 'tornado-rango' }, f.amplitud < 0.05 ? 'Sin efecto' : `${formatearPct(f.bajo)} a ${formatearPct(f.alto)}`)))),
    Number.isFinite(precioSeguro)
      ? h('p', { class: 'tornado-titulo' }, `Precio de venta para lograr ${objetivo}% con 80% de confianza: `, h('strong', { 'data-campo': 'precioSeguro' }, formatearCop(precioSeguro)))
      : null);
}

function histogramaPortafolio(distribucion) {
  const n = distribucion.length;
  if (!n) return null;
  const min = distribucion[0];
  const max = distribucion[n - 1];
  const cubetas = 28;
  const ancho = max > min ? (max - min) / cubetas : 1;
  const conteos = new Array(cubetas).fill(0);
  for (const v of distribucion) conteos[Math.min(cubetas - 1, Math.floor((v - min) / ancho))]++;
  const tope = Math.max(...conteos);
  const w = 100 / cubetas;
  const xCero = max > min ? ((0 - min) / (max - min)) * 100 : null;
  return h('figure', { class: 'histo' },
    s('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', role: 'img', class: 'histo-svg',
      'aria-label': `Distribución de la utilidad del portafolio entre ${copCorto(min)} y ${copCorto(max)} en ${n} escenarios` },
    conteos.map((c, i) => {
      const alto = tope ? (c / tope) * 36 : 0;
      const centro = min + ancho * (i + 0.5);
      return s('rect', { x: i * w + 0.3, y: 40 - alto, width: w - 0.6, height: alto, class: centro < 0 ? 'histo-neg' : 'histo-pos' });
    }),
    xCero !== null && xCero > 0 && xCero < 100 ? s('line', { x1: xCero, x2: xCero, y1: 0, y2: 40, class: 'abanico-cero' }) : null),
    h('figcaption', { class: 'abanico-leyenda' }, h('span', null, copCorto(min)), h('span', null, 'Utilidad del portafolio'), h('span', null, copCorto(max))));
}

function kpi(etiqueta, valor, detalle, clase) {
  return h('div', { class: `kpi${clase ? ` ${clase}` : ''}` },
    h('span', { class: 'etiqueta' }, etiqueta),
    h('strong', { class: 'kpi-valor' }, valor),
    detalle ? h('span', { class: 'kpi-detalle' }, detalle) : null);
}

export function pintarEscenarios(contenedor, actual, onCambio) {
  vaciar(contenedor);
  contenedor.append(...Object.values(ESCENARIOS).map((e) => h('button', {
    type: 'button', class: 'escenario', 'aria-pressed': e.id === actual ? 'true' : 'false', 'data-escenario': e.id,
    onclick: () => onCambio(e.id),
  }, e.nombre)));
}

export function pintarDecision(contenedor, datos, ctx) {
  vaciar(contenedor);
  const { filas, optimo, resiliencia, escenario, capital, pendientes } = datos;
  const conSim = filas.filter((f) => f.sim?.conReferencia);
  const cuenta = { comprar: 0, vigilar: 0, descartar: 0 };
  for (const f of conSim) cuenta[f.sim.veredicto]++;
  const r = optimo?.resumen;

  const kpis = h('div', { class: 'kpis' },
    kpi('Ofertas evaluadas', String(conSim.length), pendientes ? `${pendientes} sin referencia todavía` : `de ${filas.length} en el ranking`),
    kpi('Recomendación', `${cuenta.comprar} comprar`, `${cuenta.vigilar} vigilar · ${cuenta.descartar} descartar`, cuenta.comprar ? 'kpi-pos' : null),
    kpi('Utilidad esperada del plan', r ? formatearCop(r.utilidadEsperadaCop) : '—', r ? `Retorno ${formatearPct(r.retornoEsperadoPct)} sobre ${formatearCop(r.capitalCop)}` : 'Sin plan de compra', r && r.utilidadEsperadaCop > 0 ? 'kpi-pos' : null),
    kpi('Probabilidad de pérdida', r ? pct0(r.probPerdida) : '—', r ? 'del plan completo' : null, r && r.probPerdida > 0.1 ? 'kpi-neg' : null),
    kpi('Pérdida máxima probable (VaR 95%)', r ? formatearCop(r.var95Cop) : '—', r && r.beneficioDiversificacionCop > 0 ? `Diversificar ahorra ${formatearCop(r.beneficioDiversificacionCop)} de riesgo` : null));

  const inputCapital = h('input', { id: 'capital', type: 'number', min: '100000', step: '100000', inputmode: 'numeric', value: String(capital),
    onchange: (e) => ctx.onCapital(Number(e.target.value)) });

  const plan = h('div', { class: 'plan' },
    h('div', { class: 'plan-cab' },
      h('div', { class: 'campo' }, h('label', { for: 'capital' }, 'Capital disponible (COP)'), inputCapital),
      h('p', { class: 'nota' }, `Asignación óptima: maximiza la utilidad esperada sin superar el capital ni poner más de ${ctx.concentracionMaxPct}% en una oferta. Solo entran ofertas con margen positivo en al menos ${ctx.probMinVigilarPct}% de los escenarios.`)),
    optimo?.elegidos?.length
      ? h('table', { class: 'desglose plan-tabla' },
        h('caption', { class: 'solo-lector' }, 'Plan de compra recomendado'),
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, 'Oferta'), h('th', { scope: 'col' }, 'Capital'), h('th', { scope: 'col' }, 'Utilidad esperada'), h('th', { scope: 'col' }, 'Prob. objetivo'))),
        h('tbody', null, optimo.elegidos.map((f) => h('tr', null,
          h('th', { scope: 'row' }, h('a', { href: `#oferta-${f.idSeguro}`, onclick: (e) => { e.preventDefault(); ctx.onIr(f.oferta.id); } }, f.oferta.titulo)),
          h('td', null, formatearCop(f.sim.capitalCop)),
          h('td', null, formatearCop(f.sim.utilidad.media)),
          h('td', null, pct0(f.sim.probObjetivo))))),
        h('tfoot', null, h('tr', { class: 'total' },
          h('th', { scope: 'row' }, `${optimo.elegidos.length} ofertas · libre ${formatearCop(optimo.libreCop)}`),
          h('td', null, formatearCop(r.capitalCop)), h('td', null, formatearCop(r.utilidadEsperadaCop)), h('td', null, ''))))
      : h('p', { class: 'vacio' }, conSim.length ? 'Ninguna oferta cumple las condiciones con este capital y escenario.' : 'El plan aparece cuando las ofertas tengan precio de referencia en Colombia. Usa el investigador de arriba para obtenerlo.'),
    r ? histogramaPortafolio(r.distribucion) : null);

  const tablaResiliencia = resiliencia?.length
    ? h('div', { class: 'resiliencia' },
      h('h3', null, 'Prueba de estrés del plan'),
      h('table', { class: 'desglose' },
        h('caption', { class: 'solo-lector' }, 'Resultado del plan en cada escenario'),
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Escenario'), h('th', { scope: 'col' }, 'Utilidad esperada'), h('th', { scope: 'col' }, 'Prob. pérdida'), h('th', { scope: 'col' }, 'Peor 5%'))),
        h('tbody', null, resiliencia.map((x) => h('tr', { class: x.id === escenario ? 'fila-activa' : null, 'data-escenario': x.id },
          h('th', { scope: 'row' }, x.nombre),
          h('td', { class: x.resumen.utilidadEsperadaCop < 0 ? 'margen-negativo' : 'margen-positivo' }, formatearCop(x.resumen.utilidadEsperadaCop)),
          h('td', null, pct0(x.resumen.probPerdida)),
          h('td', { class: x.resumen.p5Cop < 0 ? 'margen-negativo' : null }, formatearCop(x.resumen.p5Cop)))))))
    : null;

  const inv = datos.investigacion;
  const enCurso = datos.investigando > 0;
  const investigador = ctx.onInvestigar ? h('div', { class: 'investigador', 'data-estado': enCurso ? 'investigando' : inv?.fin ? 'listo' : 'inicio' },
    h('div', { class: 'investigador-texto' },
      h('h3', null, 'Investigador de precios en Colombia'),
      h('p', { class: 'nota' }, 'La IA busca cada oferta en MercadoLibre, Falabella, Éxito, Alkosto, Ktronix y Homecenter, y trae el precio de venta con su fuente. Con ese precio se simula el riesgo y se arma el plan de compra.'),
      enCurso && inv ? h('div', { class: 'investigador-progreso' },
        h('div', { class: 'carga-barra', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(inv.total), 'aria-valuenow': String(inv.hechos), 'aria-label': 'Progreso de la investigación' },
          (() => { const r = h('span', { class: 'carga-relleno' }); r.style.width = `${Math.round((inv.hechos / Math.max(1, inv.total)) * 100)}%`; return r; })()),
        h('p', { role: 'status' }, `Investigando ${inv.hechos} de ${inv.total} ofertas · ${inv.encontrados} con precio en Colombia`)) : null,
      !enCurso && inv?.fin ? h('p', { role: 'status', class: inv.error ? 'ref-aviso' : null }, inv.error || `Listo: ${inv.encontrados} de ${inv.total} ofertas con precio en Colombia.`) : null),
    h('button', { type: 'button', class: 'btn', 'data-accion': 'investigar-top', disabled: enCurso || !datos.sinRef || null, onclick: ctx.onInvestigar },
      enCurso ? 'Investigando…' : datos.sinRef ? `Investigar las ${Math.min(datos.topIa, datos.sinRef)} mejores ofertas` : 'Todas las ofertas tienen referencia')) : null;

  contenedor.append(kpis, investigador, h('div', { class: 'decision-cuerpo' }, plan, tablaResiliencia));
}
