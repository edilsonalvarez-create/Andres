export function h(tag, attrs, ...hijos) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'texto') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of hijos.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function vaciar(el) {
  el.replaceChildren();
  return el;
}

export function urlSegura(u, base) {
  if (typeof u !== 'string') return null;
  const t = u.trim();
  if (!t || t === 'null' || t === 'undefined') return null;
  const raiz = base || (typeof location !== 'undefined' ? location.href : '');
  if (!raiz) return null;
  try {
    const x = new URL(t, raiz);
    return x.protocol === 'https:' ? x.href : null;
  } catch {
    return null;
  }
}

export function formatearFecha(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}
