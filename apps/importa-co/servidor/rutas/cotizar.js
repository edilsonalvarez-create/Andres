import { ok } from "../respuestas.js";
import { trm } from "./trm.js";
import { cotizarProducto } from "../../compartido/cotizacion/cotizacion.js";

function categoriasPublicas(valores) {
  const tabla = valores?.categorias?.tabla;
  if (!Array.isArray(tabla)) return [];
  return tabla
    .filter((c) => c && typeof c.id === "string" && typeof c.nombre === "string")
    .map((c) => ({ id: c.id, nombre: c.nombre, palabras: Array.isArray(c.palabras) ? c.palabras.filter((p) => typeof p === "string") : [] }));
}

async function trmPublica(app) {
  const r = await trm(app);
  if (r.status !== 200 || !r.cuerpo?.valor) return null;
  return { valor: r.cuerpo.valor, origen: r.cuerpo.origen === "ejemplo" ? "ejemplo" : "real" };
}

export async function cotizarPublico(app, params) {
  const categorias = categoriasPublicas(app.valores);
  const tasa = await trmPublica(app);
  const crudo = params.get("precioUsd");
  if (crudo === null || String(crudo).trim() === "") {
    return ok({
      categorias, trm: tasa?.valor ?? null, trmOrigen: tasa?.origen ?? null,
      umbralExencionUsd: app.valores?.aduana?.umbralExencionUsd ?? null,
      diasEntrega: { min: app.valores?.cotizador?.diasEntregaMin ?? null, max: app.valores?.cotizador?.diasEntregaMax ?? null },
      vigenciaHoras: app.valores?.cotizador?.vigenciaHoras ?? null,
    });
  }
  const precioUsd = Number(crudo);
  const cantidad = Math.min(6, Math.max(1, Math.trunc(Number(params.get("cantidad")) || 1)));
  const tabla = app.valores?.categorias?.tabla ?? [];
  const pedida = params.get("categoria");
  const cat = tabla.find((c) => c?.id === pedida) || tabla.find((c) => c?.id === "otros");
  if (!tasa?.valor) return ok({ valido: false, motivo: "trm_no_disponible", trm: null, trmOrigen: null });
  const cot = cotizarProducto({
    precioUsd,
    cantidad,
    pesoLbUnidad: Number.isFinite(cat?.pesoLb) ? cat.pesoLb : 3,
    trm: tasa.valor,
    categoriaId: cat?.id ?? null,
  }, app.valores);
  if (!cot.valido) return ok({ valido: false, motivo: "datos_invalidos", trm: tasa.valor, trmOrigen: tasa.origen });
  const revisar = Array.isArray(cot.advertencias) && cot.advertencias.some((a) => ["valor_max", "unidades_max", "peso_max"].includes(a.codigo));
  return ok({
    valido: true,
    precioUnitarioCop: cot.precioUnitarioCop,
    totalCop: cot.totalCop,
    cantidad: cot.cantidad,
    diasEntrega: cot.diasEntrega,
    trm: tasa.valor,
    trmOrigen: tasa.origen,
    exento: cot.exento,
    ivaExcluido: cot.ivaExcluido,
    umbralExencionUsd: app.valores?.aduana?.umbralExencionUsd ?? null,
    desglose: app.valores?.cotizador?.mostrarDesglose === false ? null : cot.desglose,
    vigenciaHoras: app.valores?.cotizador?.vigenciaHoras ?? null,
    pesoEstimadoLb: Math.round((Number.isFinite(cat?.pesoLb) ? cat.pesoLb : 3) * cot.cantidad * 10) / 10,
    revisar,
  });
}
