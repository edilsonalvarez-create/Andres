#!/usr/bin/env python3
"""Resume resultados de evals por objetivo y versión, y detecta regresiones.

Uso: python3 reporte_evals.py [directorio_resultados] [--umbral 0.9]
Cada archivo <objetivo>.jsonl contiene una línea por caso calificado:
{"fecha": "...", "objetivo": "...", "version": "1.2", "ronda": 1, "caso": "c1",
 "puntaje": 0.75, "criterios_fallidos": ["c1.2"]}
"""
import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path


def clave_version(v: str):
    return tuple(int(p) if p.isdigit() else p for p in str(v).split("."))


def cargar(directorio: Path) -> dict:
    datos = defaultdict(lambda: defaultdict(list))
    for archivo in sorted(directorio.glob("*.jsonl")):
        for n, linea in enumerate(archivo.read_text(encoding="utf-8").splitlines(), 1):
            if not linea.strip():
                continue
            try:
                fila = json.loads(linea)
                datos[fila.get("objetivo", archivo.stem)][str(fila["version"])].append(fila)
            except (json.JSONDecodeError, KeyError) as e:
                print(f"Aviso: {archivo.name}:{n} ignorada ({e})", file=sys.stderr)
    return datos


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("directorio", nargs="?", default=".equipo50/evals/resultados")
    ap.add_argument("--umbral", type=float, default=0.9)
    args = ap.parse_args()

    directorio = Path(args.directorio)
    if not directorio.is_dir():
        print(f"No existe {directorio}", file=sys.stderr)
        return 1

    datos = cargar(directorio)
    regresiones = 0
    for objetivo, versiones in sorted(datos.items()):
        print(f"\n## {objetivo}\n")
        print("| Versión | Casos | Promedio | Mínimo | Estado | Criterios más fallados |")
        print("|---|---|---|---|---|---|")
        anterior = None
        for version in sorted(versiones, key=clave_version):
            filas = versiones[version]
            puntajes = [float(f["puntaje"]) for f in filas]
            prom = sum(puntajes) / len(puntajes)
            fallos = Counter(c for f in filas for c in f.get("criterios_fallidos", []))
            top = ", ".join(f"{c} ({n})" for c, n in fallos.most_common(3)) or "-"
            estado = "APROBADO" if prom >= args.umbral else "BAJO UMBRAL"
            if anterior is not None and prom < anterior - 0.05:
                estado = "REGRESIÓN"
                regresiones += 1
            print(f"| {version} | {len(filas)} | {prom:.2f} | {min(puntajes):.2f} | {estado} | {top} |")
            anterior = prom
    return 2 if regresiones else 0


if __name__ == "__main__":
    sys.exit(main())
