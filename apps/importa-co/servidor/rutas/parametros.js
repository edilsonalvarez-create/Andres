import { ok } from "../respuestas.js";

export function parametros(app) {
  return ok(app.config);
}
