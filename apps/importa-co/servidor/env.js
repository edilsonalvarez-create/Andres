import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RAIZ } from "./contexto.js";

const NOMBRE = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)$/;

export function aplicarEnv(texto, env) {
  const lineas = String(texto ?? "").split(/\r?\n/);
  for (const linea of lineas) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) continue;
    const eq = limpia.indexOf("=");
    if (eq <= 0) continue;
    const nombre = NOMBRE.exec(limpia.slice(0, eq).trim());
    if (!nombre) continue;
    const clave = nombre[1];
    let valor = limpia.slice(eq + 1).trim();
    if (
      (valor.startsWith('"') && valor.endsWith('"') && valor.length >= 2) ||
      (valor.startsWith("'") && valor.endsWith("'") && valor.length >= 2)
    ) {
      valor = valor.slice(1, -1);
    }
    if (!valor.trim()) continue;
    if (typeof env[clave] === "string" && env[clave].trim() !== "") continue;
    env[clave] = valor;
  }
  return env;
}

export function cargarEnvLocal(env = process.env, ruta = join(RAIZ, ".env")) {
  if (!existsSync(ruta)) return false;
  aplicarEnv(readFileSync(ruta, "utf8"), env);
  return true;
}
