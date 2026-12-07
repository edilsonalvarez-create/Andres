import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crearContexto, RAIZ } from "./contexto.js";
import { crearEstatico, CABECERAS_SEGURIDAD } from "./estatico.js";
import { error, ok } from "./respuestas.js";
import { canonizarRuta, esRecursoProtegido } from "./canon.js";
import { ofertas } from "./rutas/ofertas.js";
import { trm } from "./rutas/trm.js";
import { estado } from "./rutas/estado.js";
import { referencia } from "./rutas/referencia.js";
import { parametros } from "./rutas/parametros.js";
import { imagen } from "./rutas/imagen.js";
import { productoCotizacion } from "./rutas/cotizacion.js";
import { catalogo } from "./rutas/catalogo.js";
import { tienda } from "./rutas/tienda.js";
import { cotizarPublico } from "./rutas/cotizar.js";
import { ofertasExclusivas } from "./rutas/ofertas-exclusivas.js";
import { cotizarFoto, crearLimitador, MAX_CUERPO_FOTO } from "./rutas/cotizar-foto.js";
import { referenciaIa, crearCupoDiario } from "./rutas/referencia-ia.js";
import { buscarPrecio } from "./rutas/buscar-precio.js";
import { iniciarPago, estadoPago } from "./rutas/pago.js";
import { cargarEnvLocal } from "./env.js";
import {
  BLOQUEO_MS,
  cabeceraCookie,
  claveCoincide,
  cookieDe,
  crearHash,
  crearIntentos,
  firmarSesion,
  leerSesion,
  secretoValido,
  usuariosDe,
} from "./sesion.js";

const RUTAS_VIEJAS = new Set(["/api/ofertas", "/api/trm", "/api/estado", "/api/referencia", "/api/parametros", "/api/imagen"]);

const RUTAS_PUBLICAS = {
  "/api/tienda": (app) => tienda(app),
  "/api/catalogo": (app) => catalogo(app),
  "/api/cotizacion/producto": (app, params) => productoCotizacion(app, params),
  "/api/cotizar": (app, params) => cotizarPublico(app, params),
  "/api/ofertas-exclusivas": (app) => ofertasExclusivas(app),
  "/api/pago/estado": (app, params) => estadoPago(app, params),
};

const RUTAS_ADMIN = {
  "/api/admin/ofertas": (app) => ofertas(app),
  "/api/admin/trm": (app) => trm(app),
  "/api/admin/estado": (app) => estado(app),
  "/api/admin/referencia": (app, params) => referencia(app, params),
  "/api/admin/parametros": (app) => parametros(app),
  "/api/admin/imagen": (app, params) => imagen(app, params),
  "/api/admin/referencia-ia": () => null,
  "/api/admin/buscar-precio": () => null,
  "/api/admin/sesion": (_app, _params, sesion) => ok({ usuario: sesion.usuario, rol: sesion.rol }),
};

const SOLO_ADMIN = new Set(["/api/admin/estado"]);
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const HASH_FALSO = crearHash("clave-de-relleno-no-valida");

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

function leerCuerpo(req, max = 4096) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > max) {
        reject(Object.assign(new Error("grande"), { codigo: "cuerpo_grande" }));
        req.destroy();
        return;
      }
      trozos.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(trozos).toString("utf8")));
    req.on("error", reject);
  });
}

