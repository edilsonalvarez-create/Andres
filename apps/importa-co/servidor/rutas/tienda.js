import { ok } from "../respuestas.js";
import { fotoDisponible } from "./foto.js";

export function whatsappValido(v) {
  const d = String(v ?? "").replace(/[\s+()-]/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

export function tienda(app) {
  const nombre = typeof app.env.TIENDA_NOMBRE === "string" && app.env.TIENDA_NOMBRE.trim() ? app.env.TIENDA_NOMBRE.trim().slice(0, 80) : "importa-co";
  return ok({ nombre, whatsapp: whatsappValido(app.env.VENDEDOR_WHATSAPP), leerFotos: fotoDisponible(app) });
}
