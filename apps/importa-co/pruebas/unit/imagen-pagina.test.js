import { test } from "node:test";
import assert from "node:assert/strict";
import { extraerImagen, hostPermitido, imagenDePagina } from "../../fuentes/imagenes/pagina.js";
import { imagen } from "../../servidor/rutas/imagen.js";
import { crearCache } from "../../fuentes/comun/cache.js";

const html = (meta) => `<html><head>${meta}</head><body><img src="https://otro.com/no.jpg"></body></html>`;

function respuesta(status, cuerpo = "", cabeceras = {}) {
  return new Response(cuerpo, { status, headers: { "content-type": "text/html", ...cabeceras } });
}

test("hostPermitido solo acepta https de sitios de ofertas conocidos", () => {
  assert.equal(hostPermitido("https://slickdeals.net/f/123"), true);
  assert.equal(hostPermitido("https://www.dealnews.com/x"), true);
  assert.equal(hostPermitido("http://slickdeals.net/f/123"), false);
  assert.equal(hostPermitido("https://slickdeals.net.evil.com/"), false);
  assert.equal(hostPermitido("https://127.0.0.1/"), false);
  assert.equal(hostPermitido("https://user@slickdeals.net/"), false);
  assert.equal(hostPermitido("no es url"), false);
});

test("extraerImagen prioriza og:image y resuelve rutas relativas", () => {
  assert.equal(extraerImagen(html('<meta property="og:image" content="https://cdn.com/a.jpg">'), "https://slickdeals.net/f/1"), "https://cdn.com/a.jpg");
  assert.equal(extraerImagen(html('<meta name="twitter:image" content="/img/b.png">'), "https://slickdeals.net/f/1"), "https://slickdeals.net/img/b.png");
  assert.equal(extraerImagen(html('<meta content="http://cdn.com/c.jpg" property="og:image">'), "https://x.com"), "https://cdn.com/c.jpg");
  assert.equal(extraerImagen(html('<link rel="image_src" href="https://cdn.com/d.jpg">'), "https://x.com"), "https://cdn.com/d.jpg");
  assert.equal(extraerImagen(html('<meta property="og:image" content="javascript:alert(1)">'), "https://x.com"), null);
  assert.equal(extraerImagen(html(""), "https://x.com"), null);
});

test("imagenDePagina sigue redirecciones solo dentro de hosts permitidos", async () => {
  const llamadas = [];
  const fetch = async (u) => {
    llamadas.push(u);
    if (u.endsWith("/a")) return respuesta(302, "", { location: "/b" });
    if (u.endsWith("/b")) return respuesta(200, html('<meta property="og:image" content="https://cdn.com/ok.jpg">'));
    return respuesta(302, "", { location: "https://169.254.169.254/" });
  };
  assert.equal(await imagenDePagina("https://slickdeals.net/a", { fetch }), "https://cdn.com/ok.jpg");
  assert.equal(await imagenDePagina("https://slickdeals.net/c", { fetch }), null);
  assert.ok(!llamadas.some((u) => u.includes("169.254")));
});

test("ruta /api/imagen valida la URL y guarda el resultado en cache", async (t) => {
  let n = 0;
  const app = {
    env: {},
    cache: crearCache({ dir: t.name ? `${process.env.TMPDIR || "/tmp"}/imgcache-${process.pid}` : undefined }),
    conLimite: (fn) => fn(),
    fetch: async () => {
      n++;
      return respuesta(200, html('<meta property="og:image" content="https://cdn.com/p.jpg">'));
    },
  };
  const mal = await imagen(app, new URLSearchParams({ url: "https://evil.com/x" }));
  assert.equal(mal.status, 400);
  const url = `https://slickdeals.net/f/${Date.now()}`;
  const r1 = await imagen(app, new URLSearchParams({ url }));
  const r2 = await imagen(app, new URLSearchParams({ url }));
  assert.equal(r1.cuerpo.imagen, "https://cdn.com/p.jpg");
  assert.equal(r2.cuerpo.imagen, "https://cdn.com/p.jpg");
  assert.equal(n, 1);
  const sinRed = await imagen({ ...app, env: { IMPORTA_SIN_RED: "1" } }, new URLSearchParams({ url }));
  assert.equal(sinRed.cuerpo.imagen, null);
});
