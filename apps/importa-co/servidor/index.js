import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crearContexto, RAIZ } from "./contexto.js";
import { crearEstatico, CABECERAS_SEGURIDAD } from "./estatico.js";
import { error, ok } from "./respuestas.js";
import { ofertas } from "./rutas/ofertas.js";
import { trm } from "./rutas/trm.js";
import { estado } from "./rutas/estado.js";
import { referencia } from "./rutas/referencia.js";
import { parametros } from "./rutas/parametros.js";
import { imagen } from "./rutas/imagen.js";
import { productoCotizacion } from "./rutas/cotizacion.js";
import { catalogo } from "./rutas/catalogo.js";
import { tienda } from "./rutas/tienda.js";
import { productoFoto } from "./rutas/foto.js";
import { buscarPrecioUsa } from "./rutas/buscar.js";
import { calcularPrecio, condicionesPublicas } from "./rutas/precio.js";
import { autenticar, cookieBorrada, cookieSesion, crearLimitadorIngreso, crearToken, leerCookie, panelConfigurado, tienePermiso, verificarToken, COOKIE } from "./auth.js";

const RUTAS_API = {
  "/api/trm": (app) => trm(app),
  "/api/cotizacion/producto": (app, params) => productoCotizacion(app, params),
  "/api/cotizacion/condiciones": (app) => condicionesPublicas(app),
  "/api/catalogo": (app) => catalogo(app),
  "/api/tienda": (app) => tienda(app),
};

const RUTAS_POST = {
  "/api/cotizacion/foto": (app, cuerpo, info) => productoFoto(app, cuerpo, info),
  "/api/cotizacion/buscar": (app, cuerpo, info) => buscarPrecioUsa(app, cuerpo, info),
  "/api/cotizacion/calcular": (app, cuerpo) => calcularPrecio(app, cuerpo),
};

const RUTAS_ADMIN = {
  "/api/admin/sesion": { permiso: null, fn: (app, params, sesion) => ok(sesion) },
  "/api/admin/ofertas": { permiso: "panel", fn: (app) => ofertas(app) },
  "/api/admin/referencia": { permiso: "panel", fn: (app, params) => referencia(app, params) },
  "/api/admin/imagen": { permiso: "panel", fn: (app, params) => imagen(app, params) },
  "/api/admin/parametros": { permiso: "costos", fn: (app) => parametros(app) },
  "/api/admin/estado": { permiso: "sistema", fn: (app) => estado(app) },
};

const POST_SESION = new Set(["/api/admin/ingresar", "/api/admin/salir"]);

const CABECERAS_PRIVADAS = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store, private" };

const MAX_CUERPO = 5 * 1024 * 1024;

function leerCuerpo(req) {
  return new Promise((resolver, rechazar) => {
    const partes = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > MAX_CUERPO) {
        rechazar(Object.assign(new Error("grande"), { codigo: "imagen_grande" }));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on("end", () => resolver(Buffer.concat(partes).toString("utf8")));
    req.on("error", rechazar);
  });
}

function ipDe(req) {
  const fwd = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return fwd || req.socket?.remoteAddress || "?";
}

const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function hostDe(cabecera) {
  const h = String(cabecera ?? "").trim().toLowerCase();
  if (!h) return null;
  if (h.startsWith("[")) {
    const fin = h.indexOf("]");
    return fin < 0 ? null : h.slice(0, fin + 1);
  }
  return h.split(":")[0];
}

export function hostsDeVercel(env = {}) {
  return [env.VERCEL_URL, env.VERCEL_BRANCH_URL, env.VERCEL_PROJECT_PRODUCTION_URL].map((x) => hostDe(x)).filter(Boolean);
}

