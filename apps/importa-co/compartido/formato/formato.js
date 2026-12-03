const NO_DATO = "—";

const copFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const usdFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "USD",
  currencyDisplay: "narrowSymbol",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const trmFmt = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const pctFmt = new Intl.NumberFormat("es-CO", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const finito = (n) => typeof n === "number" && Number.isFinite(n);

export function formatearCop(n) {
  return finito(n) ? copFmt.format(n) : NO_DATO;
}

export function formatearUsd(n) {
  return finito(n) ? usdFmt.format(n) : NO_DATO;
}

export function formatearTrm(trm) {
  const valor = finito(trm) ? trm : trm?.valor;
  const fuente = finito(trm) ? null : trm?.fuente ?? null;
  const fecha = finito(trm) ? null : trm?.vigenciaDesde ?? trm?.fecha ?? null;
  return { texto: finito(valor) ? trmFmt.format(valor) : NO_DATO, fuente, fecha };
}

export function formatearPct(n) {
  return finito(n) ? `${pctFmt.format(n)}%` : NO_DATO;
}
