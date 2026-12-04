import { ok } from "../respuestas.js";
import { trm } from "./trm.js";
import { catalogo } from "./catalogo.js";
import { abrirSello } from "../pagos/sello.js";
import { configWompi, consultarTransaccion, nuevaReferencia, urlCheckout } from "../pagos/wompi.js";
import { cotizarProducto } from "../../compartido/cotizacion/cotizacion.js";

const MAX_ITEMS = 30;
const MIN_TOTAL_COP = 1500;
const ESTADOS = new Set(["APPROVED", "DECLINED", "VOIDED", "ERROR", "PENDING"]);

export function pagoDisponible(env) {
  return Boolean(configWompi(env));
}

function cantidad(v, max) {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : 1;
}

function lineaCatalogo(item, porId) {
  const p = porId.get(item.id);
  if (!p) return { id: item.id, motivo: "no_disponible" };
  if (p.ejemplo) return { id: item.id, nombre: p.nombre, motivo: "no_disponible" };
  if (p.disponibilidad === "stock" && p.unidades === 0) return { id: item.id, nombre: p.nombre, motivo: "agotado" };
  const max = p.disponibilidad === "stock" && Number.isFinite(p.unidades) ? p.unidades : 99;
  const n = cantidad(item.cantidad, max);
  return { id: item.id, nombre: p.nombre, cantidad: n, precioUnitarioCop: p.precioCop, subtotal: p.precioCop * n };
}

function lineaCotizacion(app, item, tasa) {
  const sello = abrirSello(app.env, item.sello, app.ahora().getTime());
  if (!sello) return { id: item.id, nombre: item.nombre, motivo: "precio_sin_verificar" };
  const tabla = app.valores?.categorias?.tabla ?? [];
  const pedida = sello.categoriaId ?? item.categoriaId;
  const cat = tabla.find((c) => c?.id === pedida) || tabla.find((c) => c?.id === "otros");
  const n = cantidad(item.cantidad, 6);
  const cot = cotizarProducto({
    precioUsd: sello.precioUsd,
    cantidad: n,
    pesoLbUnidad: Number.isFinite(cat?.pesoLb) ? cat.pesoLb : 3,
    trm: tasa,
    categoriaId: cat?.id ?? null,
  }, app.valores);
  if (!cot.valido) return { id: item.id, nombre: item.nombre, motivo: "precio_sin_verificar" };
  const revisar = Array.isArray(cot.advertencias) && cot.advertencias.some((a) => ["valor_max", "unidades_max", "peso_max"].includes(a.codigo));
  if (revisar) return { id: item.id, nombre: item.nombre, motivo: "requiere_revision" };
  return { id: item.id, nombre: item.nombre, cantidad: n, precioUnitarioCop: cot.precioUnitarioCop, subtotal: cot.precioUnitarioCop * n, precioUsd: sello.precioUsd, categoriaId: cat?.id ?? null };
}

export async function iniciarPago(app, datos, origen) {
  const cfg = configWompi(app.env);
  if (!cfg) return ok({ ok: false, motivo: "no_configurado" });
  const items = Array.isArray(datos?.items) ? datos.items.slice(0, MAX_ITEMS) : [];
  if (!items.length) return ok({ ok: false, motivo: "carrito_vacio" });

  const rTrm = await trm(app);
  const tasa = rTrm.status === 200 ? rTrm.cuerpo?.valor : null;
  if (!tasa || rTrm.cuerpo?.origen === "ejemplo") return ok({ ok: false, motivo: "trm_no_disponible" });
  const porId = new Map((await catalogo(app)).cuerpo.productos.map((p) => [p.id, p]));

  const lineas = items.map((it) => {
    const item = { ...it, id: String(it?.id ?? "").slice(0, 60), nombre: typeof it?.nombre === "string" ? it.nombre.slice(0, 200) : null };
    return it?.tipo === "catalogo" ? lineaCatalogo(item, porId) : lineaCotizacion(app, item, tasa);
  });
  const pendientes = lineas.filter((l) => l.motivo);
  if (pendientes.length) return ok({ ok: false, motivo: "lineas_no_pagables", lineas });

  const totalCop = lineas.reduce((s, l) => s + l.subtotal, 0);
  if (totalCop < MIN_TOTAL_COP) return ok({ ok: false, motivo: "monto_invalido", lineas, totalCop });
  if (Math.round(Number(datos?.totalCop)) !== totalCop) return ok({ ok: false, motivo: "precio_actualizado", lineas, totalCop });

  const referencia = nuevaReferencia(app.ahora().getTime());
  const url = urlCheckout(cfg, { referencia, totalCop, redirigirA: `${origen}/` });
  return ok({ ok: true, url, referencia, totalCop, lineas, pruebas: cfg.pruebas });
}

export async function estadoPago(app, params) {
  const cfg = configWompi(app.env);
  if (!cfg) return ok({ ok: false, motivo: "no_configurado" });
  const id = String(params.get("id") ?? "");
  if (!/^[\w-]{4,80}$/.test(id)) return ok({ ok: false, motivo: "id_invalido" });
  try {
    const t = await consultarTransaccion(cfg, id, app.fetch);
    if (!t || !/^IMP-[A-Z0-9]+-[A-F0-9]{8}$/.test(t.referencia)) return ok({ ok: false, motivo: "no_encontrada" });
    return ok({ ok: true, ...t, estado: ESTADOS.has(t.estado) ? t.estado : "PENDING" });
  } catch {
    return ok({ ok: false, motivo: "servicio_no_responde" });
  }
}
