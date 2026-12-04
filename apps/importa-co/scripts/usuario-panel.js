import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { crearHash } from "../servidor/sesion.js";

const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

function claveAleatoria() {
  const bytes = randomBytes(20);
  let s = "";
  for (const b of bytes) s += alfabeto[b % alfabeto.length];
  return s;
}

const usuario = process.argv[2]?.trim() ?? "";
const rol = process.argv[3]?.trim() ?? "";
if (!/^[a-z0-9._-]{1,40}$/i.test(usuario) || (rol !== "admin" && rol !== "vendedor")) {
  console.error("Uso: node scripts/usuario-panel.js <usuario> <admin|vendedor>");
  process.exit(1);
}

const entrada = readFileSync(0, "utf8").trim();
const generada = !entrada;
const clave = generada ? claveAleatoria() : entrada;
const { hash, sal } = crearHash(clave);
if (generada) {
  console.error(`Contraseña (se muestra una sola vez, guárdala): ${clave}`);
} else {
  console.error("Contraseña tomada de la entrada; no se vuelve a mostrar.");
}
process.stdout.write(`${JSON.stringify([{ usuario, rol, hash, sal }])}\n`);
