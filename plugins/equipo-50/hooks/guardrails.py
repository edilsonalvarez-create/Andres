#!/usr/bin/env python3
"""Hook PreToolUse del Equipo 50.

Lee el evento de Claude Code por stdin y bloquea (exit 2) las acciones que
violan las reglas. Las reglas por defecto están en guardrails.default.json y
cada proyecto puede extenderlas o sobrescribirlas en .equipo50/guardrails.json.
"""
import json
import os
import re
import sys
from datetime import datetime, timezone
from fnmatch import fnmatch
from pathlib import Path

LISTAS = ("bash_bloqueado", "archivos_protegidos", "contenido_bloqueado", "patrones_prohibidos")
DEFAULT = Path(__file__).with_name("guardrails.default.json")


def raiz_proyecto(evento: dict) -> Path:
    return Path(os.environ.get("CLAUDE_PROJECT_DIR") or evento.get("cwd") or os.getcwd())


def cargar_reglas(raiz: Path) -> dict:
    reglas = json.loads(DEFAULT.read_text(encoding="utf-8"))
    local = raiz / ".equipo50" / "guardrails.json"
    if local.is_file():
        extra = json.loads(local.read_text(encoding="utf-8"))
        for clave in LISTAS:
            por_id = {r["id"]: r for r in reglas.get(clave, [])}
            for r in extra.get(clave, []):
                por_id[r["id"]] = {**por_id.get(r["id"], {}), **r}
            reglas[clave] = list(por_id.values())
        reglas["desactivar"] = sorted(set(reglas.get("desactivar", [])) | set(extra.get("desactivar", [])))
    apagadas = set(reglas.get("desactivar", []))
    for clave in LISTAS:
        reglas[clave] = [r for r in reglas.get(clave, []) if r["id"] not in apagadas and r.get("activo", True)]
    return reglas


def coincide(ruta: str, patrones) -> bool:
    nombre = Path(ruta).name
    return any(fnmatch(ruta, p) or fnmatch(nombre, p) for p in patrones or [])


def ruta_relativa(ruta: str, raiz: Path) -> str:
    try:
        return str(Path(ruta).resolve().relative_to(raiz.resolve()))
    except ValueError:
        return ruta


def contenido_escrito(entrada: dict) -> str:
    partes = [entrada.get("content"), entrada.get("new_string"), entrada.get("new_source")]
    partes += [e.get("new_string") for e in entrada.get("edits", []) if isinstance(e, dict)]
    return "\n".join(p for p in partes if isinstance(p, str))


def evaluar(evento: dict, reglas: dict, raiz: Path) -> list:
    herramienta = evento.get("tool_name", "")
    entrada = evento.get("tool_input") or {}
    violaciones = []

    if herramienta == "Bash":
        comando = entrada.get("command", "")
        for r in reglas["bash_bloqueado"]:
            if re.search(r["regex"], comando):
                violaciones.append(r)
        return violaciones

    ruta = entrada.get("file_path") or entrada.get("notebook_path")
    if not ruta:
        return violaciones
    rel = ruta_relativa(ruta, raiz)

    for r in reglas["archivos_protegidos"]:
        if coincide(rel, r["glob"]) and not coincide(rel, r.get("excepto")):
            violaciones.append(r)

    texto = contenido_escrito(entrada)
    if not texto:
        return violaciones
    for r in reglas["contenido_bloqueado"]:
        if coincide(rel, r.get("excepto_archivos")):
            continue
        if re.search(r["regex"], texto):
            violaciones.append(r)
    for r in reglas["patrones_prohibidos"]:
        if coincide(rel, r.get("archivos", ["*"])) and re.search(r["regex"], texto, re.MULTILINE):
            violaciones.append(r)
    return violaciones


def registrar(raiz: Path, evento: dict, violaciones: list) -> None:
    destino = raiz / ".equipo50" / "guardrails.log.jsonl"
    if not destino.parent.is_dir():
        return
    try:
        with destino.open("a", encoding="utf-8") as f:
            for v in violaciones:
                f.write(json.dumps({
                    "fecha": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "regla": v["id"],
                    "herramienta": evento.get("tool_name"),
                    "agente": evento.get("agent_type") or evento.get("subagent_type") or "principal",
                }, ensure_ascii=False) + "\n")
    except OSError:
        pass


def main() -> int:
    try:
        evento = json.load(sys.stdin)
        raiz = raiz_proyecto(evento)
        reglas = cargar_reglas(raiz)
    except (json.JSONDecodeError, OSError, KeyError) as e:
        print(f"[equipo-50] guardrails no pudo cargar la configuración: {e}", file=sys.stderr)
        return 1

    violaciones = evaluar(evento, reglas, raiz)
    if not violaciones:
        return 0
    registrar(raiz, evento, violaciones)
    detalle = "\n".join(f"- [{v['id']}] {v['mensaje']}" for v in violaciones)
    print(
        "Acción bloqueada por guardrails del Equipo 50:\n"
        f"{detalle}\n"
        "No intentes rodear la regla. Corrige el enfoque o reporta BLOQUEADO al orquestador.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
