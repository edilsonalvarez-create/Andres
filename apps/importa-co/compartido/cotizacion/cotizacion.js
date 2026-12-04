import { calcularCosto, precioMinimoParaMargen } from '../motor/costos.js';

function redondearArriba(n, paso) {
  if (!Number.isFinite(paso) || paso <= 0) return Math.ceil(n);
  return Math.ceil(n / paso) * paso;
}

export function cotizarProducto({ precioUsd, cantidad = 1, pesoLbUnidad, envioUsaUsd = 0, trm }, valores) {
  const c = valores?.cotizador ?? {};
  const unidades = Number.isInteger(cantidad) && cantidad > 0 ? cantidad : 1;
  const entrada = {
    precioUsd,
    cantidad: unidades,
    envioUsaUsd,
    pesoLb: Number.isFinite(pesoLbUnidad) ? Math.round(pesoLbUnidad * unidades * 100) / 100 : pesoLbUnidad,
    trm,
    precioVentaCop: null,
    canal: c.canal ?? valores?.venta?.canal,
  };
  const base = calcularCosto(entrada, valores);
  if (!base.valido) return { valido: false, errores: base.errores };
  const minimo = precioMinimoParaMargen(entrada, valores, c.margenPct ?? 30);
  if (minimo === null) return { valido: false, errores: [{ campo: 'margen', mensaje: 'No se puede cotizar con ese margen' }] };
  const precioUnitarioCop = redondearArriba(minimo, c.redondeoCop ?? 1000);
  const final = calcularCosto({ ...entrada, precioVentaCop: precioUnitarioCop }, valores);
  return {
    valido: true,
    errores: [],
    cantidad: unidades,
    precioUnitarioCop,
    totalCop: precioUnitarioCop * unidades,
    costoTotalCop: final.costoTotalCop,
    utilidadCop: final.utilidadCop,
    margenPct: final.margenPct,
    impuestosImportacionCop: final.impuestosImportacionCop,
    exento: final.exento,
    advertencias: final.advertencias,
    diasEntrega: { min: c.diasEntregaMin ?? null, max: c.diasEntregaMax ?? null },
  };
}

export function codigoCotizacion(aleatorio = () => Math.random()) {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += letras[Math.floor(aleatorio() * letras.length)];
  return `COT-${s}`;
}

export function enlaceWhatsapp(numero, texto) {
  const n = String(numero ?? '').replace(/\D/g, '');
  const base = n ? `https://wa.me/${n}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(texto)}`;
}

const RE_URL = /(?:https?:\/\/|www\.)[^\s<>"']+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']*/i;

export function extraerUrl(texto) {
  const m = String(texto ?? '').match(RE_URL);
  if (!m) return null;
  let url = m[0].replace(/[).,;:!?\]}'"»]+$/, '');
  if (/^http:\/\//i.test(url)) url = 'https://' + url.slice(7);
  else if (!/^https:\/\//i.test(url)) url = 'https://' + url;
  try {
    const u = new URL(url);
    return u.hostname.includes('.') ? u.href : null;
  } catch {
    return null;
  }
}

const SEGMENTOS_GENERICOS = /^(ip|dp|gp|p|product|products|site|shop|item|itm|en|us|en-us|s|t|-|a-\d+|[a-z0-9]{1,3})$/i;

export function nombreDesdeUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const candidatos = u.pathname.split('/')
    .map((s) => { try { return decodeURIComponent(s); } catch { return s; } })
    .map((s) => s.replace(/\.(p|html?|aspx?)$/i, ''))
    .filter((s) => s && !SEGMENTOS_GENERICOS.test(s) && /[a-z]/i.test(s) && /[-_+ ]/.test(s) && !/^[A-Z0-9]{8,}$/.test(s));
  if (!candidatos.length) return null;
  const mejor = candidatos.sort((a, b) => b.split(/[-_+ ]/).length - a.split(/[-_+ ]/).length)[0];
  const nombre = mejor.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  return nombre.split(' ').length >= 2 && nombre.length >= 6 ? nombre.slice(0, 200) : null;
}
