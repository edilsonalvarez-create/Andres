# Contratos de importa-co

Unidades: `*Usd` dólares (float), `*Cop` pesos enteros, `*Pct` porcentaje 0-100 (12 = 12%), `*Lb` libras, `*In` pulgadas, fechas ISO 8601.

## 1. Motor de costos (`compartido/motor/costos.js`, puro, isomórfico)

`valores` = árbol de `config/parametros.default.json` donde cada hoja `{valor,...}` se reemplaza por su `valor` (ver §6). Ej.: `valores.courier.tarifaLbUsd === 3`.

### `calcularCosto(entrada, valores) -> Desglose`

```
entrada = {
  precioUsd: number > 0,            // precio unitario del artículo
  cantidad: entero >= 1 = 1,
  envioUsaUsd: number >= 0 = 0,     // envío tienda -> casillero
  pesoLb: number > 0,               // peso real del paquete completo
  dims: { largoIn, anchoIn, altoIn } | null,   // todas > 0 si se envía
  trm: number > 0,                  // COP por USD (TRM oficial, sin spread)
  precioVentaCop: entero > 0 | null,  // precio de venta UNITARIO en Colombia; null = sin referencia
  canal: "meli_clasica" | "meli_premium" | "wompi" | "mercadopago"  // default valores.venta.canal
}
```

Cálculo (orden obligatorio; `r` = Math.round a entero COP, `ceil` = Math.ceil):
1. `trmCompra = trm*(1+cambio.spreadTarjetaPct/100)`
2. `fobUsd = precioUsd*cantidad`; `salesTaxUsd = fobUsd*compraUsa.salesTaxPct/100`
3. `pesoVolumetricoLb = dims ? largo*ancho*alto/courier.divisorVolumetrico : 0`; `pesoFacturableLb = max(courier.pesoMinimoLb, ceil(max(pesoLb, pesoVolumetricoLb)))`
4. `fleteUsd = pesoFacturableLb*tarifaLbUsd*(1+recargoCombustiblePct/100) + cargoFijoGuiaUsd`; `seguroUsd = max(fobUsd*seguroPct/100, seguroMinimoUsd)`
5. `exento = fobUsd <= aduana.umbralExencionUsd`; `cifUsd = fobUsd+fleteUsd+seguroUsd`; `arancelUsd = exento?0:cifUsd*arancelPct/100`; `ivaImportacionUsd = exento?0:(cifUsd+arancelUsd)*ivaImportacionPct/100`
6. `compraCop = r((fobUsd+salesTaxUsd+envioUsaUsd)*trmCompra)`; `envioCop = r((fleteUsd+seguroUsd)*trmCompra) + courier.ultimaMillaCop`; `impuestosImportacionCop = r((arancelUsd+ivaImportacionUsd)*trmCompra)`
7. Venta (pv = precioVentaCop unitario): §1.1 calcula cada componente por unidad (redondeado con `r`) y luego lo multiplica por `cantidad`. `precioVentaTotalCop = pv*cantidad`.
8. `costoTotalCop = compraCop+envioCop+impuestosImportacionCop+comisionCop+otrosVentaCop` (suma de enteros: exacta, CA4)
9. `utilidadCop = precioVentaTotalCop - costoTotalCop`; `margenPct = round2(utilidadCop/precioVentaTotalCop*100)` (round2 = 2 decimales)

### 1.1 Costos de venta según canal

- meli_*: `comisionPlataformaCop = r(pv*pct/100)` (pct = `mercadolibre.comisionClasicaPct|comisionPremiumPct`); `cargoFijoCop` = primer tramo de `mercadolibre.cargoFijoTramos` con `pv <= hastaCop` (`hastaCop:null` = infinito); `envioVendedorCop = pv >= umbralEnvioGratisCop ? costoEnvioGratisCop : 0`; `retencionesCop = r(pv*(aplicarRetefuente?retefuentePct:0)/100) + r(pv*(aplicarReteIca?reteIcaPct:0)/100)`.
- wompi: `comisionPlataformaCop = r((pv*wompiPct/100 + wompiFijoCop)*(1+ivaSobreComisionPct/100))`; cargoFijo, envioVendedor y retenciones = 0.
- mercadopago: `comisionPlataformaCop = r(pv*mercadoPagoPct/100*(1+ivaSobreComisionPct/100))`; resto 0.
- Todos: `ivaGeneradoCop = venta.responsableIva ? r(pv - pv/(1+venta.ivaVentaPct/100)) : 0`.
- `comisionCop = comisionPlataformaCop + cargoFijoCop`; `otrosVentaCop = envioVendedorCop + retencionesCop + ivaGeneradoCop`.

