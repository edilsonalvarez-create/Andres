import { test } from "node:test";
import assert from "node:assert/strict";
import { investigarPreciosColombia } from "../../fuentes/referencia/ia-colombia.js";
import { referenciaIa, crearCupoDiario } from "../../servidor/rutas/referencia-ia.js";

function respuesta(resultados) {
  return {
    id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "tool_use", stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "tool_use", id: "t", name: "entregar_referencias", input: { resultados } }],
  };
}
const fetchCon = (cuerpo, llamadas = []) => async (url, init) => {
  llamadas.push(JSON.parse(init.body));
  return new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
};
const base = { encontrado: true, comparable: "mismo", fuente: "MercadoLibre", productoEncontrado: "X", publicaciones: 5 };

test("acepta solo tiendas colombianas y precios plausibles", async () => {
  const items = [
    { id: "a:1", titulo: "Beats Solo 4", precioUsd: 99 },
    { id: "b:2", titulo: "Arlo Cam", precioUsd: 50 },
    { id: "c:3", titulo: "Ring", precioUsd: 40 },
    { id: "d:4", titulo: "Mouse", precioUsd: 14 },
  ];
  const llamadas = [];
  const r = await investigarPreciosColombia({ items, apiKey: "k", trm: 4000, fetch: fetchCon(respuesta([
    { ...base, id: "a:1", precioCop: 799000, url: "https://articulo.mercadolibre.com.co/MCO-1" },
    { ...base, id: "b:2", precioCop: 300000, url: "https://www.amazon.com/dp/x" },
    { ...base, id: "c:3", precioCop: 900, url: "https://www.falabella.com.co/p/1" },
  ]), llamadas) });
  assert.equal(r.resultados["a:1"].precioCop, 799000);
  assert.equal(r.resultados["b:2"].encontrado, false);
  assert.equal(r.resultados["c:3"].encontrado, false);
  assert.equal(r.resultados["d:4"].encontrado, false);
  const busqueda = llamadas[0].tools.find((t) => t.name === "web_search");
  assert.ok(busqueda.allowed_domains.includes("mercadolibre.com.co"));
  assert.equal(busqueda.user_location.country, "CO");
});

test("ruta: valida ids, usa caché y respeta tope diario", async () => {
  const mem = new Map();
  const oferta = { id: "dealnews:abcdef12", titulo: "Beats Solo 4", precioUsd: 99 };
  let llamadas = 0;
  const app = {
    env: { ANTHROPIC_API_KEY: "k" }, valores: { referenciaIa: { porLote: 4, maxDia: 1 } },
    fetch: async (url, init) => { llamadas++; return fetchCon(respuesta([{ ...base, id: oferta.id, precioCop: 799000, url: "https://www.exito.com/p" }]))(url, init); },
    cache: { leer: (k) => (mem.has(k) ? { vigente: true, datos: mem.get(k) } : null), escribir: (k, d) => mem.set(k, d) },
    ahora: () => new Date(),
    listarAdaptadores: async () => [{ tipo: "ofertas" }, { tipo: "trm" }],
    consultar: async (a) => (a.tipo === "trm" ? { datos: { valor: 4000 }, origen: "real" } : { datos: [oferta], origen: "real" }),
  };
  const cupo = crearCupoDiario();
  const mal = await referenciaIa(app, new URLSearchParams("ids=../x"), cupo);
  assert.equal(mal.status, 400);
  const r1 = await referenciaIa(app, new URLSearchParams(`ids=${oferta.id}`), cupo);
  assert.equal(r1.cuerpo.resultados[oferta.id].precioCop, 799000);
  const r2 = await referenciaIa(app, new URLSearchParams(`ids=${oferta.id}`), cupo);
  assert.equal(r2.cuerpo.resultados[oferta.id].desdeCache, true);
  assert.equal(llamadas, 1);
  mem.clear();
  const r3 = await referenciaIa(app, new URLSearchParams(`ids=${oferta.id}`), cupo);
  assert.equal(r3.cuerpo.resultados[oferta.id].motivo, "limite_diario");
});
