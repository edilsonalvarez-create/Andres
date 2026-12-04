import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sellarPrecio, abrirSello } from "../../servidor/pagos/sello.js";
import { configWompi, firmaIntegridad, urlCheckout } from "../../servidor/pagos/wompi.js";

const env = { PANEL_SECRETO: "s".repeat(32), WOMPI_PUBLIC_KEY: "pub_test_abc123", WOMPI_INTEGRITY_SECRET: "test_integrity_xyz789" };

test("sello: abre el precio firmado y rechaza alteraciones o vencidos", () => {
  const sello = sellarPrecio(env, { precioUsd: 99.999, clave: "oferta:1", categoriaId: "audio", horas: 1 }, 1000);
  assert.deepEqual(abrirSello(env, sello, 2000), { precioUsd: 100, clave: "oferta:1", categoriaId: "audio", expira: 1000 + 3600000 });
  const [carga, firma] = sello.split(".");
  const falsa = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(carga, "base64url")), u: 1 })).toString("base64url");
  assert.equal(abrirSello(env, `${falsa}.${firma}`, 2000), null);
  assert.equal(abrirSello(env, sello, 1000 + 3600001), null);
  assert.equal(abrirSello({ PANEL_SECRETO: "o".repeat(32) }, sello, 2000), null);
  assert.equal(sellarPrecio({}, { precioUsd: 10, clave: "x" }), null);
});

test("wompi: firma de integridad según la especificación y URL con el monto en centavos", () => {
  assert.equal(firmaIntegridad("REF1", 2490000, "COP", "secreto"), createHash("sha256").update("REF12490000COPsecreto").digest("hex"));
  const cfg = configWompi(env);
  assert.equal(cfg.pruebas, true);
  const u = new URL(urlCheckout(cfg, { referencia: "IMP-A-00000000", totalCop: 24900, redirigirA: "https://importa-co.vercel.app/" }));
  assert.equal(u.origin + u.pathname, "https://checkout.wompi.co/p/");
  assert.equal(u.searchParams.get("amount-in-cents"), "2490000");
  assert.equal(u.searchParams.get("signature:integrity"), firmaIntegridad("IMP-A-00000000", 2490000, "COP", "test_integrity_xyz789"));
  assert.equal(configWompi({ WOMPI_PUBLIC_KEY: "pub_test_a" }), null);
});
