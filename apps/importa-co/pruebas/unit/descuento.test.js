import { test } from "node:test";
import assert from "node:assert/strict";
import { analizarDescuento, esOfertaDeProducto } from "../../fuentes/comun/descuento.js";
import { resumenDe, itemAOferta } from "../../fuentes/ofertas/dealnews.js";
import { segmentoDe } from "../../compartido/ofertas/segmentos.js";

test("precio anterior explícito", () => {
  const d = analizarDescuento("This DeWalt drill is $99 at Lowe's, down from $179.", 99);
  assert.equal(d.originalUsd, 179);
  assert.equal(d.descuentoPct, 44);
  assert.equal(d.metodo, "precio_anterior");
});

test("porcentaje y ahorro coinciden: usa el menor descuento", () => {
  const d = analizarDescuento("This power bank is 43% off at Amazon. At $24, it's a savings of $19 and the lowest price we could find.", 24);
  assert.equal(d.confirmaciones, 2);
  assert.equal(d.descuentoPct, 43);
  assert.deepEqual(d.senales, ["mejor_precio"]);
});

test("fuentes contradictorias se descartan", () => {
  assert.equal(analizarDescuento("It's 80% off. Now $50, down from $60.", 50), null);
});

test("ignora 'up to' y precios que no coinciden con el título", () => {
  assert.equal(analizarDescuento("Discounts up to 70% off across the store.", 20), null);
  assert.equal(analizarDescuento("Other model is $10, down from $40.", 99), null);
});

test("descarta reacondicionados, cupones y eventos", () => {
  assert.equal(esOfertaDeProducto("Refurb iPad for $99"), false);
  assert.equal(esOfertaDeProducto("Sneakers for $50", "drops to $50 in cart, down from $170"), false);
  assert.equal(esOfertaDeProducto("Pixel 11 for Mint Mobile for $365"), false);
  assert.equal(esOfertaDeProducto("Beats Solo 4 Headphones for $99", "down from $200"), true);
});

test("resumen de DealNews decodifica el atributo title", () => {
  const html = `<img src='x'><div class="snippet summary" title="Now&#x20;&#x24;25,&#x20;down&#x20;from&#x20;&#x24;60.">`;
  assert.match(resumenDe(html), /Now \$25, down from \$60\./);
});

test("item de categoría produce oferta con descuento y segmento", () => {
  const o = itemAOferta({
    titulo: "Lisen Car Charger for $25 + free shipping",
    url: "https://www.dealnews.com/x/1.html",
    descripcion: `<div class="snippet summary" title="At&#x20;Amazon,&#x20;it&#x20;is&#x20;&#x24;25,&#x20;down&#x20;from&#x20;&#x24;60.">`,
    imagen: null,
    publicadoEn: null,
  }, { segmento: "tecnologia" });
  assert.equal(o.descuentoPct, 58);
  assert.equal(o.precioOriginalUsd, 60);
  assert.equal(o.tienda, "Amazon");
  assert.equal(o.segmentoFuente, "tecnologia");
});

test("segmento: prioriza el de la fuente y luego la categoría", () => {
  assert.equal(segmentoDe("camara", "hogar"), "hogar");
  assert.equal(segmentoDe("calzado", null), "moda");
  assert.equal(segmentoDe("otros", null), "otros");
});
