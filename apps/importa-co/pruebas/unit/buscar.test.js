import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buscarPrecios, normalizarOfertas, DOMINIOS_BUSQUEDA } from "../../fuentes/cotizacion/buscar.js";
import { buscarPrecioUsa } from "../../servidor/rutas/buscar.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const CLAVE = "sk-ant-prueba-secreta";
const OFERTA = (o) => ({ tienda: "Walmart", titulo: "Nintendo Switch 2 + Mario Kart World Bundle", precio_usd: 499, url: "https://www.walmart.com/ip/x/1", nuevo: true, mismo_producto: true, ...o });
const DATOS = {
  nombre_busqueda: "Nintendo Switch 2 + Mario Kart World Bundle",
  ofertas: [
    OFERTA({ tienda: "Best Buy", precio_usd: 499.99, url: "https://www.bestbuy.com/product/j7/1?utm_source=x&skuId=9" }),
    OFERTA({}),
    OFERTA({ precio_usd: 300, url: "https://www.walmart.com/ip/usado/2", nuevo: false }),
    OFERTA({ precio_usd: 59.99, url: "https://www.amazon.com/dp/funda", mismo_producto: false }),
    OFERTA({ precio_usd: 450, url: "https://tienda-falsa.example/p" }),
    OFERTA({ precio_usd: 480, url: "http://www.target.com/p/1" }),
    OFERTA({ precio_usd: 499, url: "https://www.walmart.com/ip/x/1?from=search" }),
    OFERTA({ precio_usd: 510.97, url: "https://www.walmart.com/ip/otra/3" }),
  ],
};

function apiFalsa(respuestas) {
  const llamadas = [];
  const fetch = async (url, init) => {
    llamadas.push({ url, init, cuerpo: JSON.parse(init.body) });
    const r = respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)];
    if (typeof r === "number") return new Response("{}", { status: r });
    return Response.json(r);
  };
  return { fetch, llamadas };
}

const fin = (datos, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "server_tool_use", name: "web_search", input: {} }, { type: "text", text: JSON.stringify(datos) }] });

test("normalizarOfertas deja solo productos nuevos e iguales, de tiendas permitidas, ordenados por precio y sin duplicados", () => {
  const r = normalizarOfertas(DATOS);
  assert.equal(r.nombreBusqueda, "Nintendo Switch 2 + Mario Kart World Bundle");
  assert.deepEqual(r.ofertas.map((o) => [o.tienda, o.precioUsd]), [["Walmart", 499], ["Best Buy", 499.99]]);
  assert.equal(r.ofertas[1].url, "https://www.bestbuy.com/product/j7/1?skuId=9");
  assert.deepEqual(normalizarOfertas({ ofertas: "x" }).ofertas, []);
});

test("buscarPrecios usa busqueda web restringida a tiendas de EE. UU. y salida JSON estricta", async () => {
  const { fetch, llamadas } = apiFalsa([fin(DATOS)]);
  const r = await buscarPrecios({ nombre: "Consola Switch 2 Bunlde", apiKey: CLAVE, fetch });
  assert.equal(r.ofertas[0].precioUsd, 499);
  const { cuerpo, init } = llamadas[0];
  assert.equal(init.headers["x-api-key"], CLAVE);
  assert.equal(cuerpo.model, "claude-opus-5-5");
  assert.equal(cuerpo.tools[0].type, "web_search_20260209");
  assert.deepEqual(cuerpo.tools[0].allowed_domains, DOMINIOS_BUSQUEDA);
  assert.ok(DOMINIOS_BUSQUEDA.length <= 64 && DOMINIOS_BUSQUEDA.includes("walmart.com") && !DOMINIOS_BUSQUEDA.includes("slickdeals.net"));
  assert.equal(cuerpo.output_config.format.type, "json_schema");
  assert.ok(!JSON.stringify(cuerpo).includes(CLAVE));
});

test("buscarPrecios continua tras pause_turn y tipifica errores", async () => {
  const pausa = { stop_reason: "pause_turn", content: [{ type: "server_tool_use", name: "web_search", input: {} }] };
  const { fetch, llamadas } = apiFalsa([pausa, fin(DATOS)]);
  const r = await buscarPrecios({ nombre: "Switch 2", apiKey: CLAVE, fetch });
  assert.equal(llamadas.length, 2);
  assert.equal(llamadas[1].cuerpo.messages.at(-1).role, "assistant");
  assert.equal(r.ofertas.length, 2);
  for (const [resp, codigo] of [[401, "ia_clave_invalida"], [429, "ia_ocupada"], [500, "ia_no_responde"], [fin({}, "refusal"), "ia_sin_datos"]]) {
    await assert.rejects(buscarPrecios({ nombre: "Switch 2", apiKey: CLAVE, fetch: apiFalsa([resp]).fetch }), (e) => e.codigo === codigo);
  }
  await assert.rejects(buscarPrecios({ nombre: "ab", apiKey: CLAVE, fetch }), (e) => e.codigo === "nombre_invalido");
  await assert.rejects(buscarPrecios({ nombre: "Switch 2", apiKey: "", fetch }), (e) => e.codigo === "sin_clave");
});

test("ruta de busqueda: sin clave, nombre invalido, cache por nombre y sin cache cuando no hay ofertas", async () => {
  const { fetch, llamadas } = apiFalsa([fin(DATOS)]);
  const app = (env, f = fetch) => ({ env, cache: crearCache({ dir: mkdtempSync(join(tmpdir(), "busq-")) }), fetch: f, ahora: () => new Date("2026-12-04T12:00:00Z") });
  assert.equal((await buscarPrecioUsa(app({}), { nombre: "Switch 2" })).cuerpo.motivo, "sin_clave");
  const a = app({ ANTHROPIC_API_KEY: CLAVE });
  assert.equal((await buscarPrecioUsa(a, { nombre: " a " })).status, 400);
  const r1 = await buscarPrecioUsa(a, { nombre: "Switch  2 Bundle" });
  const r2 = await buscarPrecioUsa(a, { nombre: "switch 2 bundle" });
  assert.equal(r1.cuerpo.ofertas[0].tienda, "Walmart");
  assert.equal(r1.cuerpo.consultado, "2026-12-04T12:00:00.000Z");
  assert.deepEqual(r2.cuerpo, r1.cuerpo);
  assert.equal(llamadas.length, 1);
  const vacia = apiFalsa([fin({ nombre_busqueda: "x", ofertas: [] })]);
  const b = app({ ANTHROPIC_API_KEY: CLAVE }, vacia.fetch);
  await buscarPrecioUsa(b, { nombre: "producto raro" });
  await buscarPrecioUsa(b, { nombre: "producto raro" });
  assert.equal(vacia.llamadas.length, 2);
});

test("ruta de busqueda tolera una clave guardada con salto de linea al final", async () => {
  const { fetch, llamadas } = apiFalsa([fin(DATOS)]);
  const app = { env: { ANTHROPIC_API_KEY: `${CLAVE}\n` }, cache: crearCache({ dir: mkdtempSync(join(tmpdir(), "busq-nl-")) }), fetch };
  const r = await buscarPrecioUsa(app, { nombre: "Switch 2 Bundle" });
  assert.equal(r.cuerpo.ofertas[0].tienda, "Walmart");
  assert.equal(llamadas[0].init.headers["x-api-key"], CLAVE);
});
