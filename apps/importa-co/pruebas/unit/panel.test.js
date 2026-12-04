import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import { crearServidor } from "../../servidor/index.js";
import { crearToken, hashClave, verificarToken, crearLimitadorIngreso } from "../../servidor/auth.js";

const CLAVE = "clave-de-prueba-123";
const USUARIOS = [
  { usuario: "admin", rol: "admin", clave: hashClave(CLAVE) },
  { usuario: "ventas", rol: "vendedor", clave: hashClave(CLAVE) },
];
const ENV = { IMPORTA_SIN_RED: "1", PANEL_SECRETO: "x".repeat(48), PANEL_USUARIOS: JSON.stringify(USUARIOS), ALLOWED_HOSTS: "tienda.example.co" };
const dirs = [];
const servidores = [];

async function levantar(env = ENV, extra = {}) {
  const dirCache = mkdtempSync(join(tmpdir(), "importa-panel-"));
  dirs.push(dirCache);
  const s = crearServidor({ env, dirCache, fetch: () => { throw new Error("sin red"); }, ...extra });
  servidores.push(s);
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${s.address().port}`;
}

function pedir(base, path, { method = "GET", headers = {}, cuerpo } = {}) {
  const u = new URL(base);
  const datos = cuerpo === undefined ? null : JSON.stringify(cuerpo);
  return new Promise((res, rej) => {
    const req = http.request({
      host: u.hostname, port: u.port, path, method,
      headers: { ...(datos ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(datos) } : {}), ...headers },
    }, (r) => {
      const trozos = [];
      r.on("data", (c) => trozos.push(c));
      r.on("end", () => {
        const texto = Buffer.concat(trozos).toString("utf8");
        let json = null;
        try { json = JSON.parse(texto); } catch { json = null; }
        res({ status: r.statusCode, headers: r.headers, texto, json });
      });
    });
    req.on("error", rej);
    if (datos) req.write(datos);
    req.end();
  });
}

const cookieDe = (usuario, rol, env = ENV) => ({ Cookie: `importa_panel=${crearToken({ usuario, rol }, env)}` });
const ADMIN = cookieDe("admin", "admin");
const VENDEDOR = cookieDe("ventas", "vendedor");

let base;
let origen;
before(async () => {
  base = await levantar();
  origen = { Origin: base };
});
after(async () => {
  await Promise.all(servidores.map((s) => new Promise((r) => s.close(r))));
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

test("sin sesión, la API interna responde 401 y las rutas públicas antiguas ya no existen", async () => {
  for (const ruta of ["/api/admin/ofertas", "/api/admin/parametros", "/api/admin/estado", "/api/admin/referencia?q=tv", "/api/admin/imagen?url=x", "/api/admin/sesion"]) {
    const r = await pedir(base, ruta);
    assert.equal(r.status, 401, ruta);
    assert.equal(r.headers["x-robots-tag"], "noindex, nofollow");
  }
  for (const ruta of ["/api/ofertas", "/api/parametros", "/api/estado", "/api/referencia?q=tv", "/api/imagen?url=x"]) {
    assert.equal((await pedir(base, ruta)).status, 404, ruta);
  }
});

test("sin sesión, /admin muestra el ingreso y los archivos del panel y del motor de costos no se sirven", async () => {
  const r = await pedir(base, "/admin");
  assert.equal(r.status, 200);
  assert.match(r.texto, /form-ingreso/);
  assert.doesNotMatch(r.texto, /Ranking de oportunidades|app\.js/);
  for (const ruta of ["/admin/index.html", "/admin/app.js", "/admin/componentes/ranking.js", "/admin/servicios/api.js",
    "/compartido/motor/costos.js", "/compartido/parametros/parametros.js", "/compartido/cotizacion/precio.js", "/compartido/motor/ranking.js"]) {
    assert.equal((await pedir(base, ruta)).status, 404, ruta);
  }
  assert.equal((await pedir(base, "/admin/ingreso.js")).status, 200);
  for (const ruta of ["/compartido/formato/formato.js", "/compartido/catalogo/filtros.js", "/compartido/cotizacion/cotizacion.js", "/compartido/categorias/categorias.js"]) {
    assert.equal((await pedir(base, ruta)).status, 200, ruta);
  }
});

test("el código público no importa el motor de costos ni los parámetros", async () => {
  for (const ruta of ["/cliente.js", "/tienda.js", "/carrito.js", "/servicios/cliente.js", "/compartido/cotizacion/cotizacion.js"]) {
    const r = await pedir(base, ruta);
    assert.equal(r.status, 200, ruta);
    assert.doesNotMatch(r.texto, /motor\/costos|parametros\/parametros|cotizacion\/precio|\/api\/admin|\/api\/parametros/, ruta);
  }
});

test("ingreso: exige origen propio, rechaza credenciales malas y crea una cookie HttpOnly y SameSite=Strict", async () => {
  const cuerpo = { usuario: "admin", clave: CLAVE };
  assert.equal((await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo })).status, 403);
  assert.equal((await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo, headers: { Origin: "https://evil.example.com" } })).status, 403);
  const mala = await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "admin", clave: "otra-clave-mala" }, headers: origen });
  assert.equal(mala.status, 401);
  assert.equal(mala.headers["set-cookie"], undefined);
  const inexistente = await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "nadie", clave: CLAVE }, headers: origen });
  assert.equal(inexistente.status, 401);
  assert.equal(inexistente.json.error.mensaje, mala.json.error.mensaje);

  const ok = await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "ADMIN ", clave: CLAVE }, headers: origen });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json, { usuario: "admin", rol: "admin", permisos: ["panel", "costos", "sistema"] });
  const cookie = ok.headers["set-cookie"][0];
  assert.match(cookie, /^importa_panel=[\w-]+\.[\w-]+;/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  const sesion = { Cookie: cookie.split(";")[0] };
  const panel = await pedir(base, "/admin", { headers: sesion });
  assert.match(panel.texto, /Ranking de oportunidades/);
  assert.equal((await pedir(base, "/admin/app.js", { headers: sesion })).status, 200);
  assert.equal((await pedir(base, "/api/admin/sesion", { headers: sesion })).json.usuario, "admin");
});

test("cookie Secure fuera de localhost y salir la borra", async () => {
  const r = await pedir(base, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "admin", clave: CLAVE }, headers: { Host: "tienda.example.co", Origin: "https://tienda.example.co" } });
  assert.equal(r.status, 200);
  assert.match(r.headers["set-cookie"][0], /; Secure/);
  const salir = await pedir(base, "/api/admin/salir", { method: "POST", cuerpo: {}, headers: origen });
  assert.equal(salir.status, 200);
  assert.match(salir.headers["set-cookie"][0], /importa_panel=;.*Max-Age=0/);
});

test("autorización por rol: el vendedor ve costos pero no la configuración del sistema", async () => {
  assert.equal((await pedir(base, "/api/admin/parametros", { headers: VENDEDOR })).status, 200);
  assert.equal((await pedir(base, "/api/admin/ofertas", { headers: VENDEDOR })).status, 200);
  const estado = await pedir(base, "/api/admin/estado", { headers: VENDEDOR });
  assert.equal(estado.status, 403);
  assert.equal(estado.json.error.codigo, "sin_permiso");
  assert.equal((await pedir(base, "/api/admin/estado", { headers: ADMIN })).status, 200);
});

test("tokens alterados, vencidos, de usuarios retirados o con rol cambiado no sirven", async () => {
  const [datos, firma] = ADMIN.Cookie.split("=")[1].split(".");
  const falso = Buffer.from(JSON.stringify({ u: "admin", r: "admin", exp: 9999999999 })).toString("base64url");
  for (const token of [`${falso}.${firma}`, `${datos}.${firma.slice(0, -2)}xx`, `${datos}`, `${datos}.${firma}.extra`, ""]) {
    assert.equal((await pedir(base, "/api/admin/sesion", { headers: { Cookie: `importa_panel=${token}` } })).status, 401, token);
  }
  const vencido = crearToken({ usuario: "admin", rol: "admin" }, ENV, Date.now() - 9 * 60 * 60 * 1000);
  assert.equal(verificarToken(vencido, ENV), null);
  const sinVentas = { ...ENV, PANEL_USUARIOS: JSON.stringify([USUARIOS[0]]) };
  assert.equal(verificarToken(VENDEDOR.Cookie.split("=")[1], sinVentas), null);
  const ascendido = { ...ENV, PANEL_USUARIOS: JSON.stringify([USUARIOS[0], { ...USUARIOS[1], rol: "admin" }]) };
  assert.equal(verificarToken(VENDEDOR.Cookie.split("=")[1], ascendido), null);
  const otroSecreto = { ...ENV, PANEL_SECRETO: "y".repeat(48) };
  assert.equal(verificarToken(ADMIN.Cookie.split("=")[1], otroSecreto), null);
});

test("bloquea el ingreso tras varios intentos fallidos", async () => {
  const b = await levantar();
  const h = { Origin: b };
  for (let i = 0; i < 8; i++) {
    assert.equal((await pedir(b, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "ventas", clave: `mala-${i}-xxxxxx` }, headers: h })).status, 401);
  }
  const r = await pedir(b, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "ventas", clave: CLAVE }, headers: h });
  assert.equal(r.status, 429);
  let t = 0;
  const lim = crearLimitadorIngreso({ intentos: 2, ventanaMs: 1000, ahora: () => t });
  lim.fallo(["a"]);
  lim.fallo(["a"]);
  assert.equal(lim.bloqueado(["a"]), true);
  t = 1500;
  assert.equal(lim.bloqueado(["a"]), false);
});

test("sin usuarios o con secreto corto el panel queda cerrado", async () => {
  for (const env of [{ IMPORTA_SIN_RED: "1" }, { ...ENV, PANEL_SECRETO: "corto" }, { ...ENV, PANEL_USUARIOS: "no es json" }]) {
    const b = await levantar(env);
    const r = await pedir(b, "/api/admin/ingresar", { method: "POST", cuerpo: { usuario: "admin", clave: CLAVE }, headers: { Origin: b } });
    assert.equal(r.status, 503);
    assert.equal((await pedir(b, "/api/admin/ofertas", { headers: ADMIN })).status, 401);
    assert.match((await pedir(b, "/admin", { headers: ADMIN })).texto, /form-ingreso/);
  }
});

test("la API pública no expone costos, márgenes ni proveedores", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "importa-cat-"));
  dirs.push(tmp);
  const ruta = join(tmp, "catalogo.json");
  writeFileSync(ruta, JSON.stringify([{ id: "x1", nombre: "Producto", precioCop: 100000, precioAnteriorCop: 120000, costoCop: 50000, costoUsd: 12, proveedor: "Proveedor S.A.", margenPct: 40, notasInternas: "no mostrar" }]));
  const b = await levantar({ ...ENV, IMPORTA_CATALOGO: ruta });
  const cat = await pedir(b, "/api/catalogo");
  assert.equal(cat.json.productos[0].precioAnteriorCop, 120000);
  assert.doesNotMatch(cat.texto, /costo|proveedor|margen|notasInternas|Proveedor S\.A\./i);

  const cond = await pedir(b, "/api/cotizacion/condiciones");
  assert.equal(cond.status, 200);
  assert.ok(cond.json.categorias.length > 0);
  assert.doesNotMatch(cond.texto, /margen|tarifa|comision|pesoLb|seguro|spread|redondeo|wompi/i);

  const calc = await pedir(b, "/api/cotizacion/calcular", { method: "POST", cuerpo: { precioUsd: 99, cantidad: 2, categoriaId: "calzado" }, headers: { Origin: b } });
  assert.equal(calc.status, 200);
  assert.equal(calc.json.valido, true);
  assert.deepEqual(Object.keys(calc.json).sort(), ["cantidad", "categoriaId", "diasEntrega", "pesoEstimadoLb", "precioUnitarioCop", "precioUsd", "superaLimites", "totalCop", "trm", "valido"]);
  assert.equal(calc.json.totalCop, calc.json.precioUnitarioCop * 2);
  assert.doesNotMatch(calc.texto, /margen|costo|utilidad|impuesto|comision/i);
  for (const cuerpo of [{ precioUsd: -1 }, { precioUsd: "abc" }, { precioUsd: 10, cantidad: 7 }, { precioUsd: 10, cantidad: 1.5 }, { precioUsd: 1e9 }]) {
    assert.equal((await pedir(b, "/api/cotizacion/calcular", { method: "POST", cuerpo, headers: { Origin: b } })).status, 400, JSON.stringify(cuerpo));
  }
});

test("/cotizar redirige a la tienda en la raíz", async () => {
  const r = await pedir(base, "/cotizar");
  assert.equal(r.status, 308);
  assert.equal(r.headers.location, "/");
  const raiz = await pedir(base, "/");
  assert.match(raiz.texto, /vista-carrito/);
  assert.doesNotMatch(raiz.texto, /Ranking de oportunidades/);
});

test("rutas codificadas no saltan la lista blanca de archivos públicos", async () => {
  for (const ruta of ["/compartido/formato/%2e%2e/motor/costos.js", "/compartido/formato%2f..%2fmotor%2fcostos.js", "/compartido/catalogo/..%2f..%2fadmin/app.js",
    "/admin/ingreso.js/../app.js", "/admin/%2e%2e/admin/app.js", "/%2e%2e/admin/app.js", "/admin%2fapp.js", "/../config/parametros.default.json"]) {
    const r = await pedir(base, ruta);
    assert.ok([400, 403, 404].includes(r.status), `${ruta}: ${r.status}`);
    assert.doesNotMatch(r.texto, /calcularCosto|margenObjetivo|getParametros/, ruta);
  }
});
