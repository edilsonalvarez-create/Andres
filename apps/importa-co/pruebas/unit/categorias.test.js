import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizarTitulo, estimarPeso } from '../../compartido/categorias/categorias.js';

const config = JSON.parse(readFileSync(new URL('../../config/parametros.default.json', import.meta.url), 'utf8'));
const tabla = config.categorias.tabla.valor;

test('normalizarTitulo: minúsculas, tildes, puntuación y espacios', () => {
  assert.equal(normalizarTitulo('  Audífonos   Sony, WH-1000XM5!! '), 'audifonos sony wh 1000xm5');
  assert.equal(normalizarTitulo('Piñata ÁÉÍÓÚ'), 'pinata aeiou');
});

test('normalizarTitulo: entrada no string y deduplicación', () => {
  assert.equal(normalizarTitulo(null), '');
  assert.equal(normalizarTitulo(undefined), '');
  assert.equal(normalizarTitulo('Sony Headphones!'), normalizarTitulo('  sony   HEADPHONES '));
});

test('estimarPeso: coincidencia por palabra completa', () => {
  const r = estimarPeso('Sony WH-1000XM5 Wireless Headphones', tabla);
  assert.deepEqual(r, { categoriaId: 'audifonos', pesoLb: 1, dims: { largoIn: 8, anchoIn: 7, altoIn: 4 }, estimado: true });
});

test('estimarPeso: insensible a mayúsculas y tildes', () => {
  assert.equal(estimarPeso('AUDÍFONOS inalámbricos', tabla).categoriaId, 'audifonos');
  assert.equal(estimarPeso('Cámara deportiva', tabla).categoriaId, 'camara');
});

test('estimarPeso: frases y palabras completas', () => {
  assert.equal(estimarPeso('Ninja Air Fryer 5qt', tabla).categoriaId, 'cocina');
  assert.equal(estimarPeso('Fresh Air Only Fryers', tabla).categoriaId, 'otros');
  assert.equal(estimarPeso('Stopwatch accessory', tabla).categoriaId, 'otros');
});

test('estimarPeso: primera categoría en orden gana', () => {
  assert.equal(estimarPeso('Smart watch with headphones', tabla).categoriaId, 'audifonos');
});

test('estimarPeso: sin coincidencia usa otros', () => {
  const r = estimarPeso('Zzz gadget', tabla);
  assert.equal(r.categoriaId, 'otros');
  assert.equal(r.pesoLb, 3);
  assert.equal(r.estimado, true);
});

test('estimarPeso: no devuelve referencias a la tabla y tolera entradas inválidas', () => {
  const r = estimarPeso('laptop', tabla);
  r.dims.largoIn = 999;
  assert.equal(tabla.find((c) => c.id === 'laptop').dims.largoIn, 20);
  assert.equal(estimarPeso(undefined, tabla).categoriaId, 'otros');
  assert.equal(estimarPeso('laptop', []).categoriaId, 'otros');
});

test('categorías: streaming sticks y Apple TV no se clasifican como televisor', () => {
  const tabla = config.categorias.tabla.valor;
  for (const t of ['Amazon Fire TV Stick 4K', 'Apple TV 4K 128GB', 'Roku Streaming Stick Plus']) {
    const r = estimarPeso(t, tabla);
    assert.equal(r.categoriaId, 'streaming', t);
    assert.equal(r.pesoLb, 0.5);
  }
  assert.notEqual(estimarPeso('Sanus TV Mount Wall 32-70', tabla).categoriaId, 'tv');
  for (const t of ['Samsung 65" Class Smart TV', 'LG 55 inch OLED TV', 'TCL 4K TV 75']) assert.equal(estimarPeso(t, tabla).categoriaId, 'tv', t);
});
