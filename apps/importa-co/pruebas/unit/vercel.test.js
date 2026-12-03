import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import handler from "../../api/index.js";
import { hostsDeVercel } from "../../servidor/index.js";

test("hostsDeVercel toma los dominios del despliegue", () => {
  assert.deepEqual(hostsDeVercel({ VERCEL_URL: "app-abc.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "app.vercel.app" }), ["app-abc.vercel.app", "app.vercel.app"]);
  assert.deepEqual(hostsDeVercel({}), []);
});

test("el manejador de Vercel sirve la pagina y la API", async () => {
  process.env.IMPORTA_SIN_RED = "1";
  const srv = createServer(handler).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const pag = await fetch(`${base}/`);
    assert.equal(pag.status, 200);
    const api = await fetch(`${base}/api/trm`);
    assert.equal(api.status, 200);
  } finally {
    srv.close();
  }
});
