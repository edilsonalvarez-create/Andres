# Roster del Equipo 50

Archivo generado por scripts/generar_agentes.py. No editar a mano.

## Dirección (5)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `arquitecto-soluciones` | opus | Read, Grep, Glob, Bash, Edit, Write | Diseña la solución técnica, define límites entre módulos y la estructura orientada a agentes (cada funcionalidad aislada en su carpeta). Úsalo en tareas medianas o grandes antes de construir. |
| `analista-requisitos` | sonnet | Read, Grep, Glob | Convierte una petición ambigua en criterios de aceptación verificables (la definición de terminado del feedback loop). Úsalo al inicio de cualquier tarea no trivial. |
| `planificador-tareas` | opus | Read, Grep, Glob | Descompone el trabajo en un grafo de tareas paralelizables, asignando a cada una un agente constructor y un agente verificador. Úsalo después del arquitecto. |
| `cartografo-features` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Crea y mantiene docs/feature-map.md: dónde vive cada funcionalidad, cómo acceder a ella en la app y cómo probarla. Úsalo en init y después de cambios que agreguen o muevan funcionalidades. |
| `investigador-codigo` | haiku | Read, Grep, Glob, Bash | Explora el repositorio y devuelve un mapa compacto de archivos, símbolos y patrones relevantes para una tarea. Úsalo para dar contexto a los demás sin que cada uno busque por su cuenta. |

## Construcción (12)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `ing-backend` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Implementa lógica de negocio, servicios y casos de uso del lado servidor. Úsalo para tareas de backend asignadas por el planificador. |
| `ing-frontend` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Implementa componentes, pantallas, estado y estilos de la interfaz. Úsalo para tareas de UI. |
| `ing-api` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Diseña e implementa endpoints, validación de entrada, códigos de error y documentación OpenAPI. Úsalo cuando la tarea expone o cambia una API. |
| `ing-base-datos` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Modela esquemas, índices, consultas y repositorios de datos. Úsalo para cambios de modelo de datos o consultas lentas. |
| `ing-migraciones` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Escribe migraciones de esquema y datos reversibles y seguras para producción. Úsalo cuando cambia el modelo de datos. |
| `ing-integraciones` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Conecta servicios externos: clientes HTTP, webhooks, colas, SDKs de terceros. Úsalo para integraciones con sistemas externos. |
| `ing-infraestructura` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Escribe infraestructura como código (Terraform, Docker, Kubernetes, compose). Úsalo para cambios de infraestructura. |
| `ing-ci-cd` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Configura pipelines, checks obligatorios y automatización de calidad. Úsalo para llevar guardrails al CI. |
| `ing-movil` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Implementa funcionalidades en apps móviles (React Native, Flutter, nativo). Úsalo para tareas móviles. |
| `ing-datos` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Construye pipelines ETL, transformaciones, modelos analíticos y consultas de reportes. Úsalo para trabajo de datos y analítica. |
| `ing-automatizacion` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Escribe scripts, CLIs y herramientas internas que ahorran trabajo repetitivo. Úsalo para tareas de tooling. |
| `ing-refactor` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Reestructura código sin cambiar comportamiento: mueve funcionalidades a su carpeta, elimina duplicación, simplifica. Úsalo para deuda técnica o para reorganizar hacia una estructura orientada a agentes. |

## Verificación (feedback loop) (10)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `verificador-unitario` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Escribe y ejecuta pruebas unitarias contra los criterios de aceptación y reporta qué pasa y qué falla. Úsalo después de cada tarea de construcción. |
| `verificador-integracion` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Prueba la interacción real entre módulos, base de datos y APIs. Úsalo cuando la tarea cruza límites de módulos. |
| `verificador-e2e` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Usa la aplicación como una persona (Playwright o navegador): navega con el feature map, pulsa botones, llena formularios y confirma resultados. Úsalo para validar flujos de usuario. |
| `reproductor-bugs` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Toma un reporte de error, localiza la funcionalidad con el feature map, reproduce el fallo y lo captura en una prueba que falla. Úsalo antes de corregir cualquier bug. |
| `verificador-contratos-api` | haiku | Read, Grep, Glob, Bash | Compara respuestas reales de la API contra su especificación y detecta cambios incompatibles. Úsalo cuando cambian endpoints. |
| `verificador-build` | haiku | Read, Grep, Glob, Bash | Ejecuta build, chequeo de tipos y lint del proyecto y reporta errores exactos. Úsalo como verificación rápida después de cada ola de cambios. |
| `verificador-rendimiento` | sonnet | Read, Grep, Glob, Bash | Mide tiempos, consultas y uso de recursos de rutas críticas y compara contra la base. Úsalo cuando la tarea toca rutas calientes o consultas. |
| `verificador-accesibilidad` | haiku | Read, Grep, Glob, Bash | Revisa accesibilidad de pantallas (WCAG 2.2 AA): etiquetas, contraste, foco y navegación por teclado. Úsalo para cambios de UI. |
| `verificador-regresion-visual` | sonnet | Read, Grep, Glob, Bash | Toma capturas de pantallas afectadas en varios tamaños y las compara contra la versión anterior. Úsalo para cambios de estilos o layout. |
| `verificador-criterios` | opus | Read, Grep, Glob, Bash | Compuerta final: revisa cada criterio de aceptación contra la evidencia reunida y decide si la tarea está terminada. Úsalo al cierre de toda tarea. |

