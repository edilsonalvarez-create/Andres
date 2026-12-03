import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import trm from "../../fuentes/trm/datos-gov.js";
import meli from "../../fuentes/referencia/mercadolibre.js";

const fx = (ruta) => readFileSync(new URL(`../fixtures/${ruta}`, import.meta.url), "utf8");
const respuesta = (cuerpo, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(cuerpo) });
const ctxDe = (fetch, extra = {}) => ({ fetch, env: {}, valores: { referencia: { muestrasMeli: 20 } }, consultadoEn: "2026-12-03T14:05:00.000Z", ...extra });

test("TRM: interfaz y respuesta válida", async () => {
  assert.equal(trm.tipo, "trm");
  assert.equal(trm.configurada({}), true);
  let visto;
  const r = await trm.obtener(ctxDe(async (url, o) => { visto = { url, o }; return respuesta(fx("trm/ok.json")); }, { env: { DATOS_GOV_APP_TOKEN: "tok" } }));
  assert.equal(r.valor, 4012.35);
  assert.equal(r.vigenciaDesde, "2026-12-03T00:00:00.000");
  assert.equal(r.fuente, "datos.gov.co");
  assert.equal(r.origen, "real");
  assert.equal(r.consultadoEn, "2026-12-03T14:05:00.000Z");
  assert.match(visto.url, /32sa-8pi3\.json\?\$order=vigenciadesde%20DESC&\$limit=1$/);
  assert.equal(visto.o.headers["X-App-Token"], "tok");
});

test("TRM: sin vigenciahasta y sin token", async () => {
  let h;
  const r = await trm.obtener(ctxDe(async (u, o) => { h = o.headers; return respuesta(fx("trm/sin-hasta.json")); }));
  assert.equal(r.valor, 3950.1);
  assert.equal(h["X-App-Token"], undefined);
});

test("TRM: errores", async () => {
  await assert.rejects(trm.obtener(ctxDe(async () => respuesta(fx("trm/fuera-rango.json")))), /fuera de rango/);
  await assert.rejects(trm.obtener(ctxDe(async () => respuesta("[]"))), /no devolvió/);
  await assert.rejects(trm.obtener(ctxDe(async () => respuesta("{}", 500))), /HTTP 500/);
  await assert.rejects(trm.obtener(ctxDe(async () => { throw new Error("caído"); })), /error de red/);
});

test("TRM: timeout por AbortController", async () => {
  const ac = new AbortController();
  const p = trm.obtener(ctxDe((u, o) => new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(new Error("abort")))), { signal: ac.signal }));
  ac.abort();
  await assert.rejects(p, /tiempo de espera/);
});

test("Referencia: mediana, outliers, nuevos, muestras", async () => {
  let visto;
  const r = await meli.obtener(ctxDe(async (u, o) => { visto = { u, o }; return respuesta(fx("referencia/ok.json")); }, { q: "sony wh-1000xm5", env: { MELI_ACCESS_TOKEN: "abc" } }));
  assert.equal(meli.tipo, "referencia");
  assert.equal(r.n, 4);
  assert.equal(r.precioCop, 1324950);
  assert.deepEqual(r.rangoCop, { min: 1250000, max: 1400000 });
  assert.equal(r.muestras.length, 3);
  assert.ok(r.muestras.every((m) => m.url.startsWith("https://articulo.mercadolibre.com.co/")));
  assert.equal(r.fuente, "mercadolibre");
  assert.equal(r.url, r.muestras[0].url);
  assert.equal(r.origen, "real");
  assert.equal(r.q, "sony wh-1000xm5");
  assert.equal(visto.u, "https://api.mercadolibre.com/sites/MCO/search?q=sony%20wh-1000xm5&limit=20");
  assert.equal(visto.o.headers.Authorization, "Bearer abc");
});

test("Referencia: sin token no envía Authorization; configurada permite intentar", async () => {
  assert.equal(meli.configurada({}), true);
  let h;
  await meli.obtener(ctxDe(async (u, o) => { h = o.headers; return respuesta(fx("referencia/ok.json")); }, { q: "sony" }));
  assert.equal(h.Authorization, undefined);
});

