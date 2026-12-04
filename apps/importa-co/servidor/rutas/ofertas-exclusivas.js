import { sellarPrecio } from "../pagos/sello.js";
import { ok } from "../respuestas.js";
import { trm } from "./trm.js";
import { cotizarProducto } from "../../compartido/cotizacion/cotizacion.js";
import { SEGMENTOS, segmentoDe } from "../../compartido/ofertas/segmentos.js";

const DIAS_VIGENCIA = 7;

function config(valores) {
  const c = valores?.ofertasExclusivas ?? {};
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  return {
    descuentoMinPct: num(c.descuentoMinPct, 50),
    maxOfertas: num(c.maxOfertas, 60),
    precioMinUsd: num(c.precioMinUsd, 15),
  };
}

function vigente(o, ahora) {
  if (!o.publicadoEn) return true;
  const t = Date.parse(o.publicadoEn);
  return !Number.isFinite(t) || ahora - t <= DIAS_VIGENCIA * 86400000;
}

function cotizar(precioUsd, cat, tasa, valores) {
  const r = cotizarProducto({
    precioUsd,
    cantidad: 1,
    pesoLbUnidad: Number.isFinite(cat?.pesoLb) ? cat.pesoLb : 3,
    trm: tasa,
    categoriaId: cat?.id ?? null,
  }, valores);
  return r.valido ? r.precioUnitarioCop : null;
}

export async function ofertasExclusivas(app) {
  const cfg = config(app.valores);
  const rTrm = await trm(app);
  const tasa = rTrm.status === 200 ? rTrm.cuerpo?.valor : null;
  const generadoEn = app.ahora().toISOString();
  if (!tasa) return ok({ generadoEn, descuentoMinPct: cfg.descuentoMinPct, segmentos: [], ofertas: [], motivo: "trm_no_disponible" });

  const adaptadores = (await app.listarAdaptadores()).filter((a) => a.tipo === "ofertas");
  const resultados = await Promise.allSettled(adaptadores.map((a) => app.consultar(a)));
  const tabla = app.valores?.categorias?.tabla ?? [];
  const ahora = app.ahora().getTime();
  const vistos = new Set();
  const lista = [];

  for (const r of resultados) {
    if (r.status !== "fulfilled" || r.value.origen !== "real" || !Array.isArray(r.value.datos)) continue;
    for (const o of r.value.datos) {
      if (!o?.precioOriginalUsd || !(o.precioUsd >= cfg.precioMinUsd) || o.origen === "ejemplo") continue;
      const pct = Number.isFinite(o.descuentoPct) ? o.descuentoPct : Math.floor((1 - o.precioUsd / o.precioOriginalUsd) * 100 + 1e-6);
      if (pct < cfg.descuentoMinPct || pct > 95 || !vigente(o, ahora) || vistos.has(o.titulo.toLowerCase())) continue;
      vistos.add(o.titulo.toLowerCase());
      const cat = tabla.find((c) => c?.id === o.peso?.categoriaId) || tabla.find((c) => c?.id === "otros");
      const precioCop = cotizar(o.precioUsd, cat, tasa, app.valores);
      const precioAntesCop = cotizar(o.precioOriginalUsd, cat, tasa, app.valores);
      if (!precioCop || !precioAntesCop || precioAntesCop <= precioCop) continue;
      lista.push({
        id: o.id,
        titulo: o.titulo,
        imagen: o.imagen,
        tienda: o.tienda,
        url: o.url,
        segmento: segmentoDe(cat?.id, o.segmentoFuente),
        categoriaId: cat?.id ?? null,
        descuentoPct: pct,
        precioUsd: o.precioUsd,
        precioOriginalUsd: o.precioOriginalUsd,
        precioCop,
        precioAntesCop,
        ahorroCop: precioAntesCop - precioCop,
        senales: Array.isArray(o.verificacion?.senales) ? o.verificacion.senales : [],
        publicadoEn: o.publicadoEn,
        atribucion: o.atribucion ?? null,
        sello: sellarPrecio(app.env, { precioUsd: o.precioUsd, clave: `oferta:${o.id}`, categoriaId: cat?.id ?? null, horas: app.valores?.cotizador?.vigenciaHoras }),
      });
    }
  }

  lista.sort((a, b) => b.descuentoPct - a.descuentoPct || b.senales.length - a.senales.length || a.precioCop - b.precioCop);
  const ofertas = lista.slice(0, cfg.maxOfertas);
  const conteo = new Map();
  for (const o of ofertas) conteo.set(o.segmento, (conteo.get(o.segmento) ?? 0) + 1);
  const segmentos = SEGMENTOS.filter((s) => conteo.has(s.id)).map((s) => ({ ...s, n: conteo.get(s.id) }));
  return ok({ generadoEn, trm: tasa, descuentoMinPct: cfg.descuentoMinPct, segmentos, ofertas });
}
