export const SEGMENTOS = [
  { id: "tecnologia", nombre: "Tecnología" },
  { id: "moda", nombre: "Moda" },
  { id: "hogar", nombre: "Hogar" },
  { id: "belleza", nombre: "Belleza y cuidado" },
  { id: "deportes", nombre: "Deportes" },
  { id: "juguetes", nombre: "Juguetes" },
  { id: "otros", nombre: "Otros" },
];

const POR_CATEGORIA = {
  streaming: "tecnologia", tv: "tecnologia", monitor: "tecnologia", laptop: "tecnologia", tablet: "tecnologia",
  audifonos: "tecnologia", audio: "tecnologia", smartwatch: "tecnologia", celular: "tecnologia", consola: "tecnologia",
  camara: "tecnologia", "accesorios-tec": "tecnologia", energia: "tecnologia",
  ropa: "moda", calzado: "moda", relojes: "moda", morrales: "moda",
  cocina: "hogar", hogar: "hogar", herramientas: "hogar",
  cuidado: "belleza",
  movilidad: "deportes",
  juguetes: "juguetes",
};

const IDS = new Set(SEGMENTOS.map((s) => s.id));

export function segmentoDe(categoriaId, segmentoFuente = null) {
  if (IDS.has(segmentoFuente) && segmentoFuente !== "otros") return segmentoFuente;
  return POR_CATEGORIA[categoriaId] ?? "otros";
}
