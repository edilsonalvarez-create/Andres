import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aplicarAjustes, resolverValores } from "../../compartido/parametros/parametros.js";
import { cotizarProducto } from "../../compartido/cotizacion/cotizacion.js";
import { calcularCosto } from "../../compartido/motor/costos.js";

const config = JSON.parse(readFileSync(new URL("../../config/parametros.default.json", import.meta.url)));
const valores = resolverValores(config);
const base = { precioUsd: 120, cantidad: 1, pesoLbUnidad: 3, trm: 3500 };

test("modelo comisión: la utilidad cubre la comisión sobre el producto", () => {
  const c = cotizarProducto(base, valores);
  assert.equal(c.valido, true);
  const compra = calcularCosto({ precioUsd: 120, pesoLb: 3, trm: 3500, canal: valores.cotizador.canal }, valores).compraCop;
  const comision = Math.max(valores.cotizador.comisionMinimaCop, Math.round((compra * valores.cotizador.comisionPct) / 100));
  assert.ok(c.utilidadCop >= comision);
  assert.ok(c.utilidadCop < comision + valores.cotizador.redondeoCop);
  assert.equal(c.precioUnitarioCop % valores.cotizador.redondeoCop, 0);
});

test("modelo comisión es más barato que margen 30% para el mismo producto", () => {
  const margen = aplicarAjustes(config, { "cotizador.modelo": "margen" }).valores;
  assert.ok(cotizarProducto(base, valores).precioUnitarioCop < cotizarProducto(base, margen).precioUnitarioCop);
});

test("la comisión mínima aplica a productos baratos", () => {
  const c = cotizarProducto({ ...base, precioUsd: 5, pesoLbUnidad: 0.5 }, valores);
  assert.ok(c.utilidadCop >= valores.cotizador.comisionMinimaCop);
});

test("portátil por encima de USD 200 y bajo 50 UVT queda sin IVA de importación", () => {
  const conCat = cotizarProducto({ ...base, precioUsd: 359.99, categoriaId: "laptop" }, valores);
  const sinCat = cotizarProducto({ ...base, precioUsd: 359.99, categoriaId: "audio" }, valores);
  assert.equal(conCat.ivaExcluido, true);
  assert.equal(sinCat.ivaExcluido, false);
  assert.ok(conCat.impuestosImportacionCop > 0);
  assert.ok(conCat.impuestosImportacionCop < sinCat.impuestosImportacionCop);
});

test("celular por encima de 22 UVT paga IVA", () => {
  const c = cotizarProducto({ ...base, precioUsd: 999, categoriaId: "celular" }, valores);
  assert.equal(c.ivaExcluido, false);
});
