import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import slickdeals from "../../fuentes/ofertas/slickdeals.js";
import dealnews from "../../fuentes/ofertas/dealnews.js";
import bestbuy from "../../fuentes/ofertas/bestbuy.js";
import ebay from "../../fuentes/ofertas/ebay.js";

const aqui = dirname(fileURLToPath(import.meta.url));
const fx = (n) => readFileSync(join(aqui, "../fixtures/ofertas", n), "utf8");
const config = JSON.parse(readFileSync(join(aqui, "../../config/parametros.default.json"), "utf8"));
const categorias = { tabla: config.categorias.tabla.valor };
const CONSULTADO = "2026-12-03T14:05:00.000Z";

function respuesta(cuerpo, { status = 200 } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)),
    json: async () => (typeof cuerpo === "string" ? JSON.parse(cuerpo) : cuerpo),
  };
}

function ctxCon(fetch, env = {}) {
  return { fetch, env, signal: undefined, valores: { categorias }, consultadoEn: CONSULTADO };
}

function validarOferta(o, fuente) {
  assert.match(o.id, new RegExp(`^${fuente}:[0-9a-f]{8}$`));
  assert.ok(o.precioUsd > 0);
  assert.equal(o.fuente, fuente);
  assert.equal(o.origen, "real");
  assert.equal(o.consultadoEn, CONSULTADO);
  assert.ok(o.url.startsWith("http"));
}

test("slickdeals: parsea el fixture RSS y descarta ítems sin precio", async () => {
  const urls = [];
  const ofertas = await slickdeals.obtener(ctxCon(async (u) => (urls.push(u), respuesta(fx("slickdeals.xml")))));
  assert.match(urls[0], /^https:\/\/slickdeals\.net\/newsearch\.php\?.*rss=1/);
  assert.equal(ofertas.length, 3);
  ofertas.forEach((o) => validarOferta(o, "slickdeals"));
  const sony = ofertas[0];
  assert.equal(sony.precioUsd, 279.99);
  assert.equal(sony.precioOriginalUsd, 399.99);
  assert.equal(sony.tienda, "Amazon");
  assert.equal(sony.peso.categoriaId, "audifonos");
  assert.equal(ofertas[1].precioUsd, 1049);
  assert.equal(ofertas[1].tienda, "Best Buy");
  assert.equal(ofertas[2].precioUsd, 249);
  assert.ok(!ofertas.some((o) => /Free Sample/.test(o.titulo)));
});

test("slickdeals: configurada siempre true", () => {
  assert.equal(slickdeals.configurada({}), true);
  assert.equal(slickdeals.tipo, "ofertas");
});

test("dealnews: parsea el fixture, atribución y precio original", async () => {
  const ofertas = await dealnews.obtener(ctxCon(async () => respuesta(fx("dealnews.xml"))));
  assert.equal(ofertas.length, 2);
  ofertas.forEach((o) => {
    validarOferta(o, "dealnews");
    assert.match(o.atribucion, /DealNews/);
  });
  assert.equal(ofertas[0].precioUsd, 199.99);
  assert.equal(ofertas[0].precioOriginalUsd, 349.99);
  assert.equal(ofertas[1].precioUsd, 64.97);
  assert.equal(dealnews.configurada({}), true);
});

test("bestbuy: configurada depende de BESTBUY_API_KEY", () => {
  assert.equal(bestbuy.configurada({}), false);
  assert.equal(bestbuy.configurada({ BESTBUY_API_KEY: "" }), false);
  assert.equal(bestbuy.configurada({ BESTBUY_API_KEY: "abc" }), true);
  assert.deepEqual(bestbuy.variables, ["BESTBUY_API_KEY"]);
});

test("bestbuy: parsea el fixture, usa peso y dimensiones si vienen", async () => {
  const urls = [];
  const ofertas = await bestbuy.obtener(
    ctxCon(async (u) => (urls.push(u), respuesta(fx("bestbuy.json"))), { BESTBUY_API_KEY: "clave-prueba" }),
  );
  assert.match(urls[0], /^https:\/\/api\.bestbuy\.com\/v1\/products\(onSale=true\)\?apiKey=clave-prueba&format=json/);
  assert.equal(ofertas.length, 2);
  ofertas.forEach((o) => validarOferta(o, "bestbuy"));
  const [audifonos, tv] = ofertas;
  assert.equal(audifonos.precioUsd, 299.99);
  assert.equal(audifonos.precioOriginalUsd, 399.99);
  assert.equal(audifonos.tienda, "Best Buy");
  assert.deepEqual(audifonos.peso, {
    categoriaId: "audifonos",
    pesoLb: 1.6,
    dims: { largoIn: 7.5, anchoIn: 3.2, altoIn: 9.1 },
    estimado: false,
  });
  assert.equal(tv.peso.pesoLb, 62);
  assert.equal(tv.peso.estimado, true);
  assert.ok(tv.peso.dims.largoIn > 0);
});

