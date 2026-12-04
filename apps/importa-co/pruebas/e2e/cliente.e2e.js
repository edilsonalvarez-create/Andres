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
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PRODUCTO = { url: "https://www.target.com/p/cerave", titulo: "CeraVe Hydrating Facial Cleanser 16 oz", precioUsd: 15.97, imagen: null, tienda: "Target" };

let browser;
const resultados = [];
let nombreActual = "";

function afirmar(cond, msg) { if (!cond) throw new Error(msg); }

async function caso(nombre, fn) {
  nombreActual = nombre;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errores = [];
  page.on("console", (m) => { if (m.type() === "error") errores.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errores.push(`pageerror: ${e.message}`));
  await page.addInitScript(() => {
    window.__abiertos = [];
    window.open = (u) => { window.__abiertos.push(String(u)); return null; };
  });
  try {
    await fn(page);
    afirmar(!errores.length, `Errores de consola: ${errores.join(" | ")}`);
    console.log(`OK     ${nombre}`);
    resultados.push(true);
  } catch (e) {
    await page.screenshot({ path: join(CAPTURAS, `cliente_${nombreActual.replace(/[^\w]+/g, "_")}.png`), fullPage: true }).catch(() => {});
    console.log(`FALLO  ${nombre}\n       ${String(e.message).split("\n")[0]}`);
    resultados.push(false);
  } finally {
    await ctx.close();
  }
}

async function abrir(page, hash = "#/cotizar") {
  await page.goto(`${BASE}/${hash}`);
  await page.waitForFunction(() => document.querySelector("#tipo")?.options.length > 1);
}

browser = await chromium.launch();

await caso("Cliente: /cotizar carga con nombre de tienda y sin datos del vendedor", async (page) => {
  await abrir(page);
  afirmar((await page.locator("#tienda-nombre").textContent()) === "Tienda de prueba", "nombre de tienda no aplicado");
  afirmar(!(await page.locator("[data-oferta-id], #panel-supuestos").count()), "la página de clientes muestra datos internos");
  afirmar(await page.locator("#panel-cotizar").isVisible(), "panel de cotizar oculto");
});

await caso("Cliente: link leído calcula precio en COP y Aceptar abre WhatsApp con la cotización", async (page) => {
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }));
  await abrir(page);
  await page.fill("#link", PRODUCTO.url);
  await page.click("#btn-leer");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar((await page.inputValue("#nombre")) === PRODUCTO.titulo, "no llenó el nombre");
  afirmar((await page.inputValue("#tipo")) === "cuidado", `tipo no estimado: ${await page.inputValue("#tipo")}`);
  const precio = limpiar(await page.locator('[data-campo="precio-cotizado"]').textContent());
  afirmar(REGEX_COP.test(precio), `precio con formato inválido: ${precio}`);
  afirmar(!/\b(null|undefined|NaN)\b/.test(await page.locator("#resultado").textContent()), "la cotización muestra null, undefined o NaN");
  afirmar((await page.locator("#progreso li.hecho").count()) === 3, "el avance no marca los 3 pasos");
  const totalResumen = limpiar(await page.locator('[data-campo="resumen-pedido"] tr.total td').textContent());
  afirmar(totalResumen === precio, `el resumen no cuadra con el precio: ${totalResumen} vs ${precio}`);
  afirmar((await page.locator(".faq details").count()) >= 5, "faltan las preguntas frecuentes");
  afirmar(/días hábiles/.test(await page.locator("#faq-entrega").textContent()), "la FAQ no muestra el tiempo de entrega");
  await page.click('[data-accion="enviar-cotizacion"]');
  const abiertos = await page.evaluate(() => window.__abiertos);
  afirmar(abiertos.length === 1 && abiertos[0].startsWith("https://wa.me/573001234567?text="), `enlace inesperado: ${abiertos}`);
  const texto = decodeURIComponent(abiertos[0].split("text=")[1]);
  afirmar(/COT-[A-Z2-9]{6}/.test(texto) && texto.includes(PRODUCTO.url) && texto.includes("Acepto la cotización"), "mensaje incompleto");
  afirmar(limpiar(texto).includes(precio), "el mensaje no incluye el precio mostrado");
});

await caso("Cliente: cambiar cantidad recalcula el total", async (page) => {
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }));
  await abrir(page);
  await page.fill("#link", PRODUCTO.url);
  await page.click("#btn-leer");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  await page.fill("#cantidad", "2");
  await page.waitForSelector(".precio-final .total");
  afirmar(/Total 2 unidades/.test(await page.locator(".precio-final .total").textContent()), "no muestra el total");
});

