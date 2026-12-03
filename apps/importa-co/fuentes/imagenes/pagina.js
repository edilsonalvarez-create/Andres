import { hostEnLista, obtenerHtml, metas, urlHttps } from "../comun/pagina.js";

export const HOSTS_PERMITIDOS = ["slickdeals.net", "dealnews.com", "bestbuy.com", "ebay.com"];
const PROPIEDADES = ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src", "image_src"];

export function hostPermitido(url) {
  return hostEnLista(url, HOSTS_PERMITIDOS);
}

export function extraerImagen(html, base) {
  const m = metas(html);
  for (const clave of PROPIEDADES) {
    const u = urlHttps(m[clave], base);
    if (u) return u;
  }
  return null;
}

export async function imagenDePagina(url, { fetch, signal } = {}) {
  const r = await obtenerHtml(url, { fetch, signal, hosts: HOSTS_PERMITIDOS });
  return r ? extraerImagen(r.html, r.url) : null;
}
