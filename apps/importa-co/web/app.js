import * as api from './servicios/cliente.js';
import * as almacen from './almacen/local.js';
import { h, vaciar } from './dom.js';
import { aplicarAjustes, resolverValores } from '/compartido/parametros/parametros.js';
import { calcularCosto } from '/compartido/motor/costos.js';
import { rankear } from '/compartido/motor/ranking.js';
import { normalizarTitulo } from '/compartido/categorias/categorias.js';
import { formatearCop, formatearPct } from '/compartido/formato/formato.js';
import { pintarTrm, pintarFuentes, pintarInsignia } from './componentes/estado.js';
import { pintarRanking } from './componentes/ranking.js';
import { pintarSupuestos, mostrarErroresSupuestos, sincronizarSupuestos } from './componentes/supuestos.js';
import { crearCalculadora } from './componentes/calculadora.js';
import { pintarDecision, pintarEscenarios } from './componentes/decision.js';
import { crearBuscador } from './componentes/buscador.js';
import { ESCENARIOS, generarFactores, parametrosRiesgo, precioParaProbabilidad, sensibilidad, simularOferta } from '/compartido/motor/riesgo.js';
import { agregarPortafolio, optimizarPortafolio } from '/compartido/motor/portafolio.js';

const $ = (s) => document.querySelector(s);

const est = {
  config: null,
  ajustes: almacen.leerAjustes(),
  valores: null,
  trm: null,
  ofertas: [],
  metaOfertas: null,
  estado: null,
  refManual: almacen.leerReferencias(),
  refApi: {},
  refIa: almacen.leerReferenciasIa(),
  investigando: new Set(),
  investigacion: null,
  imagenes: {},
  pesos: almacen.leerPesos(),
  vista: { mostrarNegativos: false, canal: null, escenario: 'base', orden: 'margen', ...almacen.leerVista() },
  firmaValores: '',
  busqueda: '',
  fuente: '',
  abiertos: new Set(),
  buscando: new Set(),
  mensajesRef: {},
  busquedaPrecio: almacen.leerBusquedaPrecio(),
};
let calc = null;
let buscador = null;
let filasTodas = [];
const FUENTE_BUSQUEDA = 'busqueda';
let pendientes = 0;
const sinResultado = new Set();

const RUIDO = new Set(['for', 'with', 'and', 'the', 'of', 'by', 'in', 'to', 'a', 'an', 'new', 'mens', 'men', 'womens', 'women', 'kids', 'pack', 'set', 'bundle',
  'black', 'white', 'blue', 'red', 'green', 'gray', 'grey', 'silver', 'gold', 'pink', 'purple', 'orange', 'yellow', 'brown', 'beige', 'navy', 'midnight', 'starlight',
  'free', 'shipping', 'after', 'off', 'sale', 'deal', 'save', 'only', 'wireless', 'bluetooth', 'edition', 'inch', 'inches']);
const UNIDAD_FUERA = /\b\d+(?:\.\d+)?[\s-]?(?:mm|cm|inch|inches|in|oz|ml|tb|pack|pk|count|ct)\b|\b\d+(?:\.\d+)?\s?"/gi;
const GB = /\b\d+\s?gb\b/gi;
const ES_TELEFONO = /\b(iphone|galaxy\s+[sza]\d*|pixel|smartphone|phone)\b/i;

export function consultaDesdeTitulo(titulo) {
  const original = String(titulo ?? '');
  let t = original.replace(/<[^>]*>/g, ' ').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\bpack of \d+\b/gi, ' ').replace(UNIDAD_FUERA, ' ')
    .replace(/\b(men|women|kid|boy|girl)'?s\b/gi, ' ').replace(/[$]\s?[\d,.]+/g, ' ');
  if (!ES_TELEFONO.test(t)) t = t.replace(GB, ' ');
  const palabras = normalizarTitulo(t).split(' ').filter((w) => w && !RUIDO.has(w));
  const q = palabras.slice(0, 6).join(' ').slice(0, 100).trim();
  return q.length >= 2 ? q : normalizarTitulo(original).slice(0, 100).trim();
}

function recalcularValores() {
  const { valores, errores } = aplicarAjustes(est.config, est.ajustes);
  est.valores = valores;
  est.firmaValores = JSON.stringify(valores);
  return errores;
}

const cacheSim = new Map();
const cacheAnalisis = new Map();
let factores = null;

