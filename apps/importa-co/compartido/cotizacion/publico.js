export function codigoCotizacion(aleatorio = () => Math.random()) {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 6; i++) s += letras[Math.floor(aleatorio() * letras.length)];
  return `COT-${s}`;
}

export function enlaceWhatsapp(numero, texto) {
  const n = String(numero ?? "").replace(/\D/g, "");
  const base = n ? `https://wa.me/${n}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(texto)}`;
}

const RE_URL = /(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']*/i;

export function extraerUrl(texto) {
  const m = String(texto ?? "").match(RE_URL);
  if (!m) return null;
  let url = m[0].replace(/[).,;:!?\]}'"»]+$/, "");
  if (/^http:\/\//i.test(url)) url = "https://" + url.slice(7);
  else if (!/^https:\/\//i.test(url)) url = "https://" + url;
  try {
    const u = new URL(url);
    return u.hostname.includes(".") ? u.href : null;
  } catch {
    return null;
  }
}
