import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { crearServidor } from "../../servidor/index.js";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dirs = [];
const servidores = [];

async function levantar(opts) {
  const dirCache = mkdtempSync(join(tmpdir(), "importa-cache-"));
  dirs.push(dirCache);
  const s = crearServidor({ dirCache, ...opts });
  servidores.push(s);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${s.address().port}`;
}

function crudo(base, path, method = "GET") {
  const u = new URL(base);
  return new Promise((res, rej) => {
    const req = http.request({ host: u.hostname, port: u.port, path, method }, (r) => {
      const trozos = [];
      r.on("data", (c) => trozos.push(c));
      r.on("end", () => res({ status: r.statusCode, headers: r.headers, texto: Buffer.concat(trozos).toString("utf8") }));
    });
    req.on("error", rej);
    req.end();
  });
}

async function json(base, path) {
  const r = await crudo(base, path);
  return { ...r, cuerpo: JSON.parse(r.texto) };
}

let base;
before(async () => {
  base = await levantar({ env: { IMPORTA_SIN_RED: "1", EBAY_CLIENT_SECRET: "super-secreto-xyz" }, fetch: () => { throw new Error("sin red"); } });
});
after(async () => {
  await Promise.all(servidores.map((s) => new Promise((r) => s.close(r))));
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

test("GET / devuelve 200 html con cabeceras de seguridad", async () => {
  const r = await crudo(base, "/");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /text\/html/);
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  assert.match(r.headers["content-security-policy"], /default-src 'self'/);
  assert.ok(r.headers["referrer-policy"]);
});

test("/compartido/*.js se sirve como text/javascript", async () => {
  const r = await crudo(base, "/compartido/motor/costos.js");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /^text\/javascript/);
});

test("/api/ofertas: todo ejemplo sin red", async () => {
  const r = await json(base, "/api/ofertas");
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /application\/json/);
  assert.equal(r.cuerpo.origen, "ejemplo");
  assert.ok(r.cuerpo.ofertas.length > 0);
  assert.ok(r.cuerpo.consultadoEn);
  for (const o of r.cuerpo.ofertas) {
    assert.equal(o.origen, "ejemplo");
    assert.ok(o.fuente && o.url && o.consultadoEn);
  }
  assert.ok(r.cuerpo.fuentes.length >= 4);
  for (const f of r.cuerpo.fuentes) assert.ok(["id", "estado", "origen", "mensaje"].every((k) => k in f));
});

test("/api/trm, /api/parametros", async () => {
  const t = await json(base, "/api/trm");
  assert.equal(t.status, 200);
  assert.equal(t.cuerpo.origen, "ejemplo");
  assert.ok(t.cuerpo.valor > 0);
  const p = await json(base, "/api/parametros");
  assert.equal(p.status, 200);
  assert.equal(p.cuerpo.cambio.spreadTarjetaPct.valor, 3);
});

test("/api/estado marca no configuradas sin filtrar secretos", async () => {
  const r = await json(base, "/api/estado");
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.sinRed, true);
  const ebay = r.cuerpo.fuentes.find((f) => f.id === "ebay");
  assert.equal(ebay.estado, "no configurada");
  assert.deepEqual(ebay.variablesFaltantes, ["EBAY_CLIENT_ID"]);
  assert.ok(!r.texto.includes("super-secreto-xyz"));
});

test("/api/referencia valida q", async () => {
  for (const q of ["", "a", "x".repeat(101), "%00%00"]) {
    const r = await json(base, `/api/referencia?q=${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(r.cuerpo.error.codigo, "q_invalido");
  }
  assert.equal((await json(base, "/api/referencia")).status, 400);
  const ok = await json(base, "/api/referencia?q=sony%20wh-1000xm5");
  assert.equal(ok.status, 200);
  assert.ok(["ejemplo", "ninguno"].includes(ok.cuerpo.origen));
});

test("errores: 404 en /api desconocida y 405 en POST", async () => {
  const a = await json(base, "/api/nada");
  assert.equal(a.status, 404);
  assert.ok(a.cuerpo.error.codigo);
  const b = await json(base, "/api/trm").then(() => crudo(base, "/api/trm", "POST"));
  assert.equal(b.status, 405);
});

test("path traversal bloqueado", async () => {
  const rutas = [
    "/../package.json",
    "/%2e%2e/package.json",
    "/%2e%2e%2fpackage.json",
    "/compartido/../package.json",
    "/compartido/%2e%2e/package.json",
    "/compartido/..%2f..%2fpackage.json",
    "/compartido/%2e%2e%5cpackage.json",
    "//etc/passwd",
    "/etc/passwd",
    "/compartido//etc/passwd",
    "/compartido/motor/costos.js%00.png",
    "/compartido/motor/costos.js%00",
    "/%00",
    "/compartido/%E0%A4%A",
    "/config/parametros.default.json",
    "/compartido/",
    "/compartido/motor",
  ];
  for (const ruta of rutas) {
    const r = await crudo(base, ruta);
    assert.ok([400, 403, 404].includes(r.status), `${ruta} -> ${r.status}`);
    assert.ok(!r.texto.includes('"importa-co"'), ruta);
  }
});

test("extensiones fuera de la lista blanca -> 404", async () => {
  const r = await crudo(base, "/compartido/../docs/arquitectura.md");
  assert.ok([403, 404].includes(r.status));
  assert.equal((await crudo(base, "/index.md")).status, 404);
});

test("fetch falso con RSS real produce origen real solo en esa fuente", async () => {
  const xml = readFileSync(join(RAIZ, "pruebas", "fixtures", "ofertas", "slickdeals.xml"), "utf8");
  const fetchFalso = async (url) => {
    if (String(url).includes("slickdeals.net")) return new Response(xml, { status: 200, headers: { "content-type": "application/rss+xml" } });
    throw new Error("red caída");
  };
  const b = await levantar({ env: {}, fetch: fetchFalso });
  const r = await json(b, "/api/ofertas");
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.origen, "mixto");
  const sd = r.cuerpo.fuentes.find((f) => f.id === "slickdeals");
  assert.equal(sd.origen, "real");
  assert.equal(sd.estado, "ok");
  const reales = r.cuerpo.ofertas.filter((o) => o.origen === "real");
  assert.ok(reales.length > 0);
  assert.ok(reales.every((o) => o.fuente === "slickdeals" && o.url && o.consultadoEn));
  const dn = r.cuerpo.fuentes.find((f) => f.id === "dealnews");
  assert.equal(dn.origen, "ejemplo");
  assert.ok(r.cuerpo.ofertas.filter((o) => o.fuente === "dealnews").every((o) => o.origen === "ejemplo"));
});