function factoresActuales() {
  const n = Math.max(50, Math.min(5000, Math.round(parametrosRiesgo(est.valores).simulaciones)));
  if (!factores || factores.n !== n) factores = generarFactores(n, 20261204);
  return factores;
}

function escenarioActual() {
  return Object.hasOwn(ESCENARIOS, est.vista.escenario) ? est.vista.escenario : 'base';
}

function claveSim(fila, escenario) {
  const r = fila.referencia;
  return `${est.firmaValores}|${escenario}|${fila.oferta.id}|${JSON.stringify(fila.entrada)}|${r ? `${r.tipo}:${r.precioCop}:${r.rangoCop?.min}:${r.rangoCop?.max}` : '-'}|${fila.pesoEditado}`;
}

function simular(fila, escenario) {
  if (!fila.desglose.valido) return null;
  const clave = claveSim(fila, escenario);
  if (cacheSim.has(clave)) return cacheSim.get(clave);
  if (cacheSim.size > 4000) cacheSim.clear();
  const sim = simularOferta(fila.entrada, est.valores, {
    id: fila.oferta.id, referencia: fila.referencia, pesoEditado: fila.pesoEditado, escenario, factores: factoresActuales(),
  });
  cacheSim.set(clave, sim);
  return sim;
}

function analisisDe(id) {
  const fila = ultimasFilas.find((f) => f.oferta.id === id);
  if (!fila?.sim?.conReferencia) return null;
  const clave = claveSim(fila, escenarioActual());
  if (cacheAnalisis.has(clave)) return cacheAnalisis.get(clave);
  if (cacheAnalisis.size > 500) cacheAnalisis.clear();
  const op = { id, referencia: fila.referencia, pesoEditado: fila.pesoEditado, escenario: escenarioActual() };
  const a = { factores: sensibilidad(fila.entrada, est.valores, op), precioSeguro: precioParaProbabilidad(fila.entrada, est.valores, op, 0.8) };
  cacheAnalisis.set(clave, a);
  return a;
}

let ultimasFilas = [];

function canalActual() {
  const c = est.vista.canal;
  const opciones = est.config?.venta?.canal?.opciones || [];
  return opciones.includes(c) ? c : est.valores.venta.canal;
}

function construirFilas() {
  const canal = canalActual();
  return est.ofertas.map((oferta) => {
    const pesoGuardado = est.pesos[oferta.id];
    const pesoLb = pesoGuardado?.pesoLb ?? oferta.peso?.pesoLb ?? 1;
    const dims = pesoGuardado?.dims ?? oferta.peso?.dims ?? null;
    const refManual = Number.isFinite(est.refManual[oferta.id]) ? est.refManual[oferta.id] : null;
    const refApi = est.refApi[oferta.id] && Number.isFinite(est.refApi[oferta.id].precioCop) ? est.refApi[oferta.id] : null;
    const refIa = est.refIa[oferta.id]?.encontrado && Number.isFinite(est.refIa[oferta.id].precioCop) ? est.refIa[oferta.id] : null;
    const referencia = refManual ? { tipo: 'manual', precioCop: refManual }
      : refApi ? { tipo: 'api', precioCop: refApi.precioCop, n: refApi.n, rangoCop: refApi.rangoCop ?? null, origen: refApi.origen, url: refApi.muestras?.[0]?.url ?? refApi.url }
        : refIa ? { tipo: 'ia', precioCop: refIa.precioCop, fuente: refIa.fuente, url: refIa.url, comparable: refIa.comparable, productoEncontrado: refIa.productoEncontrado, n: refIa.publicaciones, consultadoEn: refIa.consultadoEn } : null;
    const entrada = {
      precioUsd: oferta.precioUsd, cantidad: 1, envioUsaUsd: oferta.envioUsaUsd || 0,
      pesoLb, dims, trm: est.trm?.valor, precioVentaCop: referencia ? referencia.precioCop : null, canal,
    };
    const imagen = oferta.imagen || est.imagenes[oferta.id] || refApi?.muestras?.find((m) => m.imagen)?.imagen || null;
    const conImagen = imagen === oferta.imagen ? oferta : { ...oferta, imagen };
    const fila = { oferta: conImagen, entrada, desglose: calcularCosto(entrada, est.valores), referencia, refManual, pesoLb, pesoEditado: Boolean(pesoGuardado) };
    fila.sim = simular(fila, escenarioActual());
    fila.idSeguro = oferta.id.replace(/[^a-z0-9]/gi, '_');
    return fila;
  });
}

