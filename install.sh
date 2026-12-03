#!/usr/bin/env bash
# Instalación sin sistema de plugins: copia skill, agentes y hook a ~/.claude.
# Uso: ./install.sh [--proyecto RUTA]  (con --proyecto instala en RUTA/.claude)
set -euo pipefail

ORIGEN="$(cd "$(dirname "$0")/plugins/equipo-50" && pwd)"
DESTINO="${HOME}/.claude"
if [[ "${1:-}" == "--proyecto" ]]; then
  DESTINO="$(cd "${2:?Falta la ruta del proyecto}" && pwd)/.claude"
fi

mkdir -p "$DESTINO/skills" "$DESTINO/agents" "$DESTINO/equipo-50/hooks"
rm -rf "$DESTINO/skills/equipo-50"
cp -R "$ORIGEN/skills/equipo-50" "$DESTINO/skills/equipo-50"
cp "$ORIGEN"/agents/*.md "$DESTINO/agents/"
cp "$ORIGEN/hooks/guardrails.py" "$ORIGEN/hooks/guardrails.default.json" "$DESTINO/equipo-50/hooks/"

python3 - "$DESTINO" <<'PY'
import json, sys
from pathlib import Path

destino = Path(sys.argv[1])
ajustes = destino / "settings.json"
datos = json.loads(ajustes.read_text()) if ajustes.is_file() else {}
comando = f'python3 "{destino}/equipo-50/hooks/guardrails.py"'
pre = datos.setdefault("hooks", {}).setdefault("PreToolUse", [])
pre[:] = [g for g in pre if not any("equipo-50/hooks/guardrails.py" in h.get("command", "") for h in g.get("hooks", []))]
pre.append({
    "matcher": "Bash|Write|Edit|MultiEdit|NotebookEdit",
    "hooks": [{"type": "command", "command": comando, "timeout": 10}],
})
ajustes.write_text(json.dumps(datos, indent=2, ensure_ascii=False) + "\n")
print(f"Hook registrado en {ajustes}")
PY

echo "Instalado en $DESTINO: skill equipo-50, $(ls "$ORIGEN"/agents/*.md | wc -l | tr -d ' ') agentes y guardrails."
echo "Reinicia Claude Code y ejecuta: /equipo-50 init"
