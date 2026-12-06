#!/usr/bin/env python3
"""Converte os relatórios HTML do Kartódromo Granja Viana em JSON.

Uso:
    python3 parse_kgv.py PROVA.html TOMADA.html VOLTAS.html -o races/2026-12-05_1230.json

Os três arquivos são os que se abrem pelos links do e-mail
(VER PROVA, VER TOMADA, VER VOLTA-A-VOLTA) salvos com Ctrl+S.
A ordem dos argumentos não importa: o tipo é detectado pelo título.
"""
import argparse
import json
import re
import sys
from html.parser import HTMLParser


class TableGrabber(HTMLParser):
    """Coleta título, cabeçalhos e todas as linhas de tabela (células vazias incluídas)."""

    def __init__(self):
        super().__init__()
        self.rows, self.title = [], ""
        self._row = self._cell = None
        self._in_title = False
        self.subtitle = ""
        self._in_sub = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "title":
            self._in_title = True
        elif tag == "div" and a.get("class") == "headersmall":
            self._in_sub = True
        elif tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = {"text": "", "colspan": int(a.get("colspan", 1)), "th": tag == "th"}

    def handle_startendtag(self, tag, attrs):
        # <td class="x"/> = célula vazia
        if tag in ("td", "th") and self._row is not None:
            self._row.append({"text": "", "colspan": 1, "th": tag == "th"})

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "div":
            self._in_sub = False
        elif tag in ("td", "th") and self._cell is not None:
            self._cell["text"] = re.sub(r"\s+", " ", self._cell["text"]).strip()
            self._row.append(self._cell)
            self._cell = None
        elif tag == "tr" and self._row is not None:
            self.rows.append(self._row)
            self._row = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell["text"] += data
        if self._in_title:
            self.title += data
        if self._in_sub:
            self.subtitle += data


def t2s(s):
    """'1:26.147' / '26.147' / '12:49:06.266' -> segundos (float) ou None."""
    s = (s or "").strip()
    if not s or not re.match(r"^[\d:.,]+$", s):
        return None
    parts = s.replace(",", ".").split(":")
    v = 0.0
    for p in parts:
        v = v * 60 + float(p)
    return round(v, 3)


def num(s):
    s = (s or "").strip().replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def grab(path):
    g = TableGrabber()
    with open(path, encoding="utf-8", errors="replace") as f:
        g.raw = f.read()
        g.feed(g.raw)
    return g


def header_and_rows(g):
    head = next(r for r in g.rows if r and all(c["th"] for c in r))
    names = [c["text"] for c in head]
    body = [r for r in g.rows if r is not head]
    return names, body


def parse_classificacao(g):
    names, body = header_and_rows(g)
    out = []
    for r in body:
        if len(r) != len(names):
            continue
        d = {n: c["text"] for n, c in zip(names, r)}
        if not d.get("Pos", "").isdigit():
            continue
        out.append({
            "pos": int(d["Pos"]),
            "kart": d["No."],
            "codigo": d.get("Código", "").strip("[] "),
            "nome": d["Nome"].strip(),
            "voltas": int(d["Voltas"] or 0),
            "total": t2s(d.get("Total Tempo")),
            "diff": d.get("Diff") or None,
            "espaco": d.get("Espaço") or None,
            "melhor": t2s(d.get("Melhor Tempo")),
        })
    return out


def parse_voltas(g):
    names, body = header_and_rows(g)
    col = {n: i for i, n in enumerate(names)}
    karts, cur = [], None
    for r in body:
        if len(r) == 1 and r[0]["colspan"] > 1:
            m = re.match(r"^(\S+)\s+-\s+(.*?)\s+-\s+(\S+)$", r[0]["text"])
            cur = {"kart": m.group(1), "nome": m.group(2).strip(), "laps": []}
            karts.append(cur)
            continue
        if cur is None or len(r) != len(names):
            continue
        c = [x["text"] for x in r]
        cur["laps"].append({
            "volta": int(c[col["Volta"]]),
            "volta_lider": int(c[col["Volta do Líder"]]),
            "hora": t2s(c[col["Hora do dia"]]),          # segundos desde 00:00
            "tempo": t2s(c[col["Volta Tm"]]),
            "vel": num(c[col["Velocidade"]]),             # km/h média
            "s3": t2s(c[col["S3"]]),                      # parcial que o sistema marca como S3
        })
    return karts


def detect(g):
    t = (g.title + " " + g.subtitle).upper()
    if "TEMPOS DE VOLTA" in t:
        return "voltas"
    if "TOMADA" in t:
        return "tomada"
    if "PROVA" in t:
        return "prova"
    raise ValueError(f"tipo de relatório desconhecido: {g.title!r}")


def build(paths):
    parsed = {}
    for p in paths:
        g = grab(p)
        parsed[detect(g)] = g
    if "voltas" not in parsed or "prova" not in parsed:
        sys.exit("preciso pelo menos do relatório da PROVA e do VOLTA-A-VOLTA")

    title = parsed["prova"].subtitle.strip()
    prova = parse_classificacao(parsed["prova"])
    tomada = parse_classificacao(parsed["tomada"]) if "tomada" in parsed else []
    voltas = parse_voltas(parsed["voltas"])

    # posição ao fim de cada volta: ordena quem completou a volta N pela hora em que cruzou a linha
    max_lap = max(len(k["laps"]) for k in voltas)
    for k in voltas:
        k["pos_por_volta"] = []
    for n in range(1, max_lap + 1):
        done = [(k["laps"][n - 1]["hora"], k) for k in voltas if len(k["laps"]) >= n]
        done.sort(key=lambda x: x[0])
        leader_t = done[0][0]
        for i, (h, k) in enumerate(done, 1):
            k["laps"][n - 1]["pos"] = i
            k["laps"][n - 1]["gap_lider"] = round(h - leader_t, 3)

    largada = {r["kart"]: r["pos"] for r in tomada}
    final = {r["kart"]: r for r in prova}
    pilotos = []
    for k in voltas:
        f = final.get(k["kart"], {})
        pilotos.append({
            "kart": k["kart"],
            "nome": f.get("nome", k["nome"]),
            "codigo": f.get("codigo"),
            "largada": largada.get(k["kart"]),
            "final": f.get("pos"),
            "total": f.get("total"),
            "melhor": f.get("melhor"),
            "laps": k["laps"],
        })
    pilotos.sort(key=lambda p: p["final"] or 999)

    # largada comum: "Total Tempo" = hora da última passagem - hora da largada
    p1 = pilotos[0]
    largada_hora = round(p1["laps"][-1]["hora"] - p1["total"], 3) if p1.get("total") else None

    gen = re.search(r"Gerada em (\d\d)/(\d\d)/(\d{4})", parsed["prova"].raw)
    return {
        "titulo": title,
        "data": f"{gen.group(3)}-{gen.group(2)}-{gen.group(1)}" if gen else None,
        "largada_hora": largada_hora,
        "tomada": tomada,
        "pilotos": pilotos,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("arquivos", nargs="+")
    ap.add_argument("-o", "--out")
    a = ap.parse_args()
    data = build(a.arquivos)
    s = json.dumps(data, ensure_ascii=False, indent=1)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(s)
    else:
        print(s)


if __name__ == "__main__":
    main()
