import { randomBytes } from "node:crypto";
import { hashClave, PERMISOS_POR_ROL } from "../servidor/auth.js";

const [usuario, rol = "admin"] = process.argv.slice(2);
if (!usuario || !/^[a-z0-9._-]{3,40}$/.test(usuario) || !Object.hasOwn(PERMISOS_POR_ROL, rol)) {
  console.error(`Uso: node scripts/usuario-panel.js <usuario> [${Object.keys(PERMISOS_POR_ROL).join("|")}]`);
  console.error("La contraseña se lee de la entrada estándar; si llega vacía se genera una aleatoria.");
  process.exit(1);
}

let entrada = "";
if (!process.stdin.isTTY) for await (const parte of process.stdin) entrada += parte;
let clave = entrada.replace(/\r?\n$/, "");
let generada = false;
if (!clave) {
  clave = randomBytes(15).toString("base64url");
  generada = true;
}
if (clave.length < 12) {
  console.error("La contraseña debe tener al menos 12 caracteres.");
  process.exit(1);
}
console.log(JSON.stringify({ usuario, rol, clave: hashClave(clave) }));
if (generada) console.error(`Contraseña generada para ${usuario}: ${clave}`);