await caso("Cliente: foto sin precio pide cotización por chat", async (page) => {
  await abrir(page);
  await page.setInputFiles("#foto", { name: "tenis.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector(".resultado-cab img[src^='blob:']");
  const btn = page.locator('[data-accion="enviar-cotizacion"]');
  afirmar((await btn.textContent()).includes("Pedir cotización"), "botón incorrecto sin precio");
  afirmar(await page.locator('[data-campo="falta-precio"]').isVisible(), "no indica que falta nombre y precio");
  afirmar(await page.evaluate(() => document.activeElement?.id === "nombre"), "no enfoca el nombre tras subir la foto");
  await page.click("#btn-leer");
  afirmar(/link es opcional/.test(await page.locator("#link-estado").textContent()), "Leer sin link con foto no orienta al cliente");
  await page.fill("#nombre", "Tenis Nike Air Max 90 talla 42");
  await page.fill("#precio", "130");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar((await page.inputValue("#tipo")) === "calzado", "no estimó calzado");
});

await caso("Cliente: pegar el texto de Compartir lee el producto sin pulsar el botón", async (page) => {
  let pedido = null;
  await page.route("**/api/cotizacion/producto?*", (r) => { pedido = new URL(r.request().url()).searchParams.get("url"); r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }); });
  await abrir(page);
  await page.focus("#link");
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "Mira esto en Amazon: www.amazon.com/dp/B01MSSDEPK");
    const campo = document.querySelector("#link");
    campo.value = dt.getData("text/plain");
    campo.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
  });
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar(pedido === "https://www.amazon.com/dp/B01MSSDEPK", `link enviado incorrecto: ${pedido}`);
  afirmar((await page.inputValue("#link")) === "https://www.amazon.com/dp/B01MSSDEPK", "no limpia el link en el campo");
});

await caso("Cliente: con lectura de fotos activa, la foto llena nombre, precio y tipo y cotiza", async (page) => {
  let enviado = null;
  await page.route("**/api/tienda", async (r) => {
    const real = await (await r.fetch()).json();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...real, leerFotos: true }) });
  });
  await page.route("**/api/cotizacion/foto", (r) => {
    enviado = r.request().postDataJSON();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ esProducto: true, nombre: "Air Force 1 '07", marca: "Nike", precioUsd: 115, tienda: "Nike", categoria: "calzado", detalles: "Talla 10" }) });
  });
  await abrir(page);
  await page.waitForFunction(() => /inteligencia artificial/.test(document.querySelector("#foto-ayuda").textContent));
  await page.setInputFiles("#foto", { name: "captura.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar(enviado?.tipo === "image/jpeg" && enviado.imagen.length > 20 && !enviado.imagen.startsWith("data:"), "la foto no se envió como JPEG base64");
  afirmar((await page.inputValue("#nombre")) === "Nike Air Force 1 '07", "no llenó el nombre con la marca");
  afirmar((await page.inputValue("#precio")) === "115", "no llenó el precio");
  afirmar((await page.inputValue("#tipo")) === "calzado", "no tomó la categoría");
  afirmar((await page.inputValue("#detalles")) === "Talla 10", "no llenó los detalles");
  afirmar(/Revisa el nombre y el precio/.test(await page.locator("#foto-estado").textContent()), "sin mensaje de foto leída");
});

await caso("Cliente: captura de tienda colombiana explica el precio en pesos y muestra el ahorro", async (page) => {
  await page.route("**/api/tienda", async (r) => {
    const real = await (await r.fetch()).json();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...real, leerFotos: true }) });
  });
  await page.route("**/api/cotizacion/foto", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ esProducto: true, nombre: "Consola Switch 2 Bundle + Mario Kart World", marca: "Nintendo", precioUsd: null, precioCop: 2172513, otraMoneda: false, tienda: "Mercado Libre", categoria: "consola", detalles: "Color: Negro" }) }));
  await abrir(page);
  await page.setInputFiles("#foto", { name: "meli.png", mimeType: "image/png", buffer: PNG });
  await page.waitForFunction(() => /Mercado Libre en Colombia/.test(document.querySelector("#foto-estado").textContent));
  afirmar((await page.inputValue("#precio")) === "", "llenó el precio en dólares con pesos");
  afirmar((await page.inputValue("#tipo")) === "consola", "no tomó la categoría");
  afirmar(/2\.172\.513/.test(await page.locator('[data-campo="referencia-cop"]').textContent()), "no muestra el precio de referencia");
  await page.fill("#precio", "200");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar(/Ahorras/.test(await page.locator('[data-campo="referencia-cop"]').textContent()), "no muestra el ahorro");
  await page.fill("#precio", "900");
  await page.waitForFunction(() => /está a/.test(document.querySelector('[data-campo="referencia-cop"]').textContent));
});

