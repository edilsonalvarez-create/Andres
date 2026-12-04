import Anthropic from "@anthropic-ai/sdk";

export const MODELO = "claude-opus-5-5";
const MAX_REANUDAR = 3;

export async function consultarConHerramienta({ apiKey, fetch, sistema, contenido, herramienta, busqueda, effort = "low", maxTokens = 8000, timeoutMs = 55_000 }) {
  const cliente = new Anthropic({ apiKey, fetch, maxRetries: 1, timeout: timeoutMs });
  const mensajes = [{ role: "user", content: contenido }];
  const tools = [];
  if (busqueda) tools.push({ type: "web_search_20260318", name: "web_search", ...busqueda });
  tools.push({ ...herramienta, strict: true });
  const peticion = {
    model: MODELO,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: sistema,
    output_config: { effort },
    tools,
    messages: mensajes,
  };

  let respuesta = null;
  let contenedor = null;
  for (let i = 0; i <= MAX_REANUDAR; i++) {
    respuesta = await cliente.beta.messages.create(contenedor ? { ...peticion, container: contenedor } : peticion);
    if (respuesta.container?.id) contenedor = respuesta.container.id;
    if (respuesta.stop_reason !== "pause_turn") break;
    mensajes.push({ role: "assistant", content: respuesta.content });
  }
  if (respuesta.stop_reason === "refusal") return { estado: "rechazado", entrada: null, uso: respuesta.usage };
  const llamada = respuesta.content.find((b) => b.type === "tool_use" && b.name === herramienta.name);
  if (!llamada) return { estado: "sin_resultado", entrada: null, uso: respuesta.usage };
  return { estado: "ok", entrada: llamada.input, uso: respuesta.usage };
}

export function urlHttpSegura(v) {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
