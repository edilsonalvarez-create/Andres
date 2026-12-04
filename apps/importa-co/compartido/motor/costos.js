const r = Math.round;
const CANALES = ["meli_clasica", "meli_premium", "wompi", "mercadopago"];
const LB_POR_KG = 2.20462;

const esNumero = (x) => typeof x === "number" && Number.isFinite(x);

export function validar(entrada, valores) {
  const errores = [];
  const e = entrada;
  if (e === null || typeof e !== "object" || Array.isArray(e)) {
    return { errores: [{ campo: "entrada", mensaje: "La entrada debe ser un objeto" }] };
  }
  const err = (campo, mensaje) => errores.push({ campo, mensaje });

  if (!esNumero(e.precioUsd) || e.precioUsd <= 0) err("precioUsd", "Debe ser un número mayor que 0");
  const cantidad = e.cantidad === undefined ? 1 : e.cantidad;
  if (!Number.isInteger(cantidad) || cantidad < 1) err("cantidad", "Debe ser un entero mayor o igual a 1");
  const envioUsaUsd = e.envioUsaUsd === undefined ? 0 : e.envioUsaUsd;
  if (!esNumero(envioUsaUsd) || envioUsaUsd < 0) err("envioUsaUsd", "Debe ser un número mayor o igual a 0");
  if (!esNumero(e.pesoLb) || e.pesoLb <= 0) err("pesoLb", "Debe ser un número mayor que 0");

  let dims = null;
  if (e.dims !== undefined && e.dims !== null) {
    if (typeof e.dims !== "object" || Array.isArray(e.dims)) {
      err("dims", "Debe ser un objeto con largoIn, anchoIn y altoIn o null");
    } else {
      for (const k of ["largoIn", "anchoIn", "altoIn"]) {
        if (!esNumero(e.dims[k]) || e.dims[k] <= 0) err(`dims.${k}`, "Debe ser un número mayor que 0");
      }
      dims = e.dims;
    }
  }

  if (!esNumero(e.trm) || e.trm <= 0) err("trm", "Debe ser un número mayor que 0");

  let precioVentaCop = null;
  if (e.precioVentaCop !== undefined && e.precioVentaCop !== null) {
    if (!Number.isInteger(e.precioVentaCop) || e.precioVentaCop <= 0) {
      err("precioVentaCop", "Debe ser un entero mayor que 0 o null");
    } else {
      precioVentaCop = e.precioVentaCop;
    }
  }

  const canalPorDefecto = valores && valores.venta ? valores.venta.canal : undefined;
  const canal = e.canal === undefined || e.canal === null ? canalPorDefecto : e.canal;
  if (!CANALES.includes(canal)) err("canal", "Canal desconocido");

  if (errores.length) return { errores };
  return {
    errores,
    datos: {
      precioUsd: e.precioUsd,
      cantidad,
      envioUsaUsd,
      pesoLb: e.pesoLb,
      dims,
      trm: e.trm,
      precioVentaCop,
      canal,
      categoriaId: typeof e.categoriaId === "string" ? e.categoriaId : null,
    },
  };
}

function ivaExcluido(datos, v) {
  const reglas = v.aduana?.exclusionIva;
  const uvt = v.fiscal?.uvtCop;
  if (!datos.categoriaId || !Array.isArray(reglas) || !esNumero(uvt)) return false;
  const unidadCop = datos.precioUsd * datos.trm;
  return reglas.some((x) => Array.isArray(x?.categorias) && x.categorias.includes(datos.categoriaId) && esNumero(x.maxUvt) && unidadCop <= x.maxUvt * uvt);
}

function cargoFijoMeli(pv, tramos) {
  for (const t of tramos) {
    if (t.hastaCop === null || pv <= t.hastaCop) return t.cargoCop;
  }
  return 0;
}

