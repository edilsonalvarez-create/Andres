import { calcularCosto, precioMinimoParaMargen, precioMinimoParaUtilidad } from '../motor/costos.js';

export { codigoCotizacion, enlaceWhatsapp, extraerUrl } from './publico.js';

function redondearArriba(n, paso) {
  if (!Number.isFinite(paso) || paso <= 0) return Math.ceil(n);
  return Math.ceil(n / paso) * paso;
}

export function desglosePublico(d, totalCop) {
  const productoCop = d.compraCop;
  const envioCop = d.envioCop;
  const impuestosCop = d.impuestosImportacionCop;
  return { productoCop, envioCop, impuestosCop, servicioCop: Math.max(0, totalCop - productoCop - envioCop - impuestosCop), totalCop };
}

export function cotizarProducto({ precioUsd, cantidad = 1, pesoLbUnidad, envioUsaUsd = 0, trm, categoriaId = null }, valores) {
  const c = valores?.cotizador ?? {};
  const unidades = Number.isInteger(cantidad) && cantidad > 0 ? cantidad : 1;
  const entrada = {
    precioUsd,
    cantidad: unidades,
    envioUsaUsd,
    pesoLb: Number.isFinite(pesoLbUnidad) ? Math.round(pesoLbUnidad * unidades * 100) / 100 : pesoLbUnidad,
    trm,
    precioVentaCop: null,
    canal: c.canal ?? valores?.venta?.canal,
    categoriaId,
  };
  const base = calcularCosto(entrada, valores);
  if (!base.valido) return { valido: false, errores: base.errores };
  const porComision = c.modelo !== 'margen';
  const servicioCop = porComision
    ? Math.max(c.comisionMinimaCop ?? 0, Math.round((base.compraCop * (c.comisionPct ?? 12)) / 100))
    : null;
  const minimo = porComision
    ? precioMinimoParaUtilidad(entrada, valores, servicioCop)
    : precioMinimoParaMargen(entrada, valores, c.margenPct ?? 30);
  if (minimo === null) return { valido: false, errores: [{ campo: 'margen', mensaje: 'No se puede cotizar con ese margen' }] };
  const precioUnitarioCop = redondearArriba(minimo, c.redondeoCop ?? 1000);
  const final = calcularCosto({ ...entrada, precioVentaCop: precioUnitarioCop }, valores);
  return {
    valido: true,
    errores: [],
    cantidad: unidades,
    precioUnitarioCop,
    totalCop: precioUnitarioCop * unidades,
    costoTotalCop: final.costoTotalCop,
    utilidadCop: final.utilidadCop,
    margenPct: final.margenPct,
    impuestosImportacionCop: final.impuestosImportacionCop,
    exento: final.exento,
    ivaExcluido: final.ivaExcluido,
    fobUsd: final.fobUsd,
    desglose: desglosePublico(final, precioUnitarioCop * unidades),
    advertencias: final.advertencias,
    diasEntrega: { min: c.diasEntregaMin ?? null, max: c.diasEntregaMax ?? null },
  };
}

