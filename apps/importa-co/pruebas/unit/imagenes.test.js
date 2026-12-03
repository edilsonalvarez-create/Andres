import { test } from "node:test";
import assert from "node:assert/strict";
import { parsearRss } from "../../fuentes/comun/rss.js";
import { aOferta } from "../../fuentes/comun/normalizar.js";

const item = (interior) => `<rss><channel><item><title>Producto $10</title><link>https://x.com/a</link>${interior}</item></channel></rss>`;

test("RSS: imagen desde media:content, media:thumbnail y enclosure", () => {
  assert.equal(parsearRss(item('<media:content url="https://i.com/a.jpg" medium="image"/>'))[0].imagen, "https://i.com/a.jpg");
  assert.equal(parsearRss(item('<media:thumbnail url="https://i.com/t.jpg"/>'))[0].imagen, "https://i.com/t.jpg");
  assert.equal(parsearRss(item('<enclosure url="https://i.com/e.png" type="image/png"/>'))[0].imagen, "https://i.com/e.png");
  assert.equal(parsearRss(item('<enclosure url="https://i.com/e.mp3" type="audio/mpeg"/>'))[0].imagen, null);
});

test("RSS: imagen desde <img> en la descripcion escapada o CDATA", () => {
  assert.equal(parsearRss(item('<description>&lt;img src="https://i.com/d.jpg" /&gt; texto</description>'))[0].imagen, "https://i.com/d.jpg");
  assert.equal(parsearRss(item('<description><![CDATA[<p><img alt="x" src="https://i.com/c.jpg"></p>]]></description>'))[0].imagen, "https://i.com/c.jpg");
  assert.equal(parsearRss(item("<description>sin imagen</description>"))[0].imagen, null);
});

test("aOferta solo acepta imagenes https", () => {
  const base = { titulo: "X", precioUsd: 5, url: "https://x.com/a" };
  assert.equal(aOferta({ ...base, imagen: "https://i.com/a.jpg" }, { fuente: "f" }).imagen, "https://i.com/a.jpg");
  assert.equal(aOferta({ ...base, imagen: "http://i.com/a.jpg" }, { fuente: "f" }).imagen, null);
  assert.equal(aOferta({ ...base, imagen: "javascript:alert(1)" }, { fuente: "f" }).imagen, null);
});
