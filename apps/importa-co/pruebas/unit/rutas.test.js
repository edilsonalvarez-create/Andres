import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import { crearServidor } from "../../servidor/index.js";
import { crearToken, hashClave } from "../../servidor/auth.js";

const ENV_PANEL = {
  PANEL_SECRETO: "s".repeat(40),
  PANEL_USUARIOS: JSON.stringify([{ usuario: "admin", rol: "admin", clave: hashClave("clave-de-prueba-123") }]),
};
const ADMIN = { Cookie: `importa_panel=${crearToken({ usuario: "admin", rol: "admin" }, ENV_PANEL)}` };

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dirs = [];
const servidores = [];

async function levantar(opts) {
  const dirCache = mkdtempSync(join(tmpdir(), "importa-cache-"));
  dirs.push(dirCache);
  const s = crearServidor({ dirCache, ...opts, env: { ...ENV_PANEL, ...opts.env } });
  servidores.push(s);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${s.address().port}`;
}

function crudo(base, path, method = "GET", headers = {}) {
  const u = new URL(base);
  return new Promise((res, rej) => {
    const req = http.request({ host: u.hostname, port: u.port, path, method, headers }, (r) => {
      const trozos = [];
      r.on("data", (c) => trozos.push(c));
      r.on("end", () => res({ status: r.statusCode, headers: r.headers, texto: Buffer.concat(trozos).toString("utf8") }));
    });
    req.on("error", rej);
    req.end();
  });
}

async function json(base, path, headers = {}) {
  const r = await crudo(base, path, "GET", headers);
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
  const r = await crudo(base, "/compartido/motor/costos.js", "GET", ADMIN);
  assert.equal(r.status, 200);
  assert.match(r.headers["content-type"], /^text\/javascript/);
});

test("/api/ofertas: todo ejemplo sin red", async () => {
  const r = await json(base, "/api/admin/ofertas", ADMIN);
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
  const p = await json(base, "/api/admin/parametros", ADMIN);
  assert.equal(p.status, 200);
  assert.equal(p.cuerpo.cambio.spreadTarjetaPct.valor, 3);
});

test("/api/estado marca no configuradas sin filtrar secretos", async () => {
  const r = await json(base, "/api/admin/estado", ADMIN);
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.sinRed, true);
  const ebay = r.cuerpo.fuentes.find((f) => f.id === "ebay");
  assert.equal(ebay.estado, "no configurada");
  assert.deepEqual(ebay.variablesFaltantes, ["EBAY_CLIENT_ID"]);
  assert.ok(!r.texto.includes("super-secreto-xyz"));
});

test("/api/referencia valida q", async () => {
  for (const q of ["", "a", "x".repeat(101), "%00%00"]) {
    const r = await json(base, `/api/admin/referencia?q=${q}`, ADMIN);
    assert.equal(r.status, 400, q);
    assert.equal(r.cuerpo.error.codigo, "q_invalido");
  }
  assert.equal((await json(base, "/api/admin/referencia", ADMIN)).status, 400);
  const ok = await json(base, "/api/admin/referencia?q=sony%20wh-1000xm5", ADMIN);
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
  const r = await json(b, "/api/admin/ofertas", ADMIN);
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.origen, "real");
  assert.ok(r.cuerpo.ofertas.every((o) => o.origen === "real"));
  const sd = r.cuerpo.fuentes.find((f) => f.id === "slickdeals");
  assert.equal(sd.origen, "real");
  assert.equal(sd.estado, "ok");
  const reales = r.cuerpo.ofertas.filter((o) => o.origen === "real");
  assert.ok(reales.length > 0);
  assert.ok(reales.every((o) => o.fuente === "slickdeals" && o.url && o.consultadoEn));
  const dn = r.cuerpo.fuentes.find((f) => f.id === "dealnews");
  assert.equal(dn.origen, "ninguno");
  assert.equal(dn.n, 0);
  assert.equal(dn.estado, "error");
  assert.equal(r.cuerpo.ofertas.filter((o) => o.fuente === "dealnews").length, 0);
});

test("Host no permitido -> 421; permitidos y ALLOWED_HOSTS -> 200", async () => {
  const r = await crudo(base, "/api/trm", "GET", { Host: "evil.example.com" });
  assert.equal(r.status, 421);
  assert.equal(JSON.parse(r.texto).error.codigo, "host_no_permitido");
  for (const h of ["localhost:3000", "127.0.0.1", "[::1]:8080", "LOCALHOST"]) {
    assert.equal((await crudo(base, "/api/trm", "GET", { Host: h })).status, 200, h);
  }
  assert.equal((await crudo(base, "/api/trm", "GET", { Host: "localhost.evil.com" })).status, 421);
  const b = await levantar({ env: { IMPORTA_SIN_RED: "1", ALLOWED_HOSTS: "mi.dominio.co, otro.co" } });
  assert.equal((await crudo(b, "/api/trm", "GET", { Host: "mi.dominio.co:443" })).status, 200);
  assert.equal((await crudo(b, "/api/trm", "GET", { Host: "evil.com" })).status, 421);
});

test("cabeceras de seguridad ampliadas y HEAD sin cuerpo", async () => {
  const g = await crudo(base, "/");
  assert.match(g.headers["content-security-policy"], /form-action 'none'/);
  assert.match(g.headers["content-security-policy"], /img-src 'self' data: blob: https:(;|$)/);
  assert.equal(g.headers["cross-origin-opener-policy"], "same-origin");
  assert.equal(g.headers["cross-origin-resource-policy"], "same-origin");
  for (const ruta of ["/", "/api/trm"]) {
    const h = await crudo(base, ruta, "HEAD");
    assert.equal(h.status, 200);
    assert.equal(h.texto, "");
    assert.ok(Number(h.headers["content-length"]) > 0);
  }
});

test("50 GET concurrentes a /api/ofertas -> maximo 1 fetch por fuente", async () => {
  const xml = readFileSync(join(RAIZ, "pruebas", "fixtures", "ofertas", "slickdeals.xml"), "utf8");
  const llamadas = new Map();
  const fetchContado = async (url) => {
    const host = new URL(String(url)).host;
    llamadas.set(host, (llamadas.get(host) ?? 0) + 1);
    await new Promise((r) => setTimeout(r, 30));
    if (host.includes("slickdeals")) return new Response(xml, { status: 200 });
    throw new Error("caido");
  };
  const b = await levantar({ env: {}, fetch: fetchContado });
  const rs = await Promise.all(Array.from({ length: 50 }, () => json(b, "/api/admin/ofertas", ADMIN)));
  assert.ok(rs.every((r) => r.status === 200));
  assert.ok(llamadas.size > 0);
  for (const [host, n] of llamadas) assert.ok(n <= 1, `${host}: ${n}`);
});

test("estatico: symlink hacia fuera y dotfiles -> 404", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "importa-web-"));
  dirs.push(tmp);
  const raiz = join(tmp, "web");
  const fuera = join(tmp, "secreto.json");
  mkdirSync(raiz);
  writeFileSync(join(raiz, "index.html"), "<p>ok</p>");
  writeFileSync(join(raiz, ".oculto.json"), '{"x":1}');
  mkdirSync(join(raiz, ".git"));
  writeFileSync(join(raiz, ".git", "config.json"), "{}");
  writeFileSync(fuera, '{"secreto":true}');
  symlinkSync(fuera, join(raiz, "enlace.json"));
  symlinkSync(tmp, join(raiz, "dir"));
  const b = await levantar({ env: { IMPORTA_SIN_RED: "1" }, dirWeb: raiz });
  assert.equal((await crudo(b, "/")).status, 200);
  for (const ruta of ["/enlace.json", "/dir/secreto.json", "/.oculto.json", "/.git/config.json", "/%2eoculto.json"]) {
    const r = await crudo(b, ruta);
    assert.equal(r.status, 404, ruta);
    assert.ok(!r.texto.includes("secreto") || r.texto.includes("no_encontrado"));
  }
});

test("referencia: precioCop null del adaptador -> motivo sin_resultados", async () => {
  const fetchVacio = async () => new Response(JSON.stringify({ results: [] }), { status: 200 });
  const b = await levantar({ env: {}, fetch: fetchVacio });
  const r = await json(b, "/api/admin/referencia?q=producto%20inexistente%20zzz", ADMIN);
  assert.equal(r.status, 200);
  assert.equal(r.cuerpo.precioCop, null);
  assert.notEqual(r.cuerpo.motivo, undefined);
});
