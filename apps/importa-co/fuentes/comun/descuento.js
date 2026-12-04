const MONTO = String.raw`\$\s?(\d[\d,]{0,9}(?:\.\d{1,2})?)`;
const RE_BAJA = new RegExp(`${MONTO}[^$]{0,60}?\\b(?:down from|marked down from|reduced from|originally|regularly|reg\\.?|list price of|was)\\s+${MONTO}`, "i");
const RE_AHORRO = new RegExp(`${MONTO}[^$]{0,40}?\\bsavings of\\s+${MONTO}`, "i");
const RE_PCT = /(?<!up to\s{0,3}|extra\s{0,3}|additional\s{0,3}|\d)(\d{1,2})%\s*off\b/i;
const RE_DESCARTE_TITULO = /\b(?:up to|as much as|as high as|starting at|for from|from \$|extra \d{1,2}%|refurb(?:ished)?|renewed|open[- ]box|pre-owned|used|prepaid|locked|for (?:mint mobile|visible|boost|cricket|metro|total wireless|straight talk|tracfone))\b/i;
const RE_DESCARTE_TEXTO = /\b(?:in cart|w\/ code|promo code|coupon|clip(?:ped)? the|subscribe (?:&|and) save)\b/i;

const SENALES = [
  ["minimo_historico", /\ball[- ]time low\b|\blowest (?:price )?(?:we'?ve|we have) (?:ever )?seen\b/i],
  ["mejor_precio", /\blowest price we could find\b|\bbest price we could find\b/i],
  ["bajo_promedio", /\bbelow (?:its|the) 90-day average\b|\b90-day (?:amazon )?average\b/i],
];

function aNumero(s) {
  const n = Number(String(s).replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function cerca(a, b, tolerancia = 0.06) {
  return Math.abs(a - b) <= Math.max(1, b * tolerancia);
}

export function senalesDe(texto) {
  const t = String(texto ?? "");
  return SENALES.filter(([, re]) => re.test(t)).map(([id]) => id);
}

export function analizarDescuento(texto, precioUsd) {
  const t = String(texto ?? "").replace(/\s+/g, " ").slice(0, 3000);
  const precio = Number(precioUsd);
  if (!t || !Number.isFinite(precio) || precio <= 0) return null;
  const candidatos = [];

  const baja = RE_BAJA.exec(t);
  if (baja) {
    const actual = aNumero(baja[1]);
    const antes = aNumero(baja[2]);
    if (actual && antes && antes > actual && cerca(actual, precio)) candidatos.push({ originalUsd: antes, metodo: "precio_anterior" });
  }
  const ahorro = RE_AHORRO.exec(t);
  if (ahorro) {
    const actual = aNumero(ahorro[1]);
    const ahorra = aNumero(ahorro[2]);
    if (actual && ahorra && cerca(actual, precio)) candidatos.push({ originalUsd: precio + ahorra, metodo: "ahorro" });
  }
  const pct = RE_PCT.exec(t);
  if (pct) {
    const p = Number(pct[1]);
    if (p >= 5 && p <= 95) candidatos.push({ originalUsd: precio / (1 - p / 100), metodo: "porcentaje", pct: p });
  }
  if (!candidatos.length) return null;

  const pcts = candidatos.map((c) => 1 - precio / c.originalUsd);
  if (pcts.length > 1 && Math.max(...pcts) - Math.min(...pcts) > 0.1) return null;
  const i = pcts.indexOf(Math.min(...pcts));
  const originalUsd = Math.round(candidatos[i].originalUsd * 100) / 100;
  return {
    originalUsd,
    descuentoPct: candidatos[i].pct ?? Math.floor((1 - precio / originalUsd) * 100 + 1e-6),
    metodo: candidatos[i].metodo,
    confirmaciones: candidatos.length,
    senales: senalesDe(t),
  };
}

export function esOfertaDeProducto(titulo, descripcion = "") {
  return !RE_DESCARTE_TITULO.test(String(titulo ?? "")) && !RE_DESCARTE_TEXTO.test(String(descripcion ?? "").slice(0, 600));
}
