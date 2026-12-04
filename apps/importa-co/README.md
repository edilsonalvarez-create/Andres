# importa-co

Detecta ofertas en EE. UU., estima cuánto cuesta cada una puesta en Colombia (vía casillero en Miami) y calcula el margen de reventa por canal. Las ofertas se ordenan por margen.

Es una estimación. Las tarifas, comisiones e impuestos son supuestos que deben verificarse (sección 4).

## 1. Qué hace

- Lee ofertas de EE. UU. desde fuentes públicas (RSS) y, si hay claves, desde APIs (Best Buy, eBay).
- Calcula el costo puesto en Colombia por unidad: compra con spread de tarjeta, sales tax, flete por libra con peso volumétrico, seguro, cargo fijo por guía, arancel e IVA cuando el valor FOB supera el umbral de exención (USD 200 por defecto).
- Calcula el margen de reventa por canal: MercadoLibre Clásica y Premium (comisión, cargo fijo por unidad, envío gratis y retenciones), Wompi y Mercado Pago.
- Toma como precio de referencia en Colombia la mediana de resultados de MercadoLibre, o un precio que se ingresa a mano en la tarjeta.
- Ordena las ofertas por margen. Por defecto oculta los márgenes negativos (casilla `#mostrar-negativos`). Las ofertas sin referencia quedan al final.

## 2. Requisitos y uso

Requiere Node 22.9 o superior. No tiene dependencias de npm: no hay paso de instalación.

```
npm start
```

Sirve la tienda pública en http://localhost:3000 y el panel de administración en http://localhost:3000/admin (requiere usuario; ver "Panel de administración"). La dirección antigua `/cotizar` redirige a la tienda.

Configuración local: copie `ejemplo.env` como `.env` en esta carpeta y complete `ANTHROPIC_API_KEY`, `VENDEDOR_WHATSAPP` y `TIENDA_NOMBRE`. `npm start` lo lee automáticamente; `.env` no se sube a GitHub.

Modo sin red, que usa solo datos de ejemplo:

```
IMPORTA_SIN_RED=1 npm start
```

Variables de entorno (se leen solo en el servidor):

| Variable | Uso | Por defecto |
|---|---|---|
| `PORT` | Puerto de escucha. `0` elige uno libre e imprime `ESCUCHANDO <puerto>` | `3000` |
| `HOST` | Interfaz de escucha | `127.0.0.1` |
| `ALLOWED_HOSTS` | Hosts adicionales aceptados en la cabecera `Host`, separados por coma. Otros reciben 421 | Solo `localhost`, `127.0.0.1` y `[::1]` |
| `IMPORTA_SIN_RED` | `1` desactiva las consultas de red y usa datos de ejemplo | Desactivado |
| `IMPORTA_RECIENTE_MS` | Milisegundos durante los que una consulta idéntica reutiliza el resultado | `5000` |
| `BESTBUY_API_KEY` | Activa la fuente Best Buy | Sin valor |
| `EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET` | Ambas son necesarias para activar eBay | Sin valor |
| `MELI_CLIENT_ID` y `MELI_CLIENT_SECRET` | Credenciales de una aplicación de MercadoLibre; la app obtiene un token `client_credentials` y lo renueva sola | Sin valor |
| `MELI_ACCESS_TOKEN` | Token fijo; si existe, tiene prioridad sobre las credenciales | Sin valor |
| `DATOS_GOV_APP_TOKEN` | Si existe, se envía como `X-App-Token` a datos.gov.co | Sin valor |

Las claves nunca aparecen en logs ni en `/api/estado`, que solo informa "configurada" o "no configurada".

Endpoints públicos (tienda): `/api/tienda`, `/api/catalogo`, `/api/trm`, `/api/cotizacion/condiciones`, `/api/cotizacion/producto`, `POST /api/cotizacion/calcular`, `POST /api/cotizacion/foto` y `POST /api/cotizacion/buscar`. Ninguno devuelve costos, márgenes, comisiones ni proveedores: el precio cotizado se calcula en el servidor y solo se envía el precio final.

Endpoints internos (requieren sesión del panel): `/api/admin/ofertas`, `/api/admin/referencia?q=<texto>`, `/api/admin/imagen`, `/api/admin/parametros`, `/api/admin/estado` y `/api/admin/sesion`. Sin sesión responden 401; sin el permiso del rol, 403.

