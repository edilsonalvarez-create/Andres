export function normalizarTitulo(s) {
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const RESPALDO = { id: 'otros', pesoLb: 3, dims: { largoIn: 12, anchoIn: 10, altoIn: 6 } };

function resultado(cat) {
  return {
    categoriaId: cat.id,
    pesoLb: cat.pesoLb,
    dims: {
      largoIn: cat.dims.largoIn,
      anchoIn: cat.dims.anchoIn,
      altoIn: cat.dims.altoIn,
    },
    estimado: true,
  };
}

export function categoriaDe(titulo, categorias) {
  const tabla = Array.isArray(categorias) ? categorias : [];
  const texto = ` ${normalizarTitulo(titulo)} `;
  for (const cat of tabla) {
    if (!cat || cat.id === 'otros' || !Array.isArray(cat.palabras)) continue;
    for (const palabra of cat.palabras) {
      const p = normalizarTitulo(palabra);
      if (p && texto.includes(` ${p} `)) return cat;
    }
  }
  return tabla.find((c) => c && c.id === 'otros') ?? null;
}

export function estimarPeso(titulo, categorias) {
  return resultado(categoriaDe(titulo, categorias) || RESPALDO);
}
