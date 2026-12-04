async function pedir(ruta, { timeoutMs = 15000, cuerpo: enviar } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(ruta, enviar === undefined
      ? { signal: ctl.signal, credentials: 'omit', headers: { Accept: 'application/json' } }
      : { method: 'POST', signal: ctl.signal, credentials: 'omit', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(enviar) });
    let cuerpo = null;
    try { cuerpo = await r.json(); } catch { cuerpo = null; }
    if (!r.ok) {
      const msg = cuerpo?.error?.mensaje || `Error HTTP ${r.status}`;
      const e = new Error(msg);
      e.codigo = cuerpo?.error?.codigo || `http_${r.status}`;
      throw e;
    }
    return cuerpo;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Tiempo de espera agotado');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export const getTrm = () => pedir('/api/trm');
export const getTienda = () => pedir('/api/tienda');
export const getCatalogo = () => pedir('/api/catalogo');
export const getCondiciones = () => pedir('/api/cotizacion/condiciones');
export const calcularPrecio = (datos) => pedir('/api/cotizacion/calcular', { cuerpo: datos });
export const getProductoCotizacion = (url) => pedir(`/api/cotizacion/producto?url=${encodeURIComponent(url)}`, { timeoutMs: 25000 });
export const leerFoto = (imagen, tipo) => pedir('/api/cotizacion/foto', { timeoutMs: 60000, cuerpo: { imagen, tipo } });
export const buscarPrecio = (nombre) => pedir('/api/cotizacion/buscar', { timeoutMs: 70000, cuerpo: { nombre } });
