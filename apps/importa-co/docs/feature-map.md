# Feature map

Mapa para agentes: dónde vive cada funcionalidad, cómo acceder a ella y cómo comprobar que funciona.
Mantenido por `cartografo-features`. Actualiza solo la sección afectada.
Verificado contra el código el 2026-12-03. Las comprobaciones de UI indicadas como "manual" se derivan del código y no se ejecutaron en navegador.

## Cómo levantar el proyecto

- Instalar: no hay dependencias (`package.json` sin `dependencies`). Requiere Node >= 22. No hay paso de instalación.
- Ejecutar: `npm start` -> `http://localhost:3000` (`PORT` cambia el puerto; `PORT=0` elige uno libre y el proceso imprime `ESCUCHANDO <puerto>`).
- Modo sin red: `IMPORTA_SIN_RED=1 npm start`. Todo sale de `data/ejemplo/` con `origen: "ejemplo"`. Verificado: `/`, `/api/trm`, `/api/ofertas`, `/api/referencia?q=audifonos`, `/api/estado` y `/api/parametros` responden 200; `/api/nada` responde 404.
- Variables de entorno opcionales (solo se leen en el servidor; nunca salen en logs ni en `/api/estado`, que solo informa "configurada" o "no configurada"):
  - `BESTBUY_API_KEY`: activa la fuente bestbuy.
  - `EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET`: ambas son necesarias para activar ebay.
  - `MELI_ACCESS_TOKEN`: si existe, se envía como `Authorization` a MercadoLibre. Sin él la consulta sigue sin esa cabecera.
  - `DATOS_GOV_APP_TOKEN`: si existe, se envía como `X-App-Token` a datos.gov.co.
- Pruebas unitarias: `npm test` -> 146 pruebas, 146 pasan, sin red (verificado el 2026-12-03).
- Pruebas E2E: `npm run e2e` -> 13 casos, 13 OK (verificado el 2026-12-03). Casos en `pruebas/e2e/app.e2e.js`; `pruebas/e2e/correr.js` arranca el servidor con `IMPORTA_SIN_RED=1` en un puerto libre. Requiere el paquete `playwright` y su navegador: no está en `package.json`; el script lo busca desde el proyecto y luego en la carpeta global de npm. Las capturas de fallo se escriben en la ruta fija `CAPTURAS` de `app.e2e.js`. Las comprobaciones marcadas como "manual" en cada sección siguen siendo manuales, salvo que un caso E2E las cubra.

## Funcionalidades

### Ranking de ofertas

- **Carpeta**: `web/` (orquestación y tarjetas), `compartido/motor/`
- **Archivos clave**: `web/app.js` (`pintar`, `construirFilas`, `filtrar`), `web/componentes/ranking.js` (`pintarRanking`, `tarjeta`), `compartido/motor/ranking.js` (`rankear`, `clasificarMargen`)
- **Acceso en la app**: `/` -> sección `#ranking`. Controles: `#busqueda`, `#filtro-fuente`, `#canal`, `#mostrar-negativos`. Resumen: `#oportunidades [data-resumen]` y `#resumen`. Cada tarjeta es `article[data-oferta-id]` con margen en `[data-campo="margenPct"]` y clase `margen-positivo|margen-neutro|margen-negativo|margen-sin-referencia`.
- **API**: `GET /api/ofertas` (y `GET /api/trm` para la TRM del cálculo)
- **Datos de prueba**: `IMPORTA_SIN_RED=1 npm start`. Las tarjetas muestran `[data-origen="ejemplo"]` y `#insignia-global` queda visible.
- **Cómo verificar**: `node --test pruebas/unit/ranking.test.js` ("ordena por margen desc y desempata por utilidad desc y luego id", "excluye negativos por defecto y los cuenta", "sin referencia al final, por precio minimo asc"). Manual: con `IMPORTA_SIN_RED=1`, marcar `#mostrar-negativos` y comprobar que `#resumen` cambia el número de "ofertas" y de "con margen negativo ocultas".
- **Límites**: `compartido/motor/ranking.js` solo importa `compartido/**`. `web/componentes/ranking.js` importa `web/dom.js` y `/compartido/**`.
- **Dueño técnico**: ing-frontend (UI), ing-backend (motor)

