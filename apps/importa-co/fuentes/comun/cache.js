import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

export function claveSegura(clave) {
  const s = String(clave);
  const limpia = s.toLowerCase().replace(/[^a-z0-9._-]+/g, "_").replace(/^\.+/, "").slice(0, 80);
  if (limpia === s) return limpia || "vacia";
  const h = createHash("sha1").update(s).digest("hex").slice(0, 8);
  return `${limpia || "k"}-${h}`;
}

export function crearCache({ dir, ttlMs = 30 * 60 * 1000, ahora = () => Date.now() } = {}) {
  const memoria = new Map();

  function rutaDe(clave) {
    return dir ? join(dir, `${claveSegura(clave)}.json`) : null;
  }

  function leerEntrada(clave) {
    if (memoria.has(clave)) return memoria.get(clave);
    const ruta = rutaDe(clave);
    if (!ruta) return null;
    try {
      const e = JSON.parse(readFileSync(ruta, "utf8"));
      if (e && typeof e.guardadoEn === "string" && "datos" in e) {
        memoria.set(clave, e);
        return e;
      }
    } catch {
      /* sin archivo o ilegible */
    }
    return null;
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
      memoria.set(clave, e);
      const ruta = rutaDe(clave);
      if (!ruta) return e;
      try {
        mkdirSync(dir, { recursive: true });
        const tmp = `${ruta}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(e));
        renameSync(tmp, ruta);
      } catch {
        /* la caché en archivo es opcional */
      }
      return e;
    },
    limpiarMemoria() {
      memoria.clear();
    },
  };
}
