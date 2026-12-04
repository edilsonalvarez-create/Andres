import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { resolverValores } from "../../compartido/parametros/parametros.js";
import { calcularCosto } from "../../compartido/motor/costos.js";
import { codigoCotizacion, enlaceWhatsapp, extraerUrl, nombreDesdeUrl } from "../../compartido/cotizacion/cotizacion.js";
import { cotizarProducto } from "../../compartido/cotizacion/precio.js";
import { extraerProducto, tiendaPermitida, nombreTienda, productoDeLink } from "../../fuentes/cotizacion/producto.js";
import { normalizarCatalogo, catalogo } from "../../servidor/rutas/catalogo.js";
import { whatsappValido, tienda } from "../../servidor/rutas/tienda.js";
import { productoCotizacion } from "../../servidor/rutas/cotizacion.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const RAIZ = join(import.meta.dirname, "..", "..");
const valores = resolverValores(JSON.parse(readFileSync(join(RAIZ, "config", "parametros.default.json"), "utf8")));
const fx = (n) => readFileSync(join(RAIZ, "pruebas", "fixtures", "cotizacion", n), "utf8");

test("cotizarProducto: precio redondeado hacia arriba que cumple el margen configurado", () => {
  const c = cotizarProducto({ precioUsd: 99, pesoLbUnidad: 6, trm: 3468.37 }, valores);
  assert.equal(c.valido, true);
  assert.equal(c.precioUnitarioCop % valores.cotizador.redondeoCop, 0);
  assert.ok(c.margenPct >= valores.cotizador.margenPct);
  const sinRedondeo = calcularCosto({ precioUsd: 99, cantidad: 1, pesoLb: 6, trm: 3468.37, precioVentaCop: c.precioUnitarioCop - valores.cotizador.redondeoCop, canal: valores.cotizador.canal }, valores);
  assert.ok(sinRedondeo.margenPct < valores.cotizador.margenPct);
  assert.deepEqual(c.diasEntrega, { min: valores.cotizador.diasEntregaMin, max: valores.cotizador.diasEntregaMax });
});

test("cotizarProducto: la cantidad multiplica el peso y el total; datos invalidos no cotizan", () => {
  const uno = cotizarProducto({ precioUsd: 25, cantidad: 1, pesoLbUnidad: 1, trm: 3468.37 }, valores);
  const dos = cotizarProducto({ precioUsd: 25, cantidad: 2, pesoLbUnidad: 1, trm: 3468.37 }, valores);
  assert.equal(dos.totalCop, dos.precioUnitarioCop * 2);
  assert.ok(dos.precioUnitarioCop <= uno.precioUnitarioCop);
  assert.equal(cotizarProducto({ precioUsd: -1, pesoLbUnidad: 1, trm: 3468.37 }, valores).valido, false);
  assert.equal(cotizarProducto({ precioUsd: 10, pesoLbUnidad: 1, trm: null }, valores).valido, false);
});

test("codigoCotizacion y enlaceWhatsapp", () => {
  assert.match(codigoCotizacion(), /^COT-[A-Z2-9]{6}$/);
  assert.equal(enlaceWhatsapp("+57 300 123 4567", "Hola & listo"), "https://wa.me/573001234567?text=Hola%20%26%20listo");
});

test("extraerProducto lee JSON-LD con @graph, metas de producto y rechaza precios que no son USD", () => {
  const a = extraerProducto(fx("jsonld.html"), "https://www.target.com/p/x");
  assert.deepEqual([a.titulo, a.precioUsd, a.imagen, a.tienda], ["CeraVe Hydrating Facial Cleanser 16 oz", 15.97, "https://cdn.tienda.com/cerave.jpg", "Target"]);
  const b = extraerProducto(fx("metas.html"), "https://www.nike.com/t/air-max-90");
  assert.deepEqual([b.titulo, b.precioUsd, b.imagen], ["Nike Air Max 90 Men's Shoes", 130, "https://static.nike.com/a/images/airmax90.png"]);
  const c = extraerProducto(fx("sin-precio.html"), "https://www.amazon.com/dp/B0D1");
  assert.equal(c.precioUsd, null);
  assert.equal(c.titulo, "Producto en pesos");
  assert.equal(c.tienda, "Amazon");
});

test("tiendaPermitida: solo https de tiendas conocidas", () => {
  assert.equal(tiendaPermitida("https://www.amazon.com/dp/B0D1"), true);
  assert.equal(tiendaPermitida("https://a.co/d/abc"), true);
  assert.equal(tiendaPermitida("http://www.amazon.com/dp/B0D1"), false);
  assert.equal(tiendaPermitida("https://amazon.com.evil.net/"), false);
  assert.equal(tiendaPermitida("https://10.0.0.1/"), false);
  assert.equal(nombreTienda("https://a.co/d/abc"), "Amazon");
});

