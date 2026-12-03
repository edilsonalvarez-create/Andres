import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularCosto, precioMinimoParaMargen } from "../../compartido/motor/costos.js";

const valoresPorDefecto = {
  cambio: { spreadTarjetaPct: 3 },
  aduana: {
    umbralExencionUsd: 200,
    arancelPct: 10,
    ivaImportacionPct: 19,
    maxValorEnvioUsd: 2000,
    maxPesoKg: 50,
    maxUnidadesMismaClase: 6,
  },
  compraUsa: { salesTaxPct: 7 },
  courier: {
    tarifaLbUsd: 3,
    pesoMinimoLb: 1,
    cargoFijoGuiaUsd: 10,
    seguroPct: 1,
    seguroMinimoUsd: 3,
    recargoCombustiblePct: 0,
    divisorVolumetrico: 166,
    ultimaMillaCop: 0,
  },
  venta: { canal: "meli_clasica", margenObjetivoPct: 30, responsableIva: false, ivaVentaPct: 19 },
  mercadolibre: {
    comisionClasicaPct: 12,
    comisionPremiumPct: 17,
    cargoFijoTramos: [
      { hastaCop: 30000, cargoCop: 2500 },
      { hastaCop: 60000, cargoCop: 4000 },
      { hastaCop: null, cargoCop: 0 },
    ],
    umbralEnvioGratisCop: 60000,
    costoEnvioGratisCop: 12000,
    aplicarRetefuente: true,
    retefuentePct: 1.5,
    aplicarReteIca: true,
    reteIcaPct: 0.414,
  },
  tiendaPropia: { wompiPct: 2.65, wompiFijoCop: 700, mercadoPagoPct: 3.29, ivaSobreComisionPct: 19 },
};

const clonar = (o) => JSON.parse(JSON.stringify(o));
const conUmbral = (u) => {
  const v = clonar(valoresPorDefecto);
  v.aduana.umbralExencionUsd = u;
  return v;
};

const base = { precioUsd: 100, cantidad: 1, envioUsaUsd: 0, pesoLb: 2, dims: null, trm: 4000, precioVentaCop: 600000, canal: "wompi" };

test("caso a mano 1: articulo exento vendido por Wompi", () => {
  const d = calcularCosto(base, valoresPorDefecto);
  assert.equal(d.valido, true);
  assert.equal(d.exento, true);
  assert.equal(d.trmCompra, 4120);
  assert.equal(d.fobUsd, 100);
  assert.equal(d.salesTaxUsd, 7);
  assert.equal(d.pesoFacturableLb, 2);
  assert.equal(d.fleteUsd, 16);
  assert.equal(d.seguroUsd, 3);
  assert.equal(d.cifUsd, 119);
  assert.equal(d.compraCop, 440840);
  assert.equal(d.envioCop, 78280);
  assert.equal(d.impuestosImportacionCop, 0);
  assert.equal(d.comisionCop, 19754);
  assert.equal(d.otrosVentaCop, 0);
  assert.equal(d.costoTotalCop, 538874);
  assert.equal(d.utilidadCop, 61126);
  assert.equal(d.margenPct, 10.19);
});

test("caso a mano 2: dos unidades gravadas con peso volumetrico vendidas en MercadoLibre Clasica con envio gratis", () => {
  const entrada = {
    precioUsd: 150, cantidad: 2, envioUsaUsd: 5, pesoLb: 3,
    dims: { largoIn: 10, anchoIn: 10, altoIn: 10 },
    trm: 4000, precioVentaCop: 1500000, canal: "meli_clasica",
  };
  const d = calcularCosto(entrada, valoresPorDefecto);
  assert.equal(d.exento, false);
  assert.equal(d.fobUsd, 300);
  assert.equal(d.salesTaxUsd, 21);
  assert.ok(Math.abs(d.pesoVolumetricoLb - 1000 / 166) < 1e-9);
  assert.equal(d.pesoFacturableLb, 7);
  assert.equal(d.fleteUsd, 31);
  assert.equal(d.seguroUsd, 3);
  assert.equal(d.cifUsd, 334);
  assert.ok(Math.abs(d.arancelUsd - 33.4) < 1e-9);
  assert.ok(Math.abs(d.ivaImportacionUsd - 69.806) < 1e-9);
  assert.equal(d.compraCop, 1343120);
  assert.equal(d.envioCop, 140080);
  assert.equal(d.impuestosImportacionCop, 425209);
  assert.deepEqual(d.detalleVenta, {
    comisionPlataformaCop: 360000,
    cargoFijoCop: 0,
    envioVendedorCop: 24000,
    retencionesCop: 57420,
    ivaGeneradoCop: 0,
  });
  assert.equal(d.comisionCop, 360000);
  assert.equal(d.otrosVentaCop, 81420);
  assert.equal(d.costoTotalCop, 2349829);
  assert.equal(d.precioVentaTotalCop, 3000000);
  assert.equal(d.utilidadCop, 650171);
  assert.equal(d.margenPct, 21.67);
});

