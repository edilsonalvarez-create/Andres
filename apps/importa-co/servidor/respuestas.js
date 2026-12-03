export function ok(cuerpo, status = 200) {
  return { status, cuerpo };
}

export function error(status, codigo, mensaje) {
  return { status, cuerpo: { error: { codigo, mensaje } } };
}