test("productoDeLink sigue redirecciones de enlaces cortos solo hacia tiendas permitidas", async () => {
  const fetch = async (u) => {
    if (u.startsWith("https://a.co/")) return new Response("", { status: 301, headers: { location: "https://www.amazon.com/dp/B0D1" } });
    if (u.startsWith("https://amzn.to/")) return new Response("", { status: 302, headers: { location: "http://169.254.169.254/" } });
    return new Response(fx("jsonld.html"), { status: 200, headers: { "content-type": "text/html" } });
  };
  const p = await productoDeLink("https://a.co/d/abc", { fetch });
  assert.equal(p.url, "https://www.amazon.com/dp/B0D1");
  assert.equal(p.precioUsd, 15.97);
  assert.equal(await productoDeLink("https://amzn.to/x", { fetch }), null);
});

test("ruta de cotizacion: valida tienda, informa tienda caida y usa cache", async () => {
  let n = 0;
  const app = {
    env: {},
    cache: crearCache({ dir: mkdtempSync(join(tmpdir(), "cot-")) }),
    conLimite: (fn) => fn(),
    fetch: async () => { n++; return new Response(fx("metas.html"), { status: 200, headers: { "content-type": "text/html" } }); },
  };
  assert.equal((await productoCotizacion(app, new URLSearchParams({ url: "https://evil.com/x" }))).cuerpo.motivo, "tienda_no_soportada");
  const url = "https://www.nike.com/t/air-max-90";
  const r1 = await productoCotizacion(app, new URLSearchParams({ url }));
  await productoCotizacion(app, new URLSearchParams({ url }));
  assert.equal(r1.cuerpo.precioUsd, 130);
  assert.equal(n, 1);
  const caida = await productoCotizacion({ ...app, fetch: async () => new Response("", { status: 503 }) }, new URLSearchParams({ url: "https://www.walmart.com/ip/1" }));
  assert.equal(caida.cuerpo.motivo, "tienda_no_responde");
});

test("normalizarCatalogo descarta productos invalidos, duplicados, inactivos e imagenes inseguras", () => {
  const items = normalizarCatalogo({ productos: [
    { id: "a", nombre: "Jabón", precioCop: 65000, imagen: "/catalogo/jabon.jpg", disponibilidad: "stock", unidades: 3 },
    { id: "a", nombre: "Duplicado", precioCop: 1 },
    { id: "b", nombre: "Sin precio" },
    { id: "c", nombre: "Inactivo", precioCop: 10, activo: false },
    { id: "d", nombre: "Tenis", precioCop: 420000, imagen: "javascript:alert(1)", disponibilidad: "pedido_rapido", diasEntrega: 7 },
    { id: "e", nombre: "Ruta rara", precioCop: 5, imagen: "/catalogo/../config/x.jpg" },
  ] });
  assert.deepEqual(items.map((p) => p.id), ["a", "d", "e"]);
  assert.equal(items[0].imagen, "/catalogo/jabon.jpg");
  assert.equal(items[1].imagen, null);
  assert.equal(items[1].diasEntrega, 7);
  assert.equal(items[2].imagen, null);
});

test("normalizarCatalogo admite caracteristicas, marca y varias imagenes seguras", () => {
  const [p] = normalizarCatalogo({ productos: [{
    id: "x", nombre: "Perfume", marca: "Marca", precioCop: 300000, imagen: "/catalogo/p1.jpg",
    imagenes: ["/catalogo/p2.webp", "javascript:alert(1)", "/catalogo/p1.jpg", "https://cdn.example.com/p3.jpg"],
    caracteristicas: [{ nombre: "Tamaño", valor: "100 ml" }, "Original con factura", { nombre: "Vacía" }, 7],
  }] });
  assert.equal(p.marca, "Marca");
  assert.deepEqual(p.imagenes, ["/catalogo/p1.jpg", "/catalogo/p2.webp", "https://cdn.example.com/p3.jpg"]);
  assert.equal(p.imagen, "/catalogo/p1.jpg");
  assert.deepEqual(p.caracteristicas, [{ nombre: "Tamaño", valor: "100 ml" }, { nombre: null, valor: "Original con factura" }]);
});

test("ruta de catalogo lee el archivo configurado y tolera su ausencia", async () => {
  const dir = mkdtempSync(join(tmpdir(), "catalogo-"));
  const ruta = join(dir, "catalogo.json");
  writeFileSync(ruta, JSON.stringify([{ id: "x", nombre: "Perfume", precioCop: 250000 }]));
  assert.equal((await catalogo({ env: { IMPORTA_CATALOGO: ruta } })).cuerpo.productos[0].nombre, "Perfume");
  assert.equal((await catalogo({ env: { IMPORTA_CATALOGO: join(dir, "no.json") } })).cuerpo.motivo, "sin_catalogo");
});

