import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { productoDeFoto, normalizarRespuesta } from "../../fuentes/cotizacion/foto.js";
import { productoFoto, crearLimitador } from "../../servidor/rutas/foto.js";
import { crearServidor } from "../../servidor/index.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const CLAVE = "sk-ant-prueba-secreta";
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const RESPUESTA = { es_producto: true, nombre: "Air Force 1 '07", marca: "Nike", precio: 115, moneda: "USD", tienda: "Nike", categoria: "calzado", detalles: "Talla 10" };

function apiFalsa(datos = RESPUESTA, { status = 200, stop = "end_turn" } = {}) {
  const llamadas = [];
  const fetch = async (url, init) => {
    llamadas.push({ url, init, cuerpo: JSON.parse(init.body) });
    if (status !== 200) return new Response("{}", { status });
    return Response.json({ stop_reason: stop, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(datos) }] });
  };
  return { fetch, llamadas };
}

test("productoDeFoto envía la imagen con salida JSON estricta y normaliza la respuesta", async () => {
  const { fetch, llamadas } = apiFalsa();
  const r = await productoDeFoto({ base64: PNG, tipo: "image/png", apiKey: CLAVE, categorias: ["calzado", "otros"], fetch });
  assert.deepEqual(r, { esProducto: true, nombre: "Air Force 1 '07", marca: "Nike", precioUsd: 115, precioCop: null, otraMoneda: false, tienda: "Nike", categoria: "calzado", detalles: "Talla 10" });
  const { url, init, cuerpo } = llamadas[0];
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(init.headers["x-api-key"], CLAVE);
  assert.equal(cuerpo.model, "claude-opus-5-5");
  assert.equal(cuerpo.output_config.format.type, "json_schema");
  assert.equal(cuerpo.output_config.format.schema.additionalProperties, false);
  assert.deepEqual(cuerpo.output_config.format.schema.properties.categoria.anyOf[0].enum, ["calzado", "otros"]);
  assert.equal(cuerpo.messages[0].content[0].source.data, PNG);
  assert.ok(!JSON.stringify(cuerpo).includes(CLAVE));
});

test("productoDeFoto: modelo configurable y errores tipificados", async () => {
  const { fetch, llamadas } = apiFalsa();
  await productoDeFoto({ base64: PNG, tipo: "image/png", apiKey: CLAVE, modelo: "otro-modelo", fetch });
  assert.equal(llamadas[0].cuerpo.model, "otro-modelo");
  const casos = [[{ status: 401 }, "ia_clave_invalida"], [{ status: 429 }, "ia_ocupada"], [{ status: 500 }, "ia_no_responde"], [{ stop: "refusal" }, "ia_sin_datos"]];
  for (const [opc, codigo] of casos) {
    await assert.rejects(productoDeFoto({ base64: PNG, tipo: "image/png", apiKey: CLAVE, fetch: apiFalsa(RESPUESTA, opc).fetch }), (e) => e.codigo === codigo);
  }
  await assert.rejects(productoDeFoto({ base64: PNG, tipo: "image/png", apiKey: "", fetch }), (e) => e.codigo === "sin_clave");
  await assert.rejects(productoDeFoto({ base64: PNG, tipo: "image/bmp", apiKey: CLAVE, fetch }), (e) => e.codigo === "imagen_invalida");
});

test("normalizarRespuesta descarta precios y categorias invalidas", () => {
  const r = normalizarRespuesta({ ...RESPUESTA, precio: -3, categoria: "inventada" }, ["calzado"]);
  assert.equal(r.precioUsd, null);
  assert.equal(r.categoria, null);
  assert.equal(normalizarRespuesta({ ...RESPUESTA, precio: 19.999 }).precioUsd, 20);
  const cop = normalizarRespuesta({ ...RESPUESTA, precio: 2172513, moneda: "COP" });
  assert.equal(cop.precioUsd, null);
  assert.equal(cop.precioCop, 2172513);
  const eur = normalizarRespuesta({ ...RESPUESTA, precio: 99, moneda: "OTRA" });
  assert.equal(eur.precioUsd, null);
  assert.equal(eur.otraMoneda, true);
  assert.equal(normalizarRespuesta({ ...RESPUESTA, precio: 250000, moneda: "USD" }).precioUsd, null);
  const noProducto = normalizarRespuesta({ ...RESPUESTA, es_producto: false });
  assert.equal(noProducto.esProducto, false);
  assert.equal(noProducto.nombre, null);
});