## 3. Fuentes de datos

| Fuente | Tipo | Clave | Notas |
|---|---|---|---|
| Slickdeals (RSS) | Ofertas | No | |
| DealNews (RSS) | Ofertas | No | Cada oferta lleva la atribución "Ofertas vía DealNews" |
| Best Buy | Ofertas | `BESTBUY_API_KEY` | |
| eBay | Ofertas | `EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET` | OAuth (Browse API); solo artículos nuevos, precio fijo y en USD |
| TRM (datos.gov.co) | TRM | No (`DATOS_GOV_APP_TOKEN` opcional) | Fuente de la tasa de cambio |
| MercadoLibre Colombia | Precio de referencia | `MELI_CLIENT_ID` y `MELI_CLIENT_SECRET` (o `MELI_ACCESS_TOKEN`) | Ver nota |

## Panel de administración (`/admin`)

El panel (ranking de oportunidades, márgenes, supuestos de costos, calculadora y estado de fuentes) vive en `/admin` y está protegido en el servidor, no solo en pantalla:

- Sin sesión, `/admin` muestra solo el formulario de ingreso. Los archivos del panel (`/admin/*`) y los módulos de cálculo de costos (`/compartido/motor`, `/compartido/parametros`, `/compartido/cotizacion/precio.js`) responden 404.
- La sesión es una cookie `HttpOnly`, `SameSite=Strict` y `Secure` (fuera de localhost), firmada con HMAC-SHA256 y vigente 8 horas. En cada petición se verifica que el usuario siga existiendo con el mismo rol: al quitar un usuario o cambiar su rol, su sesión deja de servir.
- Las contraseñas se guardan solo como hash scrypt. Tras 8 intentos fallidos por IP o por usuario, el ingreso se bloquea 15 minutos. El límite vive en la memoria de cada instancia del servidor.
- Ingreso y salida exigen la cabecera `Origin` del propio sitio.

Roles y permisos:

| Rol | Ranking, márgenes, supuestos y calculadora | Estado de fuentes y variables de entorno |
|---|---|---|
| `admin` | Sí | Sí |
| `vendedor` | Sí | No |

Configuración (variables de entorno; en Vercel: Settings > Environment Variables):

| Variable | Uso |
|---|---|
| `PANEL_SECRETO` | Clave para firmar las sesiones, mínimo 32 caracteres aleatorios. Cambiarla cierra todas las sesiones. |
| `PANEL_USUARIOS` | Lista JSON de usuarios: `[{"usuario":"admin","rol":"admin","clave":"scrypt$..."}]`. |

Si falta alguna de las dos, el panel queda cerrado: nadie puede ingresar.

Para crear un usuario, escriba la contraseña (mínimo 12 caracteres) en la entrada estándar. El comando imprime la entrada JSON con el hash; si la contraseña llega vacía, genera una aleatoria y la muestra una sola vez:

```bash
node scripts/usuario-panel.js ventas vendedor
```

Los ajustes del panel (supuestos, referencias manuales, pesos) se siguen guardando en el navegador de quien los edita, igual que antes.

## Tienda pública (`/`)

La raíz muestra la tienda: buscador, categorías, ofertas con precio anterior y porcentaje de descuento, productos con foto y características, carrito y cotizador de cualquier producto de EE. UU. El carrito admite productos del catálogo y productos cotizados; se guarda en el navegador del comprador y el pedido se envía por WhatsApp. Los precios de los productos del catálogo se toman del catálogo vigente al mostrar el carrito, no del navegador.

Para marcar una oferta en `data/catalogo.json`, agregue `precioAnteriorCop` mayor que `precioCop`. Los campos internos que se agreguen al catálogo (por ejemplo costos o proveedores) no se publican: la API solo envía los campos de la lista blanca.

## Cotizador de la tienda (`/#/cotizar`)

Página pública separada del panel del vendedor; no muestra márgenes ni supuestos.

- **Cotizar un producto**: el cliente pega el link de una tienda de EE. UU. o sube una foto. La app lee nombre, precio en USD y foto (JSON-LD, metadatos de la página y, en Amazon, el bloque de precio principal), estima el peso por tipo de producto y calcula el **precio puesto en Colombia** con el margen de `cotizador.margenPct`, redondeado hacia arriba. Con "Aceptar y enviar por WhatsApp" se abre el chat con el vendedor con la cotización completa (código `COT-XXXXXX`, link, cantidad, precio y TRM). En celular, si el cliente subió una foto, se comparte junto con el mensaje.
- **Disponibles ya**: productos en stock o de pedido rápido que el vendedor carga en `data/catalogo.json`; el botón "Lo quiero" abre WhatsApp con el producto.

