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

Requiere Node 22 o superior. No tiene dependencias de npm: no hay paso de instalación.

```
npm start
```

Sirve la aplicación en http://localhost:3000. Al arrancar lee `.env` de esta carpeta (copie `.env.example`). Una variable que ya tenga valor en el entorno no se reemplaza.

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

Las claves nunca aparecen en logs ni en `/api/admin/estado`, que solo informa "configurada" o "no configurada".

La tienda pública usa `GET /api/tienda`, `GET /api/catalogo`, `GET /api/cotizar` y `GET /api/cotizacion/producto`. El panel, con sesión, usa `GET /api/admin/ofertas`, `/api/admin/trm`, `/api/admin/referencia?q=<texto>`, `/api/admin/parametros`, `/api/admin/estado`, `/api/admin/imagen` y `/api/admin/sesion`. Las rutas internas anteriores (`/api/ofertas`, `/api/trm`, `/api/estado`, `/api/referencia`, `/api/parametros`, `/api/imagen`) responden 404.

## 3. Fuentes de datos

| Fuente | Tipo | Clave | Notas |
|---|---|---|---|
| Slickdeals (RSS) | Ofertas | No | |
| DealNews (RSS) | Ofertas | No | Cada oferta lleva la atribución "Ofertas vía DealNews" |
| Best Buy | Ofertas | `BESTBUY_API_KEY` | |
| eBay | Ofertas | `EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET` | OAuth (Browse API); solo artículos nuevos, precio fijo y en USD |
| TRM (datos.gov.co) | TRM | No (`DATOS_GOV_APP_TOKEN` opcional) | Fuente de la tasa de cambio |
| MercadoLibre Colombia | Precio de referencia | `MELI_CLIENT_ID` y `MELI_CLIENT_SECRET` (o `MELI_ACCESS_TOKEN`) | Ver nota |

## Tienda pública (`/`)

Página del comprador, separada del panel. No muestra márgenes, costos, proveedores ni supuestos. El cotizador vive en `/#/cotizar`. `/cotizar` y `/cotizar/` redirigen ahí.

- **Ofertas**: "Ofertas de la semana" en el inicio y el filtro "Ofertas" del menú. Un producto es oferta cuando `precioAnteriorCop` es mayor que `precioCop` y el descuento redondeado queda entre 1% y 99%. Cada oferta muestra el precio anterior tachado y el porcentaje.
- **Compra**: en cada producto, "Agregar al carrito" y "Comprar ya por WhatsApp". Al agregar, aparece un aviso con "Ver carrito".
- **Carrito**: junta productos del catálogo y cotizaciones de EE. UU. Permite cambiar cantidades, quitar productos, ver el total y finalizar el pedido por WhatsApp. Se guarda en el navegador (`importa-co:carrito:v1`). El precio de un producto del catálogo se toma siempre del catálogo vigente, no del valor que hubiera quedado guardado.
- **Cotizar**: el cliente pega el link de una tienda de EE. UU. o sube una foto. La app lee nombre, precio en USD y foto (JSON-LD, metadatos de la página y, en Amazon, el bloque de precio principal), estima el peso por tipo de producto y el servidor calcula el **precio puesto en Colombia** con el margen de `cotizador.margenPct`, redondeado hacia arriba. La respuesta pública no incluye margen, costo ni desglose de impuestos. "Agregar al carrito" guarda la cotización; "Aceptar y enviar por WhatsApp" abre el chat con el código `COT-XXXXXX`, el link, la cantidad, el precio y la TRM. En celular, si el cliente subió una foto, se comparte junto con el mensaje.

El inventario es el campo `unidades` de `data/catalogo.json`. Los pedidos llegan por WhatsApp. No hay módulos de inventario, pedidos ni reportes: guardarlos entre peticiones en Vercel exigiría una base de datos.

Configuración:

