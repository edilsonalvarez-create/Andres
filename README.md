# Equipo 50

Plugin de Claude Code con **50 subagentes especializados** y una skill orquestadora, basado en los tres mecanismos que permiten trabajar con decenas de agentes sin supervisar cada paso:

| Mecanismo | Qué resuelve | Implementación |
|---|---|---|
| **Feedback loop** | El humano deja de ser quien comprueba si funciona | Cada tarea tiene un verificador asignado; FALLO vuelve al constructor (máx. 3 iteraciones). Feature map para que los agentes encuentren y prueben cada funcionalidad |
| **Agent evals** | Instrucciones que se acumulan sin saber si funcionan | Agentes que diseñan exámenes, ejecutan en paralelo, califican y refinan skills hasta superar un umbral |
| **Guardrails** | Agentes que olvidan o se saltan reglas | Hook `PreToolUse` que bloquea comandos peligrosos, secretos y patrones prohibidos antes de ejecutarse |

## Instalación

### Opción A: como plugin (recomendada)

Dentro de Claude Code:

```
/plugin marketplace add edilsonalvarez-create/andres
```

```
/plugin install equipo-50@andres-agentes
```

Incluye skill, agentes y hooks. Por el namespace del plugin, la skill se invoca como `/equipo-50:equipo-50` y los agentes quedan como `equipo-50:<nombre>`. Con la opción B se invoca como `/equipo-50`.

### Opción B: copia directa

```bash
git clone https://github.com/edilsonalvarez-create/andres.git && cd andres
```

```bash
./install.sh
```

Para instalar solo en un proyecto:

```bash
./install.sh --proyecto /ruta/al/proyecto
```

## Uso

En los ejemplos se usa `/equipo-50`; si lo instalaste como plugin, usa `/equipo-50:equipo-50`. También se activa en lenguaje natural ("usa el equipo 50 para...").

| Comando | Qué hace |
|---|---|
| `/equipo-50 init` | Crea `.equipo50/` (guardrails del proyecto, evals, lecciones) y `docs/feature-map.md` |
| `/equipo-50 <tarea>` | Ejecuta la tarea: entender, diseñar, construir en olas paralelas, verificar, compuerta de guardrails, cierre |
| `/equipo-50 eval <skill-o-agente>` | Ciclo de evals: examen, ejecución paralela, juez, refinamiento (máx. 3 rondas) |
| `/equipo-50 roster` | Lista los 50 agentes |
| `/equipo-50 guardrails` | Muestra reglas activas y cuáles se han disparado |

El orquestador escala según el tamaño: una tarea pequeña usa 3 agentes; una grande, hasta 15 por ola. No se lanzan los 50 a la vez.

## El equipo

| Escuadrón | Agentes | Función |
|---|---|---|
| Dirección | 5 | Requisitos verificables, arquitectura, plan en olas, feature map, investigación de código |
| Construcción | 12 | Backend, frontend, API, base de datos, migraciones, integraciones, infraestructura, CI/CD, móvil, datos, automatización, refactor |
| Verificación | 10 | Unitarias, integración, e2e con navegador, reproducción de bugs, contratos, build, rendimiento, accesibilidad, regresión visual, criterios finales |
| Evals | 8 | Diseño de exámenes, ejecución, juez, análisis de fallos, refinado, curaduría, métricas, auditoría de cumplimiento |
| Guardrails | 10 | Seguridad, secretos, arquitectura, dependencias, privacidad, estilo, revisión, revisión adversarial, cambios riesgosos, constructor de reglas |
| Entrega | 5 | Documentación, commits y PRs, releases, incidentes, optimización de costos |

Detalle completo: [`roster.md`](plugins/equipo-50/skills/equipo-50/references/roster.md).

## Personalizar guardrails por proyecto

Crea `.equipo50/guardrails.json` en tu proyecto (lo hace `/equipo-50 init`):

```json
{
  "patrones_prohibidos": [
    {"id": "ejemplo-console-log", "activo": true},
    {"id": "sql-crudo", "archivos": ["src/*.ts"], "regex": "\\.query\\(`", "mensaje": "Usa el repositorio, no SQL crudo."}
  ],
  "desactivar": ["reset-hard"]
}
```

Ver [`guardrails.md`](plugins/equipo-50/skills/equipo-50/references/guardrails.md).

## Modificar el equipo

Los 50 agentes se generan desde una sola fuente:

```bash
python3 plugins/equipo-50/scripts/generar_agentes.py
```

Edita `ROSTER` en ese script (rol, modelo, herramientas, pasos) y regenera. El script valida que sean exactamente 50 y sin nombres duplicados.

## Pruebas

```bash
python3 -m unittest discover -s plugins/equipo-50/tests -v
```

```bash
claude plugin validate .
```

## Estructura

```
.claude-plugin/marketplace.json
plugins/equipo-50/
  .claude-plugin/plugin.json
  agents/                      50 subagentes (generados)
  hooks/                       guardrails.py, reglas por defecto, hooks.json
  scripts/generar_agentes.py   fuente única del roster
  skills/equipo-50/
    SKILL.md                   orquestador
    references/                feedback-loop, evals, guardrails, protocolo, roster
    templates/                 feature map, guardrails, examen de ejemplo
    scripts/reporte_evals.py   resumen y detección de regresiones
  tests/                       pruebas del hook
install.sh                     instalación sin plugins
```
