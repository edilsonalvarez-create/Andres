export function normalizarTituloLocal(s) {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  const salida = [];
  const porClave = new Map();
  for (const oferta of lista) {
    const claves = [];
    if (oferta?.url) claves.push("u:" + normalizarUrl(oferta.url));
    const t = normalizarTituloLocal(oferta?.titulo);
    if (t) claves.push("t:" + t);
    let pos;
    for (const c of claves) {
      if (porClave.has(c)) {
        pos = porClave.get(c);
        break;
      }
    }
    if (pos === undefined) {
      pos = salida.length;
      salida.push(oferta);
    } else if (oferta.precioUsd < salida[pos].precioUsd) {
      salida[pos] = oferta;
    }
    for (const c of claves) if (!porClave.has(c)) porClave.set(c, pos);
  }
  return salida;
}