test("Referencia: 403 da mensaje claro; vacío y errores", async () => {
  await assert.rejects(meli.obtener(ctxDe(async () => respuesta("{}", 403), { q: "sony" })), /MercadoLibre requiere token; .*ingrese el precio manualmente/);
  const vacio = await meli.obtener(ctxDe(async () => respuesta(fx("referencia/vacio.json")), { q: "sony" }));
  assert.equal(vacio.precioCop, null);
  assert.equal(vacio.n, 0);
  assert.equal(vacio.motivo, "sin_resultados");
  assert.equal(vacio.url, null);
  const usados = await meli.obtener(ctxDe(async () => respuesta(JSON.stringify({ results: [{ price: 100000, condition: "used", title: "x", permalink: "https://articulo.mercadolibre.com.co/x" }] })), { q: "sony" }));
  assert.equal(usados.motivo, "sin_resultados");
  await assert.rejects(meli.obtener(ctxDe(async () => respuesta("{}", 500), { q: "sony" })), /HTTP 500/);
});

test("Referencia: q se sanea y escapa", async () => {
  let u;
  await meli.obtener(ctxDe(async (url) => { u = url; return respuesta(fx("referencia/ok.json")); }, { q: "  a&b=c/../?x#y  " }));
  assert.ok(u.includes("q=a%26b%3Dc%2F..%2F%3Fx%23y&limit="));
  const nunca = async () => { throw new Error("no debe llamar"); };
  await assert.rejects(meli.obtener(ctxDe(nunca, { q: "x".repeat(101) })), /máximo 100/);
  await assert.rejects(meli.obtener(ctxDe(nunca, { q: " " })), /mínimo/);
  await assert.rejects(meli.obtener(ctxDe(nunca, { q: 5 })), /q inválido/);
  await assert.rejects(meli.obtener(ctxDe(nunca, {})), /q inválido/);
});

test("MercadoLibre: cada muestra trae la foto en https y en tamano grande", async () => {
  const cuerpo = JSON.stringify({ results: [
    { price: 100000, condition: "new", title: "a", permalink: "https://articulo.mercadolibre.com.co/a", thumbnail: "http://http2.mlstatic.com/D_NQ_NP_1-MCO-I.jpg" },
    { price: 101000, condition: "new", title: "b", permalink: "https://articulo.mercadolibre.com.co/b" },
  ] });
  const r = await meli.obtener(ctxDe(async () => respuesta(cuerpo), { q: "sony" }));
  const fotos = r.muestras.map((m) => m.imagen);
  assert.ok(fotos.includes("https://http2.mlstatic.com/D_NQ_NP_1-MCO-O.jpg"));
  assert.ok(fotos.includes(null));
});

test("MercadoLibre: con MELI_CLIENT_ID y MELI_CLIENT_SECRET pide un token de aplicacion y lo reutiliza", async () => {
  const { reiniciarTokenMeli } = await import("../../fuentes/referencia/mercadolibre.js");
  reiniciarTokenMeli();
  const llamadas = [];
  const fetch = async (u, o) => {
    llamadas.push({ u, o });
    if (u.includes("/oauth/token")) return respuesta(JSON.stringify({ access_token: "APP-123", expires_in: 21600 }));
    return respuesta(fx("referencia/ok.json"));
  };
  const env = { MELI_CLIENT_ID: "id1", MELI_CLIENT_SECRET: "sec1" };
  await meli.obtener(ctxDe(fetch, { q: "sony", env }));
  await meli.obtener(ctxDe(fetch, { q: "bose", env }));
  const tokens = llamadas.filter((l) => l.u.includes("/oauth/token"));
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0].o.method, "POST");
  assert.match(tokens[0].o.body, /grant_type=client_credentials&client_id=id1&client_secret=sec1/);
  const busquedas = llamadas.filter((l) => l.u.includes("/sites/MCO/search"));
  assert.ok(busquedas.every((l) => l.o.headers.Authorization === "Bearer APP-123"));
  reiniciarTokenMeli();
});

test("MercadoLibre: sin credenciales y con 403 explica que variables configurar", async () => {
  await assert.rejects(meli.obtener(ctxDe(async () => respuesta("{}", 403), { q: "sony" })), /MELI_CLIENT_ID y MELI_CLIENT_SECRET/);
});
