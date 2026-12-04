import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { hashClave } from "../../servidor/auth.js";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..");
const ARRANQUE_MS = 15000;
const ADMIN = { usuario: "admin-e2e", clave: randomBytes(12).toString("base64url") };
const VENDEDOR = { usuario: "ventas-e2e", clave: randomBytes(12).toString("base64url") };
const ENV_PANEL = {
  PANEL_SECRETO: randomBytes(32).toString("base64url"),
  PANEL_USUARIOS: JSON.stringify([
    { usuario: ADMIN.usuario, rol: "admin", clave: hashClave(ADMIN.clave) },
    { usuario: VENDEDOR.usuario, rol: "vendedor", clave: hashClave(VENDEDOR.clave) },
  ]),
};

function arrancarServidor() {
  return new Promise((resolve, reject) => {
    const hijo = spawn(process.execPath, ["servidor/index.js"], {
      cwd: RAIZ,
      env: { ...process.env, ...ENV_PANEL, IMPORTA_SIN_RED: "1", PORT: "0", VENDEDOR_WHATSAPP: "573001234567", TIENDA_NOMBRE: "Tienda de prueba" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let buf = "";
    const t = setTimeout(() => reject(new Error("El servidor no anunció ESCUCHANDO a tiempo")), ARRANQUE_MS);
    hijo.stdout.on("data", (d) => {
      buf += d;
      const m = buf.match(/ESCUCHANDO (\d+)/);
      if (m) {
        clearTimeout(t);
        resolve({ hijo, puerto: Number(m[1]) });
      }
    });
    hijo.stderr.on("data", (d) => process.stderr.write(`[servidor] ${d}`));
    hijo.on("exit", (c, sig) => {
      clearTimeout(t);
      console.error(`[servidor] terminó (código ${c}, señal ${sig})`);
      reject(new Error(`El servidor terminó antes de escuchar (código ${c})`));
    });
  });
}

function ejecutar(archivo, url) {
  return new Promise((resolve) => {
    const hijo = spawn(process.execPath, [join(AQUI, archivo)], {
      cwd: RAIZ,
      env: { ...process.env, E2E_URL: url, E2E_ADMIN: JSON.stringify(ADMIN), E2E_VENDEDOR: JSON.stringify(VENDEDOR) },
      stdio: "inherit",
    });
    hijo.on("exit", (c) => resolve(c ?? 1));
    hijo.on("error", () => resolve(1));
  });
}

async function principal() {
  const archivos = readdirSync(AQUI).filter((f) => f.endsWith(".e2e.js")).sort();
  if (!archivos.length) {
    console.error("FALLO: no hay archivos *.e2e.js");
    return 1;
  }
  let servidor;
  try {
    servidor = await arrancarServidor();
  } catch (e) {
    console.error(`FALLO: ${e.message}`);
    return 1;
  }
  const url = `http://127.0.0.1:${servidor.puerto}`;
  console.log(`Servidor en ${url} (IMPORTA_SIN_RED=1)`);
  let fallos = 0;
  try {
    for (const a of archivos) {
      console.log(`\n== ${a}`);
      if ((await ejecutar(a, url)) !== 0) fallos++;
    }
  } finally {
    servidor.hijo.removeAllListeners("exit");
    servidor.hijo.kill("SIGTERM");
  }
  console.log(fallos ? `\nE2E: FALLO (${fallos} archivo(s) con fallos)` : "\nE2E: OK");
  return fallos ? 1 : 0;
}

process.exit(await principal());