const CLAVE_ORDEN = {
  utilidad: (s) => s.utilidad.media,
  probabilidad: (s) => s.probObjetivo * 1e6 + s.utilidad.media / 1e6,
  retorno: (s) => s.retornoEsperadoPct,
  seguridad: (s) => s.utilidad.p5,
};

function ordenar(visibles) {
  const clave = CLAVE_ORDEN[est.vista.orden];
  if (!clave) return visibles;
  const con = visibles.filter((f) => f.sim?.conReferencia);
  const sin = visibles.filter((f) => !f.sim?.conReferencia);
  con.sort((a, b) => clave(b.sim) - clave(a.sim) || (a.oferta.id < b.oferta.id ? -1 : 1));
  return [...con, ...sin];
}

function marcarPuestos(visibles, filas) {
  const escenario = escenarioActual();
  for (const f of visibles) { f.puesto = null; f.puestoBase = null; }
  if (escenario === 'base') return;
  const clave = CLAVE_ORDEN[est.vista.orden] || ((s) => s.margen.media);
  const con = visibles.filter((f) => f.sim?.conReferencia);
  con.forEach((f, i) => { f.puesto = i + 1; });
  const base = filas.filter((f) => f.sim?.conReferencia && con.includes(f))
    .map((f) => ({ f, s: simular(f, 'base') }))
    .sort((a, b) => clave(b.s) - clave(a.s) || (a.f.oferta.id < b.f.oferta.id ? -1 : 1));
  base.forEach((x, i) => { x.f.puestoBase = i + 1; });
}

function planDeCompra(filas) {
  const r = parametrosRiesgo(est.valores);
  const opciones = { presupuestoCop: r.capitalDisponibleCop, concentracionMaxPct: r.concentracionMaxPct, probMinPositivo: r.probMinVigilarPct / 100 };
  const optimo = optimizarPortafolio(filas.filter((f) => f.sim?.conReferencia), opciones);
  const resiliencia = optimo.elegidos.length
    ? Object.values(ESCENARIOS).map((e) => ({
      id: e.id, nombre: e.nombre,
      resumen: agregarPortafolio(optimo.elegidos.map((f) => ({ sim: simular(f, e.id) })).filter((x) => x.sim?.conReferencia)),
    })).filter((x) => x.resumen)
    : [];
  return { optimo, resiliencia, r };
}

function sinReferencia(o) {
  return !est.refManual[o.id] && !est.refApi[o.id] && !est.refIa[o.id];
}

function prioridadInvestigar(o) {
  const desc = o.precioOriginalUsd > o.precioUsd ? 1 - o.precioUsd / o.precioOriginalUsd : 0;
  const cat = o.peso?.categoriaId && o.peso.categoriaId !== 'otros' ? 0.25 : 0;
  const rango = o.precioUsd >= 15 && o.precioUsd <= 1500 ? 0.25 : -1;
  return desc + cat + rango;
}

async function investigarIa(ids) {
  const tam = Math.max(1, est.valores?.referenciaIa?.porLote ?? 3);
  const lotes = [];
  for (let i = 0; i < ids.length; i += tam) lotes.push(ids.slice(i, i + tam));
  est.investigacion = { total: ids.length, hechos: 0, encontrados: 0, error: null };
  ids.forEach((id) => est.investigando.add(id));
  pintar();
  for (const lote of lotes) {
    try {
      const r = await api.getReferenciaIa(lote);
      if (r?.disponible === false) {
        est.investigacion.error = 'El investigador con IA no está configurado (falta ANTHROPIC_API_KEY).';
        lote.forEach((id) => est.investigando.delete(id));
        break;
      }
      for (const id of lote) {
        const x = r?.resultados?.[id];
        if (x && x.motivo !== 'servicio_no_responde' && x.motivo !== 'limite_diario') est.refIa[id] = x;
        if (x?.encontrado) est.investigacion.encontrados++;
        else est.mensajesRef[id] = x?.motivo === 'limite_diario' ? 'Se alcanzó el tope diario del investigador con IA.' : 'La IA no encontró este producto en tiendas colombianas.';
      }
      almacen.guardarReferenciasIa(est.refIa);
    } catch {
      est.investigacion.error = 'Una consulta a la IA falló; puede reintentar.';
    }
    lote.forEach((id) => est.investigando.delete(id));
    est.investigacion.hechos += lote.length;
    pintar();
  }
  est.investigacion.fin = true;
  pintar();
}