test("caso a mano 3: Premium con cargo fijo del segundo tramo, sin envio gratis y responsable de IVA, margen negativo", () => {
  const v = clonar(valoresPorDefecto);
  v.venta.responsableIva = true;
  const entrada = { precioUsd: 20, cantidad: 1, envioUsaUsd: 0, pesoLb: 0.5, dims: null, trm: 4000, precioVentaCop: 45000, canal: "meli_premium" };
  const d = calcularCosto(entrada, v);
  assert.equal(d.pesoFacturableLb, 1);
  assert.equal(d.fleteUsd, 13);
  assert.equal(d.seguroUsd, 3);
  assert.equal(d.compraCop, 88168);
  assert.equal(d.envioCop, 65920);
  assert.equal(d.detalleVenta.comisionPlataformaCop, 7650);
  assert.equal(d.detalleVenta.cargoFijoCop, 4000);
  assert.equal(d.detalleVenta.envioVendedorCop, 0);
  assert.equal(d.detalleVenta.retencionesCop, 861);
  assert.equal(d.detalleVenta.ivaGeneradoCop, 7185);
  assert.equal(d.comisionCop, 11650);
  assert.equal(d.otrosVentaCop, 8046);
  assert.equal(d.costoTotalCop, 173784);
  assert.equal(d.utilidadCop, -128784);
  assert.equal(d.margenPct, -286.19);
});

test("caso a mano 4: Mercado Pago sin retenciones ni cargo fijo", () => {
  const entrada = { ...base, canal: "mercadopago" };
  const d = calcularCosto(entrada, valoresPorDefecto);
  assert.equal(d.comisionCop, 23491);
  assert.equal(d.otrosVentaCop, 0);
  assert.equal(d.costoTotalCop, 440840 + 78280 + 23491);
});

test("B1: umbral de USD 200 con 199.99, 200 y 200.01", () => {
  const exento = (precioUsd) => calcularCosto({ ...base, precioUsd }, valoresPorDefecto);
  assert.equal(exento(199.99).exento, true);
  assert.equal(exento(199.99).impuestosImportacionCop, 0);
  assert.equal(exento(200).exento, true);
  assert.equal(exento(200).impuestosImportacionCop, 0);
  const gravado = exento(200.01);
  assert.equal(gravado.exento, false);
  assert.ok(gravado.arancelUsd > 0);
  assert.ok(gravado.ivaImportacionUsd > 0);
  assert.ok(gravado.impuestosImportacionCop > 0);
});

test("B1: la base de la exencion es precio por cantidad", () => {
  assert.equal(calcularCosto({ ...base, precioUsd: 100, cantidad: 2 }, valoresPorDefecto).exento, true);
  assert.equal(calcularCosto({ ...base, precioUsd: 100.01, cantidad: 2 }, valoresPorDefecto).exento, false);
});

test("B1: umbral configurable en 50", () => {
  const v = conUmbral(50);
  const d = (precioUsd) => calcularCosto({ ...base, precioUsd }, v);
  assert.equal(d(49.99).exento, true);
  assert.equal(d(50).exento, true);
  assert.equal(d(50.01).exento, false);
  assert.equal(d(100).exento, false);
});

test("B1: umbral configurable en 0 grava todo", () => {
  const v = conUmbral(0);
  assert.equal(calcularCosto({ ...base, precioUsd: 0.01 }, v).exento, false);
  assert.equal(calcularCosto({ ...base, precioUsd: 10 }, v).exento, false);
});

test("B2: el peso volumetrico mayor que el real se redondea hacia arriba", () => {
  const d = calcularCosto({ ...base, pesoLb: 10, dims: { largoIn: 20, anchoIn: 20, altoIn: 20 } }, valoresPorDefecto);
  assert.ok(Math.abs(d.pesoVolumetricoLb - 8000 / 166) < 1e-9);
  assert.equal(d.pesoFacturableLb, 49);
});