await caso("Cliente: foto sin precio en dólares busca el menor precio en EE. UU. y cotiza", async (page) => {
  let buscado = null;
  await page.route("**/api/tienda", async (r) => {
    const real = await (await r.fetch()).json();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...real, leerFotos: true }) });
  });
  await page.route("**/api/cotizacion/foto", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ esProducto: true, nombre: "Consola Switch 2 Bunlde + Mario Kart World Negro Nintendo", marca: "Nintendo", precioUsd: null, precioCop: 2172513, otraMoneda: false, tienda: "Mercado Libre", categoria: "consola", detalles: "Color: Negro" }) }));
  await page.route("**/api/cotizacion/buscar", (r) => {
    buscado = r.request().postDataJSON();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ nombreBusqueda: "Nintendo Switch 2 + Mario Kart World Bundle", consultado: "2026-12-04T12:00:00Z", ofertas: [
      { tienda: "Walmart", titulo: "Nintendo Switch 2 + Mario Kart World Bundle", precioUsd: 499, url: "https://www.walmart.com/ip/x/1" },
      { tienda: "Best Buy", titulo: "Switch 2 + Mario Kart World Bundle", precioUsd: 499.99, url: "https://www.bestbuy.com/product/j7" },
    ] }) });
  });
  await abrir(page);
  afirmar(await page.locator("#buscador-precios").isVisible(), "no muestra el buscador de precios");
  await page.setInputFiles("#foto", { name: "meli.png", mimeType: "image/png", buffer: PNG });
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar(buscado?.nombre === "Consola Switch 2 Bunlde + Mario Kart World Negro Nintendo", "no buscó con el nombre leído");
  afirmar((await page.inputValue("#precio")) === "499", "no usó el menor precio");
  afirmar((await page.locator(".oferta-usa").count()) === 2, "no lista las tiendas");
  afirmar(/Walmart/.test(await page.locator(".oferta-usa.elegida").textContent()), "no marca la oferta en uso");
  afirmar(/Menor precio: Walmart, USD 499.00/.test(await page.locator("#busqueda-estado").textContent()), "sin resumen de la búsqueda");
  await page.click('.oferta-usa:not(.elegida) [data-accion="usar-oferta"]');
  afirmar((await page.inputValue("#precio")) === "499.99", "no cambia a la otra tienda");
  await page.click('[data-accion="enviar-cotizacion"]');
  const texto = await page.evaluate(() => navigator.clipboard.readText().catch(() => window.__copiado ?? ""));
  if (texto) afirmar(/Best Buy/.test(texto) && /bestbuy\.com/.test(texto), "el mensaje no incluye tienda y link");
});

await caso("Cliente: si el lector de fotos falla, pide nombre y precio", async (page) => {
  await page.route("**/api/tienda", async (r) => {
    const real = await (await r.fetch()).json();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...real, leerFotos: true }) });
  });
  await page.route("**/api/cotizacion/foto", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ motivo: "ia_ocupada" }) }));
  await abrir(page);
  await page.setInputFiles("#foto", { name: "captura.png", mimeType: "image/png", buffer: PNG });
  await page.waitForFunction(() => /ocupado/.test(document.querySelector("#foto-estado").textContent));
  afirmar(await page.locator('[data-campo="falta-precio"]').isVisible(), "no indica que falta el precio");
});

