# Arquitectura de importa-co

App web que rankea ofertas de EE. UU. por margen de reventa en Colombia (vía casillero Miami). Node 22, sin dependencias de runtime, un solo proceso (`npm start`) que sirve API y frontend estático. Contratos exactos en `docs/contratos.md`.

## Estructura de carpetas (una funcionalidad por carpeta)

```
apps/importa-co/
  package.json                 scripts: start, test, e2e ("type": "module", sin dependencies)
  config/parametros.default.json   supuestos por defecto (valor, rango, fuente, confianza)
  compartido/                  ISOMÓRFICO: puro, sin node:*, sin fetch, sin DOM. Servido en /compartido/*
    motor/costos.js            calcularCosto, precioMinimoParaMargen
    motor/ranking.js           rankear, clasificarMargen
    parametros/parametros.js   resolverValores, aplicarAjustes
    categorias/categorias.js   estimarPeso, normalizarTitulo
    formato/formato.js         formatearCop, formatearUsd, formatearTrm, formatearPct
  fuentes/                     SOLO SERVIDOR. Un adaptador por archivo, interfaz común
    comun/http.js              obtenerConTiempo(url, {fetch, signal, timeoutMs, headers})
    comun/rss.js               parsearRss(xml) -> [{titulo, url, descripcion, publicadoEn, categoria}]
    comun/normalizar.js        aOferta(crudo, {fuente, origen, consultadoEn, categorias})
    comun/dedupe.js            deduplicar(ofertas), normalizarUrl
    comun/cache.js             crearCache({dir, ttlMs}) memoria + archivo data/cache/<clave>.json
    ofertas/slickdeals.js  ofertas/dealnews.js  ofertas/bestbuy.js  ofertas/ebay.js
    trm/datos-gov.js
    referencia/mercadolibre.js
    registro.js                lista de adaptadores + obtenerConRespaldo(adaptador, ctx)
  servidor/                    SOLO SERVIDOR. HTTP y enrutamiento, sin lógica de negocio
    index.js                   crearServidor({env, fetch}) y arranque en PORT (default 3000)
    estatico.js                sirve web/ en "/" y compartido/ en "/compartido/" (lista blanca de extensiones, sin path traversal)
    rutas/ofertas.js  rutas/trm.js  rutas/estado.js  rutas/referencia.js  rutas/parametros.js
  web/                         SOLO NAVEGADOR. ES modules vanilla
    index.html  estilos.css  app.js            app.js orquesta: carga API, aplica motor, pinta
    api/cliente.js             getOfertas, getTrm, getEstado, getReferencia, getParametros
    almacen/local.js           localStorage con try/catch (claves en contratos.md §7)
    componentes/ranking.js     tabla/tarjetas, filtro negativos, insignias origen
    componentes/supuestos.js   panel de parámetros editables (genera inputs desde config)
    componentes/calculadora.js calculadora manual (CA7)
    componentes/estado.js      cabecera TRM (valor, fuente, fecha) y estado de fuentes
  data/ejemplo/                ofertas.json, trm.json, referencia.json (marcados origen "ejemplo")
  data/cache/                  generado en ejecución; en .gitignore
  pruebas/unit/*.test.js       node --test (motor, parámetros, categorías, formato, dedupe, rss, adaptadores con fetch falso, rutas)
  pruebas/fixtures/            XML/JSON de muestra de cada fuente (sin red)
  pruebas/e2e/*.e2e.js         Playwright vía require('playwright'), runner propio pruebas/e2e/correr.js
  docs/
```

## Límites y reglas de dependencia (verificables)