test("B2: el peso real mayor que el volumetrico se redondea hacia arriba", () => {
  const d = calcularCosto({ ...base, pesoLb: 5.2, dims: { largoIn: 5, anchoIn: 5, altoIn: 5 } }, valoresPorDefecto);
  assert.equal(d.pesoFacturableLb, 6);
  assert.equal(calcularCosto({ ...base, pesoLb: 5.2 }, valoresPorDefecto).pesoFacturableLb, 6);
});

test("B2: sin dimensiones el peso volumetrico es cero", () => {
  const d = calcularCosto({ ...base, dims: null }, valoresPorDefecto);
  assert.equal(d.pesoVolumetricoLb, 0);
});

test("B2: aplica el peso minimo cobrable", () => {
  assert.equal(calcularCosto({ ...base, pesoLb: 0.2 }, valoresPorDefecto).pesoFacturableLb, 1);
  const v = clonar(valoresPorDefecto);
  v.courier.pesoMinimoLb = 3;
  assert.equal(calcularCosto({ ...base, pesoLb: 1.5 }, v).pesoFacturableLb, 3);
  assert.equal(calcularCosto({ ...base, pesoLb: 3.5 }, v).pesoFacturableLb, 4);
});

test("B2: el recargo de combustible y la ultima milla se reflejan en el envio", () => {
  const v = clonar(valoresPorDefecto);
  v.courier.recargoCombustiblePct = 10;
  v.courier.ultimaMillaCop = 8000;
  const d = calcularCosto(base, v);
  assert.ok(Math.abs(d.fleteUsd - (2 * 3 * 1.1 + 10)) < 1e-9);
  assert.equal(d.envioCop, Math.round((d.fleteUsd + 3) * 4120) + 8000);
});

test("B5: entradas invalidas devuelven errores de validacion sin calculo", () => {
  const invalidas = [
    ["precioUsd", { ...base, precioUsd: 0 }],
    ["precioUsd", { ...base, precioUsd: -5 }],
    ["precioUsd", { ...base, precioUsd: NaN }],
    ["precioUsd", { ...base, precioUsd: "100" }],
    ["precioUsd", { ...base, precioUsd: undefined }],
    ["cantidad", { ...base, cantidad: 0 }],
    ["cantidad", { ...base, cantidad: 1.5 }],
    ["envioUsaUsd", { ...base, envioUsaUsd: -1 }],
    ["pesoLb", { ...base, pesoLb: 0 }],
    ["pesoLb", { ...base, pesoLb: Infinity }],
    ["dims.altoIn", { ...base, dims: { largoIn: 1, anchoIn: 1, altoIn: 0 } }],
    ["dims.largoIn", { ...base, dims: { anchoIn: 1, altoIn: 1 } }],
    ["trm", { ...base, trm: undefined }],
    ["trm", { ...base, trm: 0 }],
    ["precioVentaCop", { ...base, precioVentaCop: 0 }],
    ["precioVentaCop", { ...base, precioVentaCop: 1000.5 }],
    ["canal", { ...base, canal: "ebay" }],
    ["entrada", null],
  ];
  for (const [campo, entrada] of invalidas) {
    const d = calcularCosto(entrada, valoresPorDefecto);
    assert.equal(d.valido, false, campo);
    assert.ok(d.errores.some((e) => e.campo === campo), `falta error en ${campo}`);
    assert.ok(!("costoTotalCop" in d));
    assert.ok(!("compraCop" in d));
    assert.ok(!("margenPct" in d));
  }
});

test("B5: acumula todos los errores y precioMinimoParaMargen devuelve null", () => {
  const entrada = { ...base, precioUsd: -1, trm: 0 };
  const d = calcularCosto(entrada, valoresPorDefecto);
  assert.deepEqual(d.errores.map((e) => e.campo).sort(), ["precioUsd", "trm"]);
  assert.equal(precioMinimoParaMargen(entrada, valoresPorDefecto, 30), null);
});

test("valores por defecto: cantidad 1, envio 0 y canal del parametro", () => {
  const v = clonar(valoresPorDefecto);
  v.venta.canal = "wompi";
  const { cantidad, envioUsaUsd, canal, ...resto } = base;
  const d = calcularCosto(resto, v);
  assert.equal(d.valido, true);
  assert.equal(d.costoTotalCop, 538874);
});

test("sin precio de venta: campos de venta nulos y precio minimo calculado", () => {
  const d = calcularCosto({ ...base, precioVentaCop: null }, valoresPorDefecto);
  assert.equal(d.valido, true);
  assert.equal(d.costoTotalCop, null);
  assert.equal(d.margenPct, null);
  assert.equal(d.utilidadCop, null);
  assert.equal(d.precioVentaTotalCop, null);
  assert.equal(d.costoAdquisicionCop, 440840 + 78280);
  assert.ok(Number.isInteger(d.precioMinimoVentaCop));
});

