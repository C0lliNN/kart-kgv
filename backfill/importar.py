#!/usr/bin/env python3
"""Importa o kgv-backfill.json (gerado por backfill/console.js) para inbox/.

Uso:
    python3 backfill/importar.py ~/Downloads/kgv-backfill.json
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def quando(s, prova_html):
    s = (s or "").strip()
    m = re.match(r"(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)", s)
    if m:
        y, mo, d, hh, mm = m.groups()
        return y, mo, d, hh, mm
    m = re.match(r"(\d\d)/(\d\d)/(\d{4})\s+(\d\d):(\d\d)", s)
    if m:
        d, mo, y, hh, mm = m.groups()
        return y, mo, d, hh, mm
    # sem data no histórico: usa o relatório
    g = re.search(r"Gerada em (\d\d)/(\d\d)/(\d{4})", prova_html or "")
    h = re.search(r"PROVA\s+\d+\s*-\s*(\d\d):(\d\d)", prova_html or "")
    if g and h:
        d, mo, y = g.groups()
        return y, mo, d, h.group(1), h.group(2)
    return None


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    with open(sys.argv[1], encoding="utf-8") as f:
        dados = json.load(f)
    n = 0
    for c in dados.get("corridas", []):
        q = quando(c.get("quando"), c.get("prova"))
        if not q:
            print("[pula] sem data:", c.get("quando"))
            continue
        y, mo, d, hh, mm = q
        rid = f"{y}-{mo}-{d}_{hh}{mm}"
        pasta = os.path.join(HERE, "inbox", rid)
        if os.path.exists(os.path.join(pasta, "prova.html")):
            print(f"[já existe] {rid}")
            continue
        os.makedirs(pasta, exist_ok=True)
        for nome in ("prova", "tomada", "voltas"):
            if c.get(nome):
                with open(os.path.join(pasta, nome + ".html"), "w", encoding="utf-8") as f:
                    f.write(c[nome])
        meta = {"data": f"{y}-{mo}-{d}", "hora": f"{hh}:{mm}", "origem": "historico"}
        if c.get("item"):
            meta["descricao"] = c["item"].strip()
        with open(os.path.join(pasta, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        n += 1
        print(f"[ok] {rid}")
    print(f"{n} corrida(s) nova(s) em inbox/. Campos do histórico: {dados.get('campos')}")


if __name__ == "__main__":
    main()
