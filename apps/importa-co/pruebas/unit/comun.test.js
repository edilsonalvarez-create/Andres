import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { obtenerConTiempo, obtenerTexto, obtenerJson } from "../../fuentes/comun/http.js";
import { parsearRss, decodificarEntidades } from "../../fuentes/comun/rss.js";
import { aOferta, extraerPrecio, estimarPesoLocal } from "../../fuentes/comun/normalizar.js";
import { deduplicar, normalizarUrl, normalizarTituloLocal } from "../../fuentes/comun/dedupe.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const CATS = [
  { id: "audifonos", palabras: ["headphones", "earbuds"], pesoLb: 1, dims: { largoIn: 8, anchoIn: 7, altoIn: 4 } },
  { id: "consola", palabras: ["instant pot"], pesoLb: 10, dims: { largoIn: 1, anchoIn: 1, altoIn: 1 } },
  { id: "otros", palabras: [], pesoLb: 3, dims: { largoIn: 12, anchoIn: 10, altoIn: 6 } },
];

test("http: timeout aborta con AbortController", async () => {
  const fetchLento = (url, { signal }) =>
    new Promise((_, rej) => signal.addEventListener("abort", () => rej(new DOMException("abortado", "AbortError"))));
  await assert.rejects(obtenerConTiempo("https://x.test/", { fetch: fetchLento, timeoutMs: 20 }), /Tiempo de espera/);
});

test("http: respuesta correcta, señal externa y errores HTTP", async () => {
  const ok = async () => ({ ok: true, status: 200, text: async () => "hola", json: async () => ({ a: 1 }) });
  assert.equal(await obtenerTexto("https://x.test/", { fetch: ok }), "hola");
  assert.deepEqual(await obtenerJson("https://x.test/", { fetch: ok }), { a: 1 });
  const malo = async () => ({ ok: false, status: 503 });
  await assert.rejects(obtenerTexto("https://x.test/p?clave=secreta", { fetch: malo }), (e) => /503/.test(e.message) && !/secreta/.test(e.message));
  const ctl = new AbortController();
  const espera = (u, { signal }) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("externo"))));
  const p = obtenerConTiempo("https://x.test/", { fetch: espera, signal: ctl.signal, timeoutMs: 5000 });
  ctl.abort();
  await assert.rejects(p, /externo/);
  await assert.rejects(obtenerConTiempo("https://x.test/", {}), /fetch/);
});

test("rss: RSS 2.0 con CDATA y entidades", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Canal</title>
  <item><title><![CDATA[Sony & Co <XM5> $279.99]]></title><link>https://a.test/x?a=1&amp;b=2</link>
  <description>Precio &lt;b&gt;$20&lt;/b&gt; &quot;oferta&quot; it&#39;s &#233; &#x41; &amp;amp;</description>
  <pubDate>Wed, 03 Dec 2026 12:00:00 GMT</pubDate><category>Tech</category></item>
  <item><title>Segundo</title><link>https://a.test/y</link><description><![CDATA[<p>html &amp; más</p>]]></description></item>
  </channel></rss>`;
  const r = parsearRss(xml);
  assert.equal(r.length, 2);
  assert.equal(r[0].titulo, "Sony & Co <XM5> $279.99");
  assert.equal(r[0].url, "https://a.test/x?a=1&b=2");
  assert.equal(r[0].descripcion, `Precio <b>$20</b> "oferta" it's é A &amp;`);
  assert.equal(r[0].publicadoEn, "2026-12-03T12:00:00.000Z");
  assert.equal(r[0].categoria, "Tech");
  assert.equal(r[1].descripcion, "<p>html &amp; más</p>");
  assert.equal(r[1].publicadoEn, null);
});

