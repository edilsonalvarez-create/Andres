import { leerTextoAcotado } from "./http.js";

const MAX_REDIRECCIONES = 4;
const TIMEOUT_MS = 10000;
const NAVEGADOR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export function hostEnLista(url, hosts) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  const h = u.hostname.toLowerCase();
  return hosts.some((d) => h === d || h.endsWith(`.${d}`));
}

export async function obtenerHtml(url, { fetch: fetchFn, signal, hosts, maxBytes = 1024 * 1024 } = {}) {
  if (!hostEnLista(url, hosts)) throw new Error("host no permitido");
  let actual = url;
  for (let i = 0; i <= MAX_REDIRECCIONES; i++) {
    const senal = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
    const resp = await fetchFn(actual, {
      redirect: "manual",
      signal: senal,
      headers: { Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9", "User-Agent": NAVEGADOR },
    });
    if (resp.status >= 300 && resp.status < 400) {
      const destino = resp.headers.get("location");
      if (!destino) return null;
      actual = new URL(destino, actual).href;
      if (!hostEnLista(actual, hosts)) return null;
      continue;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const tipo = resp.headers.get("content-type") || "";
    if (tipo && !tipo.includes("html")) return null;
    return { html: await leerTextoAcotado(resp, maxBytes), url: actual };
  }
  return null;
}

export function atributoHtml(tag, nombre) {
  const m = new RegExp(`\\b${nombre}\\s*=\\s*("([^"]{0,4000})"|'([^']{0,4000})'|([^\\s"'>]{1,4000}))`, "i").exec(tag);
  if (!m) return "";
  return decodificarHtml(m[2] ?? m[3] ?? m[4] ?? "").trim();
}

export function decodificarHtml(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}

export function metas(html) {
  const fin = html.toLowerCase().indexOf("</head>");
  const cabeza = fin === -1 ? html.slice(0, 400000) : html.slice(0, fin);
  const r = {};
  for (const m of cabeza.matchAll(/<meta\b[^<>]{0,4000}>/gi)) {
    const clave = (atributoHtml(m[0], "property") || atributoHtml(m[0], "name") || atributoHtml(m[0], "itemprop")).toLowerCase();
    if (clave && !(clave in r)) r[clave] = atributoHtml(m[0], "content");
  }
  for (const m of cabeza.matchAll(/<link\b[^<>]{0,2000}>/gi)) {
    if (atributoHtml(m[0], "rel").toLowerCase() === "image_src" && !r.image_src) r.image_src = atributoHtml(m[0], "href");
  }
  const t = /<title[^>]{0,200}>([^<]{0,1000})<\/title>/i.exec(cabeza);
  if (t) r["<title>"] = decodificarHtml(t[1]).replace(/\s+/g, " ").trim();
  return r;
}

export function urlHttps(v, base) {
  if (!v) return null;
  try {
    const u = new URL(v, base);
    if (u.protocol === "http:") u.protocol = "https:";
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}