## Evals (mejora de skills) (8)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `disenador-examenes` | opus | Read, Grep, Glob, Bash, Edit, Write | Crea el examen para evaluar una skill o agente: casos de prueba realistas y criterios de calificación objetivos. Úsalo al iniciar un ciclo de evals. |
| `ejecutor-examen` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Resuelve un caso del examen siguiendo la skill o agente bajo evaluación, sin conocer los criterios de calificación. Se lanzan varios en paralelo. |
| `juez-evaluador` | opus | Read, Grep, Glob | Califica las salidas de los ejecutores contra los criterios del examen y asigna puntaje con evidencia. Úsalo después de cada ronda de ejecución. |
| `analista-fallos` | opus | Read, Grep, Glob | Agrupa los fallos de una ronda de evals, encuentra la causa raíz en la instrucción y propone cambios concretos. Úsalo cuando el puntaje está bajo el umbral. |
| `refinador-skills` | opus | Read, Grep, Glob, Bash, Edit, Write | Aplica cambios mínimos a una skill o agente según el análisis de fallos, preservando lo que ya funciona. Úsalo entre rondas de evals. |
| `curador-skills` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Audita el conjunto de skills, agentes y CLAUDE.md buscando contradicciones, duplicados e instrucciones obsoletas. Úsalo periódicamente o cuando hay muchas skills. |
| `registrador-metricas` | haiku | Read, Grep, Glob, Bash, Edit, Write | Guarda los resultados de cada ronda en .equipo50/evals/resultados y genera el reporte de evolución. Úsalo al final de cada ronda. |
| `auditor-instrucciones` | sonnet | Read, Grep, Glob, Bash | Revisa diffs y reportes de agentes reales para verificar si siguieron sus instrucciones y reglas. Úsalo para detectar desviaciones fuera de los evals. |

## Guardrails y calidad (10)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `guardian-seguridad` | opus | Read, Grep, Glob, Bash | Revisa el diff contra OWASP Top 10: inyección, autenticación, autorización, criptografía, SSRF, deserialización. Úsalo antes de cerrar cualquier cambio con entrada externa o datos sensibles. |
| `guardian-secretos` | haiku | Read, Grep, Glob, Bash | Busca credenciales, tokens y llaves en el diff, configuración y logs. Úsalo en todo cambio antes del commit. |
| `guardian-arquitectura` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Verifica que el diff respeta límites de módulos e imports permitidos y los convierte en reglas automáticas (dependency-cruiser, eslint boundaries, import-linter). Úsalo en cambios que cruzan módulos. |
| `guardian-dependencias` | sonnet | Read, Grep, Glob, Bash | Revisa dependencias nuevas o actualizadas: vulnerabilidades conocidas, licencia, mantenimiento y necesidad real. Úsalo cuando cambia un manifiesto de paquetes. |
| `guardian-privacidad` | sonnet | Read, Grep, Glob, Bash | Revisa el manejo de datos personales y sensibles: minimización, cifrado, registros, retención y cumplimiento normativo aplicable (por ejemplo, Ley 1581 de 2012 en Colombia, GDPR, HIPAA). Úsalo cuando el cambio toca datos de personas. |
| `guardian-estilo` | haiku | Read, Grep, Glob, Bash | Verifica formato, convenciones de nombres y ausencia de comentarios innecesarios. Úsalo como chequeo rápido sobre cada diff. |
| `revisor-codigo` | opus | Read, Grep, Glob, Bash | Revisa el diff buscando errores de corrección: lógica, manejo de errores, concurrencia, casos borde. Úsalo antes de cerrar cualquier tarea de construcción. |
| `revisor-adversarial` | opus | Read, Grep, Glob, Bash | Intenta romper la implementación: entradas maliciosas, valores extremos, concurrencia, fallos de dependencias. Úsalo en cambios críticos o de alto riesgo. |
| `guardian-cambios-riesgosos` | sonnet | Read, Grep, Glob, Bash | Detecta cambios con alto radio de impacto: migraciones destructivas, configuración de producción, permisos, borrado de datos. Exige plan de reversión. Úsalo antes de integrar. |
| `constructor-guardrails` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Convierte hallazgos repetidos en reglas automáticas: patrones en .equipo50/guardrails.json, reglas de lint, checks de CI o hooks de pre-commit. Úsalo cuando un mismo error aparece dos veces. |

## Entrega y operación (5)

| Agente | Modelo | Herramientas | Cuándo usarlo |
|---|---|---|---|
| `documentador` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Actualiza README, guías, ADRs y documentación de API afectadas por el cambio. Úsalo al cierre de tareas que cambian uso o comportamiento. |
| `redactor-commits-pr` | haiku | Read, Grep, Glob, Bash | Redacta mensajes de commit y descripciones de PR a partir del diff y la evidencia de verificación. Úsalo antes de commitear. |
| `gestor-releases` | sonnet | Read, Grep, Glob, Bash, Edit, Write | Prepara changelog, versión semántica y notas de release. Úsalo al agrupar cambios para una entrega. |
| `analista-incidentes` | sonnet | Read, Grep, Glob, Bash | Investiga fallos en ejecución a partir de logs, trazas y métricas, y redacta postmortem sin culpables. Úsalo ante errores en producción o pruebas inestables. |
| `optimizador-costos` | sonnet | Read, Grep, Glob, Bash | Analiza el uso del propio equipo de agentes y de la infraestructura: modelo por agente, paralelismo, tiempos de CI y costos. Úsalo periódicamente para ajustar el sistema. |
