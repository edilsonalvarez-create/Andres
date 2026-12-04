import { ok } from "../respuestas.js";
import { pagoDisponible } from "./pago.js";

export function whatsappValido(v) {
  const d = String(v ?? "").replace(/[\s+()-]/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

export function mediosPago(v) {
  return String(v ?? "")
    .split(",")
    .map((x) => x.trim().replace(/[^\p{L}\p{N} .&-]/gu, "").slice(0, 30))
    .filter(Boolean)
    .slice(0, 10);
}

export function tienda(app) {
  const nombre = typeof app.env.TIENDA_NOMBRE === "string" && app.env.TIENDA_NOMBRE.trim() ? app.env.TIENDA_NOMBRE.trim().slice(0, 80) : "importa-co";
  return ok({ nombre, whatsapp: whatsappValido(app.env.VENDEDOR_WHATSAPP), mediosPago: mediosPago(app.env.TIENDA_MEDIOS_PAGO), pagoEnLinea: pagoDisponible(app.env) });
}
