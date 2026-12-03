import { deduplicar } from "../../fuentes/comun/dedupe.js";
import { ok } from "../respuestas.js";

function marcar(oferta, adaptador, origen, consultadoEn) {
  return {
    ...oferta,
    origen: origen === "ejemplo" ? "ejemplo" : oferta.origen ?? origen,
    fuente: oferta.fuente ?? adaptador.id,
    url: oferta.url ?? null,
    consultadoEn: oferta.consultadoEn ?? consultadoEn,
  };
}

export async function ofertas(app) {
  const todos = await app.listarAdaptadores();
  const fuentesOferta = todos.filter((a) => a.tipo === "ofertas");
  const resultados = await Promise.allSettled(fuentesOferta.map((a) => app.consultar(a)));
  const ahora = app.ahora().toISOString();

  const fuentes = [];
  const lista = [];
  resultados.forEach((r, i) => {
    const a = fuentesOferta[i];
    if (r.status === "rejected") {
      fuentes.push({ id: a.id, estado: "error", origen: "ninguno", n: 0, mensaje: "Error interno consultando la fuente" });
      return;
    }
    const { datos, estado, origen, mensaje, consultadoEn } = r.value;
    const items = Array.isArray(datos) ? datos.map((o) => marcar(o, a, origen, consultadoEn)) : [];
    lista.push(...items);
    fuentes.push({ id: a.id, estado, origen, n: items.length, mensaje });
  });

  const hayReales = lista.some((o) => o.origen === "real");
  if (hayReales) {
    for (const f of fuentes) {
      if (f.origen === "ejemplo") Object.assign(f, { origen: "ninguno", n: 0 });
    }
  }
  const visibles = hayReales ? lista.filter((o) => o.origen === "real") : lista;
  const origenes = new Set(fuentes.filter((f) => f.n > 0).map((f) => f.origen));
  const origen = origenes.size === 0 ? "ejemplo" : origenes.size === 1 ? [...origenes][0] : "mixto";
  return ok({ generadoEn: ahora, consultadoEn: ahora, origen, fuentes, ofertas: deduplicar(visibles) });
}
