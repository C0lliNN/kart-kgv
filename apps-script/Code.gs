/**
 * Kart KGV — busca os resultados no Gmail e manda para o GitHub.
 *
 * Roda a cada 15 minutos (gatilho de tempo). Para cada e-mail novo
 * "Kartódromo Granja Viana - Resultados da Corrida":
 *   1. lê Data/Horário e os 3 links (prova, tomada, volta-a-volta);
 *   2. baixa os relatórios (os links valem 24 h);
 *   3. grava em inbox/<AAAA-MM-DD_HHMM>/ no repositório, num único commit;
 *   4. marca o e-mail com o rótulo "kart-kgv".
 * O GitHub Actions faz o resto (processa e publica o site).
 *
 * Configuração (Projeto > Configurações do projeto > Propriedades do script):
 *   GITHUB_TOKEN  token "fine-grained" com permissão Contents: Read and write só no repositório
 *   GITHUB_REPO   ex.: C0lliNN/kart-kgv
 */

const ROTULO = 'kart-kgv';
const BUSCA = 'from:contato@kartgranjaviana.com.br subject:"Resultados da Corrida" newer_than:2d -label:' + ROTULO;
const TIPOS = { prova: 'prova', tomada: 'tomada', volta_a_volta: 'voltas' };

function verificarEmails() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('GITHUB_TOKEN');
  const repo = props.getProperty('GITHUB_REPO');
  if (!token || !repo) throw new Error('Configure GITHUB_TOKEN e GITHUB_REPO nas propriedades do script.');

  const rotulo = GmailApp.getUserLabelByName(ROTULO) || GmailApp.createLabel(ROTULO);
  const threads = GmailApp.search(BUSCA, 0, 20);
  for (const thread of threads) {
    let ok = true;
    for (const msg of thread.getMessages()) {
      try {
        processarMensagem(msg, token, repo);
      } catch (e) {
        ok = false;
        console.error('Falhou: ' + msg.getSubject() + ' ' + msg.getDate() + ': ' + e);
      }
    }
    if (ok) thread.addLabel(rotulo); // se falhou, tenta de novo na próxima rodada
  }
}

function processarMensagem(msg, token, repo) {
  const html = msg.getBody();
  const texto = msg.getPlainBody() || html.replace(/<[^>]+>/g, ' ');

  const links = {};
  const re = /https:\/\/reservas\.kartodromogranjaviana\.com\.br\/kgv\/reserva_online\/obterResultadoPistaToken\/\?[^\s"'<>)]+/g;
  for (const raw of (html.match(re) || [])) {
    const url = raw.replace(/&amp;/g, '&');
    const tipo = tipoDoToken(url);
    if (tipo && TIPOS[tipo]) links[TIPOS[tipo]] = url;
  }
  if (!links.prova || !links.voltas) throw new Error('links não encontrados no e-mail');

  const d = texto.match(/Data\s*:?\s*(\d\d)\/(\d\d)\/(\d{4})/);
  const h = texto.match(/Hor[áa]rio\s*:?\s*(\d\d):(\d\d)/);
  const desc = texto.match(/Descri[çc][ãa]o\s*:?\s*([^\n]+)/);
  if (!d || !h) throw new Error('não achei Data/Horário no e-mail');
  const id = `${d[3]}-${d[2]}-${d[1]}_${h[1]}${h[2]}`;

  const arquivos = {};
  for (const nome of Object.keys(links)) arquivos[`inbox/${id}/${nome}.html`] = baixar(links[nome]);
  const meta = { data: `${d[3]}-${d[2]}-${d[1]}`, hora: `${h[1]}:${h[2]}`, origem: 'email' };
  if (desc) meta.descricao = desc[1].trim();
  arquivos[`inbox/${id}/meta.json`] = JSON.stringify(meta);

  commit(repo, token, arquivos, `Corrida ${meta.data} ${meta.hora}`);
  console.log('Enviado: ' + id);
}

function tipoDoToken(url) {
  const m = url.match(/token=([^&]+)/);
  if (!m) return null;
  let p = m[1].split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
  while (p.length % 4) p += '=';
  try {
    return JSON.parse(Utilities.newBlob(Utilities.base64Decode(p)).getDataAsString()).tipo;
  } catch (e) {
    return null;
  }
}

function baixar(url) {
  const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
  const code = r.getResponseCode();
  if (code === 410) throw new Error('link expirado');
  if (code !== 200) throw new Error('HTTP ' + code + ' em ' + url);
  const txt = r.getContentText('UTF-8');
  if (txt.trim().charAt(0) === '{') { // às vezes vem JSON com o arquivo em base64
    const j = JSON.parse(txt);
    const d = j.data || j;
    if (d.mode === 'base64') return Utilities.newBlob(Utilities.base64Decode(d.content)).getDataAsString('UTF-8');
    if (d.content) return d.content;
    throw new Error('resposta inesperada');
  }
  return txt;
}

/** Grava vários arquivos num único commit (API Git Data do GitHub). */
function commit(repo, token, arquivos, mensagem) {
  const api = (path, method, body) => {
    const r = UrlFetchApp.fetch('https://api.github.com/repos/' + repo + path, {
      method: method || 'get',
      contentType: 'application/json',
      payload: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() >= 300) throw new Error('GitHub ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
    return JSON.parse(r.getContentText());
  };
  const ref = api('/git/ref/heads/main');
  const base = api('/git/commits/' + ref.object.sha);
  const tree = api('/git/trees', 'post', {
    base_tree: base.tree.sha,
    tree: Object.keys(arquivos).map((path) => ({ path: path, mode: '100644', type: 'blob', content: arquivos[path] })),
  });
  const novo = api('/git/commits', 'post', { message: mensagem, tree: tree.sha, parents: [ref.object.sha] });
  api('/git/refs/heads/main', 'patch', { sha: novo.sha });
}

/** Rode uma vez para criar o gatilho de 15 em 15 minutos. */
function instalarGatilho() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('verificarEmails').timeBased().everyMinutes(15).create();
}
