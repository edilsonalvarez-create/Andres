import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { crearContexto, RAIZ } from "./contexto.js";
import { crearEstatico, CABECERAS_SEGURIDAD } from "./estatico.js";
import { error } from "./respuestas.js";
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

const RUTAS_API = {
  "/api/ofertas": (app) => ofertas(app),
  "/api/trm": (app) => trm(app),
  "/api/estado": (app) => estado(app),
  "/api/referencia": (app, params) => referencia(app, params),
  "/api/parametros": (app) => parametros(app),
  "/api/imagen": (app, params) => imagen(app, params),
  "/api/cotizacion/producto": (app, params) => productoCotizacion(app, params),
  "/api/catalogo": (app) => catalogo(app),
  "/api/tienda": (app) => tienda(app),
};

const RUTAS_POST = {
  "/api/cotizacion/foto": (app, cuerpo, info) => productoFoto(app, cuerpo, info),
  "/api/cotizacion/buscar": (app, cuerpo, info) => buscarPrecioUsa(app, cuerpo, info),
};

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

export function crearManejador({ env = {}, fetch, dirCache, dirWeb, dirCompartido } = {}) {
  const app = crearContexto({ env, fetch, dirCache });
  const servirEstatico = crearEstatico({ rutaWeb: dirWeb ?? join(RAIZ, "web"), rutaCompartido: dirCompartido ?? join(RAIZ, "compartido") });
  const hostsPermitidos = new Set([
    ...HOSTS_LOCALES,
    ...hostsDeVercel(env),
    ...String(env.ALLOWED_HOSTS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean),
  ]);

  function enviar(res, status, tipo, cuerpo, sinCuerpo = false) {
    res.writeHead(status, { "Content-Type": tipo, "Content-Length": Buffer.byteLength(cuerpo), "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD });
    res.end(sinCuerpo ? undefined : cuerpo);
  }

  function enviarJson(res, { status, cuerpo }, sinCuerpo = false) {
    enviar(res, status, "application/json; charset=utf-8", JSON.stringify(cuerpo), sinCuerpo);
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
      const esApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
      if (req.method === "POST" && Object.hasOwn(RUTAS_POST, url.pathname)) {
        const origen = req.headers.origin;
        if (origen) {
          let hostOrigen = null;
          try { hostOrigen = new URL(origen).hostname.toLowerCase(); } catch {}
          if (!hostsPermitidos.has(hostOrigen)) return enviarJson(res, error(403, "origen_no_permitido", "Origen no permitido"));
        }
        if (!/^application\/json\b/i.test(String(req.headers["content-type"] ?? ""))) {
          return enviarJson(res, error(415, "tipo_no_soportado", "Se espera application/json"));
        }
        let cuerpo;
        try {
          cuerpo = JSON.parse(await leerCuerpo(req));
        } catch (e) {
          return enviarJson(res, e?.codigo === "imagen_grande" ? error(413, "imagen_grande", "La imagen es demasiado grande") : error(400, "solicitud_invalida", "JSON inválido"));
        }
        return enviarJson(res, await RUTAS_POST[url.pathname](app, cuerpo, { ip: ipDe(req) }));
      }
      if (req.method !== "GET" && !esHead) {
        res.setHeader("Allow", "GET, HEAD");
        return enviarJson(res, error(405, "metodo_no_permitido", "Solo se permite GET y HEAD"));
      }
      if (esApi) {
        const manejador = Object.hasOwn(RUTAS_API, url.pathname) ? RUTAS_API[url.pathname] : null;
        if (!manejador) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"), esHead);
        return enviarJson(res, await manejador(app, url.searchParams), esHead);
      }
      const r = await servirEstatico(url.pathname);
      enviar(res, r.status, r.tipo, r.cuerpo, esHead);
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
