import * as api from './servicios/api.js';
import * as almacen from './almacen/local.js';
import { h, vaciar } from '/dom.js';
import { aplicarAjustes, resolverValores } from '/compartido/parametros/parametros.js';
import { calcularCosto } from '/compartido/motor/costos.js';
import { rankear } from '/compartido/motor/ranking.js';
import { normalizarTitulo } from '/compartido/categorias/categorias.js';
import { formatearCop, formatearPct } from '/compartido/formato/formato.js';
import { pintarTrm, pintarFuentes, pintarInsignia } from './componentes/estado.js';
import { pintarRanking } from './componentes/ranking.js';
import { pintarSupuestos, mostrarErroresSupuestos, sincronizarSupuestos } from './componentes/supuestos.js';
import { crearCalculadora } from './componentes/calculadora.js';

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
  imagenes: {},
  pesos: almacen.leerPesos(),
  vista: { mostrarNegativos: false, canal: null, ...almacen.leerVista() },
  busqueda: '',
  fuente: '',
  abiertos: new Set(),
  buscando: new Set(),
  mensajesRef: {},
};
let calc = null;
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
  return errores;
}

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
    const referencia = refManual ? { tipo: 'manual', precioCop: refManual }
      : refApi ? { tipo: 'api', precioCop: refApi.precioCop, n: refApi.n, origen: refApi.origen, url: refApi.muestras?.[0]?.url ?? refApi.url } : null;
    const entrada = {
      precioUsd: oferta.precioUsd, cantidad: 1, envioUsaUsd: oferta.envioUsaUsd || 0,
      pesoLb, dims, trm: est.trm?.valor, precioVentaCop: referencia ? referencia.precioCop : null, canal,
    };
    const imagen = oferta.imagen || est.imagenes[oferta.id] || refApi?.muestras?.find((m) => m.imagen)?.imagen || null;
    const conImagen = imagen === oferta.imagen ? oferta : { ...oferta, imagen };
    return { oferta: conImagen, desglose: calcularCosto(entrada, est.valores), referencia, refManual, pesoLb, pesoEditado: Boolean(pesoGuardado) };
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
  abiertos: est.abiertos, buscando: est.buscando, mensajesRef: est.mensajesRef,
  onPeso, onRefManual, onBuscarRef,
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
  const filas = filtrar(construirFilas());
  const { visibles, ocultosNegativos } = rankear(filas, { mostrarNegativos: est.vista.mostrarNegativos });
  ctxRanking.margenObjetivo = est.valores.venta.margenObjetivoPct;
  ctxRanking.hayOfertas = est.ofertas.length > 0;
  pintarRanking($('#ranking'), visibles, ctxRanking);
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

function poblarFiltros() {
  const sel = $('#filtro-fuente');
  vaciar(sel).append(h('option', { value: '' }, 'Todas las fuentes'));
  const fuentes = [...new Set(est.ofertas.map((o) => o.fuente))].sort();
  for (const f of fuentes) sel.append(h('option', { value: f }, f));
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

const ROLES = { admin: 'Administrador', vendedor: 'Vendedor' };

async function prepararSesion() {
  const sesion = await api.getSesion();
  $('#sesion-usuario').textContent = `${sesion.usuario} · ${ROLES[sesion.rol] ?? sesion.rol}`;
  $('#btn-salir').addEventListener('click', async () => {
    try { await api.salir(); } finally { location.replace('/admin'); }
  });
  if (!sesion.permisos.includes('sistema')) $('#fuentes-caja').hidden = true;
  return sesion;
}

async function iniciar() {
  let sesion;
  try {
    sesion = await prepararSesion();
  } catch {
    return;
  }
  const verSistema = sesion.permisos.includes('sistema');
  const cuerpo = $('#ranking');
  cuerpo.setAttribute('aria-busy', 'true');
  cuerpo.append(h('p', { class: 'cargando', role: 'status' }, 'Cargando ofertas…'));
  const [rParam, rTrm, rOfertas, rEstado] = await Promise.allSettled([
    api.getParametros(), api.getTrm(), api.getOfertas(), verSistema ? api.getEstado() : Promise.resolve(null),
  ]);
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
  est.estado = rEstado.status === 'fulfilled' ? rEstado.value : null;
  if (rOfertas.status === 'fulfilled') {
    est.metaOfertas = rOfertas.value;
    est.ofertas = Array.isArray(rOfertas.value.ofertas) ? rOfertas.value.ofertas : [];
  }

  pintarTrm($('#trm'), est.trm, rTrm.status === 'rejected' ? rTrm.reason.message : null);
  if (verSistema) pintarFuentes($('#fuentes'), est.estado, rEstado.status === 'rejected' ? rEstado.reason.message : null);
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
  if (!verSistema) return;
  try {
    est.estado = await api.getEstado();
    pintarFuentes($('#fuentes'), est.estado, null);
  } catch {
    return;
  }
}

iniciar();
