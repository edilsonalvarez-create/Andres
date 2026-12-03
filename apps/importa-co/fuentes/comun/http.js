export const TIMEOUT_POR_DEFECTO_MS = 8000;

export async function obtenerConTiempo(url, { fetch: fetchFn, signal, timeoutMs = TIMEOUT_POR_DEFECTO_MS, headers, method = "GET", body } = {}) {
  if (typeof fetchFn !== "function") throw new Error("fetch no proporcionado");
  const controlador = new AbortController();
  let vencido = false;
  const temporizador = setTimeout(() => {
    vencido = true;
    controlador.abort();
  }, timeoutMs);
  const senales = signal ? AbortSignal.any([controlador.signal, signal]) : controlador.signal;
  try {
    return await fetchFn(url, { method, headers, body, signal: senales });
  } catch (e) {
    if (vencido) throw new Error(`Tiempo de espera agotado (${timeoutMs} ms)`);
    throw e;
  } finally {
    clearTimeout(temporizador);
  }
}

async function exigirOk(resp, url) {
  if (!resp || !resp.ok) {
    const estado = resp ? resp.status : "sin respuesta";
    throw new Error(`HTTP ${estado} al consultar ${anonimizar(url)}`);
  }
  return resp;
}

function anonimizar(url) {
  try {
    const u = new URL(url);
    return u.origin + u.pathname;
  } catch {
    return "la fuente";
  }
}

export async function obtenerTexto(url, opciones) {
  const resp = await exigirOk(await obtenerConTiempo(url, opciones), url);
  return resp.text();
}

export async function obtenerJson(url, opciones) {
  const resp = await exigirOk(await obtenerConTiempo(url, opciones), url);
  return resp.json();
}
