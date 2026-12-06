#!/usr/bin/env python3
"""Baixa os 3 relatórios de uma corrida a partir dos links do e-mail do kartódromo.

Aceita qualquer texto que contenha os links (o e-mail colado, um .eml, um PDF
impresso do Gmail ou os próprios links). Os links valem só 24 h.

Uso:
    python3 fetch_kgv.py email.pdf
    python3 fetch_kgv.py "https://reservas...token=...&modo=inline" "https://..." "https://..."
    pbpaste | python3 fetch_kgv.py -

Salva em inbox/<AAAA-MM-DD_HHMM>/{prova,tomada,voltas}.html + meta.json.
"""
import base64
import json
import os
import re
import sys
import urllib.error
import urllib.request
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
URL_RE = re.compile(r"https://reservas\.kartodromogranjaviana\.com\.br/kgv/reserva_online/obterResultadoPistaToken/\?[^\s\"'<>)]+")
TIPOS = {"prova": "prova", "tomada": "tomada", "volta_a_volta": "voltas"}


def texto_de(arg):
    if arg == "-":
        return sys.stdin.read()
    if os.path.exists(arg):
        data = open(arg, "rb").read()
        if data[:4] == b"%PDF":
            partes = [data.decode("latin1")]
            for m in re.finditer(rb"stream\r?\n(.*?)endstream", data, re.S):
                try:
                    partes.append(zlib.decompress(m.group(1)).decode("latin1"))
                except Exception:
                    pass
            return "\n".join(partes)
        return data.decode("utf-8", errors="replace")
    return arg


def tipo_do_token(url):
    tok = re.search(r"token=([^&]+)", url).group(1)
    payload = tok.split(".")[0]
    payload += "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload))["tipo"]


def baixar(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (kart-kgv)"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        if e.code == 410:
            raise SystemExit("o link expirou (os links do e-mail valem só 24 h)")
        raise
    txt = body.decode("utf-8", errors="replace")
    # o site às vezes responde JSON com o arquivo em base64
    if txt.lstrip().startswith("{"):
        j = json.loads(txt)
        d = j.get("data", j)
        if isinstance(d, dict) and d.get("mode") == "base64":
            return base64.b64decode(d["content"]).decode("utf-8", errors="replace")
        if isinstance(d, dict) and "content" in d:
            return d["content"]
        raise RuntimeError(f"resposta inesperada: {txt[:200]}")
    if "Link expirado" in txt or "expirou" in txt:
        raise RuntimeError("o link expirou (vale só 24 h)")
    return txt


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    texto = "\n".join(texto_de(a) for a in sys.argv[1:])
    urls = list(dict.fromkeys(u.replace("&amp;", "&") for u in URL_RE.findall(texto)))
    links = {}
    for u in urls:
        try:
            links[TIPOS[tipo_do_token(u)]] = u
        except Exception:
            pass
    if not links:
        sys.exit("nenhum link de resultado encontrado")

    data = re.search(r"Data\s*[:\s]\s*(\d\d)/(\d\d)/(\d{4})", texto)
    hora = re.search(r"Hor[áa]rio\s*[:\s]\s*(\d\d):(\d\d)", texto)
    desc = re.search(r"Descri[çc][ãa]o\s*[:\s]\s*([^\n<]+)", texto)

    arquivos = {}
    for nome, u in links.items():
        print(f"baixando {nome}…")
        arquivos[nome] = baixar(u)

    if not data or not hora:  # sem o e-mail: tira do próprio relatório
        prova = arquivos.get("prova", "")
        g = re.search(r"Gerada em (\d\d)/(\d\d)/(\d{4})", prova)
        h = re.search(r"PROVA\s+\d+\s*-\s*(\d\d):(\d\d)", prova)
        if not g or not h:
            sys.exit("não consegui descobrir a data/horário da corrida")
        d, m, y = g.groups()
        hh, mm = h.groups()
    else:
        d, m, y = data.groups()
        hh, mm = hora.groups()

    rid = f"{y}-{m}-{d}_{hh}{mm}"
    pasta = os.path.join(HERE, "inbox", rid)
    os.makedirs(pasta, exist_ok=True)
    for nome, html in arquivos.items():
        with open(os.path.join(pasta, nome + ".html"), "w", encoding="utf-8") as f:
            f.write(html)
    meta = {"data": f"{y}-{m}-{d}", "hora": f"{hh}:{mm}", "origem": "email"}
    if desc:
        meta["descricao"] = desc.group(1).strip()
    with open(os.path.join(pasta, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False)
    faltam = set(TIPOS.values()) - set(arquivos)
    print(f"salvo em inbox/{rid}/" + (f" (faltou: {', '.join(sorted(faltam))})" if faltam else ""))


if __name__ == "__main__":
    main()
