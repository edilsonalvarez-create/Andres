import { test } from "node:test";
import assert from "node:assert/strict";
import { identificarFoto, validarImagen } from "../../fuentes/cotizacion/foto.js";
import { cotizarFoto, crearLimitador } from "../../servidor/rutas/cotizar-foto.js";

const IMG = Buffer.from("imagen-de-prueba").toString("base64");

function respuestaClaude(input, extra = {}) {
  return {
    id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5",
    stop_reason: "tool_use", stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
    content: [{ type: "tool_use", id: "toolu_1", name: "entregar_cotizacion", input }],
    ...extra,
  };
}

function fetchFalso(cuerpos, llamadas = []) {
  return async (url, init) => {
    llamadas.push({ url: String(url), cuerpo: init?.body ? JSON.parse(init.body) : null });
    const cuerpo = cuerpos.shift();
    return new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json", "request-id": "req_1" } });
  };
}

const ENTRADA = {
  identificado: true, nombre: "Audífonos Sony WH-1000XM5", marca: "Sony", modelo: "WH-1000XM5", categoriaId: "audifonos",
  precioUsd: 298, urlTienda: "https://example.com/p/1", tienda: "Example", confianza: "alta", nota: "Listo",
};

test("valida tipo y tamaño de la imagen", () => {
  assert.equal(validarImagen(IMG, "image/jpeg", 1000), true);
  assert.equal(validarImagen(IMG, "image/svg+xml", 1000), false);
  assert.equal(validarImagen("no es base64!", "image/jpeg", 1000), false);
  assert.equal(validarImagen(IMG, "image/jpeg", 4), false);
});

test("envía imagen, búsqueda web y herramienta estricta; lee el resultado", async () => {
  const llamadas = [];
  const r = await identificarFoto({ imagen: IMG, tipo: "image/jpeg", categorias: ["audifonos", "otros"], apiKey: "k", fetch: fetchFalso([respuestaClaude(ENTRADA)], llamadas) });
  assert.equal(r.estado, "ok");
  assert.equal(r.resultado.precioUsd, 298);
  assert.equal(r.resultado.categoriaId, "audifonos");
  const cuerpo = llamadas[0].cuerpo;
  assert.equal(cuerpo.model, "claude-opus-5-5");
  assert.equal(cuerpo.messages[0].content[0].type, "image");
  assert.ok(cuerpo.tools.some((t) => t.type === "web_search_20260318"));
  assert.ok(cuerpo.tools.some((t) => t.name === "entregar_cotizacion" && t.strict === true));
  assert.equal(cuerpo.tool_choice, undefined);
});

test("reanuda pause_turn y descarta datos fuera de rango", async () => {
  const pausa = { ...respuestaClaude({}), stop_reason: "pause_turn", content: [{ type: "text", text: "buscando" }] };
  const r = await identificarFoto({ imagen: IMG, tipo: "image/jpeg", categorias: ["otros"], apiKey: "k",
    fetch: fetchFalso([pausa, respuestaClaude({ ...ENTRADA, categoriaId: "inventada", precioUsd: -5, urlTienda: "javascript:alert(1)" })]) });
  assert.equal(r.resultado.categoriaId, "otros");
  assert.equal(r.resultado.precioUsd, null);
  assert.equal(r.resultado.urlTienda, null);
});

function appFalsa(fetch, env = { ANTHROPIC_API_KEY: "k" }) {
  const mem = new Map();
  return {
    env, fetch,
    valores: { categorias: { tabla: [{ id: "audifonos" }, { id: "otros" }] }, cotizador: {} },
    cache: { leer: (k) => (mem.has(k) ? { vigente: true, datos: mem.get(k) } : null), escribir: (k, d) => mem.set(k, d) },
    conLimite: (fn) => fn(),
  };
}

test("ruta: sin clave responde no_disponible; con baja confianza no inventa precio", async () => {
  const sinClave = await cotizarFoto(appFalsa(null, {}), { imagen: IMG, tipo: "image/jpeg" }, "1.1.1.1", crearLimitador());
  assert.equal(sinClave.cuerpo.motivo, "no_disponible");
  const app = appFalsa(fetchFalso([respuestaClaude({ ...ENTRADA, confianza: "baja" })]));
  const r = await cotizarFoto(app, { imagen: IMG, tipo: "image/jpeg" }, "1.1.1.1", crearLimitador());
  assert.equal(r.cuerpo.valido, false);
  assert.equal(r.cuerpo.motivo, "sin_precio");
  assert.equal(r.cuerpo.precioVerificado, false);
});

test("limitador por IP", () => {
  const l = crearLimitador();
  const cfg = { porHora: 2, porDia: 100 };
  assert.equal(l.permitir("a", cfg), null);
  assert.equal(l.permitir("a", cfg), null);
  assert.equal(l.permitir("a", cfg), "limite_ip");
  assert.equal(l.permitir("b", cfg), null);
});