await caso("Cliente: si Walmart bloquea la lectura, toma el nombre del link y busca el menor precio", async (page) => {
  const URL_W = "https://www.walmart.com/ip/Verizon-iPhone-17-Pro-Max-256GB-Cosmic-Orange/1234567890";
  await page.route("**/api/tienda", async (r) => {
    const real = await (await r.fetch()).json();
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...real, leerFotos: true }) });
  });
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: URL_W, titulo: null, precioUsd: null, imagen: null, tienda: "Walmart", motivo: "tienda_bloquea" }) }));
  let pedido = null;
  let busquedas = 0;
  await page.route("**/api/cotizacion/buscar", async (r) => {
    busquedas++;
    pedido = JSON.parse(r.request().postData());
    await new Promise((listo) => setTimeout(listo, 1500));
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ nombreBusqueda: "iPhone 17 Pro Max 256GB", ofertas: [{ tienda: "Walmart", titulo: "iPhone 17 Pro Max", precioUsd: 1199.99, url: "https://www.walmart.com/ip/x/1" }] }) });
  });
  await abrir(page);
  await page.fill("#link", URL_W);
  await page.click("#btn-leer");
  await page.waitForFunction(() => document.querySelector("#btn-buscar-precio").getAttribute("aria-disabled") === "true");
  await page.click("#btn-leer");
  afirmar(/Seguimos buscando/.test(await page.locator("#link-estado").textContent()), "no avisa que la búsqueda sigue en curso");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar(busquedas === 1, `el segundo clic relanzó la búsqueda (${busquedas})`);
  afirmar((await page.inputValue("#nombre")) === "Verizon iPhone 17 Pro Max 256GB Cosmic Orange", "no tomó el nombre del link");
  afirmar(pedido?.nombre === "Verizon iPhone 17 Pro Max 256GB Cosmic Orange", "no buscó el precio con el nombre del link");
  afirmar((await page.inputValue("#precio")) === "1199.99", "no puso el precio encontrado");
});

await caso("Cliente: tienda no soportada muestra mensaje claro", async (page) => {
  await abrir(page);
  await page.fill("#link", "https://tienda-desconocida.example/producto");
  await page.click("#btn-leer");
  await page.waitForFunction(() => /no está en nuestra lista/.test(document.querySelector("#link-estado").textContent));
});

await caso("Tienda: inicio, búsqueda con filtros, detalle y Lo quiero abre WhatsApp", async (page) => {
  await abrir(page, "");
  afirmar(await page.locator("#vista-inicio").isVisible(), "no muestra el inicio");
  afirmar(!(await page.locator("#panel-cotizar").isVisible()), "el cotizador no debe verse en el inicio");
  await page.waitForSelector("#catalogo [data-producto-id]");
  afirmar(await page.locator(".insignia-ejemplo").first().isVisible(), "productos de ejemplo sin marcar");
  await page.waitForFunction(() => { const i = document.querySelector("#catalogo img.card-img"); return i && i.complete && i.naturalWidth > 0; });
  afirmar((await page.locator("#lista-categorias a").count()) >= 2, "faltan categorías en el inicio");
  await page.fill("#q", "tenis");
  await page.press("#q", "Enter");
  await page.waitForFunction(() => /"tenis"/.test(document.querySelector("#h-buscar").textContent));
  afirmar((await page.locator("#resultados [data-producto-id]").count()) === 1, "la búsqueda no filtra");
  afirmar(/1 producto/.test(await page.locator("#resultados-conteo").textContent()), "conteo incorrecto");
  await page.fill("#q", "jabon");
  await page.press("#q", "Enter");
  await page.waitForFunction(() => /"jabon"/.test(document.querySelector("#h-buscar").textContent));
  afirmar(/Jabón/.test(await page.locator("#resultados").textContent()), "la búsqueda no ignora tildes");
  await page.goto(`${BASE}/#/buscar?disp=stock&orden=menor_precio`);
  await page.waitForSelector("#resultados [data-producto-id]");
  const precios = await page.locator("#resultados .card-precio .precio-actual").allTextContents();
  const nums = precios.map((t) => Number(t.replace(/\D/g, "")));
  afirmar(nums.every((n, i) => i === 0 || nums[i - 1] <= n), `orden por precio incorrecto: ${nums}`);
  afirmar(!(await page.locator("#resultados").textContent()).includes("Pedido rápido"), "el filtro de entrega inmediata no aplica");
  await page.locator("#resultados .card-enlace").first().click();
  await page.waitForSelector("#vista-producto [data-accion=\"lo-quiero\"]");
  afirmar(await page.evaluate(() => document.activeElement?.id === "h-producto"), "el foco no pasa al título del producto");
  afirmar((await page.locator(".tabla-caract tr").count()) > 0, "el detalle no muestra características");
  await page.goto(`${BASE}/#/producto/ejemplo-jabon-facial`);
  await page.waitForSelector("#vista-producto [data-accion=\"lo-quiero\"]");
  await page.selectOption("#cantidad-producto", "2");
  await page.click("#vista-producto [data-accion=\"lo-quiero\"]");
  const abiertos = await page.evaluate(() => window.__abiertos);
  afirmar(abiertos[0]?.startsWith("https://wa.me/573001234567?text="), "no abrió WhatsApp");
  const texto = decodeURIComponent(abiertos[0].split("text=")[1]);
  afirmar(/Contenido: 236 ml/.test(texto) && /Cantidad: 2/.test(texto) && /total/.test(texto), "el mensaje no incluye características, cantidad y total");
  await page.goto(`${BASE}/#/producto/no-existe`);
  await page.waitForFunction(() => /ya no está disponible/.test(document.querySelector("#producto-detalle").textContent));
});

