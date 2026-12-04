import { hostEnLista, obtenerHtml, metas, urlHttps, decodificarHtml } from "../comun/pagina.js";

export const TIENDAS = [
  "amazon.com", "a.co", "amzn.to", "walmart.com", "target.com", "bestbuy.com", "ebay.com", "costco.com",
  "homedepot.com", "lowes.com", "macys.com", "nordstrom.com", "kohls.com", "jcpenney.com", "zappos.com",
  "nike.com", "adidas.com", "underarmour.com", "newbalance.com", "footlocker.com", "skechers.com", "vans.com", "converse.com",
  "sephora.com", "ulta.com", "cvs.com", "walgreens.com", "bathandbodyworks.com", "victoriassecret.com",
  "gap.com", "oldnavy.com", "carters.com", "levi.com", "ralphlauren.com", "tommy.com", "calvinklein.us", "michaelkors.com", "coach.com",
  "apple.com", "samsung.com", "newegg.com", "bhphotovideo.com", "gamestop.com", "lego.com", "dell.com", "hp.com", "lenovo.com",
  "dickssportinggoods.com", "rei.com", "academy.com", "williams-sonoma.com", "crateandbarrel.com", "wayfair.com",
  "iherb.com", "vitacost.com", "chewy.com", "slickdeals.net", "dealnews.com",
];

const NOMBRES_TIENDA = {
  "a.co": "Amazon", "amzn.to": "Amazon", "bestbuy.com": "Best Buy", "gamestop.com": "GameStop", "homedepot.com": "Home Depot",
  "bhphotovideo.com": "B&H", "newbalance.com": "New Balance", "underarmour.com": "Under Armour", "footlocker.com": "Foot Locker",
  "bathandbodyworks.com": "Bath & Body Works", "victoriassecret.com": "Victoria's Secret", "oldnavy.com": "Old Navy",
  "ralphlauren.com": "Ralph Lauren", "calvinklein.us": "Calvin Klein", "michaelkors.com": "Michael Kors", "jcpenney.com": "JCPenney",
  "dickssportinggoods.com": "Dick's", "williams-sonoma.com": "Williams Sonoma", "crateandbarrel.com": "Crate & Barrel",
  "iherb.com": "iHerb", "ebay.com": "eBay", "hp.com": "HP", "cvs.com": "CVS", "rei.com": "REI", "lego.com": "LEGO",
};

export function tiendaPermitida(url) {
  return hostEnLista(url, TIENDAS);
}

export function nombreTienda(url) {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    const base = TIENDAS.find((d) => h === d || h.endsWith(`.${d}`)) ?? h;
    if (NOMBRES_TIENDA[base]) return NOMBRES_TIENDA[base];
    const raiz = base.split(".")[0];
    return raiz.charAt(0).toUpperCase() + raiz.slice(1);
  } catch {
    return null;
  }
}

