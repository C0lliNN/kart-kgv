#!/usr/bin/env python3
"""Gera os dados do site a partir de inbox/.

Cada corrida é uma pasta inbox/<AAAA-MM-DD_HHMM>/ com prova.html, tomada.html,
voltas.html (os três relatórios do kartódromo) e, opcionalmente, meta.json
({"data": "AAAA-MM-DD", "hora": "HH:MM", "descricao": "..."}).

Escreve:
    site/data/index.json          lista de corridas (mais recente primeiro) + grupo
    site/data/races/<id>.json     dados completos de cada corrida

Uso:
    python3 build_site.py
"""
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from parse_kgv import build  # noqa: E402
INBOX = os.path.join(HERE, "inbox")
OUT = os.path.join(HERE, "site", "data")


def norm_words(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.upper().split()


def load_grupo():
    with open(os.path.join(HERE, "grupo.json"), encoding="utf-8") as f:
        return json.load(f)["pilotos"]


def membro(grupo, codigo, nome):
    ws = norm_words(nome)
    for g in grupo:
        if g.get("codigo") and str(codigo) == g["codigo"]:
            return g
    for g in grupo:
        if all(any(w.startswith(p) for w in ws) for p in g["nome"]):
            return g
    return None


def race_files(folder):
    files = {}
    for name in os.listdir(folder):
        low = name.lower()
        if not low.endswith(".html"):
            continue
        if "volta" in low:
            files["voltas"] = os.path.join(folder, name)
        elif "tomada" in low:
            files["tomada"] = os.path.join(folder, name)
        elif "prova" in low:
            files["prova"] = os.path.join(folder, name)
    return files


def main():
    grupo = load_grupo()
    os.makedirs(os.path.join(OUT, "races"), exist_ok=True)
    index = []
    for rid in sorted(os.listdir(INBOX)):
        folder = os.path.join(INBOX, rid)
        if not os.path.isdir(folder):
            continue
        files = race_files(folder)
        if "prova" not in files or "voltas" not in files:
            print(f"[pula] {rid}: faltam relatórios ({', '.join(sorted(files)) or 'nenhum'})")
            continue
        meta = {}
        mp = os.path.join(folder, "meta.json")
        if os.path.exists(mp):
            with open(mp, encoding="utf-8") as f:
                meta = json.load(f)
        try:
            race = build(list(files.values()))
        except Exception as e:  # um relatório estranho não derruba o site inteiro
            print(f"[erro] {rid}: {e}", file=sys.stderr)
            continue

        m = re.match(r"(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})", rid)
        data = meta.get("data") or (m.group(1) if m else race.get("data"))
        hora = meta.get("hora") or (f"{m.group(2)}:{m.group(3)}" if m else None)
        bateria = re.search(r"PROVA\s+(\d+)", race.get("titulo") or "", re.I)

        pilotos = []
        for p in race["pilotos"]:
            g = membro(grupo, p.get("codigo"), p["nome"])
            p["grupo"] = g["apelido"] if g else None
            pilotos.append(p)
        tomada = race.get("tomada") or []
        for t in tomada:
            g = membro(grupo, t.get("codigo"), t["nome"])
            t["grupo"] = g["apelido"] if g else None

        out = {
            "id": rid, "data": data, "hora": hora,
            "descricao": meta.get("descricao") or "Kart Rental",
            "bateria": int(bateria.group(1)) if bateria else None,
            "largada_hora": race.get("largada_hora"),
            "pilotos": pilotos, "tomada": tomada,
        }
        with open(os.path.join(OUT, "races", rid + ".json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

        nossos = [p for p in pilotos if p["grupo"]]
        melhor = min(nossos, key=lambda p: p["final"] or 999) if nossos else None
        mv = min((p for p in nossos if p.get("melhor")), key=lambda p: p["melhor"], default=None)
        index.append({
            "id": rid, "data": data, "hora": hora, "bateria": out["bateria"],
            "pilotos": len(pilotos),
            "nossos": [{"apelido": p["grupo"], "pos": p["final"], "melhor": p["melhor"]} for p in sorted(nossos, key=lambda p: p["final"] or 999)],
            "melhor_do_grupo": {"apelido": melhor["grupo"], "pos": melhor["final"]} if melhor else None,
            "volta_mais_rapida_do_grupo": {"apelido": mv["grupo"], "tempo": mv["melhor"]} if mv else None,
        })
        print(f"[ok] {rid}: {len(pilotos)} pilotos, {len(nossos)} do grupo")

    index.sort(key=lambda r: r["id"], reverse=True)
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump({"corridas": index, "grupo": [g["apelido"] for g in grupo]}, f, ensure_ascii=False, indent=1)
    print(f"{len(index)} corrida(s) em site/data/")


if __name__ == "__main__":
    main()