export function crearManejador({ env = {}, fetch, dirCache, dirWeb, dirCompartido, dirAdmin } = {}) {
  const app = crearContexto({ env, fetch, dirCache });
  const servirEstatico = crearEstatico({ rutaWeb: dirWeb ?? join(RAIZ, "web"), rutaCompartido: dirCompartido ?? join(RAIZ, "compartido"), rutaAdmin: dirAdmin ?? join(RAIZ, "admin") });
  const limitadorIngreso = crearLimitadorIngreso();
  const hostsPermitidos = new Set([
    ...HOSTS_LOCALES,
    ...hostsDeVercel(env),
    ...String(env.ALLOWED_HOSTS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
  ]);

  function enviar(res, status, tipo, cuerpo, sinCuerpo = false, extra = {}) {
    res.writeHead(status, { "Content-Type": tipo, "Content-Length": Buffer.byteLength(cuerpo), "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD, ...extra });
    res.end(sinCuerpo ? undefined : cuerpo);
  }

  function enviarJson(res, { status, cuerpo }, sinCuerpo = false, extra = {}) {
    enviar(res, status, "application/json; charset=utf-8", JSON.stringify(cuerpo), sinCuerpo, extra);
  }

  function origenPermitido(req, { obligatorio = false } = {}) {
    const origen = req.headers.origin;
    if (!origen) return !obligatorio;
    try {
      return hostsPermitidos.has(new URL(origen).hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  async function leerJson(req, res) {
    if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
      enviarJson(res, error(415, "tipo_no_soportado", "Se espera application/json"));
      return undefined;
    }
    try {
      return JSON.parse(await leerCuerpo(req));
    } catch (e) {
      enviarJson(res, e?.codigo === "imagen_grande" ? error(413, "imagen_grande", "La imagen es demasiado grande") : error(400, "solicitud_invalida", "JSON inválido"));
      return undefined;
    }
  }

  async function manejarSesion(req, res, ruta, segura) {
    const extra = { ...CABECERAS_PRIVADAS };
    if (!origenPermitido(req, { obligatorio: true })) return enviarJson(res, error(403, "origen_no_permitido", "Origen no permitido"), false, extra);
    if (ruta === "/api/admin/salir") {
      return enviarJson(res, ok({ salio: true }), false, { ...extra, "Set-Cookie": cookieBorrada({ segura }) });
    }
    if (!panelConfigurado(env)) return enviarJson(res, error(503, "panel_no_configurado", "El panel no tiene usuarios configurados"), false, extra);
    const cuerpo = await leerJson(req, res);
    if (cuerpo === undefined) return;
    const usuario = String(cuerpo?.usuario ?? "").trim().toLowerCase().slice(0, 60);
    const claves = [`ip:${ipDe(req)}`, `u:${usuario}`];
    if (limitadorIngreso.bloqueado(claves)) return enviarJson(res, error(429, "demasiados_intentos", "Demasiados intentos. Espera 15 minutos."), false, extra);
    const quien = autenticar(usuario, String(cuerpo?.clave ?? "").slice(0, 200), env);
    if (!quien) {
      limitadorIngreso.fallo(claves);
      return enviarJson(res, error(401, "credenciales_invalidas", "Usuario o contraseña incorrectos"), false, extra);
    }
    limitadorIngreso.exito(claves);
    const token = crearToken(quien, env);
    return enviarJson(res, ok(verificarToken(token, env)), false, { ...extra, "Set-Cookie": cookieSesion(token, { segura }) });
  }

  return async (req, res) => {
    const esHead = req.method === "HEAD";
    try {
      if (!hostsPermitidos.has(hostDe(req.headers.host))) {
        return enviarJson(res, error(421, "host_no_permitido", "Cabecera Host no permitida"), esHead);
      }
      let url;
      try {
        url = new URL(req.url ?? "/", "http://localhost");
      } catch {
        return enviarJson(res, error(400, "solicitud_invalida", "URL inválida"), esHead);
      }
      const segura = !HOSTS_LOCALES.has(hostDe(req.headers.host));
      const sesion = verificarToken(leerCookie(req.headers.cookie, COOKIE), env);
      const puede = (permiso) => tienePermiso(sesion, permiso);
      const esApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
      const esAdminApi = url.pathname.startsWith("/api/admin/");
      if (req.method === "POST" && POST_SESION.has(url.pathname)) return manejarSesion(req, res, url.pathname, segura);
      if (req.method === "POST" && Object.hasOwn(RUTAS_POST, url.pathname)) {
        if (!origenPermitido(req)) return enviarJson(res, error(403, "origen_no_permitido", "Origen no permitido"));
        const cuerpo = await leerJson(req, res);
        if (cuerpo === undefined) return;
        return enviarJson(res, await RUTAS_POST[url.pathname](app, cuerpo, { ip: ipDe(req) }));
      }
      if (req.method !== "GET" && !esHead) {
        res.setHeader("Allow", "GET, HEAD");
        return enviarJson(res, error(405, "metodo_no_permitido", "Solo se permite GET y HEAD"));
      }
      if (esAdminApi) {
        const ruta = Object.hasOwn(RUTAS_ADMIN, url.pathname) ? RUTAS_ADMIN[url.pathname] : null;
        if (!ruta) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead, CABECERAS_PRIVADAS);
        if (!sesion) return enviarJson(res, error(401, "no_autenticado", "Inicia sesión en el panel"), esHead, CABECERAS_PRIVADAS);
        if (ruta.permiso && !puede(ruta.permiso)) return enviarJson(res, error(403, "sin_permiso", "Tu rol no tiene acceso a esta información"), esHead, CABECERAS_PRIVADAS);
        return enviarJson(res, await ruta.fn(app, url.searchParams, sesion), esHead, CABECERAS_PRIVADAS);
      }
      if (esApi) {
        const manejador = Object.hasOwn(RUTAS_API, url.pathname) ? RUTAS_API[url.pathname] : null;
        if (!manejador) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead);
        return enviarJson(res, await manejador(app, url.searchParams), esHead);
      }
      const r = await servirEstatico(url.pathname, { sesion, puede });
      if (r.redireccion) {
        res.writeHead(r.status, { Location: r.redireccion, "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD });
        return res.end();
      }
      enviar(res, r.status, r.tipo, r.cuerpo, esHead, r.privado ? CABECERAS_PRIVADAS : {});
    } catch {
      console.error("Error interno del servidor (error_interno)");
      if (!res.headersSent) enviarJson(res, error(500, "error_interno", "Error interno del servidor"), esHead);
      else res.end();
    }
  };
}

export function crearServidor(opciones = {}) {
  return createServer(crearManejador(opciones));
}

const esPrincipal = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (esPrincipal) {
  const puerto = process.env.PORT === undefined || process.env.PORT === "" ? 3000 : Number(process.env.PORT);
  const servidor = crearServidor({ env: process.env, fetch: globalThis.fetch });
  servidor.listen(puerto, process.env.HOST || "127.0.0.1", () => {
    console.log(`ESCUCHANDO ${servidor.address().port}`);
  });
}
