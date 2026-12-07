import { test } from "node:test";
import assert from "node:assert/strict";
import { buscarMenorPrecio, normalizarResultados, tiendaDeBusqueda, TIENDAS_BUSQUEDA } from "../../fuentes/busqueda/menor-precio.js";
import { buscarPrecio, claveOferta, normalizarConsulta } from "../../servidor/rutas/buscar-precio.js";
import { referenciaIa, crearCupoDiario } from "../../servidor/rutas/referencia-ia.js";
import { readFileSync } from "node:fs";

const CATEGORIAS = JSON.parse(readFileSync(new URL("../../config/parametros.default.json", import.meta.url), "utf8")).categorias.tabla.valor;

function respuesta(name, input) {
  return {
    id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "tool_use", stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "tool_use", id: "t", name, input }],
  };
}
const json = (cuerpo) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });

const r = (x) => ({ titulo: "Air Jordan 1 Retro High OG", tienda: "x", precioOriginalUsd: null, imagen: null, coincidencia: "exacto", detalle: null, ...x });

test("normaliza: solo tiendas de EE. UU. de la lista, precios plausibles, sin repetidos y de menor a mayor", () => {
  const salida = normalizarResultados({ resultados: [
    r({ precioUsd: 180, url: "https://www.nike.com/t/air-jordan-1" }),
    r({ precioUsd: 119.99, precioOriginalUsd: 180, url: "https://www.6pm.com/p/air-jordan-1/123" }),
    r({ precioUsd: 90, url: "https://stockx.com/air-jordan-1" }),
    r({ precioUsd: 0, url: "https://www.zappos.com/p/1" }),
    r({ precioUsd: 125, url: "https://www.6pm.com/p/air-jordan-1/123?color=red" }),
    r({ precioUsd: 140, url: "http://localhost/admin" }),
    r({ precioUsd: 150, url: "https://www.nordstromrack.com/s/aj1", coincidencia: "similar", imagen: "http://inseguro/x.jpg" }),
  ] });
  assert.deepEqual(salida.map((x) => x.tienda), ["6PM", "Nordstrom Rack", "Nike"]);
  assert.equal(salida[0].precioOriginalUsd, 180);
  assert.equal(salida[1].coincidencia, "similar");
  assert.equal(salida[1].imagen, null);
  assert.equal(normalizarResultados(null).length, 0);
});

test("reconoce subdominios de tiendas y rechaza dominios parecidos", () => {
  assert.equal(tiendaDeBusqueda("https://tjmaxx.tjx.com/store/x"), "tjmaxx.tjx.com");
  assert.equal(tiendaDeBusqueda("https://m.6pm.com/x"), "6pm.com");
  assert.equal(tiendaDeBusqueda("https://6pm.com.evil.io/x"), null);
  assert.equal(tiendaDeBusqueda("no es url"), null);
});

test("pide la búsqueda web limitada a tiendas de EE. UU.", async () => {
  const llamadas = [];
  const fetch = async (url, init) => { llamadas.push(JSON.parse(init.body)); return json(respuesta("entregar_precios", { resultados: [r({ precioUsd: 99, url: "https://www.dsw.com/p/1" })], nota: "ok" })); };
  const res = await buscarMenorPrecio({ consulta: "Jordan 1", apiKey: "k", fetch });
  assert.equal(res.estado, "ok");
  assert.equal(res.resultados[0].tienda, "DSW");
  const web = llamadas[0].tools.find((t) => t.name === "web_search");
  assert.deepEqual(web.allowed_domains, TIENDAS_BUSQUEDA);
  assert.equal(web.user_location.country, "US");
  assert.match(llamadas[0].messages[0].content[0].text, /Jordan 1/);
});

