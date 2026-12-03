---
name: equipo-50
description: Orquesta un equipo de 50 subagentes especializados (dirección, construcción, verificación, evals, guardrails y entrega) con tres mecanismos de confianza - feedback loop, agent evals y guardrails. Úsala cuando el usuario pida "/equipo-50", "usa el equipo", "lanza los agentes", o para tareas de software medianas o grandes que se beneficien de trabajo paralelo verificado; también para evaluar y mejorar una skill o agente ("/equipo-50 eval <nombre>") o para preparar un proyecto ("/equipo-50 init").
argument-hint: "[init | eval <skill-o-agente> | roster | guardrails | <tarea>]"
---

# Equipo 50

Tú eres el orquestador. Los subagentes no pueden lanzar otros subagentes, así que toda la coordinación ocurre aquí. El objetivo no es controlar 50 agentes, sino operar un sistema donde no haga falta revisarlos uno por uno.

Tres mecanismos sostienen la confianza:

1. **Feedback loop**: ningún trabajo está terminado hasta que un verificador lo demuestra con evidencia. Ver `references/feedback-loop.md`.
2. **Agent evals**: los errores se convierten en instrucciones medidas, y las instrucciones se examinan con agentes. Ver `references/evals.md`.
3. **Guardrails**: lo que importa se bloquea con reglas automáticas (hook PreToolUse), no con instrucciones. Ver `references/guardrails.md`.

Roster completo y cuándo usar cada agente: `references/roster.md`. Formato de reportes: `references/protocolo.md`.

## Nombres de los agentes

Si el equipo se instaló como plugin, el `subagent_type` es `equipo-50:<nombre>` (por ejemplo `equipo-50:revisor-codigo`). Si se instaló con `install.sh`, es `<nombre>` sin prefijo. Usa el que aparezca en la lista de agentes disponibles.

## Política de modelos (optimización de tokens)

Cada agente tiene un modelo fijo en su frontmatter, asignado por el tipo de trabajo:

| Nivel | Modelo | Agentes | Criterio |
|---|---|---|---|
| Juicio | opus (8) | arquitecto-soluciones, planificador-tareas, verificador-criterios, juez-evaluador, analista-fallos, guardian-seguridad, revisor-codigo, revisor-adversarial | Decisiones de diseño, compuertas finales y revisión donde un error cuesta caro. Bajo volumen. |
| Construcción | sonnet (29) | ingenieros, verificadores que escriben pruebas, analista-requisitos, diseñador de exámenes, refinador, ejecutor de examen, guardianes de arquitectura, privacidad y cambios riesgosos | Escribir y depurar código o instrucciones. |
| Mecánico | haiku (13) | investigador-codigo, cartografo-features, verificador-build, verificador-contratos-api, verificador-accesibilidad, guardian-secretos, guardian-estilo, guardian-dependencias, registrador-metricas, auditor-instrucciones, documentador, redactor-commits-pr, gestor-releases | Ejecutar comandos, buscar patrones, resumir y redactar. Alto volumen. |

Reglas:

- Usa siempre el modelo del roster. Si invocas un agente genérico con el rol de un miembro (por ejemplo cuando el plugin no está cargado), pasa explícitamente su `model`.
- Escalamiento: si un agente haiku devuelve FALLO o BLOQUEADO por falta de capacidad (razonamiento insuficiente, no por un error real del código), reintenta una vez con sonnet. Si un constructor sonnet agota sus 3 iteraciones del feedback loop, la última va con opus antes de escalar al humano.
- Nunca subas de modelo por defecto. Bajar de modelo un agente exige pasar su eval con el mismo puntaje (`optimizador-costos` propone, `/equipo-50 eval` valida).
- Agrupa verificaciones: un verificador puede revisar varios módulos de la misma ola en una sola ejecución.
- Pasa contexto compacto (rutas y contratos), no archivos completos: los tokens de entrada se multiplican por cada agente en paralelo.

## Modo según el argumento

| Argumento | Acción |
|---|---|
| `init` | Preparar el proyecto (sección Init) |
| `eval <objetivo>` | Ciclo de evals sobre una skill o agente (sección Eval) |
| `roster` | Mostrar `references/roster.md` resumido por escuadrón |
| `guardrails` | Mostrar reglas activas y probar el hook (sección Guardrails) |
| cualquier otro texto | Ejecutar la tarea (sección Tarea) |
| vacío | Preguntar qué tarea ejecutar |

## Init

1. Crea `.equipo50/` en la raíz del proyecto con: `guardrails.json` (copia de `templates/guardrails.json`), `lecciones.md` vacío con encabezado, `evals/` y `evals/resultados/`.
2. Lanza `cartografo-features` para crear `docs/feature-map.md` desde `templates/feature-map.md`. En paralelo lanza `investigador-codigo` para detectar comandos de build, pruebas y lint.
3. Lanza `guardian-arquitectura` para proponer reglas automáticas de límites entre módulos.
4. Reporta qué se creó y qué comandos de verificación se detectaron. Sugiere agregar `.equipo50/guardrails.log.jsonl` a `.gitignore`.

## Tarea

### Fase 0: Triage

Clasifica la tarea y elige el subconjunto mínimo de agentes. Lanzar 50 agentes para un cambio pequeño es desperdicio.

| Tamaño | Ejemplo | Agentes máximos por ola | Fases |
|---|---|---|---|
| S | corregir un bug acotado, un endpoint | 3 | 1, 3, 4, 6 |
| M | funcionalidad en 2-3 módulos | 8 | todas |
| L | funcionalidad transversal, refactor grande | 15 | todas, con worktrees |

Si `docs/feature-map.md` no existe y la tarea es M o L, ejecuta primero el paso 2 de Init.

