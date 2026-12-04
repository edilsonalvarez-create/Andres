async function pedir(ruta, { timeoutMs = 15000, cuerpo: enviar } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(ruta, enviar === undefined
      ? { signal: ctl.signal, credentials: 'same-origin', headers: { Accept: 'application/json' } }
      : { method: 'POST', signal: ctl.signal, credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(enviar) });
    let cuerpo = null;
    try { cuerpo = await r.json(); } catch { cuerpo = null; }
    if (r.status === 401) {
      location.assign('/admin');
      throw Object.assign(new Error('Sesión vencida'), { codigo: 'no_autenticado' });
    }
    if (!r.ok) {
      const e = new Error(cuerpo?.error?.mensaje || `Error HTTP ${r.status}`);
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

export const getSesion = () => pedir('/api/admin/sesion');
export const salir = () => pedir('/api/admin/salir', { cuerpo: {} });
export const getOfertas = () => pedir('/api/admin/ofertas');
export const getTrm = () => pedir('/api/trm');
export const getEstado = () => pedir('/api/admin/estado');
export const getParametros = () => pedir('/api/admin/parametros');
export const getReferencia = (q) => pedir(`/api/admin/referencia?q=${encodeURIComponent(q)}`, { timeoutMs: 20000 });
export const getImagen = (url) => pedir(`/api/admin/imagen?url=${encodeURIComponent(url)}`, { timeoutMs: 20000 });
