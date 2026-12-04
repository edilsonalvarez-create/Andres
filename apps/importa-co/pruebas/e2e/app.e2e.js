import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const BASE = process.env.E2E_URL;
const CAPTURAS = process.env.E2E_CAPTURAS ?? join(tmpdir(), "importa-co-e2e");
mkdirSync(CAPTURAS, { recursive: true });

function cargarPlaywright() {
  const require = createRequire(import.meta.url);
  const intentos = [() => require("playwright"), () => require(join(execSync("npm root -g").toString().trim(), "playwright"))];
  for (const f of intentos) {
    try { return f(); } catch { /* siguiente */ }
  }
  throw new Error("No se encontró el paquete playwright");
}
const { chromium } = cargarPlaywright();

const REGEX_COP = /^\$\s?\d{1,3}(\.\d{3})*$/;
const limpiar = (s) => String(s).replace(/[  ]/g, " ").trim();
const num = (s) => Number(String(s).replace(",", ".").replace(/[^\d.\-]/g, ""));
const pct = (s) => Number(limpiar(s).replace("%", "").replace(",", ".").replace(/[^\d.\-]/g, ""));

let browser;
const resultados = [];

const ADMIN = JSON.parse(process.env.E2E_ADMIN ?? "{}");
const VENDEDOR = JSON.parse(process.env.E2E_VENDEDOR ?? "{}");
const PANEL = BASE + "/admin";