Configuración:

| Variable | Uso |
|---|---|
| `VENDEDOR_WHATSAPP` | Número con indicativo, solo dígitos (ej.: `573150667885`). Si no se define, el botón abre el WhatsApp de la tienda. |
| `TIENDA_NOMBRE` | Nombre visible en la página de clientes. Si no se define, se muestra importa-co. |
| `IMPORTA_CATALOGO` | Ruta alternativa del catálogo (opcional). |
| `ANTHROPIC_API_KEY` | Activa la lectura de fotos con IA (Claude). Sin ella, el cliente escribe nombre y precio. Es un secreto: configúrela solo como variable de entorno (Vercel: Settings > Environment Variables), nunca en archivos del repositorio. |
| `ANTHROPIC_MODEL` | Modelo para leer fotos (opcional, por defecto `claude-opus-5-5`). |
| `ANTHROPIC_MODEL_BUSQUEDA` | Modelo para buscar precios (opcional; por defecto el mismo de las fotos). |
| `BUSQUEDA_MAX_HORA_IP` / `BUSQUEDA_MAX_DIA` | Topes de búsquedas de precio por IP por hora (10) y por día (150). |
| `FOTO_MAX_HORA_IP` / `FOTO_MAX_DIA` | Topes de fotos analizadas por IP por hora (20) y por día en total (300), para controlar el costo. |

Parámetros en `config/parametros.default.json`, sección `cotizador`: margen, medio de pago, redondeo y días de entrega (los días son un supuesto no verificado; ajústelos a su casillero).

Formato de `data/catalogo.json` (cada producto): `id`, `nombre`, `precioCop` (obligatorios), `descripcion`, `categoria`, `marca`, `imagen` (foto principal: URL https o `/catalogo/archivo.jpg` dentro de `web/catalogo/`), `imagenes` (fotos adicionales, hasta 6 en total; se ven como miniaturas), `caracteristicas` (hasta 12, como `{"nombre": "Talla", "valor": "42"}` o texto; se muestran 4 y el resto en "Ver más", y van en el mensaje de WhatsApp), `disponibilidad` (`stock` o `pedido_rapido`), `unidades`, `diasEntrega`, `activo` (`false` lo oculta). Reemplace los dos productos de ejemplo.

Lectura de fotos: el navegador reduce la imagen a máximo 1568 px en JPEG y la envía a `POST /api/cotizacion/foto`, que la analiza con salida JSON estricta (nombre, marca, precio USD visible, tienda, categoría, talla/color). Los datos se llenan solo en los campos vacíos y el cliente los revisa. El resultado se guarda en caché por contenido de la imagen (7 días), así la misma foto no se cobra dos veces; la imagen no se guarda. Solo acepta peticiones del mismo origen. Verificado en vivo: captura de Nike Air Force 1 leída en ~2,5 s (USD 115, calzado, $ 777.000).

Búsqueda del menor precio: si la foto o el link no traen precio en dólares, `POST /api/cotizacion/buscar` convierte el nombre al nombre comercial en inglés y lo busca en la web solo dentro de las tiendas de EE. UU. de la lista (búsqueda web de Claude). Se descartan usados, reacondicionados, otras versiones y accesorios; queda la oferta más barata por tienda, y el cliente puede elegir otra. Resultado en caché 12 horas por nombre. Verificado en vivo el 4 de diciembre de 2026: "Consola Switch 2 Bunlde + Mario Kart World Negro Nintendo" (captura de Mercado Libre) encontró Walmart USD 499, GameStop y Best Buy USD 499,99 en ~15 s. Los precios vienen de los resultados de búsqueda y pueden diferir del precio final en la tienda; por eso la página indica que se confirman por chat.

Tiendas verificadas en vivo el 3 de diciembre de 2026: Nike y Ulta (nombre, precio y foto), Amazon (nombre, precio y foto cuando el producto tiene precio visible). Walmart, Sephora y eBay bloquean la lectura automática desde servidores; en esos casos el cliente escribe nombre y precio o sube la foto. Solo se leen tiendas de la lista en `fuentes/cotizacion/producto.js`, por https.