function costosVentaUnitarios(pv, canal, v) {
  const d = { comisionPlataformaCop: 0, cargoFijoCop: 0, envioVendedorCop: 0, retencionesCop: 0, ivaGeneradoCop: 0 };
  if (canal === "meli_clasica" || canal === "meli_premium") {
    const m = v.mercadolibre;
    const pct = canal === "meli_clasica" ? m.comisionClasicaPct : m.comisionPremiumPct;
    d.comisionPlataformaCop = r((pv * pct) / 100);
    d.cargoFijoCop = cargoFijoMeli(pv, m.cargoFijoTramos);
    d.envioVendedorCop = pv >= m.umbralEnvioGratisCop ? m.costoEnvioGratisCop : 0;
    d.retencionesCop =
      r((pv * (m.aplicarRetefuente ? m.retefuentePct : 0)) / 100) +
      r((pv * (m.aplicarReteIca ? m.reteIcaPct : 0)) / 100);
  } else if (canal === "wompi") {
    const t = v.tiendaPropia;
    d.comisionPlataformaCop = r(((pv * t.wompiPct) / 100 + t.wompiFijoCop) * (1 + t.ivaSobreComisionPct / 100));
  } else {
    const t = v.tiendaPropia;
    d.comisionPlataformaCop = r(((pv * t.mercadoPagoPct) / 100) * (1 + t.ivaSobreComisionPct / 100));
  }
  d.ivaGeneradoCop = v.venta.responsableIva ? r(pv - pv / (1 + v.venta.ivaVentaPct / 100)) : 0;
  return d;
}

export function calcularBase(datos, v) {
  const { precioUsd, cantidad, envioUsaUsd, pesoLb, dims, trm, precioVentaCop: pv, canal } = datos;

  const trmCompra = trm * (1 + v.cambio.spreadTarjetaPct / 100);
  const fobUsd = precioUsd * cantidad;
  const salesTaxUsd = (fobUsd * v.compraUsa.salesTaxPct) / 100;

  const c = v.courier;
  const pesoVolumetricoLb = dims ? (dims.largoIn * dims.anchoIn * dims.altoIn) / c.divisorVolumetrico : 0;
  const pesoFacturableLb = Math.max(c.pesoMinimoLb, Math.ceil(Math.max(pesoLb, pesoVolumetricoLb)));

  const fleteUsd = pesoFacturableLb * c.tarifaLbUsd * (1 + c.recargoCombustiblePct / 100) + c.cargoFijoGuiaUsd;
  const seguroUsd = Math.max((fobUsd * c.seguroPct) / 100, c.seguroMinimoUsd);

  const a = v.aduana;
  const exento = fobUsd <= a.umbralExencionUsd;
  const cifUsd = fobUsd + fleteUsd + seguroUsd;
  const arancelUsd = exento ? 0 : (cifUsd * a.arancelPct) / 100;
  const sinIva = !exento && ivaExcluido(datos, v);
  const ivaImportacionUsd = exento || sinIva ? 0 : ((cifUsd + arancelUsd) * a.ivaImportacionPct) / 100;

  const compraCop = r((fobUsd + salesTaxUsd + envioUsaUsd) * trmCompra);
  const envioCop = r((fleteUsd + seguroUsd) * trmCompra) + c.ultimaMillaCop;
  const impuestosImportacionCop = r((arancelUsd + ivaImportacionUsd) * trmCompra);
  const costoAdquisicionCop = compraCop + envioCop + impuestosImportacionCop;

  let detalleVenta = { comisionPlataformaCop: 0, cargoFijoCop: 0, envioVendedorCop: 0, retencionesCop: 0, ivaGeneradoCop: 0 };
  let comisionCop = 0;
  let otrosVentaCop = 0;
  let costoTotalCop = null;
  let precioVentaTotalCop = null;
  let utilidadCop = null;
  let margenPct = null;

  if (pv !== null) {
    const u = costosVentaUnitarios(pv, canal, v);
    detalleVenta = {
      comisionPlataformaCop: u.comisionPlataformaCop * cantidad,
      cargoFijoCop: u.cargoFijoCop * cantidad,
      envioVendedorCop: u.envioVendedorCop * cantidad,
      retencionesCop: u.retencionesCop * cantidad,
      ivaGeneradoCop: u.ivaGeneradoCop * cantidad,
    };
    comisionCop = detalleVenta.comisionPlataformaCop + detalleVenta.cargoFijoCop;
    otrosVentaCop = detalleVenta.envioVendedorCop + detalleVenta.retencionesCop + detalleVenta.ivaGeneradoCop;
    precioVentaTotalCop = pv * cantidad;
    costoTotalCop = costoAdquisicionCop + comisionCop + otrosVentaCop;
    utilidadCop = precioVentaTotalCop - costoTotalCop;
    margenPct = Math.round((utilidadCop / precioVentaTotalCop) * 100 * 100) / 100;
  }

  const advertencias = [];
  if (fobUsd > a.maxValorEnvioUsd) {
    advertencias.push({ codigo: "valor_max", mensaje: `El valor FOB supera el máximo por envío courier (USD ${a.maxValorEnvioUsd})` });
  }
  if (pesoFacturableLb > a.maxPesoKg * LB_POR_KG) {
    advertencias.push({ codigo: "peso_max", mensaje: `El peso facturable supera el máximo por envío (${a.maxPesoKg} kg)` });
  }
  if (cantidad > a.maxUnidadesMismaClase) {
    advertencias.push({ codigo: "unidades_max", mensaje: `Las unidades superan el máximo de la misma clase (${a.maxUnidadesMismaClase})` });
  }
  if (fobUsd >= 180 && fobUsd <= a.umbralExencionUsd) {
    advertencias.push({ codigo: "umbral_cerca", mensaje: `El valor FOB está cerca del umbral de exención (USD ${a.umbralExencionUsd})` });
  }

  return {
    valido: true,
    errores: [],
    exento,
    ivaExcluido: sinIva,
    fobUsd,
    salesTaxUsd,
    fleteUsd,
    seguroUsd,
    cifUsd,
    arancelUsd,
    ivaImportacionUsd,
    pesoVolumetricoLb,
    pesoFacturableLb,
    trmCompra,
    compraCop,
    envioCop,
    impuestosImportacionCop,
    comisionCop,
    otrosVentaCop,
    detalleVenta,
    costoAdquisicionCop,
    costoTotalCop,
    precioVentaCop: pv,
    precioVentaTotalCop,
    utilidadCop,
    margenPct,
    precioMinimoVentaCop: null,
    advertencias,
  };
}

