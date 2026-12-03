# Mecanismo 3: Guardrails

Las skills dicen cómo hacer las cosas; los agentes pueden olvidarlas o interpretarlas mal. Los guardrails impiden hacerlo mal, sin depender de que el agente obedezca.

## Capas

| Capa | Momento | Implementación |
|---|---|---|
| Hook del agente | Antes de ejecutar cada Bash, Write o Edit | `hooks/guardrails.py` (PreToolUse, exit 2 bloquea) |
| Lint y reglas de arquitectura | Al verificar | eslint, ruff, dependency-cruiser, import-linter |
| Pre-commit | Al commitear | hooks de git del proyecto |
| CI | Al integrar | checks obligatorios |

Regla general: aplica la capa más temprana posible.

## Reglas por defecto del hook

- **Comandos**: push forzado, `--no-verify`, borrado recursivo de raíz o home, `git reset --hard`, `DROP`/`TRUNCATE`, `curl | sh`, `chmod 777`.
- **Archivos protegidos**: `.env*` (excepto `.example`, `.sample`, `.template`), llaves privadas, lockfiles.
- **Contenido**: llaves de AWS, llaves privadas, tokens de GitHub, Slack y proveedores de IA, secretos literales en código (excepto pruebas, fixtures, mocks y Markdown).
- **Patrones prohibidos** (desactivados por defecto, ejemplos): `useEffect` en React, `console.log`, `print` en Python.

Archivo de reglas por defecto: `hooks/guardrails.default.json` dentro del plugin (o `~/.claude/equipo-50/hooks/` si se instaló con `install.sh`).

## Personalizar por proyecto

`.equipo50/guardrails.json` en la raíz del proyecto:

```json
{
  "patrones_prohibidos": [
    {"id": "ejemplo-useeffect", "activo": true},
    {"id": "sql-crudo", "archivos": ["src/**/*.ts"], "regex": "\\.query\\(`", "mensaje": "Usa el repositorio, no SQL crudo."}
  ],
  "archivos_protegidos": [
    {"id": "core-congelado", "glob": ["src/core/**"], "excepto": [], "mensaje": "src/core está congelado. Pide aprobación."}
  ],
  "desactivar": ["reset-hard"]
}
```

- Una regla con el mismo `id` que una por defecto la sobrescribe campo a campo.
- Un `id` nuevo se agrega.
- `desactivar` apaga reglas por `id`.

Cada bloqueo queda registrado en `.equipo50/guardrails.log.jsonl` (solo si existe `.equipo50/`). Ese registro alimenta a `constructor-guardrails` y `auditor-instrucciones`.

## Arquitectura orientada a agentes

Los agentes buscan el camino más corto. La arquitectura debe hacer que ese camino sea el correcto:

- Cada funcionalidad en su propia carpeta con casi todo su código (UI, lógica, datos, pruebas).
- Reglas automáticas que impiden importar entre funcionalidades que deben estar separadas.
- El feature map apunta a esas carpetas, así el agente sabe exactamente dónde trabajar.

`arquitecto-soluciones` define los límites, `guardian-arquitectura` los convierte en reglas ejecutables e `ing-refactor` migra el código existente.

## De hallazgo a regla

Cuando un revisor encuentra el mismo problema dos veces, `constructor-guardrails` lo convierte en regla y la prueba con un ejemplo que debe bloquear y otro que debe pasar.
