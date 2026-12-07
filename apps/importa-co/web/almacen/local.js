const CLAVES = {
  ajustes: 'importa-co:ajustes:v1',
  referencias: 'importa-co:referencias:v1',
  pesos: 'importa-co:pesos:v1',
  vista: 'importa-co:vista:v1',
  referenciasIa: 'importa-co:referencias-ia:v1',
  busquedaPrecio: 'importa-co:busqueda-precio:v1',
};

function leer(clave, defecto) {
  try {
    const crudo = localStorage.getItem(clave);
    if (crudo === null) return defecto;
    const v = JSON.parse(crudo);
    return v !== null && typeof v === 'object' ? v : defecto;
  } catch {
    return defecto;
  }
}

function escribir(clave, valor) {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
    return true;
  } catch {
    return false;
  }
}

function borrar(clave) {
  try {
    localStorage.removeItem(clave);
  } catch { /* sin almacenamiento */ }
}

export const leerAjustes = () => leer(CLAVES.ajustes, {});
export const guardarAjustes = (a) => escribir(CLAVES.ajustes, a);
export const borrarAjustes = () => borrar(CLAVES.ajustes);
export const leerReferencias = () => leer(CLAVES.referencias, {});
export const guardarReferencias = (r) => escribir(CLAVES.referencias, r);
export const leerReferenciasIa = () => leer(CLAVES.referenciasIa, {});
export const guardarReferenciasIa = (r) => escribir(CLAVES.referenciasIa, r);
export const leerBusquedaPrecio = () => leer(CLAVES.busquedaPrecio, null);
export const guardarBusquedaPrecio = (b) => escribir(CLAVES.busquedaPrecio, b);
export const borrarBusquedaPrecio = () => borrar(CLAVES.busquedaPrecio);
export const leerPesos =() => leer(CLAVES.pesos, {});
export const guardarPesos = (p) => escribir(CLAVES.pesos, p);
export const leerVista = () => leer(CLAVES.vista, { mostrarNegativos: false, canal: null });
export const guardarVista = (v) => escribir(CLAVES.vista, v);
