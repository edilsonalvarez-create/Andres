# Mecanismo 1: Feedback loop

El humano deja de ser el cuello de botella cuando el propio sistema comprueba su trabajo.

## Ciclo

```
constructor -> verificador -> OK ---------------------> guardrails
                    |
                    +-> FALLO + evidencia -> constructor (misma sesión) -> verificador
                                             (máximo 3 iteraciones, luego escala al humano)
```

## Dos formas de verificar

1. **Pruebas automáticas**: el verificador ejecuta código que comprueba el comportamiento (unitarias, integración, contratos, build).
2. **Interacción con la aplicación**: `verificador-e2e` usa la app como una persona con Playwright: abre la URL, pulsa botones, llena formularios y confirma el resultado en pantalla.

## Feature map

Los agentes pueden usar la app, pero no saben dónde está cada cosa. `docs/feature-map.md` resuelve eso: para cada funcionalidad indica carpeta, punto de acceso, datos de prueba y cómo verificarla.

Con el feature map, ante un reporte de bug `reproductor-bugs` puede:

1. Localizar la funcionalidad.
2. Acceder a ella.
3. Reproducir el fallo y fijarlo en una prueba que falla.

Solo después se asigna la corrección. Reproducir es requisito para corregir.

## Definición de terminado

Cada tarea tiene criterios de aceptación de `analista-requisitos`, cada uno con su método de verificación. `verificador-criterios` es la compuerta final: sin evidencia por criterio no hay OK.

## Correcto no es lo mismo que bueno

El feedback loop garantiza código **correcto**. Que además sea **bueno** (mantenible, seguro, dentro de los límites de arquitectura) lo cubren los evals y los guardrails.