test("CA4: la suma de las partes es exactamente el costo total en todos los canales", () => {
  const casos = [
    { precioUsd: 19.99, cantidad: 3, envioUsaUsd: 4.5, pesoLb: 0.7, dims: null, trm: 4012.35, precioVentaCop: 95000 },
    { precioUsd: 250.55, cantidad: 1, envioUsaUsd: 0, pesoLb: 6.4, dims: { largoIn: 12, anchoIn: 9, altoIn: 7 }, trm: 3987.1, precioVentaCop: 1299900 },
    { precioUsd: 999, cantidad: 2, envioUsaUsd: 12.3, pesoLb: 33, dims: { largoIn: 40, anchoIn: 30, altoIn: 10 }, trm: 4300, precioVentaCop: 8500000 },
  ];
  for (const canal of ["meli_clasica", "meli_premium", "wompi", "mercadopago"]) {
    for (const responsable of [false, true]) {
      const v = clonar(valoresPorDefecto);
      v.venta.responsableIva = responsable;
      for (const c of casos) {
        const d = calcularCosto({ ...c, canal }, v);
        const suma = d.compraCop + d.envioCop + d.impuestosImportacionCop + d.comisionCop + d.otrosVentaCop;
        assert.ok(Math.abs(suma - d.costoTotalCop) <= 1);
        assert.equal(suma, d.costoTotalCop);
        assert.equal(d.utilidadCop, d.precioVentaTotalCop - d.costoTotalCop);
        const det = d.detalleVenta;
        assert.equal(d.comisionCop, det.comisionPlataformaCop + det.cargoFijoCop);
        assert.equal(d.otrosVentaCop, det.envioVendedorCop + det.retencionesCop + det.ivaGeneradoCop);
        assert.equal(d.costoAdquisicionCop, d.compraCop + d.envioCop + d.impuestosImportacionCop);
      }
    }
  }
});

test("margen es utilidad sobre precio de venta, no sobre costo", () => {
  const d = calcularCosto(base, valoresPorDefecto);
  assert.equal(d.margenPct, Math.round((d.utilidadCop / 600000) * 10000) / 100);
});

test("cargo fijo de MercadoLibre por tramos: limites 30000, 30001, 60000, 60001", () => {
  const cargo = (pv) => calcularCosto({ ...base, canal: "meli_clasica", precioVentaCop: pv }, valoresPorDefecto).detalleVenta.cargoFijoCop;
  assert.equal(cargo(30000), 2500);
  assert.equal(cargo(30001), 4000);
  assert.equal(cargo(60000), 4000);
  assert.equal(cargo(60001), 0);
});

test("envio gratis del vendedor desde el umbral de 60000, por unidad", () => {
  const envio = (pv, cantidad = 1) => calcularCosto({ ...base, cantidad, canal: "meli_clasica", precioVentaCop: pv }, valoresPorDefecto).detalleVenta.envioVendedorCop;
  assert.equal(envio(59999), 0);
  assert.equal(envio(60000), 12000);
  assert.equal(envio(60000, 3), 36000);
});

test("retenciones desactivables en MercadoLibre", () => {
  const v = clonar(valoresPorDefecto);
  v.mercadolibre.aplicarRetefuente = false;
  v.mercadolibre.aplicarReteIca = false;
  const d = calcularCosto({ ...base, canal: "meli_clasica", precioVentaCop: 100000 }, v);
  assert.equal(d.detalleVenta.retencionesCop, 0);
});

test("IVA generado solo cuando es responsable de IVA", () => {
  const entrada = { ...base, canal: "wompi", precioVentaCop: 119000 };
  assert.equal(calcularCosto(entrada, valoresPorDefecto).detalleVenta.ivaGeneradoCop, 0);
  const v = clonar(valoresPorDefecto);
  v.venta.responsableIva = true;
  const d = calcularCosto(entrada, v);
  assert.equal(d.detalleVenta.ivaGeneradoCop, 19000);
  assert.equal(d.otrosVentaCop, 19000);
});

