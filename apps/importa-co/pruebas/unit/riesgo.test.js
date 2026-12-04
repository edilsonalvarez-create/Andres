import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolverValores } from "../../compartido/parametros/parametros.js";
import { calcularCosto } from "../../compartido/motor/costos.js";
import { simularOferta, sensibilidad, generarFactores, precioParaProbabilidad } from "../../compartido/motor/riesgo.js";
import { optimizarPortafolio } from "../../compartido/motor/portafolio.js";

const config = JSON.parse(readFileSync(new URL("../../config/parametros.default.json", import.meta.url)));
const valores = resolverValores(config);
const entrada = { precioUsd: 120, cantidad: 1, envioUsaUsd: 0, pesoLb: 3, dims: null, trm: 4000, precioVentaCop: null, canal: "wompi" };

test("sin referencia no simula y entrega el capital", () => {
  const s = simularOferta(entrada, valores, { id: "a" });
  assert.equal(s.valido, true);
  assert.equal(s.conReferencia, false);
  assert.ok(s.capitalCop > 0);
});

test("entrada inválida devuelve errores", () => {
  const s = simularOferta({ ...entrada, precioUsd: -1 }, valores, { id: "a" });
  assert.equal(s.valido, false);
});

test("es determinista con la misma semilla y el mismo id", () => {
  const ref = { tipo: "api", precioCop: 1200000, rangoCop: { min: 900000, max: 1500000 } };
  const a = simularOferta(entrada, valores, { id: "x", referencia: ref, semilla: 3 });
  const b = simularOferta(entrada, valores, { id: "x", referencia: ref, semilla: 3 });
  assert.equal(a.margen.media, b.margen.media);
  assert.equal(a.probObjetivo, b.probObjetivo);
});

test("la mediana simulada se acerca al cálculo determinista", () => {
  const ref = { tipo: "manual", precioCop: 1200000 };
  const det = calcularCosto({ ...entrada, precioVentaCop: 1200000 }, valores);
  const s = simularOferta(entrada, { ...valores, riesgo: { probRebajaPct: 0, probReformaUmbralPct: 0, simulaciones: 2000 } }, { id: "m", referencia: ref });
  assert.ok(Math.abs(s.margen.p50 - det.margenPct) < 2.5, `${s.margen.p50} vs ${det.margenPct}`);
  assert.ok(s.margen.p5 < s.margen.p50 && s.margen.p50 < s.margen.p95);
  assert.ok(s.probPositivo >= s.probObjetivo);
});

test("los escenarios de estrés reducen el margen esperado", () => {
  const ref = { tipo: "manual", precioCop: 1200000 };
  const base = simularOferta(entrada, valores, { id: "e", referencia: ref });
  for (const esc of ["devaluacion", "reforma", "courier", "precios", "tormenta"]) {
    const s = simularOferta(entrada, valores, { id: "e", referencia: ref, escenario: esc });
    assert.ok(s.margen.media < base.margen.media, esc);
  }
});

test("sensibilidad ordena los factores por impacto", () => {
  const f = sensibilidad(entrada, valores, { id: "s", referencia: { tipo: "manual", precioCop: 1200000 } });
  assert.equal(f.length, 5);
  for (let i = 1; i < f.length; i++) assert.ok(f[i - 1].amplitud >= f[i].amplitud);
  assert.equal(f[0].id, "precio");
});

test("precio para probabilidad cumple el margen objetivo con la probabilidad pedida", () => {
  const precio = precioParaProbabilidad(entrada, valores, { id: "p" }, 0.8);
  const det = calcularCosto(entrada, valores).precioMinimoVentaCop;
  assert.ok(precio >= det, `${precio} >= ${det}`);
  const s = simularOferta(entrada, { ...valores, riesgo: { probRebajaPct: 0, dispersionPrecioPct: 0.0001 } }, { id: "p", referencia: { tipo: "manual", precioCop: precio } });
  assert.ok(s.probObjetivo >= 0.7, String(s.probObjetivo));
});

test("el portafolio respeta el presupuesto y la concentración", () => {
  const factores = generarFactores(300, 5);
  const candidatos = [150, 80, 40, 300, 60].map((usd, i) => {
    const e = { ...entrada, precioUsd: usd };
    const precio = Math.round(calcularCosto(e, valores).precioMinimoVentaCop * 1.1);
    return { id: `o${i}`, sim: simularOferta(e, valores, { id: `o${i}`, referencia: { tipo: "manual", precioCop: precio }, factores }) };
  });
  const presupuesto = 2500000;
  const r = optimizarPortafolio(candidatos, { presupuestoCop: presupuesto, concentracionMaxPct: 60 });
  const usado = r.elegidos.reduce((s, c) => s + c.sim.capitalCop, 0);
  assert.ok(usado <= presupuesto);
  for (const c of r.elegidos) assert.ok(c.sim.capitalCop <= presupuesto * 0.6);
  assert.ok(r.elegidos.length > 0);
  assert.ok(r.resumen.utilidadEsperadaCop > 0);
  assert.ok(r.resumen.probPerdida >= 0 && r.resumen.probPerdida <= 1);
});

test("presupuesto inválido no elige nada", () => {
  assert.deepEqual(optimizarPortafolio([], { presupuestoCop: 0 }).elegidos, []);
});

test("rendimiento: 200 ofertas x 400 escenarios en menos de 3 s", () => {
  const factores = generarFactores(400, 1);
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) simularOferta({ ...entrada, precioUsd: 50 + i }, valores, { id: `r${i}`, referencia: { tipo: "manual", precioCop: 900000 }, factores });
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `${ms} ms`);
});