function appFalsa({ env = { ANTHROPIC_API_KEY: "k" }, valores = {}, fetch } = {}) {
  const mem = new Map();
  return {
    env, valores, fetch, mem,
    cache: { leer: (k) => (mem.has(k) ? { vigente: true, datos: mem.get(k) } : null), escribir: (k, d) => mem.set(k, d) },
    ahora: () => new Date("2026-12-07T15:00:00Z"),
    conLimite: (fn) => fn(),
    listarAdaptadores: async () => [{ tipo: "ofertas" }, { tipo: "trm" }],
    consultar: async (a) => (a.tipo === "trm" ? { datos: { valor: 4000 }, origen: "real" } : { datos: [], origen: "real" }),
  };
}

test("ruta: sin clave de IA responde no disponible; consulta corta es 400", async () => {
  const sinClave = await buscarPrecio(appFalsa({ env: {} }), new URLSearchParams("q=Jordan"), crearCupoDiario());
  assert.equal(sinClave.cuerpo.disponible, false);
  const corta = await buscarPrecio(appFalsa(), new URLSearchParams("q=ab"), crearCupoDiario());
  assert.equal(corta.status, 400);
  assert.equal(normalizarConsulta("  Jordan\u0000 <1>  "), "Jordan 1");
});

test("ruta: verifica el precio en la tienda, ordena, guarda en caché y respeta el tope diario", async () => {
  let ia = 0;
  const fetch = async (url, init) => {
    const u = String(url);
    if (u.includes("api.anthropic.com")) {
      ia++;
      return json(respuesta("entregar_precios", { nota: "Encontrado", resultados: [
        r({ precioUsd: 130, url: "https://www.zappos.com/p/air-jordan-1/product/1" }),
        r({ precioUsd: 119.99, url: "https://www.6pm.com/p/air-jordan-1/2" }),
      ] }));
    }
    const html = `<html><head><script type="application/ld+json">{"@type":"Product","name":"Air Jordan 1","offers":{"@type":"Offer","price":"109.95","priceCurrency":"USD"}}</script></head></html>`;
    return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  };
  const app = appFalsa({ fetch, valores: { busquedaPrecio: { maxDia: 1 }, categorias: { tabla: CATEGORIAS } } });
  const cupo = crearCupoDiario();
  const r1 = await buscarPrecio(app, new URLSearchParams("q=Air Jordan 1"), cupo);
  const of = r1.cuerpo.ofertas;
  assert.equal(of.length, 2);
  assert.equal(of[0].tienda, "Zappos");
  assert.equal(of[0].precioUsd, 109.95);
  assert.equal(of[0].precioVerificado, true);
  assert.equal(of[1].tienda, "6PM");
  assert.equal(of[1].precioVerificado, false);
  assert.equal(r1.cuerpo.menorId, of[0].id);
  assert.match(of[0].id, /^busqueda:[a-f0-9]{8}$/);
  assert.equal(of[0].peso.categoriaId, "calzado");

  const r2 = await buscarPrecio(app, new URLSearchParams("q=air jordan 1"), cupo);
  assert.equal(r2.cuerpo.desdeCache, true);
  assert.equal(ia, 1);

  const r3 = await buscarPrecio(app, new URLSearchParams("q=Samba OG"), cupo);
  assert.equal(r3.cuerpo.motivo, "limite_diario");
  assert.equal(ia, 1);
  assert.ok(app.mem.has(claveOferta(of[0].id)));
});

test("el investigador de precios en Colombia reconoce ofertas que salieron de la búsqueda", async () => {
  const app = appFalsa({
    fetch: async () => json(respuesta("entregar_referencias", { resultados: [{
      id: "busqueda:abcdef12", encontrado: true, precioCop: 899000, comparable: "mismo", fuente: "Falabella",
      url: "https://www.falabella.com.co/p/1", productoEncontrado: "AJ1", publicaciones: 3,
    }] })),
  });
  app.cache.escribir(claveOferta("busqueda:abcdef12"), { id: "busqueda:abcdef12", titulo: "Air Jordan 1", precioUsd: 120 });
  const res = await referenciaIa(app, new URLSearchParams("ids=busqueda:abcdef12"), crearCupoDiario());
  assert.equal(res.cuerpo.resultados["busqueda:abcdef12"].precioCop, 899000);
});
