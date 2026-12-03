const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const esHoja = (x) => esObjeto(x) && tiene(x, 'valor');

function clonar(v) {
  if (Array.isArray(v)) return v.map(clonar);
  if (esObjeto(v)) {
    const r = {};
    for (const k of Object.keys(v)) r[k] = clonar(v[k]);
    return r;
  }
  return v;
}

function resolver(nodo) {
  if (esHoja(nodo)) return clonar(nodo.valor);
  const r = {};
  for (const k of Object.keys(nodo)) {
    if (esObjeto(nodo[k])) r[k] = resolver(nodo[k]);
  }
  return r;
}

export function resolverValores(config) {
  if (!esObjeto(config)) return {};
  const r = {};
  for (const k of Object.keys(config)) {
    if (k === 'meta' || !esObjeto(config[k])) continue;
    r[k] = resolver(config[k]);
  }
  return r;
}

function buscarHoja(config, ruta) {
  const partes = ruta.split('.');
  if (partes.some((p) => p === '') || partes[0] === 'meta') return null;
  let nodo = config;
  for (const p of partes) {
    if (!esObjeto(nodo) || esHoja(nodo) || !tiene(nodo, p)) return null;
    nodo = nodo[p];
  }
  return esHoja(nodo) ? nodo : null;
}

function validar(hoja, nuevo) {
  const actual = hoja.valor;
  if (Array.isArray(actual)) {
    return Array.isArray(nuevo) ? null : 'Se esperaba una lista';
  }
  if (typeof actual === 'number') {
    if (typeof nuevo !== 'number' || !Number.isFinite(nuevo)) return 'Se esperaba un número finito';
  } else if (typeof actual === 'boolean') {
    if (typeof nuevo !== 'boolean') return 'Se esperaba verdadero o falso';
  } else if (typeof actual === 'string') {
    if (typeof nuevo !== 'string') return 'Se esperaba texto';
  }
  if (Array.isArray(hoja.opciones) && !hoja.opciones.includes(nuevo)) {
    return `Valor fuera de las opciones permitidas (${hoja.opciones.join(', ')})`;
  }
  if (typeof nuevo === 'number') {
    if (typeof hoja.min === 'number' && nuevo < hoja.min) return `Valor menor que el mínimo ${hoja.min}`;
    if (typeof hoja.max === 'number' && nuevo > hoja.max) return `Valor mayor que el máximo ${hoja.max}`;
  }
  return null;
}

export function aplicarAjustes(config, ajustes) {
  const errores = [];
  const copia = clonar(esObjeto(config) ? config : {});
  if (esObjeto(ajustes)) {
    for (const ruta of Object.keys(ajustes)) {
      const hoja = buscarHoja(copia, ruta);
      if (!hoja) {
        errores.push({ ruta, mensaje: 'Parámetro inexistente' });
        continue;
      }
      const nuevo = ajustes[ruta];
      const msg = validar(hoja, nuevo);
      if (msg) {
        errores.push({ ruta, mensaje: msg });
        continue;
      }
      hoja.valor = clonar(nuevo);
    }
  }
  return { valores: resolverValores(copia), errores };
}