### Referencia automática y manual (interfaz)

- **Carpeta**: `web/` (`app.js`, `componentes/ranking.js`, `almacen/local.js`)
- **Archivos clave**: `web/app.js` (`buscarReferencia`, `iniciarCola`, `onRefManual`, `consultaDesdeTitulo`), `web/servicios/cliente.js` (`getReferencia`)
- **Acceso en la app**: en cada tarjeta, `button[data-accion="buscar-referencia"]` ("Buscar en MercadoLibre") e `input[data-campo="refManual"]` (COP unitario). La cola automática busca referencias al cargar, con 3 trabajadores, para las ofertas sin referencia manual ni de API. Estado: `[data-estado-ref="buscando"|"sin"]`. Origen: `[data-campo="referencia-origen"]`.
- **API**: `GET /api/referencia?q=<texto>`. `q` debe tener entre 2 y 100 caracteres sin caracteres de control; si no, 400 `q_invalido`. Sin resultado responde `precioCop: null` con `motivo: "sin_resultados"`.
- **Datos de prueba**: referencia manual, escribir un precio COP en `input[data-campo="refManual"]`; se guarda en localStorage con la clave `importa-co:referencias:v1`. Sin red, `data/ejemplo/referencia.json` responde por palabras clave.
- **Cómo verificar**: `node --test pruebas/unit/rutas.test.js` ("/api/referencia valida q") y `node --test pruebas/unit/registro.test.js` ("referencia: caché por q y ejemplo por palabras"). Manual: con `IMPORTA_SIN_RED=1`, pulsar "Buscar en MercadoLibre" en una tarjeta y comprobar que aparece `[data-campo="referencia-origen"]` con la insignia de ejemplo.
- **Límites**: `web/` no llama a MercadoLibre directamente, solo a `/api/referencia`.
- **Dueño técnico**: ing-frontend

### Panel de supuestos

- **Carpeta**: `web/componentes/supuestos.js`, `compartido/parametros/`, `config/`
- **Archivos clave**: `config/parametros.default.json` (valor, rango, fuente, confianza), `compartido/parametros/parametros.js` (`resolverValores`, `aplicarAjustes`), `web/componentes/supuestos.js` (`pintarSupuestos`, `mostrarErroresSupuestos`)
- **Acceso en la app**: `/` -> `details.panel` con `#panel-supuestos`. Filas `[data-ruta="grupo.clave"]`, grupos `fieldset[data-grupo]`, insignias `[data-confianza]`, aviso `[data-aviso="estimacion"]`, botón `#restablecer`, errores `#supuestos-errores`. Los grupos `meta`, `cache` y `referencia` están ocultos. Las tablas son de solo lectura.
- **API**: `GET /api/parametros` (devuelve la configuración completa)
- **Datos de prueba**: cambiar cualquier supuesto. Los ajustes se guardan en localStorage con la clave `importa-co:ajustes:v1`.
- **Cómo verificar**: `node --test pruebas/unit/parametros.test.js` ("aplicarAjustes: fuera de rango se ignora y reporta", "aplicarAjustes: ruta inexistente, grupo, meta y rutas peligrosas"). Manual: introducir un valor fuera de rango y comprobar que `#supuestos-errores` muestra `ruta: mensaje` y que el valor de `est.valores` no cambia (`onCambioSupuesto` en `web/app.js`).
- **Límites**: `compartido/parametros/` no usa `window`, `document`, `localStorage`, `process` ni `fetch`. `web/` lee la configuración solo por `/api/parametros`.
- **Dueño técnico**: ing-backend (motor), ing-frontend (panel)

### Calculadora manual