test("rss: Atom y entrada vacía/inválida", () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">Oferta &amp; más</title>
  <link rel="self" href="https://a.test/self"/><link rel="alternate" href="https://a.test/alt"/>
  <summary>Resumen $9.99</summary><updated>2026-12-03T10:00:00Z</updated><category term="Hogar"/></entry></feed>`;
  const r = parsearRss(xml);
  assert.equal(r.length, 1);
  assert.equal(r[0].titulo, "Oferta & más");
  assert.equal(r[0].url, "https://a.test/alt");
  assert.equal(r[0].descripcion, "Resumen $9.99");
  assert.equal(r[0].categoria, "Hogar");
  assert.equal(r[0].publicadoEn, "2026-12-03T10:00:00.000Z");
  assert.deepEqual(parsearRss(""), []);
  assert.deepEqual(parsearRss(null), []);
  assert.equal(decodificarEntidades("&desconocida; &#99999999;"), "&desconocida; &#99999999;");
});

test("normalizar: extraerPrecio y aOferta", () => {
  assert.equal(extraerPrecio("Now $1,299.50 shipped"), 1299.5);
  assert.equal(extraerPrecio("only $ 25"), 25);
  assert.equal(extraerPrecio("sin precio"), null);
  const ctx = { fuente: "slickdeals", origen: "real", consultadoEn: "2026-12-03T14:05:00.000Z", categorias: CATS };
  const o = aOferta({ titulo: "  Sony   Headphones ", precioUsd: "279.99", precioOriginalUsd: 399.99, url: "https://www.slickdeals.net/f/1?utm_source=x" }, ctx);
  assert.match(o.id, /^slickdeals:[0-9a-f]{8}$/);
  assert.equal(o.titulo, "Sony Headphones");
  assert.equal(o.precioUsd, 279.99);
  assert.equal(o.envioUsaUsd, 0);
  assert.equal(o.origen, "real");
  assert.equal(o.peso.categoriaId, "audifonos");
  assert.equal(o.peso.estimado, true);
  const mismo = aOferta({ titulo: "x", precioUsd: 1, url: "https://slickdeals.net/f/1/" }, ctx);
  assert.equal(mismo.id, o.id);
  assert.equal(aOferta({ titulo: "x", precioUsd: 0, url: "https://a.test" }, ctx), null);
  assert.equal(aOferta({ titulo: "x", precioUsd: "abc", url: "https://a.test" }, ctx), null);
  assert.equal(aOferta({ titulo: "x", precioUsd: 5 }, ctx), null);
  const d = aOferta({ titulo: "Vacuum", precioUsd: 5, url: "https://a.test/d" }, { ...ctx, fuente: "dealnews", atribucion: "Ofertas vía DealNews" });
  assert.equal(d.atribucion, "Ofertas vía DealNews");
  assert.equal(d.peso.categoriaId, "otros");
  assert.equal(aOferta({ titulo: "Instant Pot Duo", precioUsd: 5, url: "https://a.test/e" }, ctx).peso.categoriaId, "consola");
});

test("dedupe: normalizarUrl", () => {
  assert.equal(normalizarUrl("HTTPS://WWW.Ejemplo.com/a/b/?utm_source=x&ref=y&id=3#frag"), "ejemplo.com/a/b?id=3");
  assert.equal(normalizarUrl("http://ejemplo.com/a/"), normalizarUrl("https://www.ejemplo.com/a"));
  assert.equal(normalizarUrl("no es url"), "no es url");
});

test("dedupe: conserva menor precio, empate la primera, por url o título", () => {
  const o = (id, titulo, url, precioUsd) => ({ id, titulo, url, precioUsd });
  const r = deduplicar([
    o("a", "Sony XM5", "https://x.test/1?utm_campaign=a", 300),
    o("b", "Otro", "https://www.x.test/1/", 250),
    o("c", "sony xm5!", "https://y.test/9", 280),
    o("d", "Único", "https://z.test/1", 10),
    o("e", "Empate", "https://w.test/1", 50),
    o("f", "EMPATE", "https://w2.test/1", 50),
  ]);
  assert.deepEqual(r.map((x) => x.id), ["b", "d", "e"]);
  assert.deepEqual(deduplicar(null), []);
});

test("cache: TTL en memoria y archivo, crea directorio", () => {
  const base = mkdtempSync(join(tmpdir(), "importa-cache-"));
  try {
    const dir = join(base, "no", "existe");
    let t = 1_000_000;
    const c = crearCache({ dir, ttlMs: 1000, ahora: () => t });
    assert.equal(c.leer("k"), null);
    c.escribir("ofertas:x/../y", { a: 1 });
    assert.ok(existsSync(dir));
    const l = c.leer("ofertas:x/../y");
    assert.deepEqual(l.datos, { a: 1 });
    assert.equal(l.vigente, true);
    t += 1500;
    assert.equal(c.leer("ofertas:x/../y").vigente, false);
    assert.equal(c.leer("ofertas:x/../y", 5000).vigente, true);
    const c2 = crearCache({ dir, ttlMs: 1000, ahora: () => t });
    assert.deepEqual(c2.leer("ofertas:x/../y").datos, { a: 1 });
    c.escribir("simple", [1]);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "simple.json"), "utf8")).datos, [1]);
    assert.deepEqual(crearCache({ ttlMs: 10 }).leer("z"), null);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("dedupe: normalizarTituloLocal delega en compartido y conserva el comportamiento", () => {
  assert.equal(normalizarTituloLocal("  Café  AUDÍFONOS!! 2x "), "cafe audifonos 2x");
  assert.equal(normalizarTituloLocal(null), "");
  assert.equal(normalizarTituloLocal(42), "42");
  assert.equal(estimarPesoLocal("x", []), null);
  assert.equal(estimarPesoLocal("x", undefined), null);
});
