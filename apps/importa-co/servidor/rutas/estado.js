import { ok } from "../respuestas.js";

export const VERSION = "0.1.0";

export async function estado(app) {
  const sinRed = app.env.IMPORTA_SIN_RED === "1";
  const adaptadores = await app.listarAdaptadores();
  const fuentes = adaptadores.map((a) => {
    const variables = Array.isArray(a.variables) ? [...a.variables] : [];
    const faltantes = variables.filter((v) => !app.env[v]);
    const configurada = a.configurada(app.env);
    const ultimo = app.ultimos.get(a.id) ?? null;
    let est;
    let mensaje = null;
    if (!configurada) {
      est = "no configurada";
      mensaje = `Faltan variables de entorno: ${faltantes.join(", ")}`;
    } else if (sinRed) {
      est = "sin red";
      mensaje = "Modo sin red (IMPORTA_SIN_RED=1)";
    } else if (ultimo) {
      est = ultimo.estado;
      mensaje = ultimo.mensaje;
    } else {
      est = "sin consultar";
    }
    return {
      id: a.id,
      tipo: a.tipo,
      nombre: a.nombre,
      estado: est,
      variables,
      variablesFaltantes: faltantes,
      ultimaConsulta: ultimo?.en ?? null,
      mensaje,
    };
  });
  return ok({ version: VERSION, sinRed, ahora: app.ahora().toISOString(), fuentes });
}