- **Carpeta**: `web/componentes/calculadora.js`; cálculo en `compartido/motor/costos.js`
- **Archivos clave**: `web/componentes/calculadora.js` (`crearCalculadora`), `compartido/motor/costos.js` (`calcularCosto`, `precioMinimoParaMargen`)
- **Acceso en la app**: `/` -> `section#calculadora` -> "Calculadora manual" (`#h-calc`). Campos: `#calc-precioUsd`, `#calc-cantidad`, `#calc-envioUsaUsd`, `#calc-pesoLb`, `#calc-largoIn`, `#calc-anchoIn`, `#calc-altoIn`, `#calc-precioVentaCop`, `#calc-canal`. Errores: `#calc-errores`. Resultado: `#calc-resultado` con `[data-campo="margenPct"]` o `[data-campo="precioMinimo"]`.
- **API**: ninguna. Usa la TRM de `/api/trm` y los supuestos de `/api/parametros`.
- **Datos de prueba**: precio 149.99 USD y peso 1 lb, sin precio de venta. El resultado debe ser el precio mínimo de venta.
- **Cómo verificar**: `node --test pruebas/unit/integracion-compartido.test.js` ("caso a mano (a): audifonos USD 149.99, exento, MeLi Clasica" y "caso a mano (b): consola USD 449 gravada"). Manual: con los datos de prueba, comprobar que aparece `[data-campo="precioMinimo"]`.
- **Límites**: `web/componentes/calculadora.js` importa `web/dom.js`, `web/componentes/ranking.js` y `/compartido/**`. No importa `fuentes/` ni `servidor/`.
- **Dueño técnico**: ing-frontend

### Cabecera de TRM y estado de fuentes

- **Carpeta**: `web/componentes/estado.js`; `servidor/rutas/trm.js`, `servidor/rutas/estado.js`
- **Archivos clave**: `web/componentes/estado.js` (`pintarTrm`, `pintarFuentes`, `pintarInsignia`), `servidor/rutas/estado.js` (`estado`)
- **Acceso en la app**: `/` -> `#trm` (valor en `.trm-valor[data-campo="trm"]`, fuente y fecha en `.trm-meta`). Estado de fuentes en `#fuentes li[data-fuente]` con clase `fuente-<estado>`. Insignia de ejemplo en `[data-origen="ejemplo"]` dentro de `#trm` o `#insignia-global`.
- **API**: `GET /api/trm` (503 `trm_no_disponible` si no hay datos) y `GET /api/estado` (estado por fuente: `ok`, `error`, `sin red`, `no configurada`, `sin consultar`)
- **Datos de prueba**: `IMPORTA_SIN_RED=1 npm start` muestra la TRM de `data/ejemplo/trm.json` y todas las fuentes en "sin red".
- **Cómo verificar**: `node --test pruebas/unit/rutas.test.js` ("/api/trm, /api/parametros" y "/api/estado marca no configuradas sin filtrar secretos"). Manual: con `IMPORTA_SIN_RED=1`, comprobar que `li[data-fuente]` muestra "sin red".
- **Límites**: `web/componentes/estado.js` importa `web/dom.js` y `/compartido/formato/`. No importa `fuentes/` ni `servidor/`.
- **Dueño técnico**: ing-frontend (UI), ing-api (rutas)

### Motor de costos

- **Carpeta**: `compartido/motor/`, `compartido/parametros/`, `compartido/categorias/`, `compartido/formato/`
- **Archivos clave**: `compartido/motor/costos.js` (`calcularCosto`, `precioMinimoParaMargen`), `compartido/motor/ranking.js` (ver Ranking), `compartido/parametros/parametros.js`, `compartido/categorias/categorias.js` (`estimarPeso`, `normalizarTitulo`), `compartido/formato/formato.js`
- **Acceso en la app**: no tiene pantalla propia. Lo usan el ranking (`[data-campo="margenPct"]`), el desglose `details[data-detalle] table.desglose` y la calculadora.
- **API**: ninguna. Son funciones puras.
- **Datos de prueba**: entradas de `pruebas/unit/costos.test.js` y de `integracion-compartido.test.js`.
- **Cómo verificar**: `node --test pruebas/unit/costos.test.js` ("CA4: la suma de las partes es exactamente el costo total en todos los canales", "B1: umbral de USD 200 con 199.99, 200 y 200.01", "precioMinimoParaMargen: el menor entero que cumple el margen objetivo en Wompi"). Aislamiento: `node --test pruebas/unit/limites.test.js` ("compartido/ solo importa compartido/ y no usa APIs de entorno") e `integracion-compartido.test.js` ("isomorfismo: sin APIs de Node ni del navegador en compartido/").
- **Límites**: solo importa `compartido/**`. Sin `node:*`, `fetch`, `window`, `document`, `localStorage` ni `process`. No muta argumentos y no lanza por entradas inválidas (R3).
- **Dueño técnico**: ing-backend