async function nuevaPagina(fn, { sinConsola = true, sesion = ADMIN } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (sesion) {
    const r = await ctx.request.post(BASE + "/api/admin/ingresar", { data: { usuario: sesion.usuario, clave: sesion.clave }, headers: { Origin: BASE } });
    if (!r.ok()) throw new Error(`No se pudo iniciar sesión en el panel (${r.status()})`);
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errores = [];
  page.on("console", (m) => { if (m.type() === "error") errores.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errores.push(`pageerror: ${e.message}`));
  try {
    await fn(page, errores);
    if (sinConsola && errores.length) throw new Error(`Errores de consola: ${errores.join(" | ")}`);
  } catch (e) {
    await page.screenshot({ path: join(CAPTURAS, `${nombreActual.replace(/[^\w]+/g, "_")}.png`), fullPage: true }).catch(() => {});
    throw e;
  } finally {
    await ctx.close();
  }
}

let nombreActual = "";
async function caso(nombre, fn, opts) {
  nombreActual = nombre;
  try {
    await nuevaPagina(fn, opts);
    console.log(`OK     ${nombre}`);
    resultados.push(true);
  } catch (e) {
    console.log(`FALLO  ${nombre}\n       ${String(e.message).split("\n")[0]}`);
    resultados.push(false);
  }
}

function afirmar(cond, msg) { if (!cond) throw new Error(msg); }

async function cargar(page) {
  await page.goto(PANEL);
  await page.waitForSelector("[data-oferta-id]");
  await esperarCola(page);
}

async function esperarCola(page) {
  await page.waitForFunction(() => !document.querySelector('[data-resumen="pendientes"]') && !document.querySelector('[data-estado-ref="buscando"]'), null, { timeout: 30000 });
  await page.waitForTimeout(900);
}

const margenes = (page) => page.$$eval("[data-oferta-id]", (els) => els.map((e) => {
  const m = e.querySelector('[data-campo="margenPct"]');
  return { id: e.dataset.ofertaId, margen: m ? m.textContent : null };
}));

async function primerMargen(page) {
  const t = await page.locator('[data-oferta-id] [data-campo="margenPct"]').first().textContent();
  return pct(t);
}

browser = await chromium.launch();

await caso("Panel: sin sesión pide ingreso; con credenciales malas avisa y con las correctas abre el panel", async (page) => {
  await page.goto(PANEL);
  await page.waitForSelector("#form-ingreso");
  afirmar(!(await page.locator("#ranking").count()), "muestra el panel sin sesión");
  const interna = await page.request.get(BASE + "/api/admin/parametros");
  afirmar(interna.status() === 401, `API interna sin sesión respondió ${interna.status()}`);
  await page.fill("#usuario", ADMIN.usuario);
  await page.fill("#clave", "clave-incorrecta-xyz");
  await page.click("#btn-ingresar");
  await page.waitForFunction(() => /incorrectos/.test(document.querySelector("#ingreso-estado").textContent));
  await page.fill("#clave", ADMIN.clave);
  await page.click("#btn-ingresar");
  await page.waitForSelector("[data-oferta-id]");
  afirmar(/Administrador/.test(await page.locator("#sesion-usuario").textContent()), "no muestra el usuario y el rol");
  await page.click("#btn-salir");
  await page.waitForSelector("#form-ingreso");
  const tras = await page.request.get(BASE + "/api/admin/sesion");
  afirmar(tras.status() === 401, "la sesión sigue activa después de salir");
}, { sesion: null, sinConsola: false });

await caso("Panel: el rol vendedor ve márgenes pero no el estado de las fuentes", async (page) => {
  await cargar(page);
  afirmar(await page.locator('[data-oferta-id] [data-campo="margenPct"]').count() > 0, "no ve márgenes");
  afirmar(!(await page.locator("#fuentes-caja").isVisible()), "ve el estado de las fuentes");
  afirmar(/Vendedor/.test(await page.locator("#sesion-usuario").textContent()), "no muestra el rol");
}, { sesion: VENDEDOR });

await caso("CA1: GET / devuelve 200", async (page) => {
  const r = await page.request.get(BASE + "/");
  afirmar(r.status() === 200, `estado ${r.status()}`);
  const r2 = await page.goto(PANEL);
  afirmar(r2.status() === 200, `navegación ${r2.status()}`);
});

await caso("CA2: insignia 'Datos de ejemplo' y tarjetas data-origen=ejemplo", async (page) => {
  await cargar(page);
  const ins = page.locator("#insignia-global");
  await ins.waitFor({ state: "visible" });
  afirmar((await ins.textContent()).includes("Datos de ejemplo"), "texto de insignia");
  const origenes = await page.$$eval("[data-oferta-id]", (els) => els.map((e) => e.dataset.origen));
  afirmar(origenes.length > 0, "sin tarjetas");
  afirmar(origenes.every((o) => o === "ejemplo"), `orígenes: ${[...new Set(origenes)]}`);
});

await caso("CA2: /api/* abortado muestra error controlado sin NaN", async (page) => {
  await page.route(/\/api\/(?!admin\/sesion)/, (r) => r.abort());
  await page.goto(PANEL);
  await page.waitForSelector(".error-bloque");
  const txt = await page.locator("body").innerText();
  afirmar(!/NaN|undefined/.test(txt), "aparece NaN/undefined");
  afirmar(await page.locator("[data-oferta-id]").count() === 0, "hay tarjetas con la API caída");
}, { sinConsola: false });

await caso("CA5: por defecto sin márgenes negativos visibles", async (page) => {
  await cargar(page);
  const ms = (await margenes(page)).filter((m) => m.margen !== null).map((m) => pct(m.margen));
  afirmar(ms.length > 0, "ninguna tarjeta con margen");
  afirmar(ms.every((m) => m >= 0), `márgenes: ${ms}`);
  afirmar((await page.locator(".margen-negativo").count()) === 0, "hay elementos margen-negativo");
});

await caso("CA5: con Mostrar negativos el orden es por margen descendente", async (page) => {
  await cargar(page);
  const antes = (await margenes(page)).length;
  await page.check("#mostrar-negativos");
  await page.waitForTimeout(300);
  const lista = await margenes(page);
  const ms = lista.filter((m) => m.margen !== null).map((m) => pct(m.margen));
  afirmar(lista.length >= antes, "con negativos hay menos tarjetas");
  for (let i = 1; i < ms.length; i++) afirmar(ms[i - 1] >= ms[i], `orden roto en ${i}: ${ms}`);
  afirmar(ms.some((m) => m < 0), "no hay ningún margen negativo en los datos de ejemplo (el caso no ejercita el orden con negativos)");
});

await caso("CA6: cambiar tarifa del courier recalcula, persiste y Restablecer revierte", async (page) => {
  await cargar(page);
  const campo = page.locator('[data-ruta="courier.tarifaLbUsd"] input');
  const original = await campo.inputValue();
  const m0 = await primerMargen(page);
  const nuevo = Number(original) >= 3.5 ? "2.5" : "3.5";
  const textoAntes = await page.locator('[data-oferta-id] [data-campo="margenPct"]').first().textContent();
  const urlAntes = page.url();
  let recargas = 0;
  page.on("load", () => recargas++);
  await campo.fill(nuevo);
  await campo.press("Tab");
  await page.waitForFunction((m) => {
    const e = document.querySelector('[data-oferta-id] [data-campo="margenPct"]');
    return e && e.textContent !== m;
  }, textoAntes);
  const m1 = await primerMargen(page);
  afirmar(m1 !== m0, `margen no cambió (${m0})`);
  afirmar(recargas === 0 && page.url() === urlAntes, "la página se recargó");
  await page.reload();
  await page.waitForSelector("[data-oferta-id]");
  await esperarCola(page);
  afirmar((await page.locator('[data-ruta="courier.tarifaLbUsd"] input').inputValue()) === nuevo, "el ajuste no persistió");
  const m2 = await primerMargen(page);
  afirmar(m2 === m1, `margen tras recargar ${m2} != ${m1}`);
  await page.click("#restablecer");
  await page.waitForTimeout(300);
  afirmar((await page.locator('[data-ruta="courier.tarifaLbUsd"] input').inputValue()) === original, "supuesto no volvió al original");
  afirmar((await primerMargen(page)) === m0, "margen no volvió al original");
});

await caso("CA7: calculadora con datos válidos muestra el desglose", async (page) => {
  await cargar(page);
  await page.fill("#calc-precioUsd", "100");
  await page.fill("#calc-pesoLb", "2");
  await page.fill("#calc-precioVentaCop", "900000");
  await page.waitForSelector("#calc-resultado table.desglose");
  afirmar((await page.locator("#calc-errores li").count()) === 0, "hay errores con datos válidos");
  const txt = await page.locator("#calc-resultado").innerText();
  afirmar(!/NaN/.test(txt), "NaN en el desglose");
});

await caso("CA7: calculadora con precio inválido muestra error y no desglose", async (page) => {
  await cargar(page);
  await page.fill("#calc-pesoLb", "2");
  await page.fill("#calc-precioUsd", "-5");
  await page.waitForSelector("#calc-errores li");
  afirmar((await page.locator("#calc-resultado table.desglose").count()) === 0, "se muestra desglose con precio inválido");
});

await caso("CA8: TRM con fuente y fecha, y valores COP con formato", async (page) => {
  await cargar(page);
  const trm = limpiar(await page.locator("#trm").innerText());
  afirmar(/Fuente:\s*\S+/.test(trm), `sin fuente: ${trm}`);
  afirmar(/Vigente desde\s*\S+/.test(trm), `sin fecha: ${trm}`);
  const valores = await page.$$eval('[data-oferta-id] .utilidad strong, [data-oferta-id] [data-campo="precioMinimo"] strong, [data-oferta-id] table.desglose td', (els) => els.map((e) => e.textContent));
  const cop = valores.map(limpiar).filter((v) => v.startsWith("$") || v.startsWith("-$") || /^-\s?\$/.test(v));
  afirmar(cop.length > 0, "no se encontraron valores COP");
  const malos = cop.filter((v) => !REGEX_COP.test(v.replace(/^-\s?/, "")));
  afirmar(malos.length === 0, `valores COP con formato inesperado: ${malos.slice(0, 5).join(", ")}`);
});

await caso("B4: oferta sin referencia muestra 'Sin referencia' y 'Precio mínimo' y queda al final", async (page) => {
  let atendidas = 0;
  await page.route("**/api/admin/referencia**", async (r) => {
    if (atendidas++ === 0) {
      const q = new URL(r.request().url()).searchParams.get("q");
      return r.fulfill({ json: { q, precioCop: null, n: 0, muestras: [], origen: "ninguno" } });
    }
    return r.continue();
  });
  await cargar(page);
  const sinRef = page.locator("[data-oferta-id]", { has: page.locator('[data-campo="precioMinimo"]') });
  afirmar((await sinRef.count()) === 1, `tarjetas sin referencia: ${await sinRef.count()} (se esperaba 1)`);
  const txt = await sinRef.first().innerText();
  afirmar(/Sin referencia/.test(txt), "falta 'Sin referencia'");
  afirmar(/Precio m[ií]nimo/.test(txt), "falta 'Precio mínimo'");
  const orden = await page.$$eval("[data-oferta-id]", (els) => els.map((e) => !!e.querySelector('[data-campo="precioMinimo"]')));
  afirmar(orden.length > 1, "se esperaban varias tarjetas");
  afirmar(orden[orden.length - 1] === true && orden.slice(0, -1).every((x) => !x), `la oferta sin referencia no queda al final: ${orden.map(Number).join("")}`);
});

await caso("Referencia manual: cambia el margen y persiste tras recargar", async (page) => {
  let objetivo = null;
  await page.route("**/api/admin/referencia**", (r) => r.fulfill({ json: { q: "x", precioCop: null, n: 0, muestras: [], origen: "ninguno", motivo: "sin_resultados" } }));
  await page.goto(PANEL);
  await page.waitForSelector("[data-oferta-id]");
  await esperarCola(page);
  const tarjeta = page.locator("[data-oferta-id]").first();
  objetivo = await tarjeta.getAttribute("data-oferta-id");
  const t = page.locator(`[data-oferta-id="${objetivo}"]`);
  afirmar((await t.locator('[data-campo="margenPct"]').count()) === 0, "la tarjeta ya tenía margen");
  await t.locator('[data-campo="refManual"]').fill("3000000");
  await t.locator('[data-campo="refManual"]').press("Tab");
  await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="margenPct"]`).waitFor();
  await page.locator("#mostrar-negativos").check();
  const m1 = pct(await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="margenPct"]`).textContent());
  afirmar(Number.isFinite(m1), "margen no numérico");
  await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="refManual"]`).fill("6000000");
  await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="refManual"]`).press("Tab");
  await page.waitForTimeout(400);
  const m2 = pct(await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="margenPct"]`).textContent());
  afirmar(m2 !== m1, `el margen no cambió al cambiar la referencia (${m1})`);
  await page.reload();
  await page.waitForSelector("[data-oferta-id]");
  await esperarCola(page);
  const m3 = pct(await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="margenPct"]`).textContent());
  afirmar(m3 === m2, `no persistió (${m3} vs ${m2})`);
  afirmar((await page.locator(`[data-oferta-id="${objetivo}"] [data-campo="refManual"]`).inputValue()) === "6000000", "el valor del campo no persistió");
});

await caso("Responsive: a 375 px no hay scroll horizontal", async (page) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await cargar(page);
  const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  afirmar(d.sw <= d.cw, `scrollWidth ${d.sw} > clientWidth ${d.cw}`);
});

await caso("Aviso de estimación visible", async (page) => {
  await cargar(page);
  afirmar(await page.locator('[data-aviso="estimacion"]').isVisible(), "aviso no visible");
});

await browser.close();
const fallos = resultados.filter((r) => !r).length;
console.log(`\n${resultados.length - fallos}/${resultados.length} casos OK`);
process.exit(fallos ? 1 : 0);
