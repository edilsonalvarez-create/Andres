import { ok } from "../respuestas.js";
import { fotoDisponible } from "./foto.js";

export function whatsappValido(v) {
  const d = String(v ?? "").replace(/[\s+()-]/g, "");
  return /^\d{10,15}$/.test(d) ? d : null;
}

const WHATSAPP_TIENDA = "573150667885";
const NOMBRE_TIENDA = "importa-co";

export function tienda(app) {
  const nombre = typeof app.env.TIENDA_NOMBRE === "string" && app.env.TIENDA_NOMBRE.trim() ? app.env.TIENDA_NOMBRE.trim().slice(0, 80) : NOMBRE_TIENDA;
  return ok({ nombre, whatsapp: whatsappValido(app.env.VENDEDOR_WHATSAPP) ?? WHATSAPP_TIENDA, leerFotos: fotoDisponible(app) });
}