test("crearLimitador limita por IP por hora y por dia", () => {
  let t = 0;
  const permitir = crearLimitador({ porIpHora: 2, porDia: 3, ahora: () => t });
  assert.equal(permitir("a"), null);
  assert.equal(permitir("a"), null);
  assert.equal(permitir("a"), "limite_ip");
  assert.equal(permitir("b"), null);
  assert.equal(permitir("c"), "limite_diario");
  t = 25 * 60 * 60 * 1000;
  assert.equal(permitir("a"), null);
});

function appFoto(env, fetch) {
  return {
    env,
    valores: { categorias: { tabla: [{ id: "calzado" }, { id: "otros" }] } },
    cache: crearCache({ dir: mkdtempSync(join(tmpdir(), "foto-")) }),
    fetch,
  };
}

test("ruta de foto: sin clave, imagen invalida y cache por contenido", async () => {
  const { fetch, llamadas } = apiFalsa();
  assert.equal((await productoFoto(appFoto({}, fetch), { imagen: PNG, tipo: "image/png" })).cuerpo.motivo, "sin_clave");
  const app = appFoto({ ANTHROPIC_API_KEY: CLAVE }, fetch);
  assert.equal((await productoFoto(app, { imagen: "no es base64!", tipo: "image/png" })).status, 400);
  assert.equal((await productoFoto(app, { imagen: PNG, tipo: "text/html" })).status, 400);
  const r1 = await productoFoto(app, { imagen: PNG, tipo: "image/png" });
  const r2 = await productoFoto(app, { imagen: PNG, tipo: "image/png" });
  assert.equal(r1.cuerpo.precioUsd, 115);
  assert.deepEqual(r2.cuerpo, r1.cuerpo);
  assert.equal(llamadas.length, 1);
  assert.deepEqual(llamadas[0].cuerpo.output_config.format.schema.properties.categoria.anyOf[0].enum, ["calzado", "otros"]);
  const caida = await productoFoto(appFoto({ ANTHROPIC_API_KEY: CLAVE }, apiFalsa(RESPUESTA, { status: 401 }).fetch), { imagen: PNG, tipo: "image/png" });
  assert.equal(caida.cuerpo.motivo, "ia_clave_invalida");
  assert.ok(!JSON.stringify(caida.cuerpo).includes(CLAVE));
});

const servidores = [];
after(() => Promise.all(servidores.map((s) => new Promise((r) => s.close(r)))));

async function levantar(env, fetch) {
  const s = crearServidor({ env, fetch, dirCache: mkdtempSync(join(tmpdir(), "foto-srv-")) });
  servidores.push(s);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${s.address().port}`;
}

test("POST /api/cotizacion/foto: valida origen, tipo de contenido y devuelve el producto", async () => {
  const base = await levantar({ ANTHROPIC_API_KEY: CLAVE }, apiFalsa().fetch);
  const url = `${base}/api/cotizacion/foto`;
  const cuerpo = JSON.stringify({ imagen: PNG, tipo: "image/png" });
  const ok = await fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: cuerpo });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).nombre, "Air Force 1 '07");
  assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: cuerpo })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: cuerpo })).status, 415);
  assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{malo" })).status, 400);
  assert.equal((await fetch(`${base}/api/trm`, { method: "POST" })).status, 405);
  const tienda = await (await fetch(`${base}/api/tienda`)).json();
  assert.equal(tienda.leerFotos, true);
  assert.ok(!JSON.stringify(tienda).includes(CLAVE));
});