function aNumero(v) {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== "string") return null;
  const limpio = v.replace(/[^\d.,]/g, "");
  if (!limpio) return null;
  const normal = /,\d{2}$/.test(limpio) && !limpio.includes(".") ? limpio.replace(",", ".") : limpio.replace(/,/g, "");
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function bloquesJsonLd(html) {
  const r = [];
  for (const m of html.matchAll(/<script\b[^>]{0,300}type\s*=\s*["']?application\/ld\+json["']?[^>]{0,300}>([\s\S]{0,300000}?)<\/script>/gi)) {
    try {
      r.push(JSON.parse(m[1].trim()));
    } catch {
      continue;
    }
    if (r.length >= 30) break;
  }
  return r;
}

function aplanar(nodo, salida = [], prof = 0) {
  if (prof > 6 || salida.length > 200 || nodo === null || typeof nodo !== "object") return salida;
  if (Array.isArray(nodo)) {
    for (const x of nodo) aplanar(x, salida, prof + 1);
    return salida;
  }
  salida.push(nodo);
  if (nodo["@graph"]) aplanar(nodo["@graph"], salida, prof + 1);
  if (nodo.mainEntity) aplanar(nodo.mainEntity, salida, prof + 1);
  return salida;
}

function esProducto(n) {
  const t = n["@type"];
  const tipos = Array.isArray(t) ? t : [t];
  return tipos.some((x) => typeof x === "string" && /^(?:Product|ProductGroup|IndividualProduct)$/i.test(x));
}

function primeraImagen(img) {
  if (!img) return null;
  if (typeof img === "string") return img;
  if (Array.isArray(img)) return primeraImagen(img[0]);
  if (typeof img === "object") return img.url ?? img.contentUrl ?? null;
  return null;
}

function precioDeOferta(offers) {
  const lista = aplanar(offers).filter((o) => o && typeof o === "object");
  for (const o of lista) {
    const moneda = String(o.priceCurrency ?? o.priceSpecification?.priceCurrency ?? "USD").toUpperCase();
    if (moneda !== "USD") continue;
    const p = aNumero(o.price ?? o.lowPrice ?? o.priceSpecification?.price);
    if (p !== null) return p;
  }
  return null;
}

function productoJsonLd(html) {
  for (const bloque of bloquesJsonLd(html)) {
    for (const n of aplanar(bloque)) {
      if (!esProducto(n)) continue;
      let precio = precioDeOferta(n.offers);
      if (precio === null && Array.isArray(n.hasVariant)) {
        for (const v of n.hasVariant) {
          precio = precioDeOferta(v?.offers);
          if (precio !== null) break;
        }
      }
      return {
        titulo: typeof n.name === "string" ? decodificarHtml(n.name).trim() : null,
        precioUsd: precio,
        imagen: primeraImagen(n.image),
        marca: typeof n.brand === "string" ? n.brand : n.brand?.name ?? null,
      };
    }
  }
  return null;
}

function precioDeMetas(m) {
  const moneda = (m["product:price:currency"] || m["og:price:currency"] || m["pricecurrency"] || "USD").toUpperCase();
  if (moneda !== "USD") return null;
  return aNumero(m["product:price:amount"] || m["og:price:amount"] || m["price"] || m["twitter:data1"]);
}

function precioDeHtml(html) {
  const m = /itemprop\s*=\s*["']price["'][^>]{0,300}content\s*=\s*["']([\d.,]{1,12})["']/i.exec(html)
    ?? /content\s*=\s*["']([\d.,]{1,12})["'][^>]{0,300}itemprop\s*=\s*["']price["']/i.exec(html);
  return m ? aNumero(m[1]) : null;
}

const BLOQUES_PRECIO_AMAZON = ["corePrice_feature_div", "corePriceDisplay_desktop_feature_div", "apex_desktop"];
const RE_BLOQUEO = /robot or human|captcha|access denied|are you a human|request blocked|pardon our interruption/i;

function esAmazon(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === "amazon.com" || h.endsWith(".amazon.com");
  } catch {
    return false;
  }
}

function amazon(html) {
  let precioUsd = null;
  for (const id of BLOQUES_PRECIO_AMAZON) {
    const i = html.indexOf(`id="${id}"`);
    if (i === -1) continue;
    const seg = html.slice(i, i + 20000);
    const w = /a-price-whole">([\d,]{1,9})<span class="a-price-decimal">\.<\/span><\/span><span class="a-price-fraction">(\d{2})</.exec(seg);
    if (w) {
      precioUsd = aNumero(`${w[1]}.${w[2]}`);
      break;
    }
  }
  const img = /data-old-hires="(https:\/\/[^"]{10,500})"/.exec(html) ?? /"hiRes":"(https:\/\/[^"]{10,500})"/.exec(html) ?? /id="landingImage"[^>]{0,3000}?\ssrc="(https:\/\/[^"]{10,500})"/.exec(html);
  const t = /<span id="productTitle"[^>]{0,200}>([\s\S]{1,1000}?)<\/span>/.exec(html);
  return {
    titulo: t ? decodificarHtml(t[1]).replace(/\s+/g, " ").trim() : null,
    precioUsd,
    imagen: img ? img[1] : null,
  };
}

function limpiarTitulo(t) {
  return t.replace(/^Amazon\.com\s*:\s*/i, "").replace(/\s+:\s+[^:]{1,60}$/, "").replace(/\s*[|-]\s*(?:Walmart\.com|Target|Best Buy|eBay)\s*$/i, "");
}

export function extraerProducto(html, url) {
  const ld = productoJsonLd(html);
  const m = metas(html);
  const az = esAmazon(url) ? amazon(html) : null;
  const tituloCrudo = az?.titulo || ld?.titulo || m["og:title"] || m["twitter:title"] || m["<title>"] || null;
  if (tituloCrudo && RE_BLOQUEO.test(tituloCrudo) && !ld) return { titulo: null, precioUsd: null, imagen: null, tienda: nombreTienda(url), url, bloqueado: true };
  const titulo = tituloCrudo ? limpiarTitulo(tituloCrudo) : null;
  const precioUsd = az?.precioUsd ?? ld?.precioUsd ?? precioDeMetas(m) ?? precioDeHtml(html);
  const imagen = urlHttps(az?.imagen, url) ?? urlHttps(ld?.imagen, url) ?? urlHttps(m["og:image:secure_url"] || m["og:image"] || m["twitter:image"] || m.image_src, url);
  return {
    titulo: titulo ? titulo.replace(/\s+/g, " ").trim().slice(0, 300) : null,
    precioUsd,
    imagen,
    tienda: nombreTienda(url),
    url,
  };
}

export async function productoDeLink(url, { fetch, signal } = {}) {
  const r = await obtenerHtml(url, { fetch, signal, hosts: TIENDAS, maxBytes: 3 * 1024 * 1024 });
  if (!r) return null;
  return extraerProducto(r.html, r.url);
}