### Desglose (salida)

```
{
  valido: true, errores: [],
  exento: boolean, fobUsd, salesTaxUsd, fleteUsd, seguroUsd, cifUsd, arancelUsd, ivaImportacionUsd,  // USD sin redondear
  pesoVolumetricoLb, pesoFacturableLb, trmCompra,
  compraCop, envioCop, impuestosImportacionCop, comisionCop, otrosVentaCop,
  detalleVenta: { comisionPlataformaCop, cargoFijoCop, envioVendedorCop, retencionesCop, ivaGeneradoCop },
  costoAdquisicionCop,          // compra+envio+impuestosImportacion
  costoTotalCop,                // null si pv es null
  precioVentaCop, precioVentaTotalCop, utilidadCop, margenPct,  // null si pv es null
  precioMinimoVentaCop,         // siempre: precioMinimoParaMargen(entrada, valores, venta.margenObjetivoPct)
  advertencias: [ { codigo, mensaje } ]  // "valor_max" fobUsd>aduana.maxValorEnvioUsd; "peso_max" pesoFacturableLb>maxPesoKg*2.20462; "unidades_max" cantidad>maxUnidadesMismaClase; "umbral_cerca" 180<=fobUsd<=umbral
}
```
Entrada inválida (NaN, <=0, tipo erróneo, canal desconocido, trm ausente): `{ valido:false, errores:[{campo, mensaje}] }` y el resto de campos ausentes. Nunca lanza.

### `precioMinimoParaMargen(entrada, valores, margenObjetivoPct) -> entero COP | null`

Menor `pv` unitario entero tal que `calcularCosto({...entrada, precioVentaCop: pv}).margenPct >= margenObjetivoPct`. Búsqueda binaria en [1, 10^10] (los tramos hacen la función no monótona: tras la binaria se verifica y, si falla, se sube de 100 en 100 hasta cumplir, máx. 1000 pasos). `null` si entrada inválida o margen >= 100.

### `compartido/motor/ranking.js`

- `clasificarMargen(margenPct) -> "positivo" | "neutro" | "negativo" | "sin_referencia"` (neutro si `margenPct === 0`; null -> sin_referencia).
- `rankear(filas, { mostrarNegativos = false }) -> { visibles: Fila[], ocultosNegativos: number }` con `Fila = { oferta, desglose }`. Orden: con referencia por `margenPct` desc, desempate `utilidadCop` desc, luego `oferta.id` asc; las sin referencia al final, ordenadas por `precioMinimoVentaCop` asc. Negativos (`margenPct < 0`) excluidos de `visibles` salvo `mostrarNegativos`. Filas con `desglose.valido === false` van al final.

### `compartido/formato/formato.js` (Intl es-CO)

`formatearCop(n)` -> sin decimales, separador de miles "." (ej. contiene "1.234.567"); `formatearUsd(n)` -> 2 decimales, moneda USD; `formatearTrm(trm) -> { texto, fuente, fecha }` con texto COP de 2 decimales; `formatearPct(n)` -> 1 decimal + "%". Valores no finitos -> "—". Las pruebas comparan contra regex, no contra la cadena exacta de ICU.

### `compartido/categorias/categorias.js`

- `normalizarTitulo(s)` -> minúsculas, sin tildes, sin puntuación, espacios colapsados.
- `estimarPeso(titulo, categorias) -> { categoriaId, pesoLb, dims: {largoIn, anchoIn, altoIn}, estimado: true }`: `categorias = valores.categorias.tabla`. Primera categoría (en orden) con alguna `palabras[i]` (normalizada; puede ser frase) presente como secuencia de palabras completas en el título normalizado; si ninguna, la de `id:"otros"`.

## 2. Oferta normalizada (JSON)

