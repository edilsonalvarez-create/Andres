import { test } from "node:test";
import assert from "node:assert/strict";
import { filtrarCatalogo, leerFiltros, filtrosAParams, categoriasDe, relacionados, normalizarTexto, slug } from "../../compartido/catalogo/filtros.js";

const P = [
  { id: "a", nombre: "Perfume CK One 100 ml", marca: "Calvin Klein", categoria: "Perfumes", precioCop: 320000, disponibilidad: "stock", unidades: 3, caracteristicas: [{ nombre: "Tamaño", valor: "100 ml" }] },
  { id: "b", nombre: "Tenis running", marca: "Nike", categoria: "Calzado", precioCop: 420000, disponibilidad: "pedido_rapido", diasEntrega: 7, caracteristicas: [{ nombre: "Color", valor: "Azul" }] },
  { id: "c", nombre: "Jabón facial", marca: "CeraVe", categoria: "Cuidado personal", precioCop: 65000, disponibilidad: "stock", unidades: 0 },
  { id: "d", nombre: "Tenis casuales", marca: "Nike", categoria: "Calzado", precioCop: 380000, disponibilidad: "stock", unidades: 2 },
];

test("normaliza texto sin tildes y genera slugs", () => {
  assert.equal(normalizarTexto("  Jabón   FACIAL "), "jabon facial");
  assert.equal(slug("Cuidado personal"), "cuidado-personal");
});

test("busca por nombre, marca y características sin tildes; nombre pesa más", () => {
  assert.deepEqual(filtrarCatalogo(P, { q: "jabon" }).productos.map((p) => p.id), ["c"]);
  assert.deepEqual(filtrarCatalogo(P, { q: "azul" }).productos.map((p) => p.id), ["b"]);
  assert.deepEqual(filtrarCatalogo(P, { q: "nike tenis" }).productos.map((p) => p.id), ["b", "d"]);
  assert.deepEqual(filtrarCatalogo(P, { q: "inexistente" }).productos, []);
});

test("relevancia deja los agotados al final y respeta el orden por precio", () => {
  assert.equal(filtrarCatalogo(P, {}).productos.at(-1).id, "c");
  assert.deepEqual(filtrarCatalogo(P, { orden: "menor_precio" }).productos.map((p) => p.id), ["a", "d", "b", "c"]);
  assert.deepEqual(filtrarCatalogo(P, { orden: "mayor_precio" }).productos.map((p) => p.id), ["b", "d", "a", "c"]);
});

test("filtra por categoría, disponibilidad y rango; facetas ignoran su propio filtro", () => {
  const r = filtrarCatalogo(P, { categoria: "calzado", disponibilidad: "stock" });
  assert.deepEqual(r.productos.map((p) => p.id), ["d"]);
  assert.deepEqual(r.facetas.categorias, { calzado: 1, perfumes: 1 });
  assert.deepEqual(r.facetas.disponibilidad, { stock: 1, pedido_rapido: 1 });
  assert.deepEqual(filtrarCatalogo(P, { min: 300000, max: 400000 }).productos.map((p) => p.id), ["a", "d"]);
});

test("leerFiltros valida valores y filtrosAParams es su inverso", () => {
  const f = leerFiltros(new URLSearchParams("q=tenis&cat=calzado&disp=xxx&min=500&max=100&orden=raro"));
  assert.deepEqual(f, { q: "tenis", categoria: "calzado", disponibilidad: null, min: 100, max: 500, orden: "relevancia", ofertas: false });
  assert.deepEqual(leerFiltros(new URLSearchParams(filtrosAParams(f))), f);
  assert.equal(leerFiltros(new URLSearchParams("min=-3&max=abc")).min, null);
});

test("categorías con conteo y productos relacionados por categoría y marca", () => {
  assert.deepEqual(categoriasDe(P).map((c) => [c.id, c.cantidad]), [["calzado", 2], ["cuidado-personal", 1], ["perfumes", 1]]);
  assert.deepEqual(relacionados(P, P[1]).map((p) => p.id), ["d", "a"]);
});

test("leerRuta interpreta las rutas de la tienda y las heredadas", async () => {
  const { leerRuta } = await import("../../compartido/catalogo/filtros.js");
  assert.equal(leerRuta("").vista, "inicio");
  assert.equal(leerRuta("#/").vista, "inicio");
  assert.equal(leerRuta("#disponibles").vista, "buscar");
  assert.equal(leerRuta("#cotizar").vista, "cotizar");
  assert.equal(leerRuta("#/buscar?q=tenis&cat=calzado").params.get("cat"), "calzado");
  assert.deepEqual(leerRuta("#/producto/ejemplo%20x"), { vista: "producto", id: "ejemplo x" });
  assert.equal(leerRuta("#/producto/%E0%A4%A").vista, "inicio");
  assert.equal(leerRuta("#/otra").vista, "inicio");
  assert.equal(leerRuta("#contenido").vista, null);
  assert.ok(slug("日本").length > 2);
  assert.notEqual(slug("日本"), slug("中国"));
});

test("ofertas: descuento calculado, filtro of=1 y ruta del carrito", async () => {
  const { descuentoPct, leerRuta } = await import("../../compartido/catalogo/filtros.js");
  const items = [{ ...P[0], precioAnteriorCop: 400000 }, P[1], { ...P[3], precioAnteriorCop: 300000 }];
  assert.equal(descuentoPct(items[0]), 20);
  assert.equal(descuentoPct(items[1]), 0);
  assert.equal(descuentoPct(items[2]), 0);
  assert.deepEqual(filtrarCatalogo(items, leerFiltros(new URLSearchParams("of=1"))).productos.map((p) => p.id), ["a"]);
  assert.equal(filtrosAParams({ ...leerFiltros({}), ofertas: true }), "of=1");
  assert.equal(leerRuta("#/carrito").vista, "carrito");
});