test("tienda expone solo un WhatsApp valido", () => {
  assert.equal(whatsappValido("+57 (300) 123-4567"), "573001234567");
  assert.equal(whatsappValido("abc"), null);
  assert.deepEqual(tienda({ env: { VENDEDOR_WHATSAPP: "573001234567", TIENDA_NOMBRE: "Mi Tienda" } }).cuerpo, { nombre: "Mi Tienda", whatsapp: "573001234567", leerFotos: false });
  assert.equal(tienda({ env: { ANTHROPIC_API_KEY: "x" } }).cuerpo.leerFotos, true);
  assert.equal(tienda({ env: { ANTHROPIC_API_KEY: "x", IMPORTA_SIN_RED: "1" } }).cuerpo.leerFotos, false);
  assert.equal(tienda({ env: {} }).cuerpo.whatsapp, "573150667885");
  assert.equal(tienda({ env: {} }).cuerpo.nombre, "importa-co");
});

test("extraerProducto: Amazon toma el precio del bloque principal, la foto grande y limpia el titulo", () => {
  const p = extraerProducto(fx("amazon.html"), "https://www.amazon.com/dp/B01MSSDEPK");
  assert.deepEqual([p.titulo, p.precioUsd, p.imagen], ["CeraVe Hydrating Cleanser with Hyaluronic Acid, 16oz", 15.97, "https://m.media-amazon.com/images/I/71yLpoFs0hL._SL1500_.jpg"]);
});

test("extraerProducto: pagina anti-robots se marca como bloqueada", () => {
  const p = extraerProducto("<html><head><title>Robot or human?</title></head></html>", "https://www.walmart.com/blocked?x=1");
  assert.equal(p.bloqueado, true);
  assert.equal(p.titulo, null);
});

test("extraerUrl: toma el link de un texto compartido, agrega https y quita puntuacion final", () => {
  assert.equal(extraerUrl("CeraVe Hydrating Facial Cleanser https://a.co/d/6x2Yh1Z"), "https://a.co/d/6x2Yh1Z");
  assert.equal(extraerUrl("Mira esto en Amazon:\nhttps://www.amazon.com/dp/B01MSSDEPK)."), "https://www.amazon.com/dp/B01MSSDEPK");
  assert.equal(extraerUrl("www.amazon.com/dp/B01MSSDEPK"), "https://www.amazon.com/dp/B01MSSDEPK");
  assert.equal(extraerUrl("amazon.com/dp/B01MSSDEPK"), "https://amazon.com/dp/B01MSSDEPK");
  assert.equal(extraerUrl("http://www.nike.com/t/air-max-90"), "https://www.nike.com/t/air-max-90");
  assert.equal(extraerUrl("tenis nike talla 42"), null);
  assert.equal(extraerUrl(""), null);
});

test("ruta de cotizacion acepta texto compartido y links sin https", async () => {
  const app = {
    env: {},
    cache: crearCache({ dir: mkdtempSync(join(tmpdir(), "cot-")) }),
    conLimite: (fn) => fn(),
    fetch: async () => new Response(fx("metas.html"), { status: 200, headers: { "content-type": "text/html" } }),
  };
  const r = await productoCotizacion(app, new URLSearchParams({ url: "Mira estos tenis www.nike.com/t/air-max-90" }));
  assert.equal(r.cuerpo.motivo, undefined);
  assert.equal(r.cuerpo.precioUsd, 130);
  assert.equal((await productoCotizacion(app, new URLSearchParams({ url: "sin link" }))).cuerpo.motivo, "url_invalida");
});

test("nombreDesdeUrl saca el nombre del producto del link de las tiendas", () => {
  assert.equal(nombreDesdeUrl("https://www.walmart.com/ip/Verizon-iPhone-17-Pro-Max-256GB-Cosmic-Orange/123456789?classType=VARIANT"), "Verizon iPhone 17 Pro Max 256GB Cosmic Orange");
  assert.equal(nombreDesdeUrl("https://www.amazon.com/CeraVe-Hydrating-Facial-Cleanser-Fragrance/dp/B01MSSDEPK"), "CeraVe Hydrating Facial Cleanser Fragrance");
  assert.equal(nombreDesdeUrl("https://www.target.com/p/stanley-40oz-quencher-tumbler/-/A-87654321"), "stanley 40oz quencher tumbler");
  assert.equal(nombreDesdeUrl("https://www.bestbuy.com/site/apple-airpods-pro-2/6447382.p?skuId=6447382"), "apple airpods pro 2");
  assert.equal(nombreDesdeUrl("https://a.co/d/6x2Yh1Z"), null);
  assert.equal(nombreDesdeUrl("https://www.amazon.com/dp/B01MSSDEPK"), null);
  assert.equal(nombreDesdeUrl("no es url"), null);
});
