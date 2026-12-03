const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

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

function textoDe(crudo) {
  if (crudo == null) return "";
  const partes = [];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>/g;
  let ultimo = 0;
  let m;
  while ((m = re.exec(crudo))) {
    partes.push(decodificarEntidades(crudo.slice(ultimo, m.index)));
    partes.push(m[1]);
    ultimo = m.index + m[0].length;
  }
  partes.push(decodificarEntidades(crudo.slice(ultimo)));
  return partes.join("").trim();
}

function etiqueta(bloque, nombres) {
  for (const n of nombres) {
    const re = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, "i");
    const m = re.exec(bloque);
    if (m) return textoDe(m[1]);
  }
  return "";
}

function atributo(tag, nombre) {
  const m = new RegExp(`${nombre}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decodificarEntidades(m[2] ?? m[3]) : "";
}

function enlace(bloque) {
  const m = /<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/i.exec(bloque);
  if (m) {
    const t = textoDe(m[1]);
    if (t) return t;
  }
  const tags = bloque.match(/<link\b[^>]*?\/?>/gi) || [];
  let primero = "";
  for (const tag of tags) {
    const href = atributo(tag, "href");
    if (!href) continue;
    const rel = atributo(tag, "rel");
    if (!rel || rel.toLowerCase() === "alternate") return href;
    primero ||= href;
  }
  return primero;
}

function categoria(bloque) {
  const m = /<category\b([^>]*?)(?:\/>|>([\s\S]*?)<\/category>)/i.exec(bloque);
  if (!m) return "";
  const t = textoDe(m[2] ?? "");
  return t || atributo(m[1], "term");
}

function aIso(s) {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parsearRss(xml) {
  if (typeof xml !== "string" || !xml) return [];
  const items = [];
  const re = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const b = m[2];
    const titulo = etiqueta(b, ["title"]);
    const url = enlace(b);
    if (!titulo && !url) continue;
    items.push({
      titulo,
      url,
      descripcion: etiqueta(b, ["description", "summary", "content:encoded", "content"]),
      publicadoEn: aIso(etiqueta(b, ["pubDate", "published", "updated", "dc:date"])),
      categoria: categoria(b),
    });
  }
  return items;
}
