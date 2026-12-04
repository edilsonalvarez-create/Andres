import { calcularBase, validar } from "./costos.js";

export const ESCENARIOS = {
  base: { id: "base", nombre: "Base", trmPct: 0, courierPct: 0, precioVentaPct: 0, umbralExencionUsd: null },
  devaluacion: { id: "devaluacion", nombre: "Devaluación +10%", trmPct: 10, courierPct: 0, precioVentaPct: 0, umbralExencionUsd: null },
  reforma: { id: "reforma", nombre: "Reforma: sin exención courier", trmPct: 0, courierPct: 0, precioVentaPct: 0, umbralExencionUsd: 0 },
  courier: { id: "courier", nombre: "Courier +25%", trmPct: 0, courierPct: 25, precioVentaPct: 0, umbralExencionUsd: null },
  precios: { id: "precios", nombre: "Guerra de precios −15%", trmPct: 0, courierPct: 0, precioVentaPct: -15, umbralExencionUsd: null },
  tormenta: { id: "tormenta", nombre: "Tormenta perfecta", trmPct: 10, courierPct: 25, precioVentaPct: -15, umbralExencionUsd: 0 },
};

export const RIESGO_DEFECTO = {
  simulaciones: 400,
  volTrmAnualPct: 14,
  diasLiquidacionTarjeta: 20,
  errorPesoEstimadoPct: 30,
  errorPesoEditadoPct: 5,
  variacionCourierPct: 10,
  probReformaUmbralPct: 10,
  dispersionPrecioPct: 12,
  probRebajaPct: 20,
  rebajaPct: 10,
  probMinComprarPct: 80,
  probMinVigilarPct: 55,
  capitalDisponibleCop: 5000000,
  concentracionMaxPct: 35,
};

