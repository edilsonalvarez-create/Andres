const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const MAX_ITEMS = 200;
const MAX_XML = 4 * 1024 * 1024;
const MAX_TAG = 2000;
const MAX_TITULO = 1000;
const MAX_DESCRIPCION = 20000;

export function decodificarEntidades(s) {
  return String(s ?? "").replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, c) => {
    if (c[0] === "#") {
      const cp = c[1] === "x" || c[1] === "X" ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) return m;
      return String.fromCodePoint(cp);
    }
    return Object.hasOwn(ENTIDADES, c) ? ENTIDADES[c] : m;
  });
}

function minusculasAscii(s) {
  return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

function textoDe(crudo) {
  if (crudo == null) return "";
  const partes = [];
  let pos = 0;
  for (;;) {
    const ini = crudo.indexOf("<![CDATA[", pos);
    if (ini === -1) break;
    const fin = crudo.indexOf("]]>", ini + 9);
    if (fin === -1) break;
    partes.push(decodificarEntidades(crudo.slice(pos, ini)), crudo.slice(ini + 9, fin));
    pos = fin + 3;
  }
  partes.push(decodificarEntidades(crudo.slice(pos)));
  return partes.join("").trim();
}

function quitarEtiquetas(s) {
  return s.replace(/<\/?[a-zA-Z!][^<>]{0,500}>/g, " ");
}

function limpiarTitulo(crudo) {
  const t = quitarEtiquetas(decodificarEntidades(decodificarEntidades(crudo)));
  return t.replace(/\s+/g, " ").trim().slice(0, MAX_TITULO);
}

function atributo(tag, nombre) {
  const m = new RegExp(`${nombre}\\s*=\\s*("([^"]{0,2000})"|'([^']{0,2000})')`, "i").exec(tag);
  return m ? decodificarEntidades(m[2] ?? m[3]) : "";
}

function buscarEtiquetas(b, lb, nombre, max) {
  const salida = [];
  const apertura = `<${nombre}`;
  let pos = 0;
  let gt = -2;
  let sinCierre = false;
  while (salida.length < max) {
    const i = lb.indexOf(apertura, pos);
    if (i === -1) break;
    pos = i + 1;
    const sig = lb[i + apertura.length];
    if (sig !== ">" && sig !== "/" && sig !== " " && sig !== "\n" && sig !== "\t" && sig !== "\r") continue;
    if (gt !== -1 && gt < i) gt = lb.indexOf(">", i);
    if (gt === -1) break;
    if (gt - i > MAX_TAG) continue;
    const tag = b.slice(i, gt + 1);
    if (lb[gt - 1] === "/") {
      salida.push({ tag, interior: null });
      pos = gt + 1;
      continue;
    }
    let interior = null;
    if (!sinCierre) {
      const cierre = `</${nombre}>`;
      const fin = lb.indexOf(cierre, gt + 1);
      if (fin === -1) sinCierre = true;
      else {
        interior = b.slice(gt + 1, fin);
        pos = fin + cierre.length;
      }
    }
    salida.push({ tag, interior });
  }
  return salida;
}

function primero(b, lb, nombres, tope) {
  for (const n of nombres) {
    const [e] = buscarEtiquetas(b, lb, n, 1);
    if (e && e.interior !== null) return textoDe(e.interior.slice(0, tope));
  }
  return "";
}

function enlace(b, lb) {
  const candidatos = buscarEtiquetas(b, lb, "link", 20);
  for (const c of candidatos) {
    if (c.interior !== null) {
      const t = textoDe(c.interior.slice(0, MAX_TAG));
      if (t) return t;
    }
  }
  let primeroHref = "";
  for (const c of candidatos) {
    const href = atributo(c.tag, "href");
    if (!href) continue;
    const rel = atributo(c.tag, "rel");
    if (!rel || rel.toLowerCase() === "alternate") return href;
    primeroHref ||= href;
  }
  return primeroHref;
}

function categoria(b, lb) {
  const [c] = buscarEtiquetas(b, lb, "category", 1);
  if (!c) return "";
  const t = c.interior ? textoDe(c.interior.slice(0, MAX_TAG)) : "";
  return t || atributo(c.tag, "term");
}

function imagenDeHtml(html) {
  const lh = minusculasAscii(html);
  let pos = 0;
  for (let n = 0; n < 10; n++) {
    const i = lh.indexOf("<img", pos);
    if (i === -1) return "";
    const fin = lh.indexOf(">", i);
    if (fin === -1 || fin - i > MAX_TAG) return "";
    const src = atributo(html.slice(i, fin + 1), "src");
    if (src) return src;
    pos = fin + 1;
  }
  return "";
}

function imagen(b, lb) {
  for (const nombre of ["media:content", "media:thumbnail"]) {
    for (const c of buscarEtiquetas(b, lb, nombre, 5)) {
      const url = atributo(c.tag, "url");
      const medio = atributo(c.tag, "medium").toLowerCase();
      const tipo = atributo(c.tag, "type").toLowerCase();
      if (url && (nombre === "media:thumbnail" || medio === "image" || tipo.startsWith("image/") || (!medio && !tipo))) return url;
    }
  }
  for (const c of buscarEtiquetas(b, lb, "enclosure", 5)) {
    const url = atributo(c.tag, "url");
    if (url && atributo(c.tag, "type").toLowerCase().startsWith("image/")) return url;
  }
  for (const nombre of ["description", "content:encoded", "content", "summary"]) {
    const [e] = buscarEtiquetas(b, lb, nombre, 1);
    if (e && e.interior !== null) {
      const src = imagenDeHtml(textoDe(e.interior.slice(0, MAX_DESCRIPCION)));
      if (src) return src;
    }
  }
  return "";
}

function aIso(s) {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function bloques(xml, lx) {
  const salida = [];
  const agotado = { item: false, entry: false };
  let pos = 0;
  let gt = -2;
  while (salida.length < MAX_ITEMS) {
    const a = agotado.item ? -1 : lx.indexOf("<item", pos);
    const b = agotado.entry ? -1 : lx.indexOf("<entry", pos);
    if (a === -1 && b === -1) break;
    let i;
    let nombre;
    if (b === -1 || (a !== -1 && a < b)) { i = a; nombre = "item"; } else { i = b; nombre = "entry"; }
    pos = i + 1;
    const sig = lx[i + nombre.length + 1];
    if (sig !== ">" && sig !== " " && sig !== "\n" && sig !== "\t" && sig !== "\r") continue;
    if (gt !== -1 && gt < i) gt = lx.indexOf(">", i);
    if (gt === -1) break;
    if (gt - i > MAX_TAG) continue;
    const cierre = `</${nombre}>`;
    const fin = lx.indexOf(cierre, gt + 1);
    if (fin === -1) { agotado[nombre] = true; continue; }
    salida.push(xml.slice(gt + 1, fin));
    pos = fin + cierre.length;
  }
  return salida;
}

export function parsearRss(xml) {
  if (typeof xml !== "string" || !xml) return [];
  const doc = xml.length > MAX_XML ? xml.slice(0, MAX_XML) : xml;
  const items = [];
  for (const b of bloques(doc, minusculasAscii(doc))) {
    const lb = minusculasAscii(b);
    const titulo = limpiarTitulo(primero(b, lb, ["title"], MAX_TITULO * 4));
    const url = enlace(b, lb);
    if (!titulo && !url) continue;
    items.push({
      titulo,
      url,
      descripcion: primero(b, lb, ["description", "summary", "content:encoded", "content"], MAX_DESCRIPCION),
      publicadoEn: aIso(primero(b, lb, ["pubdate", "published", "updated", "dc:date"], 200)),
      categoria: categoria(b, lb),
      imagen: imagen(b, lb) || null,
    });
  }
  return items;
}