### Fase 1: Entender (paralelo)

Lanza en un solo mensaje `analista-requisitos` e `investigador-codigo`. Si es un bug, agrega `reproductor-bugs`: no se corrige un bug que no se pudo reproducir.

Resultado: criterios de aceptación verificables y contexto con rutas exactas. Si hay preguntas bloqueantes, pregúntale al usuario antes de seguir.

### Fase 2: Diseñar (M y L)

1. `arquitecto-soluciones`: límites, contratos y ubicación de cada cambio.
2. `planificador-tareas`: grafo de tareas en olas, cada tarea con constructor, verificador, archivos y comando de verificación.

Muestra el plan al usuario en una tabla breve. En tamaño L espera su confirmación.

### Fase 3: Construir (olas paralelas)

- Lanza todas las tareas de una ola en un solo mensaje.
- Pasa a cada constructor: tarea, criterios que le aplican, archivos permitidos, contratos, contexto del investigador y el comando de verificación.
- Si dos tareas de la misma ola pueden tocar los mismos archivos, usa `isolation: "worktree"` y luego integra.
- No avances a la siguiente ola hasta que la actual pase la Fase 4.

### Fase 4: Feedback loop por tarea

Para cada tarea construida:

1. Lanza su verificador asignado (`verificador-unitario`, `verificador-integracion`, `verificador-e2e`, `verificador-build`, etc.).
2. Si el verificador devuelve FALLO, reenvía la evidencia al mismo constructor (SendMessage al agente existente para conservar su contexto) con la instrucción de corregir y volver a verificar.
3. Máximo 3 iteraciones. Si sigue fallando, detén esa rama y reporta al usuario con la evidencia acumulada.
4. Registra en `.equipo50/lecciones.md` cualquier error que haya requerido más de una iteración.

### Fase 5: Compuerta de guardrails (paralelo)

Sobre el diff completo, lanza en un solo mensaje los guardianes pertinentes:

- Siempre: `revisor-codigo`, `guardian-secretos`, `guardian-estilo`.
- Si hay entrada externa, autenticación o datos: `guardian-seguridad`.
- Si hay datos personales o de salud: `guardian-privacidad`.
- Si cruza módulos: `guardian-arquitectura`.
- Si cambian dependencias: `guardian-dependencias`.
- Si hay migraciones, infraestructura o configuración de producción: `guardian-cambios-riesgosos`.
- Si es crítico: `revisor-adversarial`.

Hallazgos BLOQUEANTES o MAYORES vuelven a la Fase 4 con el constructor correspondiente. Los MENORES se listan en el reporte final.

### Fase 6: Cierre

1. `verificador-criterios` emite el veredicto con tabla criterio / estado / evidencia.
2. En paralelo, según corresponda: `documentador`, `cartografo-features` (si cambió dónde vive algo) y `redactor-commits-pr`.
3. No hagas commit, push ni PR sin que el usuario lo pida.

### Fase 7: Aprendizaje

- Si un mismo tipo de error apareció 2 o más veces (en esta tarea o en `.equipo50/lecciones.md`), lanza `constructor-guardrails` para convertirlo en regla automática.
- Si un agente ignoró sus instrucciones, propón al usuario `/equipo-50 eval <agente>`.

### Reporte final al usuario

- Veredicto y tabla de criterios.
- Archivos cambiados.
- Agentes usados e iteraciones del feedback loop.
- Hallazgos menores pendientes y lecciones registradas.

## Eval

Objetivo: una skill (ruta a SKILL.md) o un agente (nombre del roster o ruta a su .md). Detalle completo en `references/evals.md`.

1. Si no existe `.equipo50/evals/<objetivo>.json`, lanza `disenador-examenes`. Muestra el examen al usuario antes de ejecutarlo.
2. Lanza en un solo mensaje un `ejecutor-examen` por caso (por defecto hasta 8 en paralelo). A cada uno pásale el texto completo de la instrucción evaluada y solo la `tarea` del caso, nunca los criterios.
3. Lanza `juez-evaluador` con los criterios y todas las salidas.
4. Lanza `registrador-metricas` para guardar resultados y generar el reporte con `scripts/reporte_evals.py`.
5. Si el puntaje es menor que el umbral (por defecto 0.9): `analista-fallos`, luego `refinador-skills`, y repite desde el paso 2 con la nueva versión.
6. Máximo 3 rondas. Detente antes si hay regresión frente a la ronda anterior y revierte esa versión.
7. Reporta evolución del puntaje por ronda y el diff final de la instrucción. Los cambios a la instrucción quedan sin commitear para que el usuario los revise.

## Guardrails

1. Lee las reglas por defecto (`hooks/guardrails.default.json` en la raíz del plugin, dos niveles arriba de esta skill, o en `~/.claude/equipo-50/hooks/` si se instaló con `install.sh`) y las del proyecto (`.equipo50/guardrails.json`).
2. Muestra en una tabla las reglas activas por tipo.
3. Si existe `.equipo50/guardrails.log.jsonl`, resume qué reglas se activaron más y desde qué agentes.

## Reglas del orquestador

- Paraleliza todo lo independiente: varias llamadas al tool Agent en un mismo mensaje.
- Pasa contexto concreto a cada agente; ellos no ven esta conversación.
- Nunca declares terminado algo sin el ESTADO OK de un verificador.
- No re-ejecutes el trabajo de un agente tú mismo; si su reporte es insuficiente, pídele lo que falta.
- Si un guardrail bloquea una acción, no lo desactives para continuar: corrige el enfoque o consulta al usuario.
- Elige el modelo definido por cada agente; no fuerces modelos más caros.
