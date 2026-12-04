import { test } from "node:test";
import assert from "node:assert/strict";
import { crearCarrito, resolverLineas, totalCarrito } from "../../web/carrito.js";

function almacenFalso(inicial = null) {
  const datos = new Map(inicial ? [["importa-co:carrito:v1", inicial]] : []);
  return { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v), datos };
}

const CATALOGO = [
  { id: "a", nombre: "A", precioCop: 100000, disponibilidad: "stock", unidades: 2, imagen: null },
  { id: "b", nombre: "B", precioCop: 50000, disponibilidad: "pedido_rapido", diasEntrega: 7, imagen: null },
  { id: "c", nombre: "C", precioCop: 30000, disponibilidad: "stock", unidades: 0, imagen: null },
];

test("agrega, suma cantidades sin pasar del stock y persiste", () => {
  const almacen = almacenFalso();
  const cambios = [];
  const c = crearCarrito({ almacen, alCambiar: (l) => cambios.push(l.length) });
  assert.equal(c.agregar({ tipo: "catalogo", id: "a", cantidad: 1 }, { maximo: 2 }), true);
  c.agregar({ tipo: "catalogo", id: "a", cantidad: 5 }, { maximo: 2 });
  assert.equal(c.lineas()[0].cantidad, 2);
  c.agregar({ tipo: "cotizacion", codigo: "COT-ABC123", nombre: "iPhone", precioUnitarioCop: 5000000, cantidad: 1, url: "https://www.walmart.com/ip/x" });
  assert.equal(c.unidades(), 3);
  assert.deepEqual(cambios, [1, 1, 2]);
  const otro = crearCarrito({ almacen });
  assert.equal(otro.unidades(), 3);
  otro.quitar("c:a");
  assert.equal(otro.unidades(), 1);
});

test("descarta líneas inválidas o manipuladas", () => {
  const c = crearCarrito({ almacen: almacenFalso(JSON.stringify([
    { tipo: "catalogo", id: "a", cantidad: 99 },
    { tipo: "cotizacion", codigo: "COT-1", nombre: "X", precioUnitarioCop: -5, cantidad: 1 },
    { tipo: "otro", id: "z" },
    "basura",
  ])) });
  assert.deepEqual(c.lineas(), [{ tipo: "catalogo", id: "a", cantidad: 6 }]);
  assert.equal(crearCarrito({ almacen: almacenFalso("{no json") }).unidades(), 0);
  assert.equal(crearCarrito({ almacen: null }).agregar({ tipo: "catalogo", id: "a" }), true);
});

test("usa el precio actual del catálogo, ajusta al stock y excluye agotados del total", () => {
  const lineas = resolverLineas([
    { tipo: "catalogo", id: "a", cantidad: 5 },
    { tipo: "catalogo", id: "b", cantidad: 2 },
    { tipo: "catalogo", id: "c", cantidad: 1 },
    { tipo: "catalogo", id: "borrado", cantidad: 1 },
    { tipo: "cotizacion", codigo: "COT-1", nombre: "Q", precioUnitarioCop: 200000, cantidad: 1 },
  ], CATALOGO);
  assert.equal(lineas[0].cantidad, 2);
  assert.equal(lineas[0].subtotalCop, 200000);
  assert.equal(lineas[2].disponible, false);
  assert.equal(lineas[3].disponible, false);
  assert.equal(totalCarrito(lineas), 200000 + 100000 + 200000);
});