export function crearManejador({ env = {}, fetch, dirCache, dirWeb, dirCompartido } = {}) {
  const app = crearContexto({ env, fetch, dirCache });
  const limitadorFoto = crearLimitador();
  const cupoReferenciaIa = crearCupoDiario();
  const cupoBuscarPrecio = crearCupoDiario();
  const servirEstatico = crearEstatico({ rutaWeb: dirWeb ?? join(RAIZ, "web"), rutaCompartido: dirCompartido ?? join(RAIZ, "compartido") });
  const intentos = crearIntentos();
  const hostsPermitidos = new Set([
    ...HOSTS_LOCALES,
    ...hostsDeVercel(env),
    ...String(env.ALLOWED_HOSTS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
  ]);

  function enviar(res, status, tipo, cuerpo, sinCuerpo = false, extra = {}) {
    const buf = Buffer.isBuffer(cuerpo) ? cuerpo : Buffer.from(cuerpo);
    res.writeHead(status, { "Content-Type": tipo, "Content-Length": buf.length, "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD, ...extra });
    res.end(sinCuerpo ? undefined : buf);
  }

  function enviarJson(res, { status, cuerpo }, sinCuerpo = false, extra = {}) {
    enviar(res, status, "application/json; charset=utf-8", JSON.stringify(cuerpo), sinCuerpo, extra);
  }

  function sesionDe(req) {
    if (!secretoValido(env.PANEL_SECRETO)) return null;
    const token = cookieDe(req.headers.cookie);
    if (!token) return null;
    return leerSesion(token, env.PANEL_SECRETO, Date.now());
  }

  function cookieSegura(req) {
    return req.headers["x-forwarded-proto"] === "https";
  }

  async function ingresar(req, res, sinCuerpo) {
    if (!secretoValido(env.PANEL_SECRETO) || usuariosDe(env).length === 0) {
      return enviarJson(res, error(503, "panel_no_configurado", "El panel no está configurado"), sinCuerpo);
    }
    let datos;
    try {
      datos = JSON.parse(await leerCuerpo(req) || "{}");
    } catch (e) {
      const codigo = e?.codigo === "cuerpo_grande" ? "cuerpo_grande" : "solicitud_invalida";
      return enviarJson(res, error(400, codigo, "Solicitud inválida"), sinCuerpo);
    }
    if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
      return enviarJson(res, error(400, "solicitud_invalida", "Solicitud inválida"), sinCuerpo);
    }
    const usuario = String(datos.usuario ?? "").trim();
    const clave = String(datos.clave ?? "");
    if (!/^[a-z0-9._-]{1,40}$/i.test(usuario) || clave.length < 1 || clave.length > 200) {
      return enviarJson(res, error(401, "credenciales_invalidas", "Usuario o contraseña incorrectos."), sinCuerpo);
    }
    const id = usuario.toLowerCase();
    const ahora = Date.now();
    if (intentos.bloqueado(id, ahora)) {
      return enviarJson(res, error(429, "ingreso_bloqueado", `Demasiados intentos. El ingreso queda bloqueado ${BLOQUEO_MS / 60000} minutos.`), sinCuerpo);
    }
    const cuenta = usuariosDe(env).find((u) => u.usuario.toLowerCase() === id);
    const okClave = claveCoincide(clave, cuenta || HASH_FALSO);
    if (!cuenta || !okClave) {
      intentos.fallo(id, ahora);
      if (intentos.bloqueado(id, ahora)) {
        return enviarJson(res, error(429, "ingreso_bloqueado", `Demasiados intentos. El ingreso queda bloqueado ${BLOQUEO_MS / 60000} minutos.`), sinCuerpo);
      }
      return enviarJson(res, error(401, "credenciales_invalidas", "Usuario o contraseña incorrectos."), sinCuerpo);
    }
    intentos.exito(id);
    const token = firmarSesion({ usuario: cuenta.usuario, rol: cuenta.rol }, env.PANEL_SECRETO, ahora);
    return enviarJson(res, ok({ ok: true, rol: cuenta.rol }), sinCuerpo, { "Set-Cookie": cabeceraCookie(token, { seguro: cookieSegura(req) }) });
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
      const canon = canonizarRuta(url.pathname);
      if (canon.estado) return enviarJson(res, error(canon.estado, canon.estado === 400 ? "solicitud_invalida" : canon.estado === 403 ? "prohibido" : "no_encontrado", "Ruta no encontrada"), esHead);
      const ruta = canon.ruta;
      const baja = ruta.toLowerCase();
      if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "POST") {
        res.setHeader("Allow", "GET, HEAD, POST");
        return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"));
      }
      if (baja === "/cotizar") {
        res.writeHead(302, { Location: "/#/cotizar", "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD });
        res.end();
        return;
      }
      const esApi = baja === "/api" || baja.startsWith("/api/");
      if (esApi) {
        if (RUTAS_VIEJAS.has(baja)) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead);
        if (baja === "/api/admin/ingreso") {
          if (req.method !== "POST") {
            res.setHeader("Allow", "POST");
            return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
          }
          return ingresar(req, res, esHead);
        }
        if (baja === "/api/admin/salir") {
          if (req.method !== "POST") {
            res.setHeader("Allow", "POST");
            return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
          }
          return enviarJson(res, ok({ ok: true }), esHead, { "Set-Cookie": cabeceraCookie("", { borrar: true, seguro: cookieSegura(req) }) });
        }
        if (baja === "/api/admin" || baja.startsWith("/api/admin/")) {
          const sesion = sesionDe(req);
          if (!sesion) return enviarJson(res, error(401, "no_autorizado", "Se requiere sesión"), esHead);
          if (req.method === "POST") {
            res.setHeader("Allow", "GET, HEAD");
            return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
          }
          if (SOLO_ADMIN.has(baja) && sesion.rol !== "admin") {
            return enviarJson(res, error(403, "prohibido", "No tiene permiso para ver el estado de las fuentes ni las variables de configuración"), esHead);
          }
          const manejador = Object.hasOwn(RUTAS_ADMIN, baja) ? RUTAS_ADMIN[baja] : null;
          if (!manejador) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead);
          if (baja === "/api/admin/referencia-ia") return enviarJson(res, await referenciaIa(app, url.searchParams, cupoReferenciaIa), esHead);
          if (baja === "/api/admin/buscar-precio") return enviarJson(res, await buscarPrecio(app, url.searchParams, cupoBuscarPrecio), esHead);
          return enviarJson(res, await manejador(app, url.searchParams, sesion), esHead);
        }
        if (baja === "/api/pago/iniciar") {
          if (req.method !== "POST") {
            res.setHeader("Allow", "POST");
            return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
          }
          let datos;
          try {
            datos = JSON.parse(await leerCuerpo(req, 64 * 1024) || "{}");
          } catch {
            return enviarJson(res, error(400, "solicitud_invalida", "Solicitud inválida"));
          }
          const host = hostDe(req.headers.host);
          const local = HOSTS_LOCALES.has(host);
          const origen = `${local ? "http" : "https"}://${local ? String(req.headers.host).trim().toLowerCase() : host}`;
          return enviarJson(res, await iniciarPago(app, datos, origen));
        }
        if (baja === "/api/cotizar/foto") {
          if (req.method !== "POST") {
            res.setHeader("Allow", "POST");
            return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
          }
          let datos;
          try {
            datos = JSON.parse(await leerCuerpo(req, MAX_CUERPO_FOTO) || "{}");
          } catch (e) {
            const codigo = e?.codigo === "cuerpo_grande" ? "cuerpo_grande" : "solicitud_invalida";
            return enviarJson(res, error(codigo === "cuerpo_grande" ? 413 : 400, codigo, "Solicitud inválida"));
          }
          const ip = String(req.headers["x-real-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "").split(",")[0].trim();
          return enviarJson(res, await cotizarFoto(app, datos, ip, limitadorFoto));
        }
        const publica = Object.hasOwn(RUTAS_PUBLICAS, baja) ? RUTAS_PUBLICAS[baja] : null;
        if (!publica) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead);
        if (req.method === "POST") {
          res.setHeader("Allow", "GET, HEAD");
          return enviarJson(res, error(405, "metodo_no_permitido", "Solo se permite GET y HEAD"), esHead);
        }
        return enviarJson(res, await publica(app, url.searchParams), esHead);
      }
      if (req.method === "POST") {
        res.setHeader("Allow", "GET, HEAD");
        return enviarJson(res, error(405, "metodo_no_permitido", "Método no permitido"), esHead);
      }
      if (baja === "/admin") {
        const archivo = await servirEstatico(sesionDe(req) ? "/index.html" : "/ingreso.html");
        return enviar(res, archivo.status, archivo.tipo, archivo.cuerpo, esHead);
      }
      if (esRecursoProtegido(baja) && !sesionDe(req)) {
        return enviarJson(res, error(404, "no_encontrado", "No encontrado"), esHead);
      }
      const archivo = await servirEstatico(ruta);
      enviar(res, archivo.status, archivo.tipo, archivo.cuerpo, esHead);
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
  cargarEnvLocal();
  const puerto = process.env.PORT === undefined || process.env.PORT === "" ? 3000 : Number(process.env.PORT);
  const servidor = crearServidor({ env: process.env, fetch: globalThis.fetch });
  servidor.listen(puerto, process.env.HOST || "127.0.0.1", () => {
    console.log(`ESCUCHANDO ${servidor.address().port}`);
  });
}