await caso("Tienda: sin resultados ofrece buscarlo en EE. UU. y un link en la búsqueda abre el cotizador", async (page) => {
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }));
  await abrir(page, "#/buscar?q=producto%20que%20no%20existe");
  await page.waitForSelector(".sin-resultados");
  afirmar(await page.locator("#no-lo-encuentras.destacado").isVisible(), "no destaca la opción de buscar en EE. UU.");
  await page.click("#btn-buscar-eeuu");
  await page.waitForSelector("#panel-cotizar:not([hidden])");
  await page.waitForFunction(() => document.querySelector("#nombre").value !== "");
  afirmar((await page.inputValue("#nombre")) === "producto que no existe", "no pasó el nombre al cotizador");
  await page.goto(`${BASE}/#/`);
  await page.fill("#q", PRODUCTO.url);
  await page.press("#q", "Enter");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  afirmar((await page.inputValue("#link")) === PRODUCTO.url, "no llevó el link al cotizador");
  afirmar((await page.inputValue("#nombre")) === PRODUCTO.titulo, "no leyó el producto del link");
  await page.goto(`${BASE}/#/buscar?q=zzzxx`);
  await page.waitForSelector(".sin-resultados");
  afirmar(!/\bnull\b|undefined/.test(await page.locator("#vista-buscar").textContent()), "la búsqueda muestra null o undefined");
  await page.click("#btn-buscar-eeuu");
  await page.waitForFunction(() => document.querySelector("#nombre").value === "zzzxx");
  afirmar((await page.inputValue("#link")) === "" && (await page.inputValue("#precio")) === "", "quedaron datos de la cotización anterior");
  afirmar(!(await page.locator('[data-campo="precio-cotizado"]').count()), "muestra una cotización con datos viejos");
  await page.goto(`${BASE}/#/producto/ejemplo-tenis`);
  await page.waitForSelector("#vista-producto [data-accion=\"lo-quiero\"]");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  afirmar(await page.locator("#vista-producto").isVisible(), "Saltar al contenido cambió de vista");
  await page.goto(`${BASE}/#disponibles`);
  await page.waitForSelector("#vista-buscar:not([hidden])");
});

await caso("Tienda: ofertas con descuento, carrito con productos y cotizaciones, y pedido por WhatsApp", async (page) => {
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }));
  await abrir(page, "");
  await page.waitForSelector("#bloque-ofertas:not([hidden]) [data-producto-id]");
  afirmar(await page.locator("#ofertas-inicio .etiqueta-descuento").count() > 0, "las ofertas no muestran el descuento");
  await page.click('#nav-categorias a[data-nav="ofertas"]');
  await page.waitForFunction(() => document.querySelector("#h-buscar").textContent === "Ofertas");
  const n = await page.locator("#resultados [data-producto-id]").count();
  afirmar(n > 0 && n === await page.locator("#resultados .precio-anterior").count(), "el filtro de ofertas incluye productos sin descuento");

  await page.goto(`${BASE}/#/producto/ejemplo-jabon-facial`);
  await page.waitForSelector('#vista-producto [data-accion="agregar-carrito"]');
  await page.selectOption("#cantidad-producto", "2");
  await page.click('#vista-producto [data-accion="agregar-carrito"]');
  await page.waitForSelector("#aviso-carrito:not([hidden])");
  afirmar((await page.locator("#carrito-cantidad").textContent()) === "2", "el contador del carrito no suma");

  await page.goto(`${BASE}/#/cotizar`);
  await page.waitForFunction(() => document.querySelector("#tipo")?.options.length > 1);
  await page.fill("#link", PRODUCTO.url);
  await page.click("#btn-leer");
  await page.waitForSelector('[data-accion="agregar-cotizacion"]');
  const precioCot = limpiar(await page.locator('[data-campo="precio-cotizado"]').textContent());
  await page.click('[data-accion="agregar-cotizacion"]');
  afirmar((await page.locator("#carrito-cantidad").textContent()) === "3", "la cotización no entró al carrito");

  await page.click("#aviso-carrito a");
  await page.waitForSelector("#vista-carrito [data-linea]");
  afirmar(await page.locator("#vista-carrito [data-linea]").count() === 2, "el carrito no tiene las dos líneas");
  afirmar(limpiar(await page.locator("#vista-carrito").textContent()).includes(precioCot), "el carrito no conserva el precio cotizado");
  const total1 = Number((await page.locator('[data-campo="total-carrito"]').textContent()).replace(/\D/g, ""));
  await page.focus("#cant-c\\:ejemplo-jabon-facial");
  await page.selectOption("#cant-c\\:ejemplo-jabon-facial", "1");
  await page.waitForFunction((t) => Number(document.querySelector('[data-campo="total-carrito"]').textContent.replace(/\D/g, "")) < t, total1);
  afirmar(await page.evaluate(() => document.activeElement?.id === "cant-c:ejemplo-jabon-facial"), "el foco se pierde al cambiar la cantidad");
  await page.reload();
  await page.waitForSelector("#vista-carrito [data-linea]");
  afirmar((await page.locator("#carrito-cantidad").textContent()) === "2", "el carrito no persiste al recargar");
  await page.click('[data-accion="finalizar-pedido"]');
  const abiertos = await page.evaluate(() => window.__abiertos);
  const texto = decodeURIComponent(abiertos.at(-1).split("text=")[1]);
  afirmar(/Referencia: ejemplo-jabon-facial/.test(texto) && /Cotización: COT-/.test(texto) && /Link: https:\/\/www\.target\.com/.test(texto) && /Total: /.test(texto), `mensaje del pedido incompleto: ${texto}`);
  await page.locator('[data-linea="c:ejemplo-jabon-facial"] [data-accion="quitar"]').click();
  await page.waitForFunction(() => document.querySelectorAll("#vista-carrito [data-linea]").length === 1);
});

