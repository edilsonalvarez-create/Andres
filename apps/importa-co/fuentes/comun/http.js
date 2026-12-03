export const TIMEOUT_POR_DEFECTO_MS = 8000;
export const MAX_BYTES_TEXTO = 2 * 1024 * 1024;
export const MAX_BYTES_JSON = 1024 * 1024;

export function anonimizarUrl(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return "la fuente";
  }
}

export async function obtenerConTiempo(url, { fetch: fetchFn, signal, timeoutMs = TIMEOUT_POR_DEFECTO_MS, headers, method = "GET", body } = {}) {
  if (typeof fetchFn !== "function") throw new Error("fetch no proporcionado");
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), timeoutMs);
  const senales = signal ? AbortSignal.any([controlador.signal, signal]) : controlador.signal;
  try {
    return await fetchFn(url, { method, headers, body, signal: senales });
  } catch {
    if (senales.aborted) throw new Error(`tiempo de espera agotado o solicitud cancelada al consultar ${anonimizarUrl(url)}`);
    throw new Error(`error de red al consultar ${anonimizarUrl(url)}`);
  } finally {
    clearTimeout(temporizador);
  }
}

function exigirOk(resp, url) {
  if (!resp || !resp.ok) {
    const estado = resp ? resp.status : "sin respuesta";
    throw new Error(`HTTP ${estado} al consultar ${anonimizarUrl(url)}`);
  }
  return resp;
}

export async function leerTextoAcotado(resp, maxBytes = MAX_BYTES_TEXTO) {
  const declarado = Number(resp?.headers?.get?.("content-length"));
  if (Number.isFinite(declarado) && declarado > maxBytes) {
    try { await resp.body?.cancel?.(); } catch { /* sin efecto */ }
    throw new Error(`respuesta demasiado grande (${declarado} bytes, máximo ${maxBytes})`);
  }
  if (resp?.body && typeof resp.body.getReader === "function") {
    const lector = resp.body.getReader();
    const trozos = [];
    let total = 0;
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await lector.cancel(); } catch { /* sin efecto */ }
        throw new Error(`respuesta demasiado grande (máximo ${maxBytes} bytes)`);
      }
      trozos.push(value);
    }
    return Buffer.concat(trozos.map((t) => Buffer.from(t.buffer, t.byteOffset, t.byteLength))).toString("utf8");
  }
  if (typeof resp?.text === "function") {
    const t = await resp.text();
    if (Buffer.byteLength(t) > maxBytes) throw new Error(`respuesta demasiado grande (máximo ${maxBytes} bytes)`);
    return t;
  }
  if (typeof resp?.json === "function") {
    const t = JSON.stringify(await resp.json());
    if (Buffer.byteLength(t) > maxBytes) throw new Error(`respuesta demasiado grande (máximo ${maxBytes} bytes)`);
    return t;
  }
  throw new Error("respuesta sin cuerpo legible");
}

export async function leerJsonAcotado(resp, maxBytes = MAX_BYTES_JSON) {
  const sinFlujo = !(resp?.body && typeof resp.body.getReader === "function");
  if (sinFlujo && typeof resp?.json === "function") {
    const declarado = Number(resp?.headers?.get?.("content-length"));
    if (Number.isFinite(declarado) && declarado > maxBytes) throw new Error(`respuesta demasiado grande (${declarado} bytes, máximo ${maxBytes})`);
    let datos;
    try {
      datos = await resp.json();
    } catch {
      throw new Error("la respuesta no es JSON válido");
    }
    if (Buffer.byteLength(JSON.stringify(datos) ?? "") > maxBytes) throw new Error(`respuesta demasiado grande (máximo ${maxBytes} bytes)`);
    return datos;
  }
  const t = await leerTextoAcotado(resp, maxBytes);
  try {
    return JSON.parse(t);
  } catch {
    throw new Error("la respuesta no es JSON válido");
  }
}

export async function obtenerTexto(url, opciones) {
  const resp = exigirOk(await obtenerConTiempo(url, opciones), url);
  return leerTextoAcotado(resp, MAX_BYTES_TEXTO);
}

export async function obtenerJson(url, opciones) {
  const resp = exigirOk(await obtenerConTiempo(url, opciones), url);
  return leerJsonAcotado(resp, MAX_BYTES_JSON);
}