export function generador(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashTexto(texto) {
  let h = 2166136261;
  const s = String(texto);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function normal(rnd) {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

function triangular(rnd, min, moda, max) {
  if (!(max > min)) return moda;
  const u = rnd();
  const c = (moda - min) / (max - min);
  return u < c ? min + Math.sqrt(u * (max - min) * (moda - min)) : max - Math.sqrt((1 - u) * (max - min) * (max - moda));
}

export function parametrosRiesgo(valores) {
  return { ...RIESGO_DEFECTO, ...(valores?.riesgo || {}) };
}

export function generarFactores(n, semilla = 1) {
  const rnd = generador(semilla);
  const zTrm = new Float64Array(n);
  const uReforma = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    zTrm[i] = normal(rnd);
    uReforma[i] = rnd();
  }
  return { n, semilla, zTrm, uReforma };
}

function percentil(ordenado, p) {
  if (!ordenado.length) return null;
  const pos = (ordenado.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return ordenado[lo] + (ordenado[hi] - ordenado[lo]) * (pos - lo);
}

function resumir(valores) {
  const o = Float64Array.from(valores).sort();
  let suma = 0;
  for (const x of o) suma += x;
  const media = suma / o.length;
  let varianza = 0;
  for (const x of o) varianza += (x - media) ** 2;
  return { media, desv: Math.sqrt(varianza / o.length), p5: percentil(o, 0.05), p50: percentil(o, 0.5), p95: percentil(o, 0.95), min: o[0], max: o[o.length - 1], ordenado: o };
}

function cvar(ordenado, alfa = 0.05) {
  const k = Math.max(1, Math.floor(ordenado.length * alfa));
  let s = 0;
  for (let i = 0; i < k; i++) s += ordenado[i];
  return s / k;
}

function histograma(ordenado, cubetas = 16) {
  const min = ordenado[0];
  const max = ordenado[ordenado.length - 1];
  const ancho = max > min ? (max - min) / cubetas : 1;
  const conteos = new Array(cubetas).fill(0);
  for (const x of ordenado) conteos[Math.min(cubetas - 1, Math.floor((x - min) / ancho))]++;
  return { min, max, ancho, conteos };
}

function escenarioDe(e) {
  if (!e) return ESCENARIOS.base;
  if (typeof e === "string") return ESCENARIOS[e] || ESCENARIOS.base;
  return { ...ESCENARIOS.base, ...e };
}

function valoresConEscenario(valores, esc) {
  const v = {
    ...valores,
    courier: { ...valores.courier, tarifaLbUsd: valores.courier.tarifaLbUsd * (1 + esc.courierPct / 100) },
    aduana: { ...valores.aduana },
  };
  if (Number.isFinite(esc.umbralExencionUsd)) v.aduana.umbralExencionUsd = esc.umbralExencionUsd;
  return v;
}

function distribucionPrecio(referencia, r) {
  const med = referencia.precioCop;
  const rango = referencia.rangoCop;
  const d = r.dispersionPrecioPct / 100;
  if (referencia.tipo !== "manual" && rango && Number.isFinite(rango.min) && Number.isFinite(rango.max) && rango.max > rango.min) {
    const lo = Math.max(rango.min, med * (1 - 2.5 * d));
    const hi = Math.min(rango.max, med * (1 + 1.25 * d));
    return { tipo: "triangular", min: Math.min(lo, med), moda: med, max: Math.max(hi, med) };
  }
  return { tipo: "normal", media: med, desv: med * d };
}

function muestraPrecio(dist, rnd) {
  const x = dist.tipo === "triangular" ? triangular(rnd, dist.min, dist.moda, dist.max) : dist.media + dist.desv * normal(rnd);
  return Math.max(1, Math.round(x));
}

function preparar(entrada, valores, opciones) {
  const { errores, datos } = validar(entrada, valores);
  if (errores.length) return { errores };
  const r = parametrosRiesgo(valores);
  const esc = escenarioDe(opciones.escenario);
  const ref = opciones.referencia && Number.isFinite(opciones.referencia.precioCop) && opciones.referencia.precioCop > 0
    ? opciones.referencia
    : Number.isInteger(datos.precioVentaCop) ? { tipo: "manual", precioCop: datos.precioVentaCop } : null;
  const vEsc = valoresConEscenario(valores, esc);
  const precioBase = ref ? Math.round(ref.precioCop * (1 + esc.precioVentaPct / 100)) : null;
  const datosEsc = { ...datos, trm: datos.trm * (1 + esc.trmPct / 100), precioVentaCop: precioBase };
  return { datos: datosEsc, r, esc, ref: ref ? { ...ref, precioCop: precioBase } : null, vEsc };
}

function evaluar(datos, v, f) {
  const d = calcularBase({
    ...datos,
    trm: datos.trm * f.trm,
    pesoLb: Math.max(0.1, datos.pesoLb * f.peso),
    dims: datos.dims ? {
      largoIn: datos.dims.largoIn * f.lado,
      anchoIn: datos.dims.anchoIn * f.lado,
      altoIn: datos.dims.altoIn * f.lado,
    } : null,
    precioVentaCop: f.precio,
  }, f.reforma || f.courier !== 1 ? {
    ...v,
    courier: f.courier !== 1 ? { ...v.courier, tarifaLbUsd: v.courier.tarifaLbUsd * f.courier } : v.courier,
    aduana: f.reforma ? { ...v.aduana, umbralExencionUsd: 0 } : v.aduana,
  } : v);
  return d;
}

export function simularOferta(entrada, valores, opciones = {}) {
  const p = preparar(entrada, valores, opciones);
  if (p.errores) return { valido: false, errores: p.errores };
  const { datos, r, esc, ref, vEsc } = p;
  const base = calcularBase(datos, vEsc);
  if (!ref) {
    return { valido: true, conReferencia: false, escenario: esc.id, capitalCop: base.costoAdquisicionCop, base };
  }

  const n = opciones.factores?.n ?? Math.max(50, Math.min(5000, Math.round(r.simulaciones)));
  const factores = opciones.factores ?? generarFactores(n, opciones.semilla ?? 1);
  const rnd = generador(hashTexto(opciones.id ?? JSON.stringify(entrada)) ^ factores.semilla);
  const sigmaTrm = (r.volTrmAnualPct / 100) * Math.sqrt(r.diasLiquidacionTarjeta / 365);
  const sigmaPeso = (opciones.pesoEditado ? r.errorPesoEditadoPct : r.errorPesoEstimadoPct) / 100;
  const dist = distribucionPrecio(ref, r);
  const pReforma = r.probReformaUmbralPct / 100;
  const pRebaja = r.probRebajaPct / 100;
  const yaSinExencion = vEsc.aduana.umbralExencionUsd === 0;

  const margenes = new Float64Array(n);
  const utilidades = new Float64Array(n);
  let positivos = 0;
  let objetivo = 0;
  const meta = valores.venta.margenObjetivoPct;

  for (let i = 0; i < n; i++) {
    const zp = normal(rnd);
    const fPeso = Math.exp(sigmaPeso * zp - (sigmaPeso * sigmaPeso) / 2);
    let precio = muestraPrecio(dist, rnd);
    if (rnd() < pRebaja) precio = Math.round(precio * (1 - r.rebajaPct / 100));
    const f = {
      trm: Math.exp(sigmaTrm * factores.zTrm[i] - (sigmaTrm * sigmaTrm) / 2),
      peso: fPeso,
      lado: Math.cbrt(fPeso),
      courier: Math.max(0.5, 1 + (r.variacionCourierPct / 100) * normal(rnd)),
      reforma: !yaSinExencion && factores.uReforma[i] < pReforma,
      precio,
    };
    const d = evaluar(datos, vEsc, f);
    margenes[i] = d.margenPct;
    utilidades[i] = d.utilidadCop;
    if (d.margenPct > 0) positivos++;
    if (d.margenPct >= meta) objetivo++;
  }

  const m = resumir(margenes);
  const u = resumir(utilidades);
  const capitalCop = base.costoAdquisicionCop;
  const probPositivo = positivos / n;
  const probObjetivo = objetivo / n;
  const cvar5 = cvar(u.ordenado);
  const veredicto = probObjetivo * 100 >= r.probMinComprarPct && probPositivo >= 0.9 ? "comprar"
    : probPositivo * 100 >= r.probMinVigilarPct ? "vigilar" : "descartar";

  return {
    valido: true,
    conReferencia: true,
    escenario: esc.id,
    n,
    base,
    capitalCop,
    probPositivo,
    probObjetivo,
    margen: { media: m.media, desv: m.desv, p5: m.p5, p50: m.p50, p95: m.p95 },
    utilidad: { media: u.media, desv: u.desv, p5: u.p5, p50: u.p50, p95: u.p95 },
    var95Cop: Math.max(0, -u.p5),
    cvar95Cop: cvar5,
    retornoEsperadoPct: capitalCop > 0 ? (u.media / capitalCop) * 100 : null,
    eficiencia: u.desv > 0 ? u.media / u.desv : null,
    veredicto,
    histograma: histograma(m.ordenado),
    utilidades,
  };
}

export function sensibilidad(entrada, valores, opciones = {}) {
  const p = preparar(entrada, valores, opciones);
  if (p.errores || !p.ref) return [];
  const { datos, r, ref, vEsc } = p;
  const sigmaTrm = (r.volTrmAnualPct / 100) * Math.sqrt(r.diasLiquidacionTarjeta / 365);
  const sigmaPeso = (opciones.pesoEditado ? r.errorPesoEditadoPct : r.errorPesoEstimadoPct) / 100;
  const dist = distribucionPrecio(ref, r);
  const precioBajo = dist.tipo === "triangular" ? dist.min : Math.round(dist.media - 1.28 * dist.desv);
  const precioAlto = dist.tipo === "triangular" ? dist.max : Math.round(dist.media + 1.28 * dist.desv);
  const neutro = { trm: 1, peso: 1, lado: 1, courier: 1, reforma: false, precio: ref.precioCop };
  const margenCon = (cambio) => evaluar(datos, vEsc, { ...neutro, ...cambio }).margenPct;
  const centro = margenCon({});
  const pesoBajo = Math.exp(-1.28 * sigmaPeso);
  const pesoAlto = Math.exp(1.28 * sigmaPeso);
  const z = 1.28;
  const factores = [
    { id: "precio", nombre: "Precio de venta", bajo: margenCon({ precio: Math.max(1, precioBajo) }), alto: margenCon({ precio: precioAlto }) },
    { id: "trm", nombre: "TRM al liquidar la tarjeta", bajo: margenCon({ trm: Math.exp(z * sigmaTrm) }), alto: margenCon({ trm: Math.exp(-z * sigmaTrm) }) },
    { id: "peso", nombre: "Peso real del paquete", bajo: margenCon({ peso: pesoAlto, lado: Math.cbrt(pesoAlto) }), alto: margenCon({ peso: pesoBajo, lado: Math.cbrt(pesoBajo) }) },
    { id: "courier", nombre: "Tarifa del courier", bajo: margenCon({ courier: 1 + (z * r.variacionCourierPct) / 100 }), alto: margenCon({ courier: Math.max(0.5, 1 - (z * r.variacionCourierPct) / 100) }) },
    { id: "reforma", nombre: "Fin de la exención courier", bajo: margenCon({ reforma: true }), alto: centro },
  ];
  return factores
    .map((f) => ({ ...f, centro, amplitud: Math.abs(f.alto - f.bajo) }))
    .filter((f) => Number.isFinite(f.amplitud))
    .sort((a, b) => b.amplitud - a.amplitud);
}

export function precioParaProbabilidad(entrada, valores, opciones = {}, probObjetivo = 0.8) {
  const p = preparar(entrada, valores, opciones);
  if (p.errores) return null;
  const meta = valores.venta.margenObjetivoPct;
  const n = 200;
  const factores = generarFactores(n, opciones.semilla ?? 7);
  const r = p.r;
  const sigmaTrm = (r.volTrmAnualPct / 100) * Math.sqrt(r.diasLiquidacionTarjeta / 365);
  const sigmaPeso = (opciones.pesoEditado ? r.errorPesoEditadoPct : r.errorPesoEstimadoPct) / 100;
  const rnd = generador(hashTexto(opciones.id ?? "p") ^ 99);
  const choques = [];
  for (let i = 0; i < n; i++) {
    const fPeso = Math.exp(sigmaPeso * normal(rnd) - (sigmaPeso * sigmaPeso) / 2);
    choques.push({
      trm: Math.exp(sigmaTrm * factores.zTrm[i] - (sigmaTrm * sigmaTrm) / 2),
      peso: fPeso,
      lado: Math.cbrt(fPeso),
      courier: Math.max(0.5, 1 + (r.variacionCourierPct / 100) * normal(rnd)),
      reforma: factores.uReforma[i] < r.probReformaUmbralPct / 100,
    });
  }
  const cumple = (precio) => {
    let ok = 0;
    for (const c of choques) if (evaluar(p.datos, p.vEsc, { ...c, precio }).margenPct >= meta) ok++;
    return ok / n >= probObjetivo;
  };
  let hi = 1000;
  while (!cumple(hi)) {
    hi *= 2;
    if (hi > 1e10) return null;
  }
  let lo = Math.floor(hi / 2);
  while (hi - lo > 500) {
    const mid = Math.floor((lo + hi) / 2);
    if (cumple(mid)) hi = mid;
    else lo = mid;
  }
  return Math.ceil(hi / 1000) * 1000;
}