### Adaptadores de ofertas

- **Carpeta**: `fuentes/ofertas/`, `fuentes/comun/`, `fuentes/registro.js`
- **Archivos clave**: `fuentes/ofertas/slickdeals.js`, `dealnews.js`, `bestbuy.js`, `ebay.js`; `fuentes/comun/rss.js` (`parsearRss`), `fuentes/comun/normalizar.js` (`aOferta`), `fuentes/comun/dedupe.js` (`deduplicar`); `fuentes/registro.js` (`RUTAS_ADAPTADORES`)
- **Ids y variables**: `slickdeals` (siempre configurada), `dealnews`, `bestbuy` (`BESTBUY_API_KEY`), `ebay` (`EBAY_CLIENT_ID` y `EBAY_CLIENT_SECRET`). Todos con `ttlMin: 30`.
- **Acceso en la app**: sin pantalla propia. Las ofertas aparecen en `#ranking` con `[data-origen]` y `.fuente-nombre`; el estado por fuente, en `#fuentes`.
- **API**: `GET /api/ofertas` (campos `origen`, `fuentes[]`, `ofertas[]`)
- **Datos de prueba**: `pruebas/fixtures/ofertas/` (`slickdeals.xml`, `dealnews.xml`, `bestbuy.json`, `ebay.json`, `ebay-token.json`) con `fetch` falso. Sin red: `data/ejemplo/ofertas.json`.
- **Cómo verificar**: `node --test pruebas/unit/fuentes-ofertas.test.js` ("slickdeals: parsea el fixture RSS y descarta ítems sin precio", "bestbuy: sin clave lanza error controlado", "bestbuy: error HTTP lanza error sin filtrar la clave", "ebay: OAuth y búsqueda con el fixture, solo precios USD", "adaptadores cumplen la interfaz").
- **Límites**: solo pueden importar `compartido/**`, `fuentes/**`, `node:fs`, `node:path` y `node:crypto`. No importan `servidor/` ni `web/` (`limites.test.js`). Reciben `fetch` y `env` inyectados (R4, revisión manual). No devuelven datos de ejemplo (R5; `registro.test.js` "un adaptador que devuelve ejemplo se trata como error y no se cachea").
- **Dueño técnico**: ing-integraciones

### TRM

- **Carpeta**: `fuentes/trm/`
- **Archivos clave**: `fuentes/trm/datos-gov.js` (id `datos-gov`, `ttlMin: 360`, URL `https://www.datos.gov.co/resource/32sa-8pi3.json`)
- **Acceso en la app**: cabecera `#trm` (ver Cabecera de TRM)
- **API**: `GET /api/trm`
- **Datos de prueba**: `pruebas/fixtures/trm/` (`ok.json`, `sin-hasta.json`, `fuera-rango.json`); sin red, `data/ejemplo/trm.json`.
- **Cómo verificar**: `node --test pruebas/unit/fuentes-trm-ref.test.js` ("TRM: interfaz y respuesta válida", "TRM: sin vigenciahasta y sin token", "TRM: errores", "TRM: timeout por AbortController").
- **Límites**: como el resto de `fuentes/`. Sin token no se envía `X-App-Token`.
- **Dueño técnico**: ing-integraciones

### Referencia de MercadoLibre (fuente)