```json
{
  "id": "slickdeals:9f2c1a0b",
  "titulo": "Sony WH-1000XM5 Wireless Headphones",
  "precioUsd": 279.99,
  "precioOriginalUsd": 399.99,
  "envioUsaUsd": 0,
  "tienda": "Amazon",
  "url": "https://slickdeals.net/f/123456",
  "imagen": null,
  "fuente": "slickdeals",
  "origen": "real",
  "consultadoEn": "2026-12-03T14:05:00.000Z",
  "publicadoEn": "2026-12-03T12:00:00.000Z",
  "atribucion": null,
  "peso": { "categoriaId": "audifonos", "pesoLb": 1, "dims": { "largoIn": 8, "anchoIn": 7, "altoIn": 4 }, "estimado": true }
}
```
`id` = `<fuente>:` + primeros 8 hex de sha1(urlNormalizada). `precioUsd` obligatorio y > 0 (si el feed no trae precio parseable, se descarta el ítem). `envioUsaUsd` 0 si desconocido. `atribucion` obligatoria para dealnews (`"Ofertas vía DealNews"` + enlace). Para `origen:"ejemplo"`, `fuente` conserva el nombre de la fuente simulada y `url` puede apuntar a la fuente real.
Dedupe (`fuentes/comun/dedupe.js`): misma `normalizarUrl(url)` (host en minúsculas, sin `www.`, sin query `utm_*`/`ref`, sin `#`, sin `/` final) o mismo `normalizarTitulo(titulo)`; se conserva la de menor `precioUsd`, empate: la primera en orden de fuentes del registro.

## 3. Interfaz de fuente (adaptador)

```js
export default {
  id: "slickdeals",                 // único
  tipo: "ofertas" | "trm" | "referencia",
  nombre: "Slickdeals",
  variables: [],                    // env requeridas, ej. ["EBAY_CLIENT_ID","EBAY_CLIENT_SECRET"]; opcionales para meli
  ttlMin: 30,                       // leído de valores.cache
  configurada(env) -> boolean,      // false => estado "no configurada", nunca error fatal
  async obtener(ctx) -> Resultado   // lanza Error si falla; nunca devuelve datos de ejemplo
}
ctx = { fetch, env, signal, valores, consultadoEn, q? }   // q solo en referencia
```
Resultado por tipo: `ofertas` -> `Oferta[]` (origen "real"); `trm` -> `{ valor, vigenciaDesde, fuente:"datos.gov.co", url, origen:"real", consultadoEn }`; `referencia` -> `{ q, precioCop (mediana entera), n, muestras:[{titulo, precioCop, url}], fuente:"mercadolibre", url, origen:"real", consultadoEn }`.

Detalles: slickdeals/dealnews = RSS vía `comun/rss.js`, precio por regex `\$\s?([\d,]+(?:\.\d{2})?)` sobre título/descr. bestbuy = `products(onSale=true)` con `apiKey=BESTBUY_API_KEY`, `salePrice`. ebay = OAuth client_credentials con EBAY_CLIENT_ID/SECRET -> Browse API. trm = `https://www.datos.gov.co/resource/32sa-8pi3.json?$order=vigenciadesde DESC&$limit=1`, `valor` (string -> number), `vigenciadesde`. mercadolibre = `https://api.mercadolibre.com/sites/MCO/search?q=<q>&limit=<referencia.muestrasMeli>`, header Authorization Bearer si hay MELI_ACCESS_TOKEN, mediana de `results[].price` (condición `new`). Timeout por petición 8000 ms.

`fuentes/registro.js`: `obtenerConRespaldo(adaptador, ctx, { cache, ejemplo }) -> { datos, estado: "ok"|"no configurada"|"error"|"sin red", origen: "real"|"ejemplo", mensaje }`. Orden: caché vigente -> `configurada ? obtener()` -> si falla: caché vencida (conserva origen "real" y su consultadoEn) -> ejemplo. Con `IMPORTA_SIN_RED=1` se ignora la caché (vigente y vencida) y no se llama a ningún adaptador: solo data/ejemplo.

## 4. Endpoints HTTP