| Variable | Uso |
|---|---|
| `VENDEDOR_WHATSAPP` | Número con indicativo, solo dígitos (ej.: `573001234567`). Sin él, el botón copia la cotización. |
| `TIENDA_NOMBRE` | Nombre visible en la página de clientes. |
| `IMPORTA_CATALOGO` | Ruta alternativa del catálogo (opcional). |

Parámetros en `config/parametros.default.json`, sección `cotizador`: margen, medio de pago, redondeo y días de entrega (los días son un supuesto no verificado; ajústelos a su casillero).

Formato de `data/catalogo.json` (cada producto): `id`, `nombre`, `precioCop` (obligatorios), `precioAnteriorCop` (opcional; solo se publica si deja un descuento de 1% a 99%), `descripcion`, `categoria`, `imagen` (URL https o `/catalogo/archivo.jpg` dentro de `web/catalogo/`; `null` no se pide), `disponibilidad` (`stock` o `pedido_rapido`), `unidades`, `diasEntrega`, `activo` (`false` lo oculta). Reemplace los dos productos de ejemplo.

Tiendas verificadas en vivo el 3 de diciembre de 2026: Nike y Ulta (nombre, precio y foto), Amazon (nombre, precio y foto cuando el producto tiene precio visible). Walmart, Sephora y eBay bloquean la lectura automática desde servidores; en esos casos el cliente escribe nombre y precio o sube la foto. Solo se leen tiendas de la lista en `fuentes/cotizacion/producto.js`, por https.

**eBay.** Sin claves, eBay aparece como "no configurada" y solo muestra datos de ejemplo. Para activarla: cree una cuenta gratuita en developer.ebay.com, cree un keyset de **Production** y copie el App ID (`EBAY_CLIENT_ID`) y el Cert ID (`EBAY_CLIENT_SECRET`) en `.env`. Reinicie el servidor: lo lee al arrancar. eBay exige además configurar la notificación de eliminación de cuentas de marketplace o solicitar la exención para que el keyset de producción quede activo.

**Imágenes.** Cada tarjeta muestra la foto real del producto, en este orden:
1. La imagen que entrega la fuente (Best Buy, eBay, y en los RSS `media:content`, `enclosure` o la primera `<img>` de la descripción).
2. Si no viene, el servidor lee la página de la oferta (`/api/admin/imagen`, con sesión) y toma su `og:image`. Solo consulta sitios de ofertas conocidos (slickdeals.net, dealnews.com, bestbuy.com, ebay.com) por https, sigue como máximo 3 redirecciones dentro de esos sitios y guarda el resultado 24 horas.
3. Si tampoco hay, usa la foto de la publicación de MercadoLibre encontrada como precio de referencia.
4. Si nada carga, muestra la inicial del producto. Los datos de ejemplo no traen fotos.

**MercadoLibre.** La API de búsqueda responde 403 sin token (verificado el 3 de diciembre de 2026). Para obtener precios de referencia automáticos: cree una aplicación en developers.mercadolibre.com.co, copie el App ID en `MELI_CLIENT_ID` y la Secret Key en `MELI_CLIENT_SECRET`. Sin credenciales, el precio de referencia se ingresa a mano en cada tarjeta.

**Fuentes reales verificadas (3 de diciembre de 2026).** Slickdeals y DealNews (RSS) entregan ofertas reales con foto; la TRM de datos.gov.co responde, aunque a veces con 503, por eso se reintenta hasta 3 veces. Cuando hay ofertas reales, las de ejemplo se ocultan.

**Datos de ejemplo frente a datos reales.**

- Cada dato lleva el campo `origen`: `real` si viene de una fuente o de la caché, `ejemplo` si viene de `data/ejemplo/`.
- El orden de respaldo es: caché vigente, consulta real, caché vencida (con estado `error`) y, si no hay nada, datos de ejemplo. Un adaptador que devuelva datos de ejemplo se rechaza. Lógica en `fuentes/registro.js`.
- La interfaz muestra la insignia "Datos de ejemplo" y las tarjetas llevan `data-origen="ejemplo"`.
- `/api/admin/estado` informa el estado de cada fuente: `ok`, `error`, `no configurada` o `sin red`. Solo lo ve el rol `admin`.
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