test("advertencias: valor maximo, peso maximo, unidades maximas y cercania al umbral", () => {
  const codigos = (entrada, v = valoresPorDefecto) => calcularCosto(entrada, v).advertencias.map((a) => a.codigo);
  assert.deepEqual(codigos(base), []);
  assert.ok(codigos({ ...base, precioUsd: 2000.01 }).includes("valor_max"));
  assert.ok(!codigos({ ...base, precioUsd: 2000 }).includes("valor_max"));
  assert.ok(codigos({ ...base, pesoLb: 111 }).includes("peso_max"));
  assert.ok(!codigos({ ...base, pesoLb: 110 }).includes("peso_max"));
  assert.ok(codigos({ ...base, precioUsd: 1, cantidad: 7 }).includes("unidades_max"));
  assert.ok(!codigos({ ...base, precioUsd: 1, cantidad: 6 }).includes("unidades_max"));
  assert.ok(codigos({ ...base, precioUsd: 180 }).includes("umbral_cerca"));
  assert.ok(codigos({ ...base, precioUsd: 200 }).includes("umbral_cerca"));
  assert.ok(!codigos({ ...base, precioUsd: 179.99 }).includes("umbral_cerca"));
  assert.ok(!codigos({ ...base, precioUsd: 200.01 }).includes("umbral_cerca"));
});

test("la entrada y los valores no se mutan", () => {
  const entrada = clonar(base);
  const v = clonar(valoresPorDefecto);
  calcularCosto(entrada, v);
  precioMinimoParaMargen(entrada, v, 30);
  assert.deepEqual(entrada, base);
  assert.deepEqual(v, valoresPorDefecto);
});

test("precioMinimoParaMargen: el menor entero que cumple el margen objetivo en Wompi", () => {
  const margen = (pv) => calcularCosto({ ...base, precioVentaCop: pv }, valoresPorDefecto).margenPct;
  const min = precioMinimoParaMargen(base, valoresPorDefecto, 30);
  assert.ok(Number.isInteger(min));
  assert.ok(margen(min) >= 30);
  assert.ok(margen(min - 1) < 30);
  assert.ok(min > 700000 && min < 900000);
});

test("precioMinimoParaMargen coincide con precioMinimoVentaCop del desglose", () => {
  const d = calcularCosto({ ...base, precioVentaCop: null }, valoresPorDefecto);
  assert.equal(d.precioMinimoVentaCop, precioMinimoParaMargen(base, valoresPorDefecto, 30));
});

test("precioMinimoParaMargen cumple el margen pese a los tramos no monotonos de MercadoLibre", () => {
  const entradas = [
    { precioUsd: 1, cantidad: 1, envioUsaUsd: 0, pesoLb: 0.1, dims: null, trm: 4000 },
    { precioUsd: 5, cantidad: 1, envioUsaUsd: 0, pesoLb: 0.3, dims: null, trm: 4000 },
    { precioUsd: 30, cantidad: 2, envioUsaUsd: 3, pesoLb: 1.5, dims: null, trm: 4000 },
    { precioUsd: 250, cantidad: 1, envioUsaUsd: 0, pesoLb: 4, dims: { largoIn: 10, anchoIn: 8, altoIn: 6 }, trm: 4100 },
  ];
  for (const canal of ["meli_clasica", "meli_premium"]) {
    for (const objetivo of [0, 10, 30, 50]) {
      for (const e of entradas) {
        const entrada = { ...e, canal, precioVentaCop: null };
        const min = precioMinimoParaMargen(entrada, valoresPorDefecto, objetivo);
        assert.ok(Number.isInteger(min), `${canal} ${objetivo}`);
        const d = calcularCosto({ ...entrada, precioVentaCop: min }, valoresPorDefecto);
        assert.ok(d.margenPct >= objetivo, `${canal} ${objetivo} min=${min} margen=${d.margenPct}`);
      }
    }
  }
});

test("precioMinimoParaMargen: null con margen 100 o mayor y con margen inalcanzable", () => {
  assert.equal(precioMinimoParaMargen(base, valoresPorDefecto, 100), null);
  assert.equal(precioMinimoParaMargen(base, valoresPorDefecto, 150), null);
  assert.equal(precioMinimoParaMargen({ ...base, canal: "meli_premium" }, valoresPorDefecto, 99), null);
});

test("precioMinimoParaMargen respeta el canal, la cantidad y el IVA generado", () => {
  const v = clonar(valoresPorDefecto);
  v.venta.responsableIva = true;
  const entrada = { ...base, cantidad: 2, precioUsd: 40, canal: "mercadopago" };
  const min = precioMinimoParaMargen(entrada, v, 25);
  const d = calcularCosto({ ...entrada, precioVentaCop: min }, v);
  assert.ok(d.margenPct >= 25);
  const menor = calcularCosto({ ...entrada, precioVentaCop: min - 1 }, v);
  assert.ok(menor.margenPct < 25);
});