- **Carpeta**: `fuentes/referencia/`
- **Archivos clave**: `fuentes/referencia/mercadolibre.js` (id `mercadolibre`, `ttlMin: 1440`; consulta `https://api.mercadolibre.com/sites/MCO/search`; número de muestras `valores.referencia.muestrasMeli`, entre 1 y 50, por defecto 20)
- **Acceso en la app**: indirecto, mediante la UI de Referencia automática y manual
- **API**: `GET /api/referencia?q=<texto>` (`servidor/rutas/referencia.js`)
- **Datos de prueba**: `pruebas/fixtures/referencia/ok.json` y `vacio.json`; sin red, `data/ejemplo/referencia.json`.
- **Cómo verificar**: `node --test pruebas/unit/fuentes-trm-ref.test.js` ("Referencia: mediana, outliers, nuevos, muestras", "Referencia: sin token no envía Authorization; configurada permite intentar", "Referencia: 403 da mensaje claro; vacío y errores", "Referencia: q se sanea y escapa").
- **Límites**: como el resto de `fuentes/`.
- **Dueño técnico**: ing-integraciones

### Respaldo y caché

- **Carpeta**: `fuentes/registro.js`, `fuentes/comun/cache.js`, `servidor/contexto.js`, `data/ejemplo/`, `data/cache/` (generada al ejecutar; en `.gitignore`)
- **Archivos clave**: `fuentes/registro.js` (`obtenerConRespaldo`, `ejemploDe`, `ttlMsDe`, `claveCache`), `fuentes/comun/cache.js` (`crearCache`, TTL por defecto 30 min, memoria más archivo), `servidor/contexto.js` (`consultar`, timeout de 20 s)
- **Orden**: caché vigente -> adaptador (solo si está configurada y sin `IMPORTA_SIN_RED=1`) -> caché vencida con estado `error` -> ejemplo marcado con `origen: "ejemplo"`.
- **Acceso en la app**: sin pantalla. El estado se ve en `/api/estado` y el `origen` en cada respuesta de la API.
- **API**: no tiene ruta propia.
- **Datos de prueba**: `data/ejemplo/ofertas.json`, `trm.json` y `referencia.json`.
- **Cómo verificar**: `node --test pruebas/unit/registro.test.js` ("caché vigente: no llama al adaptador", "falla con caché vencida: devuelve caché real con estado error", "falla sin caché: cae a ejemplo marcado como ejemplo", "IMPORTA_SIN_RED=1: no llama al adaptador, estado sin red y ejemplo"). Y `node --test pruebas/unit/comun.test.js` ("cache: TTL en memoria y archivo, crea directorio").
- **Límites**: solo `fuentes/registro.js` decide el respaldo a ejemplo (R5). `servidor/` no importa adaptadores individuales.
- **Dueño técnico**: ing-integraciones (registro y caché), ing-api (contexto)

### Servidor de estáticos y API

- **Carpeta**: `servidor/`
- **Archivos clave**: `servidor/index.js` (`crearServidor`, `RUTAS_API`, arranque en `PORT`), `servidor/estatico.js` (`crearEstatico`, `resolverSeguro`, `TIPOS` como lista blanca, `CABECERAS_SEGURIDAD`), `servidor/respuestas.js`
- **Acceso**: `/` -> `web/index.html`; `/compartido/...` -> `compartido/`. Rutas API: `GET /api/ofertas`, `/api/trm`, `/api/estado`, `/api/referencia?q=`, `/api/parametros`. Otro método responde 405 y una ruta `/api` desconocida responde 404. Las cabeceras incluyen CSP, `nosniff` y `Referrer-Policy: no-referrer`.
- **Datos de prueba**: `IMPORTA_SIN_RED=1 npm start`.
- **Cómo verificar**: `node --test pruebas/unit/rutas.test.js` ("GET / devuelve 200 html con cabeceras de seguridad", "/compartido/*.js se sirve como text/javascript", "errores: 404 en /api desconocida y 405 en POST", "path traversal bloqueado", "extensiones fuera de la lista blanca -> 404"). Manual: `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/api/nada` -> `404`.
- **Límites**: `servidor/` no importa `web/` ni adaptadores individuales (`limites.test.js`). Solo usa `fuentes/registro.js` y `fuentes/comun/cache.js`.
- **Dueño técnico**: ing-api