## 6. Panel (`/admin`)

Sin sesión, `/admin` muestra el ingreso. Con sesión, muestra el ranking, los supuestos, la calculadora y la TRM, que se comportan igual que antes. Los ajustes guardados en el navegador se conservan: las claves de `localStorage` no cambiaron.

- La cookie `sesion` está firmada con HMAC-SHA256, dura 8 horas, es `HttpOnly` y `SameSite=Lax`. JavaScript no puede leerla. En HTTPS lleva además `Secure`.
- Las contraseñas se guardan solo como hash scrypt (`hash` y `sal`). Una entrada con clave en texto plano se descarta.
- Tras 8 intentos fallidos, el ingreso de ese usuario queda bloqueado 15 minutos. El contador vive en memoria del proceso.
- El rol `admin` ve todo. El rol `vendedor` ve ranking, márgenes, supuestos y calculadora, y no el estado de las fuentes ni las variables de configuración (`/api/admin/estado` responde 403).
- Sin sesión, `/api/admin/*` responde 401 (salvo `POST /api/admin/ingreso` y `POST /api/admin/salir`) y los archivos del panel y los módulos de costos responden 404. Una ruta codificada no salta esa protección.

Para activar el acceso en Vercel, desde esta carpeta:

1. Cree el usuario. La contraseña aleatoria se imprime una sola vez; guárdela. No la suba al repositorio.

```
echo "" | node scripts/usuario-panel.js admin admin
```

2. Genere el secreto que firma las sesiones:

```
node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"
```

3. En Vercel, Settings > Environment Variables (Production), cree `PANEL_SECRETO` con el secreto del paso 2 y `PANEL_USUARIOS` con la línea JSON del paso 1, corchetes incluidos: `[{"usuario":"admin",...}]`. El secreto debe tener al menos 16 caracteres. Puede agregar otro objeto al arreglo para un usuario `vendedor`.
4. Vuelva a desplegar.

Sin `PANEL_SECRETO` válido, el ingreso responde 503 y las rutas del panel siguen en 401.

## 7. Pruebas

- `npm test`: pruebas unitarias con `node --test`. Verificado: 210 pruebas, 210 pasan, sin red. Cubren falsificación y vencimiento de la sesión, permisos por rol, bloqueo por intentos, rutas codificadas y que la API pública no entregue costos, márgenes ni proveedores.
- `npm run e2e`: 31 casos con Playwright contra el servidor en modo sin red, en un puerto libre (13 del panel y 18 de la tienda). Verificado: 31/31 casos OK. Una prueba comprueba que la tienda no pide recursos internos.

El E2E requiere el paquete `playwright`, que no está en `package.json`. El script lo busca primero desde el proyecto y luego en la carpeta global de npm. También requiere el navegador que Playwright usa. Si Chrome del sistema está instalado y el navegador de Playwright no, el lanzamiento prueba primero el canal `chrome`.

## 8. Estructura de carpetas

```
compartido/    Lógica pura (motor de costos, ranking, categorías, parámetros, formato). La usan servidor y navegador.
config/        parametros.default.json: supuestos con valor, fuente y confianza.
data/ejemplo/  Datos de ejemplo para el modo sin red.
data/cache/    Caché en disco (se crea sola; ignorada por git).
fuentes/       Adaptadores de ofertas, TRM y referencia; registro.js con caché, respaldo y marca de ejemplo.
servidor/      Servidor HTTP, sesión, rutas /api/* y archivos estáticos.
web/           Tienda (`tienda.html`) y panel (`index.html`, ingreso en `ingreso.html`).
scripts/       `usuario-panel.js` genera una línea de `PANEL_USUARIOS`.
pruebas/       unit/, e2e/ y fixtures/.
docs/          Documentación técnica.
```

Documentación técnica:

- [Arquitectura](docs/arquitectura.md)
- [Contratos](docs/contratos.md)
- [Mapa de funcionalidades](docs/feature-map.md)
