import { createHash, randomBytes } from "node:crypto";

const CHECKOUT = "https://checkout.wompi.co/p/";

export function configWompi(env) {
  const llavePublica = typeof env?.WOMPI_PUBLIC_KEY === "string" ? env.WOMPI_PUBLIC_KEY.trim() : "";
  const secreto = typeof env?.WOMPI_INTEGRITY_SECRET === "string" ? env.WOMPI_INTEGRITY_SECRET.trim() : "";
  if (!/^pub_(?:prod|test)_[\w-]+$/.test(llavePublica) || !/^(?:prod|test)_integrity_[\w-]+$/.test(secreto)) return null;
  const pruebas = llavePublica.startsWith("pub_test_");
  return { llavePublica, secreto, pruebas, api: pruebas ? "https://sandbox.wompi.co/v1" : "https://production.wompi.co/v1" };
}

export function firmaIntegridad(referencia, montoCentavos, moneda, secreto) {
  return createHash("sha256").update(`${referencia}${montoCentavos}${moneda}${secreto}`).digest("hex");
}

export function nuevaReferencia(ahora = Date.now()) {
  return `IMP-${ahora.toString(36).toUpperCase()}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function urlCheckout(cfg, { referencia, totalCop, redirigirA }) {
  const centavos = Math.round(totalCop) * 100;
  const q = new URLSearchParams({
    "public-key": cfg.llavePublica,
    currency: "COP",
    "amount-in-cents": String(centavos),
    reference: referencia,
    "signature:integrity": firmaIntegridad(referencia, centavos, "COP", cfg.secreto),
  });
  if (redirigirA) q.set("redirect-url", redirigirA);
  return `${CHECKOUT}?${q}`;
}

export async function consultarTransaccion(cfg, id, fetchFn) {
  const r = await fetchFn(`${cfg.api}/transactions/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`wompi_${r.status}`);
  const d = (await r.json())?.data;
  if (!d) return null;
  return {
    id: String(d.id),
    estado: String(d.status ?? ""),
    referencia: String(d.reference ?? ""),
    totalCop: Number.isFinite(d.amount_in_cents) ? d.amount_in_cents / 100 : null,
    moneda: d.currency ?? null,
    metodo: d.payment_method_type ?? null,
  };
}
