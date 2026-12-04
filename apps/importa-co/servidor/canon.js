const PROTEGIDOS = [
  /^\/app\.js$/,
  /^\/index\.html$/,
  /^\/componentes(?:\/|$)/,
  /^\/almacen\/local\.js$/,
  /^\/servicios\/cliente\.js$/,
  /^\/compartido\/motor(?:\/|$)/,
  /^\/compartido\/parametros(?:\/|$)/,
  /^\/compartido\/cotizacion\/cotizacion\.js$/,
];

export function canonizarRuta(pathname) {
  if (typeof pathname !== "string" || pathname.length === 0 || pathname.length > 2048) return { estado: 400 };
  if (pathname.includes("\\") || pathname.includes("\0")) return { estado: 400 };
  let dec = pathname;
  for (let i = 0; i < 3; i++) {
    if (!/%/.test(dec)) break;
    let sig;
    try {
      sig = decodeURIComponent(dec);
    } catch {
      return { estado: 400 };
    }
    if (sig === dec) break;
    dec = sig;
  }
  if (dec.includes("\0") || dec.includes("\\") || dec.includes("%")) return { estado: 400 };
  const partes = [];
  for (const seg of dec.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (partes.length === 0) return { estado: 403 };
      partes.pop();
      continue;
    }
    if (seg.startsWith(".")) return { estado: 404 };
    partes.push(seg);
  }
  return { ruta: `/${partes.join("/")}` };
}

export function esRecursoProtegido(ruta) {
  const b = String(ruta ?? "").toLowerCase();
  return PROTEGIDOS.some((re) => re.test(b));
}