| Módulo | Puede importar | NO puede importar |
|---|---|---|
| compartido/** | solo compartido/** | `node:*`, fuentes/, servidor/, web/; no usa `fetch`, `window`, `document`, `localStorage`, `process` |
| fuentes/** | compartido/**, fuentes/**, `node:fs`, `node:path`, `node:crypto` | servidor/, web/ |
| servidor/** | fuentes/registro.js, fuentes/comun/cache.js, compartido/**, `node:*` | web/ (solo lo sirve como archivos), adaptadores individuales directamente |
| web/** | compartido/** (por URL `/compartido/...`), web/** | fuentes/, servidor/, `node:*` |
| pruebas/** | todo | — |

Reglas adicionales:
- R1 Ninguna dependencia en `dependencies`/`devDependencies` de package.json. Verificación: `node -e "const p=require('./package.json');process.exit(Object.keys({...p.dependencies,...p.devDependencies}).length)"`.
- R2 Imports relativos con extensión `.js`. En web/ los imports de compartido usan ruta absoluta `/compartido/...`.
- R3 Las funciones de compartido/ son puras: misma entrada, misma salida; no mutan argumentos; no lanzan por entrada inválida (devuelven `errores`).
- R4 Los adaptadores reciben `fetch` y `env` inyectados (nunca leen `process.env` ni el `fetch` global directamente) para probar sin red.
- R5 Solo `fuentes/registro.js` decide el respaldo a ejemplo; los adaptadores nunca devuelven datos de ejemplo.
- R6 Toda oferta/TRM/referencia lleva `origen`, `fuente`, `url`, `consultadoEn`. `origen:"ejemplo"` solo proviene de data/ejemplo/.
- R7 Secretos solo por variables de entorno; nunca se registran en logs ni salen en `/api/estado` (solo "configurada"/"no configurada").
- Verificación automática sugerida (guardian-arquitectura): prueba `pruebas/unit/limites.test.js` que recorre archivos con `node:fs` y falla si encuentra un import prohibido según la tabla (regex sobre `from '...'` e `import('...')`).

## Flujo de datos

1. Navegador carga `/` -> `web/index.html` -> `web/app.js`.
2. `app.js` pide en paralelo `/api/parametros`, `/api/trm`, `/api/ofertas`, `/api/estado`.
3. Servidor: ruta -> `registro.obtenerConRespaldo(adaptador)`:
   caché vigente (memoria, luego archivo) -> si no, `adaptador.obtener(ctx)` -> si falla, está no configurado o `IMPORTA_SIN_RED=1`, carga `data/ejemplo/*.json` con `origen:"ejemplo"`.
   Ofertas: unión de fuentes -> `normalizar.aOferta` (estima peso con `compartido/categorias`) -> `dedupe.deduplicar`.
4. Navegador: `parametros.aplicarAjustes(config, ajustesLocalStorage)` -> `valores`.
   Por oferta: precio de referencia = manual (localStorage) ?? `/api/referencia?q=` (bajo demanda, botón "buscar referencia") ?? null.
   `costos.calcularCosto(entrada, valores)` -> desglose; `ranking.rankear(filas, opciones)` -> pinta.
5. Al editar un supuesto o un peso: guarda en localStorage y recalcula en memoria (sin red, sin recargar).

## Modo sin red y pruebas (CA10)

- `IMPORTA_SIN_RED=1`: registro no llama adaptadores; todo sale de data/ejemplo con `origen:"ejemplo"`. `npm run e2e` arranca el servidor así en un puerto libre (`PORT=0`, el proceso imprime `ESCUCHANDO <puerto>`).
- Pruebas unitarias de adaptadores usan fixtures + `fetch` falso. Ninguna prueba toca la red.

## Módulos para construcción paralela (sin solapamiento de archivos)

| # | Módulo / archivos exclusivos | Constructor | Verificador | Depende de |
|---|---|---|---|---|
| M1 | compartido/motor/costos.js, pruebas/unit/costos.test.js | ing-backend | verificador-unitario | contratos §1, config |
| M2 | compartido/motor/ranking.js, compartido/formato/formato.js, pruebas/unit/{ranking,formato}.test.js | ing-backend | verificador-unitario | contratos §1 |
| M3 | compartido/parametros/, compartido/categorias/, pruebas/unit/{parametros,categorias}.test.js | ing-backend | verificador-unitario | config |
| M4 | fuentes/comun/**, fuentes/registro.js, data/ejemplo/**, pruebas/unit/{comun,registro}.test.js | ing-integraciones | verificador-integracion | contratos §3-4 |
| M5 | fuentes/ofertas/**, pruebas/fixtures/ofertas/**, pruebas/unit/fuentes-ofertas.test.js | ing-integraciones | verificador-unitario | M4 (interfaz) |
| M6 | fuentes/trm/**, fuentes/referencia/**, pruebas/fixtures/{trm,referencia}/**, pruebas/unit/fuentes-trm-ref.test.js | ing-integraciones | verificador-unitario | M4 (interfaz) |
| M7 | servidor/**, package.json, .gitignore, pruebas/unit/{rutas,limites}.test.js | ing-api | verificador-contratos-api | M4 |
| M8 | web/** | ing-frontend | verificador-accesibilidad | M1-M3 (contratos) |
| M9 | pruebas/e2e/** | ing-automatizacion | verificador-e2e | M7, M8 |

M1-M6 pueden iniciar en paralelo contra los contratos; M7 y M8 en paralelo después; M9 al final. Cierre: revisor-codigo, guardian-seguridad (SSRF/path traversal en estatico.js y referencia), guardian-secretos, verificador-criterios.

## Decisiones de diseño a confirmar

- D1 Base de la exención USD 200 = `precioUsd × cantidad` (valor FOB de la mercancía, sin sales tax ni envío doméstico). Exento si `fobUsd <= umbral` (200 exacto exento; 200.01 gravado).
- D2 Todos los pagos en USD (compra, flete, impuestos de courier) se convierten con `trmCompra = trm × (1 + spreadTarjetaPct/100)`.
- D3 Retenciones (retefuente, ReteICA) se tratan como costo por defecto aunque sean anticipos recuperables; se pueden desactivar.
- D4 No se modela IVA descontable de la importación para responsables de IVA (simplificación; advertencia en UI).