function minimoParaMargen(datos, valores, margenObjetivoPct) {
  if (!esNumero(margenObjetivoPct) || margenObjetivoPct >= 100) return null;
  const cumple = (pv) => calcularBase({ ...datos, precioVentaCop: pv }, valores).margenPct >= margenObjetivoPct;

  const maximo = 1e10;
  if (!cumple(maximo)) return null;
  let lo = 1;
  let hi = maximo;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (cumple(mid)) hi = mid;
    else lo = mid + 1;
  }
  let pv = lo;
  for (let paso = 0; paso <= 1000; paso++) {
    if (cumple(pv)) return pv;
    pv += 100;
  }
  return null;
}

export function precioMinimoParaUtilidad(entrada, valores, utilidadCop) {
  const { errores, datos } = validar(entrada, valores);
  if (errores.length || !esNumero(utilidadCop)) return null;
  const cumple = (pv) => calcularBase({ ...datos, precioVentaCop: pv }, valores).utilidadCop >= utilidadCop;
  const maximo = 1e10;
  if (!cumple(maximo)) return null;
  let lo = 1;
  let hi = maximo;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (cumple(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function precioMinimoParaMargen(entrada, valores, margenObjetivoPct) {
  const { errores, datos } = validar(entrada, valores);
  if (errores.length) return null;
  return minimoParaMargen(datos, valores, margenObjetivoPct);
}

export function calcularCosto(entrada, valores) {
  const { errores, datos } = validar(entrada, valores);
  if (errores.length) return { valido: false, errores };
  const desglose = calcularBase(datos, valores);
  desglose.precioMinimoVentaCop = minimoParaMargen(datos, valores, valores.venta.margenObjetivoPct);
  return desglose;
}

export function calcularCostoRapido(entrada, valores) {
  const { errores, datos } = validar(entrada, valores);
  if (errores.length) return { valido: false, errores };
  return calcularBase(datos, valores);
}