await caso("Tienda: la página pública nunca pide datos internos del negocio", async (page) => {
  const pedidas = [];
  page.on("request", (r) => pedidas.push(new URL(r.url()).pathname));
  await page.route("**/api/cotizacion/producto?*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(PRODUCTO) }));
  for (const ruta of ["", "#/buscar", "#/producto/ejemplo-tenis", "#/carrito"]) {
    await page.goto(`${BASE}/${ruta}`);
    await page.waitForTimeout(150);
  }
  await abrir(page);
  await page.fill("#link", PRODUCTO.url);
  await page.click("#btn-leer");
  await page.waitForSelector('[data-campo="precio-cotizado"]');
  const prohibidas = pedidas.filter((p) => /\/api\/admin|\/api\/(parametros|ofertas|estado|referencia)|\/compartido\/(motor|parametros)|cotizacion\/precio\.js|\/admin/.test(p));
  afirmar(!prohibidas.length, `pidió recursos internos: ${prohibidas.join(", ")}`);
  afirmar(pedidas.includes("/api/cotizacion/calcular"), "el precio no se calculó en el servidor");
  afirmar(!pedidas.includes("/null"), "la página pide la ruta /null");
  const html = await page.content();
  afirmar(!/margen|costoTotal|utilidad/i.test(html), "el HTML público contiene datos internos");
});

await caso("Cliente: a 375 px no hay scroll horizontal", async (page) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await abrir(page);
  await page.setInputFiles("#foto", { name: "x.png", mimeType: "image/png", buffer: PNG });
  await page.fill("#nombre", "Producto");
  await page.fill("#precio", "50");
  const d = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  afirmar(d.sw <= d.cw, `scrollWidth ${d.sw} > clientWidth ${d.cw}`);
  await page.evaluate(() => localStorage.setItem("importa-co:carrito:v1", JSON.stringify([{ tipo: "catalogo", id: "ejemplo-tenis", cantidad: 1 }])));
  await page.reload();
  for (const [ruta, vista] of [["#/", "#vista-inicio"], ["#/buscar", "#vista-buscar"], ["#/producto/ejemplo-tenis", "#vista-producto"], ["#/carrito", "#vista-carrito"]]) {
    await page.goto(`${BASE}/${ruta}`);
    await page.waitForSelector(`${vista} [data-producto-id], ${vista} [data-linea]`);
    const v = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    afirmar(v.sw <= v.cw, `${ruta}: scrollWidth ${v.sw} > clientWidth ${v.cw}`);
  }
});

await browser.close();
const fallos = resultados.filter((r) => !r).length;
console.log(`\n${resultados.length - fallos}/${resultados.length} casos OK`);
process.exit(fallos ? 1 : 0);