function onInvestigarTop() {
  if (est.investigando.size) return;
  const n = est.valores?.referenciaIa?.investigarTop ?? 20;
  const ids = est.ofertas.filter(sinReferencia).sort((a, b) => prioridadInvestigar(b) - prioridadInvestigar(a)).slice(0, n).map((o) => o.id);
  if (ids.length) investigarIa(ids);
}

function onInvestigarUna(id) {
  if (est.investigando.has(id)) return;
  delete est.refIa[id];
  delete est.mensajesRef[id];
  investigarIa([id]);
}

function pintarCentro(filas) {
  const { optimo, resiliencia, r } = planDeCompra(filas);
  pintarDecision($('#decision'), {
    filas, optimo, resiliencia, escenario: escenarioActual(), capital: r.capitalDisponibleCop, pendientes,
    investigacion: est.investigacion, investigando: est.investigando.size,
    sinRef: est.ofertas.filter(sinReferencia).length,
    topIa: est.valores?.referenciaIa?.investigarTop ?? 20,
  }, {
    onInvestigar: onInvestigarTop,
    concentracionMaxPct: r.concentracionMaxPct,
    probMinVigilarPct: r.probMinVigilarPct,
    onCapital: (n) => {
      if (!Number.isFinite(n) || n <= 0) return;
      onCambioSupuesto('riesgo.capitalDisponibleCop', Math.round(n));
      sincronizarSupuestos($('#panel-supuestos'), est.valores);
    },
    onIr: (id) => {
      const el = document.querySelector(`[data-oferta-id="${CSS.escape(id)}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      el.focus({ preventScroll: true });
    },
  });
}

function filtrar(filas) {
  const q = normalizarTitulo(est.busqueda);
  return filas.filter((f) => {
    if (est.fuente && f.oferta.fuente !== est.fuente) return false;
    if (q && !normalizarTitulo(`${f.oferta.titulo} ${f.oferta.tienda || ''}`).includes(q)) return false;
    return true;
  });
}

const ctxRanking = {
  abiertos: est.abiertos, buscando: est.buscando, mensajesRef: est.mensajesRef, investigando: est.investigando,
  onPeso, onRefManual, onBuscarRef, onInvestigarUna, analisis: (id) => analisisDe(id),
};

function anunciar(texto) {
  $('#anuncio').textContent = texto;
}

function pintarOportunidades(filas) {
  const el = $('#oportunidades');
  vaciar(el);
  const conMargen = filas.filter((f) => f.desglose.valido && Number.isFinite(f.desglose.margenPct));
  const objetivo = est.valores.venta.margenObjetivoPct;
  const positivos = conMargen.filter((f) => f.desglose.margenPct > 0).length;
  const bajo = conMargen.filter((f) => f.desglose.margenPct < objetivo).length;
  const mejor = [...conMargen].sort((a, b) => b.desglose.margenPct - a.desglose.margenPct)[0];
  el.append(...[
    h('span', { 'data-resumen': 'positivos' }, 'Con margen positivo: ', h('strong', null, positivos), ` de ${conMargen.length} con referencia`),
    h('span', { 'data-resumen': 'bajo-objetivo' }, `Por debajo del margen objetivo (${objetivo}%): `, h('strong', null, bajo)),
    mejor ? h('span', { 'data-resumen': 'mejor' }, 'Mejor oportunidad: ', h('strong', null, mejor.oferta.titulo), ` (margen ${formatearPct(mejor.desglose.margenPct)}, utilidad ${formatearCop(mejor.desglose.utilidadCop)})`) : null,
    pendientes ? h('span', { 'data-resumen': 'pendientes' }, `Buscando referencias: ${pendientes} pendientes`) : null,
  ].filter(Boolean));
}

function capturarFoco() {
  const a = document.activeElement;
  if (!a || a === document.body) return null;
  let ini = null; let fin = null;
  try { ini = a.selectionStart; fin = a.selectionEnd; } catch { /* tipo sin selección */ }
  const card = a.closest?.('[data-oferta-id]');
  if (card) {
    const sel = a.dataset.accion ? `[data-accion="${a.dataset.accion}"]`
      : a.dataset.campo ? `[data-campo="${a.dataset.campo}"]` : a.tagName === 'SUMMARY' ? 'summary' : null;
    return sel ? { id: card.dataset.ofertaId, sel, ini, fin } : null;
  }
  return a.id ? { id: null, sel: `#${CSS.escape(a.id)}`, ini, fin } : null;
}

function restaurarFoco(c) {
  if (!c) return;
  const raiz = c.id ? document.querySelector(`[data-oferta-id="${CSS.escape(c.id)}"]`) : document;
  const el = raiz?.querySelector(c.sel) ?? null;
  const destino = el && !el.disabled ? el : (c.id ? $('#ranking') : null);
  if (!destino || destino === document.activeElement) return;
  destino.focus({ preventScroll: true });
  if (el && destino === el && c.ini !== null && c.ini !== undefined) {
    try { el.setSelectionRange(c.ini, c.fin); } catch { /* tipo sin selección */ }
  }
}

let timerDiferido = null;
function pintarDiferido() {
  clearTimeout(timerDiferido);
  const a = document.activeElement;
  if (a && a.closest && a.closest('#ranking') && (a.tagName === 'INPUT') && a.type !== 'checkbox') {
    timerDiferido = setTimeout(pintarDiferido, 700);
    return;
  }
  pintar();
}

let pintadoPendiente = false;
function pintar() {
  if (pintadoPendiente) return;
  pintadoPendiente = true;
  setTimeout(() => {
    pintadoPendiente = false;
    pintarYa();
  }, 0);
}

let pintando = false;
function pintarYa() {
  if (!est.valores) return;
  if (pintando) { pintar(); return; }
  pintando = true;
  try {
    pintarCuerpo();
  } finally {
    pintando = false;
  }
}

function pintarCuerpo() {
  const foco = capturarFoco();
  filasTodas = construirFilas();
  const filas = filtrar(filasTodas);
  ultimasFilas = filas;
  buscador?.pintar(est.busquedaPrecio, analisisBusqueda);
  const rank = rankear(filas, { mostrarNegativos: est.vista.mostrarNegativos });
  const visibles = ordenar(rank.visibles);
  const { ocultosNegativos } = rank;
  marcarPuestos(visibles, filas);
  ctxRanking.margenObjetivo = est.valores.venta.margenObjetivoPct;
  ctxRanking.hayOfertas = est.ofertas.length > 0;
  pintarRanking($('#ranking'), visibles, ctxRanking);
  pintarCentro(filas);
  pintarOportunidades(filas);
  const partes = [`${visibles.length} ${visibles.length === 1 ? 'oferta' : 'ofertas'}`];
  if (ocultosNegativos) partes.push(`${ocultosNegativos} con margen negativo ocultas`);
  $('#resumen').textContent = partes.join(' · ');
  anunciar(`Ranking actualizado: ${partes.join(', ')}.`);
  const hayEjemplo = est.trm?.origen === 'ejemplo' || est.metaOfertas?.origen === 'ejemplo' || est.metaOfertas?.origen === 'mixto'
    || est.ofertas.some((o) => o.origen === 'ejemplo') || Object.values(est.refApi).some((r) => r?.origen === 'ejemplo');
  pintarInsignia($('#insignia-global'), hayEjemplo);
  calc?.recalcular();
  restaurarFoco(foco);
}

function onPeso(id, crudo) {
  const n = Number(crudo);
  if (!Number.isFinite(n) || n <= 0) {
    delete est.pesos[id];
  } else {
    est.pesos[id] = { pesoLb: n, dims: null };
  }
  almacen.guardarPesos(est.pesos);
  pintar();
}

function onRefManual(id, crudo) {
  const n = Math.round(Number(crudo));
  if (crudo === '' || !Number.isFinite(n) || n <= 0) delete est.refManual[id];
  else est.refManual[id] = n;
  almacen.guardarReferencias(est.refManual);
  pintar();
}

const consultas = new Map();

async function buscarReferencia(id, { forzar = false } = {}) {
  const o = est.ofertas.find((x) => x.id === id);
  if (!o || est.buscando.has(id)) return;
  const q = consultaDesdeTitulo(o.titulo);
  est.buscando.add(id);
  delete est.mensajesRef[id];
  try {
    if (forzar) consultas.delete(q);
    if (!consultas.has(q)) consultas.set(q, api.getReferencia(q));
    let r;
    try { r = await consultas.get(q); } catch (e) { consultas.delete(q); throw e; }
    const refDeEjemplo = r?.origen === 'ejemplo' && o.origen !== 'ejemplo';
    if (r && !refDeEjemplo && Number.isFinite(r.precioCop) && r.precioCop > 0) {
      est.refApi[id] = r;
      sinResultado.delete(id);
    } else {
      sinResultado.add(id);
      est.mensajesRef[id] = refDeEjemplo ? 'MercadoLibre no disponible (faltan credenciales): ingrese precio'
        : r?.motivo === 'sin_resultados' ? 'Sin resultados en MercadoLibre: ingrese precio'
          : r?.mensaje ? String(r.mensaje) : 'Sin referencia: ingrese precio';
    }
  } catch {
    sinResultado.add(id);
    est.mensajesRef[id] = 'Sin referencia: ingrese precio';
  } finally {
    est.buscando.delete(id);
  }
}

async function onBuscarRef(id) {
  const p = buscarReferencia(id, { forzar: true });
  pintar();
  await p;
  pintar();
}

async function iniciarCola() {
  const ids = est.ofertas.filter((o) => !est.refManual[o.id] && !est.refApi[o.id] && !sinResultado.has(o.id)).map((o) => o.id);
  pendientes = ids.length;
  if (!pendientes) return;
  let i = 0;
  const trabajador = async () => {
    while (i < ids.length) {
      const id = ids[i++];
      if (est.refManual[id]) { pendientes--; continue; }
      const p = buscarReferencia(id);
      pintarDiferido();
      await p;
      pendientes--;
      pintarDiferido();
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador()]);
  pendientes = 0;
  pintarDiferido();
}

function onCambioSupuesto(ruta, valor) {
  const hoja = ruta.split('.').reduce((a, k) => a?.[k], est.config);
  const propuesto = { ...est.ajustes, [ruta]: valor };
  const { errores } = aplicarAjustes(est.config, { [ruta]: valor });
  if (errores.length) {
    mostrarErroresSupuestos($('#panel-supuestos'), errores);
    sincronizarSupuestos($('#panel-supuestos'), est.valores);
    return;
  }
  if (hoja && valor === hoja.valor) delete propuesto[ruta];
  est.ajustes = propuesto;
  almacen.guardarAjustes(est.ajustes);
  recalcularValores();
  mostrarErroresSupuestos($('#panel-supuestos'), []);
  if (ruta === 'venta.canal' && !est.vista.canal) $('#canal').value = canalActual();
  pintar();
}

function onRestablecer() {
  est.ajustes = {};
  almacen.borrarAjustes();
  recalcularValores();
  pintarSupuestos($('#panel-supuestos'), est.config, est.valores, onCambioSupuesto, onRestablecer);
  $('#canal').value = canalActual();
  pintar();
  anunciar('Supuestos restablecidos a los valores por defecto.');
}

// --- Buscador de menor precio en EE. UU. -----------------------------------------------
// Las ofertas encontradas entran a est.ofertas con fuente "busqueda" y pasan por el mismo
// cálculo de costo, margen y riesgo que las demás. Se guardan en este navegador.

function analisisBusqueda(id) {
  const f = filasTodas.find((x) => x.oferta.id === id);
  if (!f?.desglose?.valido) return null;
  return { costoCop: f.desglose.costoAdquisicionCop, margenPct: f.desglose.margenPct };
}

function mezclarBusqueda() {
  est.ofertas = est.ofertas.filter((o) => o.fuente !== FUENTE_BUSQUEDA);
  const nuevas = Array.isArray(est.busquedaPrecio?.ofertas) ? est.busquedaPrecio.ofertas : [];
  const ids = new Set(est.ofertas.map((o) => o.id));
  est.ofertas.push(...nuevas.filter((o) => o?.id && !ids.has(o.id)));
}

function refrescarFuentes() {
  const sel = $('#filtro-fuente');
  const actual = est.fuente;
  vaciar(sel).append(h('option', { value: '' }, 'Todas las fuentes'));
  const fuentes = [...new Set(est.ofertas.map((o) => o.fuente))].sort();
  for (const f of fuentes) sel.append(h('option', { value: f }, f === FUENTE_BUSQUEDA ? 'Búsqueda de menor precio' : f));
  est.fuente = fuentes.includes(actual) ? actual : '';
  sel.value = est.fuente;
}

async function onBuscarPrecio(consulta) {
  if (est.busquedaPrecio?.buscando) return;
  est.busquedaPrecio = { consulta, buscando: true };
  pintar();
  let r;
  try {
    r = await api.getBuscarPrecio(consulta);
  } catch (e) {
    est.busquedaPrecio = { consulta, error: `No se pudo buscar: ${e.message}.` };
    pintar();
    return;
  }
  if (r?.disponible === false) {
    est.busquedaPrecio = { consulta, error: 'La búsqueda con IA no está configurada en el servidor (falta ANTHROPIC_API_KEY).' };
    pintar();
    return;
  }
  est.busquedaPrecio = {
    consulta: r.consulta ?? consulta, ofertas: Array.isArray(r.ofertas) ? r.ofertas : [], nota: r.nota ?? null,
    motivo: r.motivo ?? null, consultadoEn: r.consultadoEn ?? new Date().toISOString(), desdeCache: Boolean(r.desdeCache),
  };
  if (est.busquedaPrecio.ofertas.length) almacen.guardarBusquedaPrecio(est.busquedaPrecio);
  mezclarBusqueda();
  refrescarFuentes();
  const n = est.busquedaPrecio.ofertas.length;
  anunciar(n ? `Búsqueda lista: ${n} publicaciones, la más barata en ${est.busquedaPrecio.ofertas[0].tienda}.` : 'La búsqueda no encontró publicaciones.');
  pintar();
  if (n) iniciarCola();
}

function onLimpiarBusqueda() {
  est.busquedaPrecio = null;
  almacen.borrarBusquedaPrecio();
  mezclarBusqueda();
  refrescarFuentes();
  anunciar('Resultados de la búsqueda quitados del ranking.');
  pintar();
}

function onVerEnRanking(id) {
  const ir = () => {
    const card = document.querySelector(`[data-oferta-id="${CSS.escape(id)}"]`);
    if (!card) return false;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.focus({ preventScroll: true });
    card.classList.add('tarjeta-destacada');
    setTimeout(() => card.classList.remove('tarjeta-destacada'), 2500);
    return true;
  };
  if (ir()) return;
  // Puede estar oculta por los filtros (búsqueda, fuente o margen negativo): se abren.
  est.busqueda = '';
  $('#busqueda').value = '';
  est.fuente = '';
  $('#filtro-fuente').value = '';
  est.vista.mostrarNegativos = true;
  $('#mostrar-negativos').checked = true;
  pintarYa();
  if (!ir()) anunciar('No se encontró la oferta en el ranking.');
}

function poblarFiltros() {
  refrescarFuentes();
  const canal = $('#canal');
  vaciar(canal);
  const nombres = { meli_clasica: 'MercadoLibre clásica', meli_premium: 'MercadoLibre premium', wompi: 'Wompi', mercadopago: 'Mercado Pago' };
  for (const op of est.config.venta.canal.opciones || []) canal.append(h('option', { value: op }, nombres[op] || op));
  canal.value = canalActual();
}

function enlazarControles() {
  $('#mostrar-negativos').checked = est.vista.mostrarNegativos;
  $('#mostrar-negativos').addEventListener('change', (e) => {
    est.vista.mostrarNegativos = e.target.checked;
    almacen.guardarVista(est.vista);
    pintar();
  });
  $('#canal').addEventListener('change', (e) => {
    est.vista.canal = e.target.value;
    almacen.guardarVista(est.vista);
    calc?.fijarCanal(e.target.value);
    pintar();
  });
  $('#filtro-fuente').addEventListener('change', (e) => { est.fuente = e.target.value; pintar(); });
  $('#orden').value = CLAVE_ORDEN[est.vista.orden] ? est.vista.orden : 'margen';
  $('#orden').addEventListener('change', (e) => {
    est.vista.orden = e.target.value;
    almacen.guardarVista(est.vista);
    pintar();
  });
  const cambiarEscenario = (id) => {
    est.vista.escenario = id;
    almacen.guardarVista(est.vista);
    pintarEscenarios($('#escenarios'), escenarioActual(), cambiarEscenario);
    anunciar(`Escenario: ${ESCENARIOS[escenarioActual()].nombre}.`);
    pintar();
  };
  pintarEscenarios($('#escenarios'), escenarioActual(), cambiarEscenario);
  let t = null;
  $('#busqueda').addEventListener('input', (e) => {
    clearTimeout(t);
    t = setTimeout(() => { est.busqueda = e.target.value; pintar(); }, 150);
  });
}

const FUENTES_CON_PAGINA = new Set(['slickdeals', 'dealnews', 'bestbuy', 'ebay']);

async function iniciarImagenes() {
  const ofertas = est.ofertas.filter((o) => !o.imagen && o.origen !== 'ejemplo' && FUENTES_CON_PAGINA.has(o.fuente) && o.url);
  let i = 0;
  const trabajador = async () => {
    while (i < ofertas.length) {
      const o = ofertas[i++];
      try {
        const r = await api.getImagen(o.url);
        if (r?.imagen) {
          est.imagenes[o.id] = r.imagen;
          pintarDiferido();
        }
      } catch {
        continue;
      }
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador()]);
}

async function iniciar() {
  let rol = 'admin';
  try { rol = (await api.getSesion()).rol || 'admin'; } catch { /* el panel solo se entrega con sesión */ }
  est.rol = rol;
  if (rol !== 'admin') document.querySelector('.fuentes-caja')?.setAttribute('hidden', '');
  $('#salir')?.addEventListener('click', async () => {
    try { await fetch('/api/admin/salir', { method: 'POST' }); } catch { /* volvemos al ingreso igual */ }
    location.assign('/admin');
  });
  const cuerpo = $('#ranking');
  cuerpo.setAttribute('aria-busy', 'true');
  cuerpo.append(h('p', { class: 'cargando', role: 'status' }, 'Cargando ofertas…'));
  const pedidos = [api.getParametros(), api.getTrm(), api.getOfertas()];
  if (rol === 'admin') pedidos.push(api.getEstado());
  const [rParam, rTrm, rOfertas, rEstado] = await Promise.allSettled(pedidos);
  cuerpo.removeAttribute('aria-busy');
  vaciar(cuerpo);

  if (rParam.status !== 'fulfilled') {
    cuerpo.append(h('div', { class: 'error-bloque', role: 'alert' },
      h('p', null, `No se pudieron cargar los parámetros: ${rParam.reason.message}.`),
      h('button', { type: 'button', class: 'btn', onclick: () => location.reload() }, 'Reintentar')));
    pintarTrm($('#trm'), null, 'Sin parámetros');
    return;
  }
  est.config = rParam.value;
  recalcularValores();
  est.trm = rTrm.status === 'fulfilled' ? rTrm.value : null;
  est.estado = rEstado?.status === 'fulfilled' ? rEstado.value : null;
  if (rOfertas.status === 'fulfilled') {
    est.metaOfertas = rOfertas.value;
    est.ofertas = Array.isArray(rOfertas.value.ofertas) ? rOfertas.value.ofertas : [];
  }
  mezclarBusqueda();
  buscador = crearBuscador($('#buscador'), { onBuscar: onBuscarPrecio, onLimpiar: onLimpiarBusqueda, onVer: onVerEnRanking });
  buscador.fijarConsulta(est.busquedaPrecio?.consulta);

  pintarTrm($('#trm'), est.trm, rTrm.status === 'rejected' ? rTrm.reason.message : null);
  if (rol === 'admin') pintarFuentes($('#fuentes'), est.estado, rEstado?.status === 'rejected' ? rEstado.reason.message : null);
  pintarSupuestos($('#panel-supuestos'), est.config, est.valores, onCambioSupuesto, onRestablecer);
  poblarFiltros();
  enlazarControles();
  calc = crearCalculadora($('#calculadora-cuerpo'), { valores: () => est.valores, trm: () => est.trm?.valor });
  calc.fijarCanal(canalActual());

  if (!est.trm) {
    cuerpo.append(h('div', { class: 'error-bloque', role: 'alert' }, `No hay TRM disponible (${rTrm.reason?.message || 'sin datos'}). No se pueden calcular márgenes.`));
    return;
  }
  if (rOfertas.status === 'rejected') {
    cuerpo.append(h('div', { class: 'error-bloque', role: 'alert' },
      h('p', null, `No se pudieron cargar las ofertas: ${rOfertas.reason.message}.`),
      h('button', { type: 'button', class: 'btn', onclick: () => location.reload() }, 'Reintentar')));
    return;
  }
  pintar();
  iniciarImagenes();
  await iniciarCola();
  if (rol !== 'admin') return;
  try {
    est.estado = await api.getEstado();
    pintarFuentes($('#fuentes'), est.estado, null);
  } catch {
    return;
  }
}

iniciar();
