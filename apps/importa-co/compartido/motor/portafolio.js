const CUBETAS = 400;

function elegibles(candidatos, opciones) {
  const probMin = (opciones.probMinPositivo ?? 0.6);
  return candidatos.filter((c) => c && c.sim?.conReferencia && c.sim.capitalCop > 0
    && c.sim.capitalCop <= opciones.presupuestoCop * (opciones.concentracionMaxPct ?? 100) / 100
    && c.sim.utilidad.media > 0 && c.sim.probPositivo >= probMin);
}

function mochila(items, presupuesto) {
  const paso = Math.max(1, presupuesto / CUBETAS);
  const pesos = items.map((it) => Math.ceil(it.sim.capitalCop / paso));
  const cap = Math.floor(presupuesto / paso);
  const mejor = new Float64Array(cap + 1);
  const toma = items.map(() => new Uint8Array(cap + 1));
  for (let i = 0; i < items.length; i++) {
    const w = pesos[i];
    const valor = items[i].sim.utilidad.media;
    for (let c = cap; c >= w; c--) {
      const con = mejor[c - w] + valor;
      if (con > mejor[c]) {
        mejor[c] = con;
        toma[i][c] = 1;
      }
    }
  }
  const elegidos = [];
  let c = cap;
  for (let i = items.length - 1; i >= 0; i--) {
    if (toma[i][c]) {
      elegidos.push(items[i]);
      c -= pesos[i];
    }
  }
  return elegidos.reverse();
}

export function agregarPortafolio(elegidos) {
  if (!elegidos.length) return null;
  const n = elegidos[0].sim.utilidades.length;
  const total = new Float64Array(n);
  for (const e of elegidos) {
    const u = e.sim.utilidades;
    for (let i = 0; i < Math.min(n, u.length); i++) total[i] += u[i];
  }
  const ordenado = Float64Array.from(total).sort();
  let suma = 0;
  let perdidas = 0;
  for (const x of ordenado) {
    suma += x;
    if (x < 0) perdidas++;
  }
  const media = suma / n;
  const pct = (p) => ordenado[Math.round((n - 1) * p)];
  const k = Math.max(1, Math.floor(n * 0.05));
  let cola = 0;
  for (let i = 0; i < k; i++) cola += ordenado[i];
  const capitalCop = elegidos.reduce((s, e) => s + e.sim.capitalCop, 0);
  const sumaVarIndividual = elegidos.reduce((s, e) => s + Math.max(0, -e.sim.utilidad.p5), 0);
  const var95Cop = Math.max(0, -pct(0.05));
  return {
    unidades: elegidos.length,
    capitalCop,
    utilidadEsperadaCop: media,
    p5Cop: pct(0.05),
    p50Cop: pct(0.5),
    p95Cop: pct(0.95),
    probPerdida: perdidas / n,
    var95Cop,
    cvar95Cop: cola / k,
    retornoEsperadoPct: capitalCop > 0 ? (media / capitalCop) * 100 : null,
    beneficioDiversificacionCop: Math.max(0, sumaVarIndividual - var95Cop),
    distribucion: ordenado,
  };
}

export function optimizarPortafolio(candidatos, opciones) {
  const presupuesto = Number(opciones?.presupuestoCop);
  if (!Number.isFinite(presupuesto) || presupuesto <= 0) return { elegidos: [], resumen: null, descartados: 0 };
  const lista = elegibles(Array.isArray(candidatos) ? candidatos : [], { ...opciones, presupuestoCop: presupuesto });
  const elegidos = mochila(lista, presupuesto)
    .sort((a, b) => b.sim.utilidad.media - a.sim.utilidad.media);
  return {
    elegidos,
    resumen: agregarPortafolio(elegidos),
    candidatos: lista.length,
    libreCop: presupuesto - elegidos.reduce((s, e) => s + e.sim.capitalCop, 0),
  };
}
