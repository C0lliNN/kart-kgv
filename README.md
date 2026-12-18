# Kart KGV

Histórico das corridas do grupo no Kartódromo Granja Viana: posição volta a volta, tempos, melhor volta, tomada de tempo.

**Site:** https://c0llinn.github.io/kart-kgv/

## Como funciona

1. Depois de cada bateria o kartódromo manda o e-mail "Resultados da Corrida", com 3 links que valem 24 h.
2. Um Google Apps Script na conta do Raphael (`apps-script/Code.gs`) olha o Gmail a cada 15 min (e-mails do kartódromo ou encaminhados por alguém da turma), baixa os 3 relatórios e grava em `inbox/<data>_<hora>/` neste repositório.
3. O GitHub Actions (`.github/workflows/site.yml`) roda `build_site.py` e publica o site no GitHub Pages.

**Não correu na bateria?** Peça para quem correu encaminhar o e-mail para o Raphael no mesmo dia, sem mudar o assunto. O prazo de 24 h conta do e-mail original, não do encaminhamento.

O Apps Script não se atualiza sozinho: quando `apps-script/Code.gs` mudar, cole a versão nova no projeto e salve.

## Configurar o Apps Script (uma vez)

1. **Token do GitHub:** https://github.com/settings/personal-access-tokens/new
   - Repository access: *Only select repositories* → `kart-kgv`
   - Permissions → Repository → **Contents: Read and write**
   - Gere e copie o token.
2. **Projeto do Apps Script:** https://script.google.com → *Novo projeto*, com o nome `Kart KGV`.
   - Apague o conteúdo de `Código.gs` e cole `apps-script/Code.gs`. Salve.
3. **Propriedades:** ⚙️ *Configurações do projeto* → *Propriedades do script* → adicione:
   - `GITHUB_TOKEN` = o token
   - `GITHUB_REPO` = `C0lliNN/kart-kgv`
4. **Gatilho:** no editor, escolha a função `instalarGatilho` e clique em *Executar*. Autorize o acesso ao Gmail e a serviços externos.
   - A tela "O Google não verificou este app" é normal: o app é seu. Clique em *Avançado* → *Acessar Kart KGV*.
5. **Teste:** escolha `verificarEmails` e clique em *Executar*. Em *Execuções* aparece o log. Se ele não achar nenhum e-mail das últimas 48 h, não faz nada.

## Grupo

`grupo.json` lista quem é da turma. `codigo` é o código de cliente do kartódromo (o número entre colchetes nos relatórios). Enquanto o código de alguém não é conhecido, o nome é reconhecido pelos pedaços em `nome`.

## Rodar no PC

```bash
python3 fetch_kgv.py email.pdf   # baixa uma corrida pelos links (até 24 h)
python3 build_site.py            # gera site/data/
cd site && python3 -m http.server 8000
```
