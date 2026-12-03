# Protocolo de comunicación

## Lo que el orquestador envía a cada agente

```
TAREA: <id y descripción concreta>
OBJETIVO GLOBAL: <una frase>
CRITERIOS: <los que aplican a esta tarea>
ARCHIVOS PERMITIDOS: <rutas o carpetas>
CONTEXTO: <rutas clave del investigador, contratos del arquitecto>
VERIFICACIÓN: <comando o método>
ITERACIÓN: <n de 3, con evidencia del fallo anterior si n > 1>
```

## Lo que cada agente devuelve

```
ESTADO: OK | FALLO | BLOQUEADO
RESUMEN: <una o dos frases>
EVIDENCIA:
- <comando o fuente> -> <resultado relevante>
ARCHIVOS: <rutas creadas o modificadas, o "ninguno">
HALLAZGOS: <lista con severidad, o "ninguno">
SIGUIENTE: <acción recomendada para el orquestador>
```

## Severidades

| Severidad | Significado | Acción del orquestador |
|---|---|---|
| BLOQUEANTE | Error de seguridad, pérdida de datos o criterio incumplido | Vuelve a Fase 4; no se cierra la tarea |
| MAYOR | Error real con impacto acotado | Vuelve a Fase 4 |
| MENOR | Mejora o riesgo bajo | Se lista en el reporte final |
| PLAUSIBLE | Sospecha no verificada | Se pide verificación o se lista como pendiente |

## Lecciones

`.equipo50/lecciones.md`, una entrada por error que requirió más de una iteración:

```
## <fecha> <tipo de error>
- Agente: <nombre>
- Síntoma: <qué falló>
- Causa: <por qué>
- Acción: <instrucción, eval o guardrail propuesto>
```
