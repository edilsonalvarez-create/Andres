# Lecciones del Equipo 50

## 2026-12-03 Colisión de rutas entre frontend y API (importa-co)
- Agente: ing-frontend
- Síntoma: la página quedaba vacía; web/api/cliente.js respondía 404.
- Causa: el servidor enruta todo /api/* y el constructor probó contra un servidor temporal propio.
- Acción: guardrail `importa-web-api` en .equipo50/guardrails.json. Regla de proceso: los constructores de UI verifican contra el servidor real.

## 2026-12-03 Contratos y arquitectura contradictorios (modo sin red)
- Agente: arquitecto-soluciones
- Síntoma: con IMPORTA_SIN_RED=1 se servían datos reales de caché.
- Causa: contratos §3 ponía la caché vigente primero; arquitectura exigía solo datos de ejemplo.
- Acción: revisor-codigo debe contrastar contratos.md contra arquitectura.md en cada compuerta.

## 2026-12-03 Extracción de precio ingenua en feeds
- Agente: ing-integraciones
- Síntoma: "Save $50 ... $279.99" producía precio 50 y un margen falso al tope del ranking.
- Causa: se tomaba el primer monto en dólares.
- Acción: pruebas de regresión con títulos con descuento, tarjeta regalo y "N for $X". Candidato a eval del agente ing-integraciones.

## 2026-12-03 Falso negativo por estado obsoleto tras reinicio
- Agente: cartografo-features (haiku)
- Síntoma: reportó que pruebas/e2e no existía cuando sí existía.
- Causa: lectura previa al reinicio del worker por límite de uso.
- Acción: tras reanudar un agente, pedir que vuelva a listar archivos antes de concluir ausencia.

## 2026-12-03 Prueba de concurrencia intermitente
- Agente: ing-api
- Síntoma: 2 fetch a una fuente caída en 50 GET concurrentes (4 de 6 corridas).
- Causa: el single-flight liberaba la clave antes de que llegaran las peticiones siguientes.
- Acción: memo de 5 s de resultados recientes; verificar pruebas concurrentes con 20 corridas seguidas.

## 2026-12-04 Texto "null" visible en la tienda (importa-co)
- Agente: ing-frontend (orquestador)
- Síntoma: la vista de búsqueda mostraba la palabra "null" sobre los filtros.
- Causa: `Element.replaceChildren` convierte null en texto; el helper `h()` sí los filtra, pero las llamadas directas no.
- Acción: usar siempre `poner()` (filtra null/undefined/false) y e2e que falla si aparece "null" o "undefined" en una vista.

## 2026-12-04 Datos de una cotización anterior mezclados con un producto nuevo
- Agente: ing-frontend (orquestador); detectado por revisor-codigo y revisor CX.
- Síntoma: "Buscar en EE. UU." llenaba el nombre nuevo pero dejaba link, precio y foto del producto anterior.
- Acción: `limpiarCotizador()` al entrar al cotizador desde la tienda; e2e de regresión.
