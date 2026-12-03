import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

function archivos(dir, exts) {
  let salida = [];
  let entradas = [];
  try {
    entradas = readdirSync(dir);
  } catch {
    return salida;
  }
  for (const n of entradas) {
    if (n === "node_modules") continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) salida = salida.concat(archivos(p, exts));
    else if (exts.some((e) => n.endsWith(e))) salida.push(p);
  }
  return salida;
}

function importsDe(archivo) {
  const src = readFileSync(archivo, "utf8");
  const specs = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\1/g;
  let m;
  while ((m = re.exec(src))) specs.push(m[2]);
  return { specs, src };
}

function destinoTop(archivo, spec) {
  if (spec.startsWith("node:")) return "node";
  if (spec.startsWith("/compartido/")) return "compartido";
  if (spec.startsWith("/")) return "otro-absoluto";
  if (spec.startsWith(".")) return relative(RAIZ, resolve(dirname(archivo), spec)).split(/[\\/]/);
  return "paquete";
}

test("R1: package.json sin dependencias", () => {
  const p = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8"));
  assert.equal(Object.keys({ ...p.dependencies, ...p.devDependencies }).length, 0);
});

test("compartido/ solo importa compartido/ y no usa APIs de entorno", () => {
  for (const f of archivos(join(RAIZ, "compartido"), [".js"])) {
    const { specs, src } = importsDe(f);
    for (const s of specs) {
      const d = destinoTop(f, s);
      const permitido = Array.isArray(d) ? d[0] === "compartido" : d === "compartido";
      assert.ok(permitido, `${relative(RAIZ, f)} importa ${s}`);
    }
    assert.ok(!/\b(?:window|document|localStorage|process)\b|\bfetch\s*\(/.test(src.replace(/\/\/.*$/gm, "")), `${relative(RAIZ, f)} usa API de entorno`);
  }
});

test("fuentes/ no importa servidor/ ni web/", () => {
  for (const f of archivos(join(RAIZ, "fuentes"), [".js"])) {
    for (const s of importsDe(f).specs) {
      const d = destinoTop(f, s);
      assert.ok(!(Array.isArray(d) && ["servidor", "web"].includes(d[0])), `${relative(RAIZ, f)} importa ${s}`);
      if (s.startsWith("node:")) assert.ok(["node:fs", "node:path", "node:crypto", "node:url"].includes(s), `${relative(RAIZ, f)} importa ${s}`);
    }
  }
});

test("web/ no importa fuentes/, servidor/ ni node:*", () => {
  for (const f of archivos(join(RAIZ, "web"), [".js", ".html"])) {
    for (const s of importsDe(f).specs) {
      const d = destinoTop(f, s);
      assert.notEqual(d, "node", `${relative(RAIZ, f)} importa ${s}`);
      assert.ok(!(Array.isArray(d) && ["fuentes", "servidor"].includes(d[0])), `${relative(RAIZ, f)} importa ${s}`);
      assert.ok(!/^\/(fuentes|servidor)\//.test(s), `${relative(RAIZ, f)} importa ${s}`);
    }
  }
});

test("servidor/ no importa web/ ni adaptadores individuales", () => {
  const permitidos = new Set(["fuentes/registro.js", "fuentes/comun/cache.js", "fuentes/comun/dedupe.js"]);
  for (const f of archivos(join(RAIZ, "servidor"), [".js"])) {
    for (const s of importsDe(f).specs) {
      const d = destinoTop(f, s);
      if (!Array.isArray(d)) continue;
      assert.notEqual(d[0], "web", `${relative(RAIZ, f)} importa ${s}`);
      if (d[0] === "fuentes") assert.ok(permitidos.has(d.join("/")), `${relative(RAIZ, f)} importa ${s}`);
    }
  }
});