Todas las respuestas `application/json; charset=utf-8`. Error: `{ "error": { "codigo": "q_invalido", "mensaje": "..." } }`. Solo GET; otro método -> 405. Ruta desconocida /api/* -> 404.

`GET /` -> 200 text/html (web/index.html). `GET /compartido/<ruta>.js` -> 200 text/javascript.

`GET /api/ofertas` -> 200
```json
{ "generadoEn": "2026-12-03T14:05:00.000Z", "origen": "mixto",
  "fuentes": [ { "id": "slickdeals", "estado": "ok", "origen": "real", "n": 25 },
               { "id": "bestbuy", "estado": "no configurada", "origen": "ejemplo", "n": 5 } ],
  "ofertas": [ { "...": "Oferta §2" } ] }
```
`origen` global: "real" si todas reales, "ejemplo" si todas ejemplo, si no "mixto". Si al menos una fuente aporta ofertas reales, las ofertas de ejemplo se descartan y esas fuentes quedan con `origen: "ninguno"` y `n: 0`; solo cuando ninguna fuente aporta datos reales se muestran las ofertas de ejemplo (filtradas por `fuente` en data/ejemplo/ofertas.json). Slickdeals y DealNews descartan publicaciones que no son un producto importable (listados de descuentos, servicios, viajes, comida, productos digitales).

`GET /api/trm` -> 200
```json
{ "valor": 4012.35, "vigenciaDesde": "2026-12-03T00:00:00.000", "fuente": "datos.gov.co",
  "url": "https://www.datos.gov.co/resource/32sa-8pi3.json", "origen": "real", "consultadoEn": "2026-12-03T14:05:00.000Z" }
```
Sin red: mismo esquema con `"origen": "ejemplo"`, `"fuente": "datos.gov.co (ejemplo)"`.

`GET /api/referencia?q=<texto>` -> `q` obligatorio, 2..100 caracteres tras trim, si no 400 `q_invalido`. 200:
```json
{ "q": "sony wh-1000xm5", "precioCop": 1299900, "n": 18,
  "muestras": [ { "titulo": "Audífonos Sony WH-1000XM5", "precioCop": 1299900, "url": "https://articulo.mercadolibre.com.co/MCO-..." } ],
  "fuente": "mercadolibre", "url": "https://api.mercadolibre.com/sites/MCO/search?q=sony%20wh-1000xm5", "origen": "real", "consultadoEn": "..." }
```
Sin resultado o sin red sin ejemplo: `{ "q": "...", "precioCop": null, "n": 0, "muestras": [], "origen": "ninguno", "motivo": "sin_resultados" | "error" }`.

`GET /api/estado` -> 200
```json
{ "version": "0.1.0", "sinRed": false, "ahora": "2026-12-03T14:05:00.000Z",
  "fuentes": [ { "id": "ebay", "tipo": "ofertas", "estado": "no configurada", "variables": ["EBAY_CLIENT_ID","EBAY_CLIENT_SECRET"], "ultimaConsulta": null, "mensaje": "Faltan variables de entorno" },
               { "id": "datos-gov", "tipo": "trm", "estado": "ok", "variables": [], "ultimaConsulta": "...", "mensaje": null } ] }
```
Nunca incluye valores de variables. `GET /api/parametros` -> 200, contenido de config/parametros.default.json.

## 5. UI: reglas de presentación

- Insignia "Datos de ejemplo" visible en todo ítem/TRM/referencia con `origen:"ejemplo"` (atributo `data-origen="ejemplo"` para e2e); ítems reales muestran enlace a `url`, nombre de `fuente` y `consultadoEn`.
- Sin referencia: fila muestra "Precio mínimo de venta para margen 30%: $ ..." y va al final. Margen 0 clase `margen-neutro`, negativo `margen-negativo` (rojo).
- Selectores estables para e2e: `#ranking`, `[data-oferta-id]`, `#panel-supuestos`, `#calculadora`, `#trm`, `#mostrar-negativos`, `[data-campo="margenPct"]`.

## 6. Formato de config de parámetros

Árbol de grupos; una hoja es cualquier objeto con clave `valor`:
```
{ "valor": <number|boolean|string|array>, "min"?: number, "max"?: number, "paso"?: number,
  "opciones"?: [..], "unidad": "%|USD|COP|lb|in|...", "etiqueta": "texto UI",
  "fuente": "texto o URL", "confianza": "alta|media|baja", "nota"?: "texto" }
```
`compartido/parametros/parametros.js`:
- `resolverValores(config) -> valores` (árbol con hojas reemplazadas por `valor`; ignora `meta`).
- `aplicarAjustes(config, ajustes) -> { valores, errores: [{ruta, mensaje}] }`; `ajustes` = `{ "courier.tarifaLbUsd": 2.5, ... }` (ruta con puntos). Ajuste fuera de [min,max], fuera de `opciones`, de tipo distinto o ruta inexistente -> se ignora y se reporta en `errores`.

## 7. Persistencia en navegador (localStorage, todo en try/catch)

- `importa-co:ajustes:v1` -> objeto de ajustes §6.
- `importa-co:referencias:v1` -> `{ "<ofertaId>": precioCop }` (plan B manual, tiene prioridad sobre /api/referencia).
- `importa-co:pesos:v1` -> `{ "<ofertaId>": { pesoLb, dims } }`.
- `importa-co:vista:v1` -> `{ mostrarNegativos: boolean, canal }`.
