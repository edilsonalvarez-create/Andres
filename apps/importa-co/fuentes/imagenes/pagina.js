import { leerTextoAcotado } from "../comun/http.js";

export const HOSTS_PERMITIDOS = ["slickdeals.net", "dealnews.com", "bestbuy.com", "ebay.com"];
const MAX_HTML = 1024 * 1024;
const MAX_REDIRECCIONES = 3;
const TIMEOUT_MS = 8000;

export function hostPermitido(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  return HOSTS_PERMITIDOS.some((d) => h === d || h.endsWith(`.${d}`));
}

function atributo(tag, nombre) {
  const m = new RegExp(`\\b${nombre}\\s*=\\s*("([^"]{0,2000})"|'([^']{0,2000})'|([^\\s"'>]{1,2000}))`, "i").exec(tag);
  if (!m) return "";
  return (m[2] ?? m[3] ?? m[4] ?? "").replace(/&amp;/g, "&").trim();
}

const PROPIEDADES = ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"];

export function extraerImagen(html, base) {
  const fin = html.toLowerCase().indexOf("</head>");
  const cabeza = fin === -1 ? html.slice(0, 300000) : html.slice(0, fin);
  const encontradas = {};
  for (const m of cabeza.matchAll(/<(meta|link)\b[^<>]{0,2000}>/gi)) {
    const tag = m[0];
    if (m[1].toLowerCase() === "meta") {
      const clave = (atributo(tag, "property") || atributo(tag, "name")).toLowerCase();
      if (PROPIEDADES.includes(clave) && !encontradas[clave]) encontradas[clave] = atributo(tag, "content");
    } else if (atributo(tag, "rel").toLowerCase() === "image_src" && !encontradas.image_src) {
      encontradas.image_src = atributo(tag, "href");
    }
  }
  for (const clave of [...PROPIEDADES, "image_src"]) {
    const v = encontradas[clave];
    if (!v) continue;
    try {
      const u = new URL(v, base);
      if (u.protocol === "http:") u.protocol = "https:";
      if (u.protocol === "https:") return u.href;
    } catch {
      continue;
    }
  }
  return null;
}

export async function imagenDePagina(url, { fetch: fetchFn, signal } = {}) {
  if (!hostPermitido(url)) throw new Error("host no permitido");
  let actual = url;
  for (let i = 0; i <= MAX_REDIRECCIONES; i++) {
    const senal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
    const resp = await fetchFn(actual, {
      redirect: "manual",
      signal: senal,
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; importa-co/1.0)" },
    });
    if (resp.status >= 300 && resp.status < 400) {
      const destino = resp.headers.get("location");
      if (!destino) return null;
      actual = new URL(destino, actual).href;
      if (!hostPermitido(actual)) return null;
      continue;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const tipo = resp.headers.get("content-type") || "";
    if (tipo && !tipo.includes("html")) return null;
    return extraerImagen(await leerTextoAcotado(resp, MAX_HTML), actual);
  }
  return null;
}
