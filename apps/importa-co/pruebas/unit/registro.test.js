import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { obtenerConRespaldo, ejemploDe, ttlMsDe, RUTAS_ADAPTADORES } from "../../fuentes/registro.js";
import { obtenerTexto } from "../../fuentes/comun/http.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const real = [{ id: "falsa:1", titulo: "Real", precioUsd: 10, origen: "real", fuente: "falsa", consultadoEn: "2026-12-03T10:00:00.000Z" }];
const ej = [{ id: "falsa:9", titulo: "Ej", precioUsd: 5, origen: "ejemplo", fuente: "falsa", consultadoEn: "2026-01-01T00:00:00.000Z" }];

function falso({ configurada = true, resultado = real, falla = false, tipo = "ofertas", id = "falsa" } = {}) {
  const a = {
    id, tipo, variables: [], ttlMin: 30, llamadas: 0,
    configurada: () => configurada,
    async obtener() {
      a.llamadas++;
      if (falla) throw new Error("boom");
      return resultado;
    },
  };
  return a;
}

function entorno(t = 0) {
  const dir = mkdtempSync(join(tmpdir(), "importa-reg-"));
  let ahora = Date.UTC(2026, 11, 3, 12) + t;
  const cache = crearCache({ dir, ttlMs: 30 * 60 * 1000, ahora: () => ahora });
  return { dir, cache, avanzar: (ms) => (ahora += ms), limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

test("fuente real: guarda en caché y devuelve ok/real", async () => {
  const e = entorno();
  try {
    const a = falso();
    const r = await obtenerConRespaldo(a, { env: {} }, { cache: e.cache, ejemplo: ej });
    assert.equal(r.estado, "ok");
    assert.equal(r.origen, "real");
    assert.deepEqual(r.datos, real);
    assert.equal(e.cache.leer("falsa").vigente, true);
  } finally { e.limpiar(); }
});

test("caché vigente: no llama al adaptador", async () => {
  const e = entorno();
  try {
    const a = falso();
    await obtenerConRespaldo(a, { env: {} }, { cache: e.cache, ejemplo: ej });
    e.avanzar(10 * 60 * 1000);
    const r = await obtenerConRespaldo(a, { env: {} }, { cache: e.cache, ejemplo: ej });
    assert.equal(a.llamadas, 1);
    assert.equal(r.estado, "ok");
    assert.equal(r.origen, "real");
  } finally { e.limpiar(); }
});

test("IMPORTA_SIN_RED=1 ignora la caché vigente y no llama al adaptador", async () => {
  const e = entorno();
  try {
    const a = falso();
    await obtenerConRespaldo(a, { env: {} }, { cache: e.cache, ejemplo: ej });
    const r = await obtenerConRespaldo(a, { env: { IMPORTA_SIN_RED: "1" } }, { cache: e.cache, ejemplo: ej });
    assert.equal(a.llamadas, 1);
    assert.equal(r.origen, "ejemplo");
    assert.equal(r.estado, "sin red");
  } finally { e.limpiar(); }
});

test("falla con caché vencida: devuelve caché real con estado error", async () => {
  const e = entorno();
  try {
    const buena = falso();
    await obtenerConRespaldo(buena, { env: {} }, { cache: e.cache, ejemplo: ej });
    const guardadoEn = e.cache.leer("falsa").guardadoEn;
    e.avanzar(2 * 60 * 60 * 1000);
    const r = await obtenerConRespaldo(falso({ falla: true }), { env: {} }, { cache: e.cache, ejemplo: ej });
    assert.equal(r.estado, "error");
    assert.equal(r.origen, "real");
    assert.equal(r.mensaje, "boom");
    assert.deepEqual(r.datos, real);
    assert.equal(r.datos[0].consultadoEn, "2026-12-03T10:00:00.000Z");
    assert.equal(e.cache.leer("falsa").guardadoEn, guardadoEn);
  } finally { e.limpiar(); }
});

test("falla sin caché: cae a ejemplo marcado como ejemplo", async () => {
  const e = entorno();
  try {
    const r = await obtenerConRespaldo(falso({ falla: true }), { env: {} }, { cache: e.cache, ejemplo: [{ ...ej[0], origen: "real" }] });
    assert.equal(r.estado, "error");
    assert.equal(r.origen, "ejemplo");
    assert.ok(r.datos.every((d) => d.origen === "ejemplo"));
  } finally { e.limpiar(); }
});

test("no configurada: no llama al adaptador, usa ejemplo", async () => {
  const e = entorno();
  try {
    const a = falso({ configurada: false });
    const r = await obtenerConRespaldo(a, { env: {} }, { cache: e.cache, ejemplo: ej });
    assert.equal(a.llamadas, 0);
    assert.equal(r.estado, "no configurada");
    assert.equal(r.origen, "ejemplo");
    assert.deepEqual(r.datos, ej);
  } finally { e.limpiar(); }
});

test("IMPORTA_SIN_RED=1: no llama al adaptador, estado sin red y ejemplo", async () => {
  const e = entorno();
  try {
    const a = falso();
    const r = await obtenerConRespaldo(a, { env: { IMPORTA_SIN_RED: "1" } }, { cache: e.cache, ejemplo: ej });
    assert.equal(a.llamadas, 0);
    assert.equal(r.estado, "sin red");
    assert.equal(r.origen, "ejemplo");
  } finally { e.limpiar(); }
});

test("IMPORTA_SIN_RED=1 ignora también la caché vencida", async () => {
  const e = entorno();
  try {
    await obtenerConRespaldo(falso(), { env: {} }, { cache: e.cache, ejemplo: ej });
    e.avanzar(2 * 60 * 60 * 1000);
    const r = await obtenerConRespaldo(falso(), { env: { IMPORTA_SIN_RED: "1" } }, { cache: e.cache, ejemplo: ej });
    assert.equal(r.estado, "sin red");
    assert.equal(r.origen, "ejemplo");
    assert.deepEqual(r.datos, ej);
  } finally { e.limpiar(); }
});

test("ejemplo como función, objeto (trm) y ausencia de ejemplo", async () => {
  const e = entorno();
  try {
    const trm = falso({ configurada: false, tipo: "trm", id: "t" });
    const r = await obtenerConRespaldo(trm, { env: {} }, { cache: e.cache, ejemplo: (a) => ({ valor: 4000, id: a.id, origen: "real" }) });
    assert.equal(r.datos.origen, "ejemplo");
    assert.equal(r.datos.id, "t");
    const n = await obtenerConRespaldo(trm, { env: {} }, { cache: e.cache });
    assert.equal(n.datos, null);
    assert.equal(n.origen, "ninguno");
  } finally { e.limpiar(); }
});

test("un adaptador que devuelve ejemplo se trata como error y no se cachea", async () => {
  const e = entorno();
  try {
    const r = await obtenerConRespaldo(falso({ resultado: ej }), { env: {} }, { cache: e.cache, ejemplo: ej });
    assert.equal(r.estado, "error");
    assert.equal(e.cache.leer("falsa"), null);
  } finally { e.limpiar(); }
});

test("referencia: caché por q y ejemplo por palabras", async () => {
  const e = entorno();
  try {
    const a = falso({ tipo: "referencia", id: "mercadolibre", resultado: { q: "a", precioCop: 1, origen: "real" } });
    await obtenerConRespaldo(a, { env: {}, q: "Sony WH-1000XM5" }, { cache: e.cache });
    await obtenerConRespaldo(a, { env: {}, q: "otra cosa" }, { cache: e.cache });
    assert.equal(a.llamadas, 2);
    const x = ejemploDe({ tipo: "referencia", id: "mercadolibre" }, { q: "sony wh-1000xm5 negro" });
    assert.equal(x.precioCop, 1299900);
    assert.equal(ejemploDe({ tipo: "referencia", id: "mercadolibre" }, { q: "cosa rara" }), null);
  } finally { e.limpiar(); }
});

test("datos de ejemplo: ofertas por fuente, trm y consistencia", () => {
  const todas = ["slickdeals", "dealnews", "bestbuy", "ebay"].flatMap((id) => ejemploDe({ tipo: "ofertas", id }));
  assert.equal(todas.length, 12);
  assert.ok(todas.every((o) => o.origen === "ejemplo" && new URL(o.url).hostname === "example.com" && o.precioUsd > 0));
  assert.equal(new Set(todas.map((o) => o.id)).size, 12);
  assert.ok(todas.some((o) => o.precioUsd > 195 && o.precioUsd <= 200));
  assert.ok(todas.some((o) => o.precioUsd > 200));
  assert.ok(ejemploDe({ tipo: "ofertas", id: "dealnews" }).every((o) => o.atribucion));
  const trm = ejemploDe({ tipo: "trm", id: "datos-gov" });
  assert.equal(trm.origen, "ejemplo");
  assert.match(trm.fuente, /ejemplo/);
  assert.ok(trm.valor > 0);
});

test("registro lista las rutas exactas de adaptadores del contrato", () => {
  assert.deepEqual(RUTAS_ADAPTADORES, [
    "./ofertas/slickdeals.js", "./ofertas/dealnews.js", "./ofertas/bestbuy.js", "./ofertas/ebay.js",
    "./trm/datos-gov.js", "./referencia/mercadolibre.js",
  ]);
});

test("ttlMsDe prefiere ctx.valores.cache.ttl*Min y usa adaptador.ttlMin como respaldo", () => {
  const valores = { cache: { ttlOfertasMin: 5, ttlTrmMin: 360, ttlReferenciaMin: 1440 } };
  assert.equal(ttlMsDe({ tipo: "ofertas", ttlMin: 30 }, { valores }), 5 * 60 * 1000);
  assert.equal(ttlMsDe({ tipo: "trm", ttlMin: 30 }, { valores }), 360 * 60 * 1000);
  assert.equal(ttlMsDe({ tipo: "referencia", ttlMin: 30 }, { valores }), 1440 * 60 * 1000);
  assert.equal(ttlMsDe({ tipo: "ofertas", ttlMin: 30 }, {}), 30 * 60 * 1000);
  assert.equal(ttlMsDe({ tipo: "ofertas", ttlMin: 30 }, { valores: { cache: { ttlOfertasMin: "x" } } }), 30 * 60 * 1000);
  assert.equal(ttlMsDe({ tipo: "ofertas" }, {}), undefined);
});

test("referencia de ejemplo: las 12 ofertas tienen entrada con consultas derivadas del título", () => {
  const adaptador = { tipo: "referencia", id: "mercadolibre" };
  const consultas = [
    "sony wh-1000xm5", "galaxy watch6", "air max 90", "calvin klein eternity", "millennium falcon", "dewalt 20v",
    "playstation 5", "ps5 slim", "airpods pro", "anker 3 in 1", "echo dot", "adidas ultraboost", "spigen iphone 15",
    "apple watch", "nike air max 90 sneakers", "lego star wars millennium falcon set",
  ];
  for (const q of consultas) {
    const r = ejemploDe(adaptador, { q });
    assert.ok(r && r.precioCop > 0, `sin referencia para "${q}"`);
    assert.equal(r.origen, "ejemplo");
    assert.equal(r.q, q);
    assert.ok(r.muestras.every((m) => /\(ejemplo\)/.test(m.titulo) && new URL(m.url).hostname === "example.com"));
  }
  assert.equal(ejemploDe(adaptador, { q: "anker 3 in 1 wireless charging station" }).precioCop, 179900);
  assert.equal(ejemploDe(adaptador, { q: "cosa rara" }), null);
});

test("los mensajes de error no filtran secretos de las variables del adaptador", async () => {
  const e = entorno();
  try {
    const a = falso({ falla: true });
    a.variables = ["MI_CLAVE"];
    a.obtener = async () => { throw new Error("fallo https://api.test/x?apiKey=CENTINELA&z=1 con CENTINELA"); };
    const r = await obtenerConRespaldo(a, { env: { MI_CLAVE: "CENTINELA" } }, { cache: e.cache, ejemplo: ej });
    assert.ok(!JSON.stringify(r).includes("CENTINELA"));
    assert.match(r.mensaje, /\*\*\*/);
    const fetchFalla = async (url) => { throw new Error(`boom ${url}`); };
    const b = falso();
    b.obtener = async (ctx) => obtenerTexto("https://api.test/v1?apiKey=CENTINELA", { fetch: ctx.fetch });
    const r2 = await obtenerConRespaldo(b, { env: {}, fetch: fetchFalla }, { cache: e.cache, ejemplo: ej });
    assert.ok(!JSON.stringify(r2).includes("CENTINELA"));
  } finally { e.limpiar(); }
});

test("ejemploDe: coincidencia tolerante con palabras extra y gana la más específica", () => {
  const ad = { tipo: "referencia", id: "mercadolibre" };
  assert.equal(ejemploDe(ad, { q: "sony wh-1000xm5 negro nuevo" }).precioCop, 1299900);
  assert.equal(ejemploDe(ad, { q: "apple airpods pro 2da generacion" }).precioCop, 1149900);
});
