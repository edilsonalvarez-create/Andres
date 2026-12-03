import { normalizarTitulo } from "../../compartido/categorias/categorias.js";

export function normalizarTituloLocal(s) {
  return normalizarTitulo(String(s ?? ""));
}

export function normalizarUrl(url) {
  const bruta = String(url ?? "").trim();
  let u;
  try {
    u = new URL(bruta);
  } catch {
    return bruta.toLowerCase();
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const params = [...u.searchParams.entries()].filter(([k]) => !/^utm_/i.test(k) && k.toLowerCase() !== "ref");
  params.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const ruta = u.pathname.replace(/\/+$/, "");
  return host + ruta + (query ? `?${query}` : "");
}

export function deduplicar(ofertas) {
  const lista = Array.isArray(ofertas) ? ofertas : [];
  const padre = lista.map((_, i) => i);
  const raiz = (i) => {
    while (padre[i] !== i) {
      padre[i] = padre[padre[i]];
      i = padre[i];
    }
    return i;
  };
  const unir = (a, b) => {
    const ra = raiz(a);
    const rb = raiz(b);
    if (ra === rb) return;
    if (ra < rb) padre[rb] = ra;
    else padre[ra] = rb;
  };
  const porClave = new Map();
  lista.forEach((o, i) => {
    const claves = [];
    if (o?.url) claves.push("u:" + normalizarUrl(o.url));
    const t = normalizarTituloLocal(o?.titulo);
    if (t) claves.push("t:" + t);
    for (const c of claves) {
      if (porClave.has(c)) unir(i, porClave.get(c));
      else porClave.set(c, i);
    }
  });
  const mejor = new Map();
  lista.forEach((o, i) => {
    const r = raiz(i);
    const actual = mejor.get(r);
    if (actual === undefined || o.precioUsd < lista[actual].precioUsd) mejor.set(r, i);
  });
  const salida = [];
  lista.forEach((_, i) => {
    if (raiz(i) === i) salida.push(lista[mejor.get(i)]);
  });
  return salida;
}
