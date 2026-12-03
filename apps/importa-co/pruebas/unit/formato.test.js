import test from "node:test";
import assert from "node:assert/strict";
import { formatearCop, formatearUsd, formatearTrm, formatearPct } from "../../compartido/formato/formato.js";

test("formatearCop sin decimales y con separador de miles", () => {
  assert.match(formatearCop(1234567), /^\$\s?1\.234\.567$/);
  assert.match(formatearCop(1234567.8), /^\$\s?1\.234\.568$/);
  assert.match(formatearCop(0), /^\$\s?0$/);
  assert.match(formatearCop(-5000), /^-\s?\$\s?5\.000$|^\$\s?-5\.000$/);
});

test("formatearUsd con 2 decimales", () => {
  assert.match(formatearUsd(1234.5), /^(US)?\$\s?1[.,\s ]?234,50$/);
  assert.match(formatearUsd(279.99), /279,99/);
});

test("formatearTrm devuelve texto, fuente y fecha", () => {
  const r = formatearTrm({ valor: 4012.35, fuente: "datos.gov.co", vigenciaDesde: "2026-12-03T00:00:00.000" });
  assert.match(r.texto, /^\$\s?4\.012,35$/);
  assert.equal(r.fuente, "datos.gov.co");
  assert.equal(r.fecha, "2026-12-03T00:00:00.000");
  assert.match(formatearTrm(4000).texto, /^\$\s?4\.000,00$/);
});

test("formatearPct 1 decimal", () => {
  assert.match(formatearPct(12), /^12,0\s?%$/);
  assert.match(formatearPct(-3.46), /^-3,5\s?%$/);
});

test("valores no finitos -> raya", () => {
  for (const f of [formatearCop, formatearUsd, formatearPct]) {
    for (const v of [NaN, Infinity, null, undefined, "x"]) assert.equal(f(v), "—");
  }
  assert.equal(formatearTrm(null).texto, "—");
  assert.equal(formatearTrm({ valor: NaN }).texto, "—");
});
