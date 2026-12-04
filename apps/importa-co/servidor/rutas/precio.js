import { ok, error } from "../respuestas.js";
import { cotizarProducto } from "../../compartido/cotizacion/precio.js";

const MAX_PRECIO_USD = 100000;
const MAX_CANTIDAD = 6;
const LIMITES = new Set(["valor_max", "unidades_max", "peso_max"]);

function tabla(app) {
  return app.valores?.categorias?.tabla ?? [];
}

export function condicionesPublicas(app) {
  const c = app.valores?.cotizador ?? {};
  const a = app.valores?.aduana ?? {};
  return ok({
    categorias: tabla(app).map((x) => ({ id: x.id, nombre: x.nombre, palabras: Array.isArray(x.palabras) ? x.palabras : [] })),
    entrega: { min: c.diasEntregaMin ?? null, max: c.diasEntregaMax ?? null },
    limites: { maxValorEnvioUsd: a.maxValorEnvioUsd ?? null, maxPesoKg: a.maxPesoKg ?? null, maxUnidadesMismaClase: a.maxUnidadesMismaClase ?? null },
  });
}

async function trmActual(app) {
  const adaptador = (await app.listarAdaptadores()).find((a) => a.tipo === "trm");
  if (!adaptador) return null;
  const r = await app.consultar(adaptador);
  const valor = Number(r?.datos?.valor);
  return Number.isFinite(valor) && valor > 0 ? { valor, origen: r.origen === "ejemplo" ? "ejemplo" : r.datos.origen ?? r.origen } : null;
}

export async function calcularPrecio(app, cuerpo) {
  const precioUsd = Number(cuerpo?.precioUsd);
  const cantidad = Number(cuerpo?.cantidad ?? 1);
  if (!Number.isFinite(precioUsd) || precioUsd <= 0 || precioUsd > MAX_PRECIO_USD) return error(400, "precio_invalido", "Escribe un precio en dólares válido");
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_CANTIDAD) return error(400, "cantidad_invalida", `La cantidad debe estar entre 1 y ${MAX_CANTIDAD}`);
  const categorias = tabla(app);
  const categoria = categorias.find((c) => c.id === cuerpo?.categoriaId) ?? categorias.find((c) => c.id === "otros");
  const pesoLbUnidad = Number.isFinite(categoria?.pesoLb) ? categoria.pesoLb : 3;
  const trm = await trmActual(app);
  if (!trm) return ok({ valido: false, motivo: "trm_no_disponible" });
  const cot = cotizarProducto({ precioUsd, cantidad, pesoLbUnidad, trm: trm.valor }, app.valores);
  if (!cot.valido) return ok({ valido: false, motivo: "no_calculable" });
  return ok({
    valido: true,
    precioUsd,
    cantidad: cot.cantidad,
    categoriaId: categoria?.id ?? null,
    precioUnitarioCop: cot.precioUnitarioCop,
    totalCop: cot.totalCop,
    diasEntrega: cot.diasEntrega,
    superaLimites: cot.advertencias.some((a) => LIMITES.has(a.codigo)),
    pesoEstimadoLb: Math.round(pesoLbUnidad * cot.cantidad * 10) / 10,
    trm,
  });
}
