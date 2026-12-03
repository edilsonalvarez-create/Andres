import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { calcularCosto, precioMinimoParaMargen } from "../../compartido/motor/costos.js";
import { rankear } from "../../compartido/motor/ranking.js";
import { resolverValores } from "../../compartido/parametros/parametros.js";
import { estimarPeso } from "../../compartido/categorias/categorias.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const config = JSON.parse(readFileSync(join(raiz, "config", "parametros.default.json"), "utf8"));
const V = resolverValores(config);
const cerca = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: esperado ${b}, obtenido ${a}`);

test("caso a mano (a): audifonos USD 149.99, exento, MeLi Clasica", () => {
  // trmCompra 4120; compra (149.99*1.07)*4120=661216; peso fact. ceil(192/166=1.157)=2 lb
  // flete 2*3+10=16, seguro max(1.4999,3)=3 -> envio 19*4120=78280; exento -> impuestos 0
  // venta 950000: comision 114000, cargo fijo 0, envio gratis 12000, ret 14250+3933
  const d = calcularCosto({ precioUsd: 149.99, pesoLb: 1, dims: { largoIn: 8, anchoIn: 6, altoIn: 4 }, trm: 4000, precioVentaCop: 950000, canal: "meli_clasica" }, V);
  assert.equal(d.valido, true);
  assert.equal(d.exento, true);
  assert.equal(d.pesoFacturableLb, 2);
  cerca(d.trmCompra, 4120, "trmCompra");
  cerca(d.compraCop, 661216, "compra");
  cerca(d.envioCop, 78280, "envio");
  cerca(d.impuestosImportacionCop, 0, "impuestos");
  cerca(d.detalleVenta.comisionPlataformaCop, 114000, "comision");
  cerca(d.detalleVenta.cargoFijoCop, 0, "cargo fijo");
  cerca(d.detalleVenta.envioVendedorCop, 12000, "envio vendedor");
  cerca(d.detalleVenta.retencionesCop, 18183, "retenciones");
  cerca(d.costoTotalCop, 883679, "costo total");
  cerca(d.utilidadCop, 66321, "utilidad");
  assert.equal(d.margenPct, 6.98);
});

test("caso a mano (b): consola USD 449 gravada", () => {
  // peso fact. 9 lb (vol 6.94); flete 27+10=37; seguro 4.49; CIF 490.49
  // arancel 49.049; iva (539.539*.19)=102.51241; impuestos 151.56141*4120=624433
  // compra 449*1.07*4120=1979372; envio 41.49*4120=170939
  // venta 3.2M: com 384000, envio 12000, ret 48000+13248
  const d = calcularCosto({ precioUsd: 449, pesoLb: 9, dims: { largoIn: 16, anchoIn: 12, altoIn: 6 }, trm: 4000, precioVentaCop: 3200000, canal: "meli_clasica" }, V);
  assert.equal(d.exento, false);
  assert.equal(d.pesoFacturableLb, 9);
  cerca(d.cifUsd, 490.49, "cif");
  cerca(d.compraCop, 1979372, "compra");
  cerca(d.envioCop, 170939, "envio");
  cerca(d.impuestosImportacionCop, 624433, "impuestos");
  cerca(d.detalleVenta.comisionPlataformaCop, 384000, "comision");
  cerca(d.detalleVenta.retencionesCop, 61248, "retenciones");
  cerca(d.costoTotalCop, 3231992, "costo total");
  cerca(d.utilidadCop, -31992, "utilidad");
  assert.equal(d.margenPct, -1);
});

test("integracion: resolverValores -> estimarPeso -> calcularCosto -> rankear", () => {
  const trm = 4000;
  const mk = (id, titulo, precioUsd, pv) => {
    const p = estimarPeso(titulo, V.categorias.tabla);
    const desglose = calcularCosto({ precioUsd, pesoLb: p.pesoLb, dims: p.dims, trm, precioVentaCop: pv }, V);
    return { oferta: { id, titulo }, desglose, p };
  };
  const filas = [
    mk("c", "Sony Wireless Headphones", 100, 600000),
    mk("a", "Apple AirPods Pro", 100, 900000),
    mk("n", "Xbox Series X console", 449, 2500000),
    mk("s", "Random widget", 50, null),
    mk("b", "Sony Wireless Headphones", 100, 700000),
  ];
  assert.equal(filas[0].p.categoriaId, "audifonos");
  assert.equal(filas[2].p.categoriaId, "consola");
  assert.equal(filas[3].p.categoriaId, "otros");
  const mejor = (r) => r.visibles.map((f) => f.oferta.id).join("");
  const oc = rankear(filas);
  assert.ok(filas[0].desglose.margenPct < 0);
  assert.ok(filas[2].desglose.margenPct < 0);
  assert.equal(oc.ocultosNegativos, 2);
  assert.equal(mejor(oc), "abs");
  const m = oc.visibles.filter((f) => f.desglose.margenPct !== null).map((f) => f.desglose.margenPct);
  assert.deepEqual(m, [...m].sort((x, y) => y - x));
  const con = rankear(filas, { mostrarNegativos: true });
  assert.equal(con.ocultosNegativos, 0);
  assert.equal(mejor(con), "abcns");
  assert.equal(con.visibles.at(-1).desglose.margenPct, null);
});

test("precioMinimoParaMargen(30%) cumple y pv-1000 no cumple", () => {
  const casos = [
    { precioUsd: 149.99, pesoLb: 1, dims: { largoIn: 8, anchoIn: 6, altoIn: 4 }, trm: 4000 },
    { precioUsd: 449, pesoLb: 9, dims: { largoIn: 16, anchoIn: 12, altoIn: 6 }, trm: 4000 },
    { precioUsd: 20, pesoLb: 1, dims: null, trm: 4000 },
  ];
  for (const base of casos) {
    for (const canal of ["meli_clasica", "meli_premium", "wompi", "mercadopago"]) {
      const e = { ...base, canal };
      const pv = precioMinimoParaMargen(e, V, 30);
      assert.ok(Number.isInteger(pv) && pv > 0, `${canal} pv=${pv}`);
      assert.ok(calcularCosto({ ...e, precioVentaCop: pv }, V).margenPct >= 30, `${canal}: margen en ${pv}`);
      assert.ok(calcularCosto({ ...e, precioVentaCop: pv - 1000 }, V).margenPct < 30, `${canal}: ${pv - 1000} aun cumple`);
      assert.equal(calcularCosto(e, V).precioMinimoVentaCop, precioMinimoParaMargen(e, V, V.venta.margenObjetivoPct));
    }
  }
  assert.equal(precioMinimoParaMargen(casos[0], V, 100), null);
  assert.equal(precioMinimoParaMargen({ ...casos[0], trm: 0 }, V, 30), null);
});

test("borde: umbral de exencion 199.99 / 200 / 200.01", () => {
  const f = (p) => calcularCosto({ precioUsd: p, pesoLb: 1, dims: null, trm: 4000, precioVentaCop: 1000000 }, V);
  assert.equal(f(199.99).exento, true);
  assert.equal(f(200).exento, true);
  assert.equal(f(200.01).exento, false);
  assert.ok(f(200.01).impuestosImportacionCop > 0);
  assert.equal(f(200).impuestosImportacionCop, 0);
  assert.ok(f(199.99).advertencias.some((a) => a.codigo === "umbral_cerca"));
  assert.ok(!f(200.01).advertencias.some((a) => a.codigo === "umbral_cerca"));
});

test("D1: exencion usa FOB = precioUsd*cantidad, sin sales tax ni envio USA", () => {
  const base = { pesoLb: 1, dims: null, trm: 4000, precioVentaCop: 1000000 };
  // 190*1.07 = 203.3 > 200 pero FOB 190 -> exento
  assert.equal(calcularCosto({ ...base, precioUsd: 190, envioUsaUsd: 30 }, V).exento, true);
  assert.equal(calcularCosto({ ...base, precioUsd: 100, cantidad: 2 }, V).exento, true);
  assert.equal(calcularCosto({ ...base, precioUsd: 100, cantidad: 2 }, V).fobUsd, 200);
  assert.equal(calcularCosto({ ...base, precioUsd: 100.01, cantidad: 2 }, V).exento, false);
});

test("retenciones sobre precio de venta bruto unitario x cantidad; desactivables", () => {
  const e = { precioUsd: 50, pesoLb: 1, dims: null, trm: 4000, precioVentaCop: 100000, cantidad: 3, canal: "meli_clasica" };
  const d = calcularCosto(e, V);
  assert.equal(d.detalleVenta.retencionesCop, (1500 + 414) * 3);
  const V2 = structuredClone(V);
  V2.mercadolibre.aplicarRetefuente = false;
  V2.mercadolibre.aplicarReteIca = false;
  assert.equal(calcularCosto(e, V2).detalleVenta.retencionesCop, 0);
  const w = calcularCosto({ ...e, canal: "wompi" }, V);
  assert.equal(w.detalleVenta.retencionesCop, 0);
});

test("bordes: entradas invalidas nunca producen NaN", () => {
  const ok = { precioUsd: 50, pesoLb: 1, dims: { largoIn: 5, anchoIn: 5, altoIn: 5 }, trm: 4000, precioVentaCop: 100000 };
  const malos = [
    { ...ok, trm: 0 }, { ...ok, trm: NaN }, { ...ok, trm: -5 }, { ...ok, trm: undefined }, { ...ok, trm: Infinity },
    { ...ok, pesoLb: 0 }, { ...ok, pesoLb: NaN },
    { ...ok, dims: {} }, { ...ok, dims: { largoIn: 0, anchoIn: 1, altoIn: 1 } }, { ...ok, dims: { largoIn: 1, anchoIn: 1 } },
    { ...ok, precioUsd: 0 }, { ...ok, cantidad: 0 }, { ...ok, cantidad: 1.5 }, { ...ok, canal: "x" },
    { ...ok, precioVentaCop: 0 }, { ...ok, precioVentaCop: 1.5 }, null, undefined, "x", [],
  ];
  for (const e of malos) {
    const d = calcularCosto(e, V);
    assert.equal(d.valido, false, JSON.stringify(e));
    assert.ok(d.errores.length > 0);
    assert.ok(!JSON.stringify(d).includes("NaN"));
    assert.equal(precioMinimoParaMargen(e, V, 30), null);
  }
  assert.equal(calcularCosto({ ...ok, dims: null }, V).valido, true);
  assert.equal(calcularCosto({ ...ok, dims: undefined }, V).valido, true);
});

test("sin referencia: sin NaN y margen null", () => {
  const d = calcularCosto({ precioUsd: 50, pesoLb: 1, dims: null, trm: 4000, precioVentaCop: null }, V);
  assert.equal(d.valido, true);
  assert.equal(d.margenPct, null);
  assert.equal(d.costoTotalCop, null);
  assert.ok(Number.isInteger(d.precioMinimoVentaCop));
});

test("isomorfismo: sin APIs de Node ni del navegador en compartido/", () => {
  const archivos = [];
  const rec = (dir) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) rec(p);
      else if (n.endsWith(".js")) archivos.push(p);
    }
  };
  rec(join(raiz, "compartido"));
  assert.ok(archivos.length >= 5);
  const prohibido = /\bnode:|\bfetch\s*\(|\bwindow\b|\bdocument\b|\bprocess\b|\blocalStorage\b|\brequire\s*\(/;
  for (const a of archivos) {
    const txt = readFileSync(a, "utf8").split("\n");
    txt.forEach((l, i) => assert.ok(!prohibido.test(l), `${a}:${i + 1} ${l}`));
  }
});
