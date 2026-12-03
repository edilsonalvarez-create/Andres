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

const RUTAS_API = {
  "/api/ofertas": (app) => ofertas(app),
  "/api/trm": (app) => trm(app),
  "/api/estado": (app) => estado(app),
  "/api/referencia": (app, params) => referencia(app, params),
  "/api/parametros": (app) => parametros(app),
};

export function crearServidor({ env = {}, fetch, dirCache } = {}) {
  const app = crearContexto({ env, fetch, dirCache });
  const servirEstatico = crearEstatico({ rutaWeb: join(RAIZ, "web"), rutaCompartido: join(RAIZ, "compartido") });

  function enviar(res, status, tipo, cuerpo) {
    res.writeHead(status, { "Content-Type": tipo, "Content-Length": Buffer.byteLength(cuerpo), "Cache-Control": "no-store", ...CABECERAS_SEGURIDAD });
    res.end(cuerpo);
  }

  function enviarJson(res, { status, cuerpo }) {
    enviar(res, status, "application/json; charset=utf-8", JSON.stringify(cuerpo));
  }

  return createServer(async (req, res) => {
    try {
      let url;
      try {
        url = new URL(req.url ?? "/", "http://localhost");
      } catch {
        return enviarJson(res, error(400, "solicitud_invalida", "URL inválida"));
      }
      const esApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
      if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return enviarJson(res, error(405, "metodo_no_permitido", "Solo se permite GET"));
      }
      if (esApi) {
        const manejador = Object.hasOwn(RUTAS_API, url.pathname) ? RUTAS_API[url.pathname] : null;
        if (!manejador) return enviarJson(res, error(404, "no_encontrado", "Ruta no encontrada"));
        return enviarJson(res, await manejador(app, url.searchParams));
      }
      const r = await servirEstatico(url.pathname);
      enviar(res, r.status, r.tipo, r.cuerpo);
    } catch (e) {
      console.error("Error interno:", e instanceof Error ? e.message : "desconocido");
      if (!res.headersSent) enviarJson(res, error(500, "error_interno", "Error interno del servidor"));
      else res.end();
    }
  });
}

const esPrincipal = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (esPrincipal) {
  const puerto = process.env.PORT === undefined || process.env.PORT === "" ? 3000 : Number(process.env.PORT);
  const servidor = crearServidor({ env: process.env, fetch: globalThis.fetch });
  servidor.listen(puerto, () => {
    console.log(`ESCUCHANDO ${servidor.address().port}`);
  });
}