**eBay.** Sin claves, eBay aparece como "no configurada" y solo muestra datos de ejemplo. Para activarla: cree una cuenta gratuita en developer.ebay.com, cree un keyset de **Production** y copie el App ID (`EBAY_CLIENT_ID`) y el Cert ID (`EBAY_CLIENT_SECRET`) en `.env`. eBay exige además configurar la notificación de eliminación de cuentas de marketplace o solicitar la exención para que el keyset de producción quede activo.

**Imágenes.** Cada tarjeta muestra la foto real del producto, en este orden:
1. La imagen que entrega la fuente (Best Buy, eBay, y en los RSS `media:content`, `enclosure` o la primera `<img>` de la descripción).
2. Si no viene, el servidor lee la página de la oferta (`/api/imagen`) y toma su `og:image`. Solo consulta sitios de ofertas conocidos (slickdeals.net, dealnews.com, bestbuy.com, ebay.com) por https, sigue como máximo 3 redirecciones dentro de esos sitios y guarda el resultado 24 horas.
3. Si tampoco hay, usa la foto de la publicación de MercadoLibre encontrada como precio de referencia.
4. Si nada carga, muestra la inicial del producto. Los datos de ejemplo no traen fotos.

**MercadoLibre.** La API de búsqueda responde 403 sin token (verificado el 3 de diciembre de 2026). Para obtener precios de referencia automáticos: cree una aplicación en developers.mercadolibre.com.co, copie el App ID en `MELI_CLIENT_ID` y la Secret Key en `MELI_CLIENT_SECRET`. Sin credenciales, el precio de referencia se ingresa a mano en cada tarjeta.

**Fuentes reales verificadas (3 de diciembre de 2026).** Slickdeals y DealNews (RSS) entregan ofertas reales con foto; la TRM de datos.gov.co responde, aunque a veces con 503, por eso se reintenta hasta 3 veces. Cuando hay ofertas reales, las de ejemplo se ocultan.

**Datos de ejemplo frente a datos reales.**

- Cada dato lleva el campo `origen`: `real` si viene de una fuente o de la caché, `ejemplo` si viene de `data/ejemplo/`.
- El orden de respaldo es: caché vigente, consulta real, caché vencida (con estado `error`) y, si no hay nada, datos de ejemplo. Un adaptador que devuelva datos de ejemplo se rechaza. Lógica en `fuentes/registro.js`.
- La interfaz muestra la insignia "Datos de ejemplo" y las tarjetas llevan `data-origen="ejemplo"`.
- `/api/estado` informa el estado de cada fuente: `ok`, `error`, `no configurada` o `sin red`.
- La caché vive en `data/cache/` y no se versiona. Vigencias por defecto: ofertas 30 min, TRM 360 min y referencia 1440 min (sección `cache` de `config/parametros.default.json`).

## 4. Supuestos por defecto

Fuente: `config/parametros.default.json`. Todos los valores son editables en el panel de supuestos de la interfaz o en ese archivo.

| Supuesto | Valor | Fuente | Confianza |
|---|---|---|---|
| Umbral de exención courier (FOB) | USD 200 | ET art. 428 lit. j; Decreto 1090 de 2020; Sentencia C-079 de 2026 (según config) | Media |
| Arancel courier sobre CIF | 10% | Decreto 1090 de 2020 | Alta |
| IVA de importación sobre CIF más arancel | 19% | ET art. 468 | Alta |
| Flete por libra | USD 3,00/lb, mínimo 1 lb | Tarifas públicas de casilleros | Media |
| Divisor de peso volumétrico | 166 in³/lb | Estándar courier | Alta |
| Cargo fijo por guía | USD 10 | Tarifas públicas de casilleros | Media |
| Seguro | 1% del FOB, mínimo USD 3 | Tarifas públicas de casilleros | Media |
| Sales tax (casillero en Miami) | 7% | Miami-Dade | Alta |
| Spread de tarjeta sobre la TRM | 3% | Supuesto | Media |
| Comisión MercadoLibre Clásica / Premium | 12% / 17% | Tarifas investigadas; varía por categoría | Media |
| Cargo fijo MercadoLibre por unidad | COP 2.500 hasta 30.000; COP 4.000 hasta 60.000; 0 desde ahí | Fuentes en conflicto | Media |
| Envío gratis a cargo del vendedor | COP 12.000, desde COP 60.000 | No verificado | Baja |
| Retención en la fuente / ReteICA | 1,5% / 0,414% | Investigación; ReteICA depende del municipio | Media |
| Wompi | 2,65% + COP 700, más IVA | Tarifas públicas | Media |
| Mercado Pago | 3,29%, más IVA | Tarifas públicas | Media |
| Responsable de IVA en la venta | No (no se genera IVA en la venta) | ET art. 437 par. 3 (3.500 UVT) | Alta |
| Última milla en Colombia | COP 0 | No verificado | Baja |
| Peso y dimensiones por categoría | Por ejemplo, audífonos 1 lb | Estimación, no verificado | Baja |
| Margen objetivo | 30% | Decisión de diseño | Alta |

