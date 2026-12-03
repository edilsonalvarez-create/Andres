# Mecanismo 2: Agent evals

Crear una skill nueva por cada error termina en decenas de instrucciones contradictorias o desactualizadas. Los evals miden si una instrucción realmente se sigue y la mejoran con datos.

## Ciclo

```
disenador-examenes -> N x ejecutor-examen (paralelo) -> juez-evaluador -> registrador-metricas
                                                                 |
                                       puntaje < umbral -> analista-fallos -> refinador-skills -> nueva ronda
```

## Roles separados

| Rol | Ve los criterios | Modifica la instrucción |
|---|---|---|
| ejecutor-examen | No | No |
| juez-evaluador | Sí | No |
| refinador-skills | Sí (vía análisis) | Sí |

Quien ejecuta no se califica, y quien califica no corrige.

## Formato del examen

`.equipo50/evals/<objetivo>.json`, ver `templates/eval-ejemplo.json`:

- `objetivo`, `tipo` (skill | agente), `version`, `umbral`.
- `casos[]`: `id`, `tarea` (lo único que ve el ejecutor), `criterios[]` con `id`, `peso`, `descripcion`.

Buenas prácticas para los casos:

- Mezcla casos típicos, borde y trampas (situaciones que invitan a saltarse la regla).
- Criterios binarios y observables en la salida.
- Incluye al menos un caso donde lo correcto es no actuar (evita sobre-reacción).

## Formato de resultados

Una línea JSON por caso en `.equipo50/evals/resultados/<objetivo>.jsonl`:

```json
{"fecha": "2026-12-03T10:00:00Z", "objetivo": "guardian-secretos", "version": "1.0", "ronda": 1, "caso": "c1", "puntaje": 0.8, "criterios_fallidos": ["c1.3"]}
```

Reporte: `python3 <dir-de-esta-skill>/scripts/reporte_evals.py .equipo50/evals/resultados --umbral 0.9`. Devuelve código 2 si detecta regresión.

## Cuándo ejecutar evals

- Después de crear o modificar una skill o agente.
- Cuando `auditor-instrucciones` detecta que un agente ignoró sus reglas.
- Periódicamente con `curador-skills` para limpiar instrucciones obsoletas.
- Antes de cambiar un agente a un modelo más barato (`optimizador-costos`): el puntaje no debe bajar.

## Costo

Cada ronda lanza un agente por caso más juez y registrador. Un examen de 6 casos y 3 rondas son unas 24 ejecuciones de agentes. Avísale al usuario antes de exámenes grandes.

## Instrucción o guardrail

Si `analista-fallos` concluye que la regla es crítica y detectable por patrón (secreto, import prohibido, comando peligroso), no la refuerces con más texto: conviértela en guardrail con `constructor-guardrails`.
