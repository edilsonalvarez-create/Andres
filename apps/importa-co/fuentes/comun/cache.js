import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export const MAX_ENTRADAS_MEMORIA = 500;
export const MAX_ARCHIVOS = 1000;

export function claveSegura(clave) {
  const s = String(clave);
  const limpia = s.toLowerCase().replace(/[^a-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 80);
  if (limpia === s) return limpia || "vacia";
  const h = createHash("sha1").update(s).digest("hex").slice(0, 8);
  return `${limpia || "k"}-${h}`;
}

export function crearCache({
  dir,
  ttlMs = 30 * 60 * 1000,
  ahora = () => Date.now(),
  maxEntradas = MAX_ENTRADAS_MEMORIA,
  maxArchivos = MAX_ARCHIVOS,
} = {}) {
  const memoria = new Map();

  function recordar(clave, entrada) {
    memoria.delete(clave);
    memoria.set(clave, entrada);
    while (memoria.size > maxEntradas) memoria.delete(memoria.keys().next().value);
  }

  function rutaDe(clave) {
    return dir ? join(dir, `${claveSegura(clave)}.json`) : null;
  }

  function leerEntrada(clave) {
    if (memoria.has(clave)) {
      const e = memoria.get(clave);
      recordar(clave, e);
      return e;
    }
    const ruta = rutaDe(clave);
    if (!ruta) return null;
    try {
      const e = JSON.parse(readFileSync(ruta, "utf8"));
      if (e && typeof e.guardadoEn === "string" && "datos" in e) {
        recordar(clave, e);
        return e;
      }
    } catch {
      /* sin archivo o ilegible */
    }
    return null;
  }

  function podarArchivos() {
    try {
      const archivos = readdirSync(dir)
        .filter((n) => n.endsWith(".json"))
        .map((n) => {
          const ruta = join(dir, n);
          try {
            return { ruta, t: statSync(ruta).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      if (archivos.length <= maxArchivos) return;
      archivos.sort((a, b) => a.t - b.t);
      for (const a of archivos.slice(0, archivos.length - maxArchivos)) {
        try {
          unlinkSync(a.ruta);
        } catch {
          /* ya borrado */
        }
      }
    } catch {
      /* directorio ilegible */
    }
  }

  return {
    leer(clave, ttl = ttlMs) {
      const e = leerEntrada(clave);
      if (!e) return null;
      const edad = ahora() - new Date(e.guardadoEn).getTime();
      return { datos: e.datos, guardadoEn: e.guardadoEn, vigente: edad >= 0 && edad < ttl };
    },
    escribir(clave, datos) {
      const e = { guardadoEn: new Date(ahora()).toISOString(), datos };
      recordar(clave, e);
      const ruta = rutaDe(clave);
      if (!ruta) return e;
      try {
        mkdirSync(dir, { recursive: true });
        const tmp = `${ruta}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(e));
        renameSync(tmp, ruta);
        podarArchivos();
      } catch {
        /* la caché en archivo es opcional */
      }
      return e;
    },
    limpiarMemoria() {
      memoria.clear();
    },
    get tamanoMemoria() {
      return memoria.size;
    },
  };
}