**Advertencia.** Es una estimación. Las tarifas del casillero, las comisiones de cada canal y los cargos fijos deben verificarse con el casillero y con las tarifas vigentes. El tratamiento de impuestos debe confirmarse con la DIAN y la normativa vigente.

**Riesgo legislativo.** El umbral de USD 200 es configurable (la config lista las opciones 200, 50 y 0). Si baja, las compras de entre ese valor y USD 200 empezarían a pagar arancel e IVA, y el margen cambiaría. Cambiarlo en el panel de supuestos o en `config/parametros.default.json`.

## 5. Hallazgos con los datos de ejemplo

Cifras obtenidas con `data/ejemplo/ofertas.json`, TRM de ejemplo COP 4.000, supuestos por defecto y canal MercadoLibre Clásica. Los precios de referencia se asignaron a cada oferta por término de búsqueda para este cálculo; son de ejemplo y no son precios reales de MercadoLibre.

- **Ofertas de menos de USD 40 con margen negativo.** Spigen (USD 12,99): -64,29%. Anker (USD 39,99): -55,22%. Calvin Klein (USD 34,99): -14,53%. Echo Dot (USD 22,99): -5,43%. Cada envío carga al menos USD 16 fijos: flete de 1 lb más guía (USD 3 + USD 10) y seguro mínimo de USD 3. En productos baratos, esa carga se come el margen.
- **Ofertas de más de USD 200 con impuestos cercanos al 31%.** Sony WH-1000XM5 (USD 279,99) y PlayStation 5 Slim (USD 349,99): arancel e IVA suman 30,90% del CIF, porque se aplican sobre todo el valor y no solo sobre el exceso de USD 200. Sus márgenes son -45,10% y -9,74%.
- **Ninguna oferta llega al margen objetivo de 30%.** De las 12 ofertas de ejemplo, 7 tienen margen negativo. La mejor es DeWalt 20V (USD 99) con 20,69%, seguida de Adidas Ultraboost (9,65%), Nike Air Max 90 (6,07%), AirPods Pro (5,40%) y Galaxy Watch6 (2,64%).

## 6. Pruebas

- `npm test`: pruebas unitarias con `node --test`. Verificado: 146 pruebas, 146 pasan, sin red.
- `npm run e2e`: 13 casos con Playwright contra el servidor en modo sin red, en un puerto libre. Verificado: 13/13 casos OK.

El E2E requiere el paquete `playwright`, que no está en `package.json`. El script lo busca primero desde el proyecto y luego en la carpeta global de npm. También requiere el navegador que Playwright usa.

## 7. Estructura de carpetas

```
compartido/    Lógica pura (motor de costos, ranking, categorías, parámetros, formato). La usan servidor y navegador.
config/        parametros.default.json: supuestos con valor, fuente y confianza.
data/ejemplo/  Datos de ejemplo para el modo sin red.
data/cache/    Caché en disco (se crea sola; ignorada por git).
fuentes/       Adaptadores de ofertas, TRM y referencia; registro.js con caché, respaldo y marca de ejemplo.
servidor/      Servidor HTTP, rutas /api/*, sesiones del panel (auth.js) y archivos estáticos.
web/           Tienda pública (raíz /).
admin/         Panel de administración (/admin), servido solo con sesión.
scripts/       Utilidades, como crear usuarios del panel.
pruebas/       unit/, e2e/ y fixtures/.
docs/          Documentación técnica.
```

Documentación técnica:

- [Arquitectura](docs/arquitectura.md)
- [Contratos](docs/contratos.md)
- [Mapa de funcionalidades](docs/feature-map.md)
