import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolverValores, aplicarAjustes } from '../../compartido/parametros/parametros.js';

const config = JSON.parse(readFileSync(new URL('../../config/parametros.default.json', import.meta.url), 'utf8'));

test('resolverValores: hojas planas, sin meta', () => {
  const v = resolverValores(config);
  assert.equal(v.courier.tarifaLbUsd, 3);
  assert.equal(v.venta.canal, 'meli_clasica');
  assert.equal(v.venta.responsableIva, false);
  assert.equal(v.meta, undefined);
  assert.equal(v.categorias.tabla.length, 24);
  assert.equal(v.mercadolibre.cargoFijoTramos[2].hastaCop, null);
});

test('resolverValores: todas las hojas quedan resueltas (sin objetos con valor)', () => {
  const buscar = (o, ruta = '') => {
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      assert.equal(Object.hasOwn(o, 'valor'), false, ruta);
      for (const k of Object.keys(o)) buscar(o[k], `${ruta}.${k}`);
    }
  };
  buscar(resolverValores(config));
});

test('resolverValores: no muta ni comparte referencias con la config', () => {
  const copia = structuredClone(config);
  const v = resolverValores(config);
  v.categorias.tabla[0].pesoLb = 99;
  assert.deepEqual(config, copia);
});

test('aplicarAjustes: ajuste válido', () => {
  const copia = structuredClone(config);
  const { valores, errores } = aplicarAjustes(config, { 'courier.tarifaLbUsd': 2.5, 'venta.canal': 'wompi', 'venta.responsableIva': true });
  assert.deepEqual(errores, []);
  assert.equal(valores.courier.tarifaLbUsd, 2.5);
  assert.equal(valores.venta.canal, 'wompi');
  assert.equal(valores.venta.responsableIva, true);
  assert.deepEqual(config, copia);
});

test('aplicarAjustes: fuera de rango se ignora y reporta', () => {
  const { valores, errores } = aplicarAjustes(config, { 'courier.tarifaLbUsd': 10, 'cambio.spreadTarjetaPct': -1 });
  assert.equal(valores.courier.tarifaLbUsd, 3);
  assert.equal(valores.cambio.spreadTarjetaPct, 3);
  assert.deepEqual(errores.map((e) => e.ruta).sort(), ['cambio.spreadTarjetaPct', 'courier.tarifaLbUsd']);
});

test('aplicarAjustes: fuera de opciones', () => {
  const { valores, errores } = aplicarAjustes(config, { 'venta.canal': 'otro', 'aduana.umbralExencionUsd': 100, 'aduana.umbralExencionUsd2': 1 });
  assert.equal(valores.venta.canal, 'meli_clasica');
  assert.equal(valores.aduana.umbralExencionUsd, 200);
  assert.equal(errores.length, 3);
  const { valores: v2, errores: e2 } = aplicarAjustes(config, { 'aduana.umbralExencionUsd': 50 });
  assert.equal(v2.aduana.umbralExencionUsd, 50);
  assert.deepEqual(e2, []);
});

test('aplicarAjustes: tipo distinto o no numérico', () => {
  const { valores, errores } = aplicarAjustes(config, {
    'courier.tarifaLbUsd': '2.5',
    'courier.seguroPct': NaN,
    'courier.seguroMinimoUsd': Infinity,
    'venta.responsableIva': 'si',
    'venta.canal': 5,
  });
  assert.equal(valores.courier.tarifaLbUsd, 3);
  assert.equal(valores.venta.responsableIva, false);
  assert.equal(errores.length, 5);
});

test('aplicarAjustes: ruta inexistente, grupo, meta y rutas peligrosas', () => {
  const { errores } = aplicarAjustes(config, {
    'no.existe': 1,
    courier: 1,
    'meta.version': 2,
    '__proto__.x': 1,
    'courier.tarifaLbUsd.valor': 1,
    '': 1,
  });
  assert.equal(errores.length, 6);
  assert.equal({}.x, undefined);
});

test('aplicarAjustes: listas y ajustes ausentes', () => {
  const tramos = [{ hastaCop: null, cargoCop: 100 }];
  const { valores, errores } = aplicarAjustes(config, { 'mercadolibre.cargoFijoTramos': tramos, 'categorias.tabla': 'x' });
  assert.deepEqual(valores.mercadolibre.cargoFijoTramos, tramos);
  assert.equal(errores.length, 1);
  assert.deepEqual(aplicarAjustes(config, undefined).valores, resolverValores(config));
});