test("bestbuy: sin clave lanza error controlado", async () => {
  await assert.rejects(() => bestbuy.obtener(ctxCon(async () => respuesta({}))), /BESTBUY_API_KEY/);
});

test("bestbuy: error HTTP lanza error sin filtrar la clave", async () => {
  await assert.rejects(
    () => bestbuy.obtener(ctxCon(async () => respuesta({}, { status: 403 }), { BESTBUY_API_KEY: "secreta-123" })),
    (e) => /HTTP 403/.test(e.message) && !e.message.includes("secreta-123"),
  );
});

test("ebay: configurada exige ambas variables", () => {
  assert.equal(ebay.configurada({}), false);
  assert.equal(ebay.configurada({ EBAY_CLIENT_ID: "a" }), false);
  assert.equal(ebay.configurada({ EBAY_CLIENT_SECRET: "b" }), false);
  assert.equal(ebay.configurada({ EBAY_CLIENT_ID: "a", EBAY_CLIENT_SECRET: "b" }), true);
});

test("ebay: OAuth y búsqueda con el fixture, solo precios USD", async () => {
  const llamadas = [];
  const fetch = async (url, init = {}) => {
    llamadas.push({ url, init });
    if (url.startsWith("https://api.ebay.com/identity/v1/oauth2/token")) return respuesta(fx("ebay-token.json"));
    return respuesta(fx("ebay.json"));
  };
  const ofertas = await ebay.obtener(ctxCon(fetch, { EBAY_CLIENT_ID: "id", EBAY_CLIENT_SECRET: "sec" }));
  assert.equal(llamadas.length, 2);
  const [token, busqueda] = llamadas;
  assert.equal(token.init.method, "POST");
  assert.equal(token.init.headers.Authorization, `Basic ${Buffer.from("id:sec").toString("base64")}`);
  assert.match(token.init.body, /grant_type=client_credentials/);
  assert.ok(token.init.body.includes(encodeURIComponent("https://api.ebay.com/oauth/api_scope")));
  assert.match(busqueda.url, /^https:\/\/api\.ebay\.com\/buy\/browse\/v1\/item_summary\/search\?q=/);
  assert.equal(busqueda.init.headers["X-EBAY-C-MARKETPLACE-ID"], "EBAY_US");
  assert.match(busqueda.init.headers.Authorization, /^Bearer v\^1\.1#fixture/);
  assert.equal(ofertas.length, 2);
  ofertas.forEach((o) => validarOferta(o, "ebay"));
  assert.equal(ofertas[0].precioUsd, 279);
  assert.equal(ofertas[0].precioOriginalUsd, 349);
  assert.equal(ofertas[0].envioUsaUsd, 12.5);
  assert.equal(ofertas[0].peso.categoriaId, "tablet");
  assert.equal(ofertas[1].envioUsaUsd, 0);
});

test("ebay: error HTTP en el token lanza error controlado", async () => {
  const fetch = async () => respuesta({ error: "invalid_client" }, { status: 401 });
  await assert.rejects(
    () => ebay.obtener(ctxCon(fetch, { EBAY_CLIENT_ID: "id", EBAY_CLIENT_SECRET: "sec" })),
    /HTTP 401/,
  );
});

test("ebay: error HTTP en la búsqueda lanza error controlado", async () => {
  const fetch = async (url) =>
    url.includes("oauth2/token") ? respuesta(fx("ebay-token.json")) : respuesta({}, { status: 500 });
  await assert.rejects(
    () => ebay.obtener(ctxCon(fetch, { EBAY_CLIENT_ID: "id", EBAY_CLIENT_SECRET: "sec" })),
    /HTTP 500/,
  );
});

test("ebay: sin credenciales lanza error", async () => {
  await assert.rejects(() => ebay.obtener(ctxCon(async () => respuesta({}))), /eBay no configurada/);
});

test("slickdeals y dealnews: error HTTP lanza error controlado", async () => {
  const fetch = async () => respuesta("", { status: 503 });
  await assert.rejects(() => slickdeals.obtener(ctxCon(fetch)), /HTTP 503/);
  await assert.rejects(() => dealnews.obtener(ctxCon(fetch)), /HTTP 503/);
});

test("adaptadores cumplen la interfaz", () => {
  for (const a of [slickdeals, dealnews, bestbuy, ebay]) {
    assert.equal(typeof a.id, "string");
    assert.equal(a.tipo, "ofertas");
    assert.equal(typeof a.nombre, "string");
    assert.ok(Array.isArray(a.variables));
    assert.equal(typeof a.ttlMin, "number");
    assert.equal(typeof a.configurada, "function");
    assert.equal(typeof a.obtener, "function");
  }
});
