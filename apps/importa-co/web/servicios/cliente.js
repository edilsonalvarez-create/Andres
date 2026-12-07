async function pedir(ruta, { timeoutMs = 15000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(ruta, { signal: ctl.signal, headers: { Accept: 'application/json' } });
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

const ADMIN = '/api/admin';
export const getOfertas = () => pedir(`${ADMIN}/ofertas`);
export const getTrm = () => pedir(`${ADMIN}/trm`);
export const getEstado = () => pedir(`${ADMIN}/estado`);
export const getParametros = () => pedir(`${ADMIN}/parametros`);
export const getReferencia = (q) => pedir(`${ADMIN}/referencia?q=${encodeURIComponent(q)}`, { timeoutMs: 20000 });
export const getReferenciaIa = (ids) => pedir(`${ADMIN}/referencia-ia?ids=${ids.map(encodeURIComponent).join(',')}`, { timeoutMs: 70000 });
export const getBuscarPrecio = (q) => pedir(`${ADMIN}/buscar-precio?q=${encodeURIComponent(q)}`, { timeoutMs: 70000 });
export const getImagen =(url) => pedir(`${ADMIN}/imagen?url=${encodeURIComponent(url)}`, { timeoutMs: 20000 });
export const getSesion = () => pedir(`${ADMIN}/sesion`);
export const getProductoCotizacion = (url) => pedir(`/api/cotizacion/producto?url=${encodeURIComponent(url)}`, { timeoutMs: 25000 });
export const getTienda = () => pedir('/api/tienda');
export const getCatalogo = () => pedir('/api/catalogo');
