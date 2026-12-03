import test from "node:test";
import assert from "node:assert/strict";
import { rankear, clasificarMargen } from "../../compartido/motor/ranking.js";

const fila = (id, margenPct, utilidadCop = 0, extra = {}) => ({
  oferta: { id },
  desglose: { valido: true, margenPct, utilidadCop, precioMinimoVentaCop: 100000, ...extra },
});
const ids = (r) => r.visibles.map((f) => f.oferta.id);

test("clasificarMargen", () => {
  assert.equal(clasificarMargen(12.5), "positivo");
  assert.equal(clasificarMargen(0), "neutro");
  assert.equal(clasificarMargen(-0.01), "negativo");
  assert.equal(clasificarMargen(null), "sin_referencia");
  assert.equal(clasificarMargen(undefined), "sin_referencia");
});

test("ordena por margen desc y desempata por utilidad desc y luego id", () => {
  const r = rankear([fila("c", 10, 5000), fila("a", 30, 1000), fila("b", 10, 9000), fila("d", 10, 9000)]);
  assert.deepEqual(ids(r), ["a", "b", "d", "c"]);
  assert.equal(r.ocultosNegativos, 0);
});

test("excluye negativos por defecto y los cuenta", () => {
  const filas = [fila("a", 5), fila("b", -3), fila("c", 0), fila("d", -10)];
  const r = rankear(filas);
  assert.deepEqual(ids(r), ["a", "c"]);
  assert.equal(r.ocultosNegativos, 2);
});

test("mostrarNegativos los incluye en orden", () => {
  const r = rankear([fila("a", 5), fila("b", -3), fila("d", -10)], { mostrarNegativos: true });
  assert.deepEqual(ids(r), ["a", "b", "d"]);
  assert.equal(r.ocultosNegativos, 0);
});

test("sin referencia al final, por precio minimo asc, no descartadas", () => {
  const sr = (id, min) => fila(id, null, null, { precioMinimoVentaCop: min });
  const r = rankear([sr("x", 900000), fila("a", -50), sr("y", 300000), fila("b", 2)]);
  assert.deepEqual(ids(r), ["b", "y", "x"]);
  assert.equal(r.ocultosNegativos, 1);
});

test("desglose invalido va al final", () => {
  const inval = { oferta: { id: "z" }, desglose: { valido: false, errores: [] } };
  const r = rankear([inval, fila("a", null, null), fila("b", 1)]);
  assert.deepEqual(ids(r), ["b", "a", "z"]);
});

test("entrada vacia y no muta el original", () => {
  assert.deepEqual(rankear([]), { visibles: [], ocultosNegativos: 0 });
  const filas = [fila("b", 1), fila("a", 2)];
  rankear(filas);
  assert.equal(filas[0].oferta.id, "b");
});
