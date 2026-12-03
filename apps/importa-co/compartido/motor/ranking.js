export function clasificarMargen(margenPct) {
  if (margenPct === null || margenPct === undefined || !Number.isFinite(margenPct)) return "sin_referencia";
  if (margenPct === 0) return "neutro";
  return margenPct > 0 ? "positivo" : "negativo";
}

const cmpId = (a, b) => {
  const x = String(a.oferta?.id ?? "");
  const y = String(b.oferta?.id ?? "");
  return x < y ? -1 : x > y ? 1 : 0;
};

const esValida = (f) => f.desglose && f.desglose.valido !== false;
const tieneRef = (f) => esValida(f) && Number.isFinite(f.desglose.margenPct);

export function rankear(filas, { mostrarNegativos = false } = {}) {
  const lista = Array.isArray(filas) ? filas : [];
  const conRef = [];
  const sinRef = [];
  const invalidas = [];
  let ocultosNegativos = 0;

  for (const f of lista) {
    if (!esValida(f)) invalidas.push(f);
    else if (!tieneRef(f)) sinRef.push(f);
    else if (f.desglose.margenPct < 0 && !mostrarNegativos) ocultosNegativos++;
    else conRef.push(f);
  }

  conRef.sort(
    (a, b) =>
      b.desglose.margenPct - a.desglose.margenPct ||
      (b.desglose.utilidadCop ?? 0) - (a.desglose.utilidadCop ?? 0) ||
      cmpId(a, b)
  );
  const minimo = (f) => (Number.isFinite(f.desglose.precioMinimoVentaCop) ? f.desglose.precioMinimoVentaCop : Infinity);
  sinRef.sort((a, b) => {
    const ma = minimo(a);
    const mb = minimo(b);
    if (ma !== mb) return ma < mb ? -1 : 1;
    return cmpId(a, b);
  });
  invalidas.sort(cmpId);

  return { visibles: [...conRef, ...sinRef, ...invalidas], ocultosNegativos };
}
