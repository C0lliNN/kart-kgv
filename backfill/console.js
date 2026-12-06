// Kart KGV — backfill das corridas antigas.
//
// Cole no Console do navegador (F12 → Console) com a área do cliente aberta e logada:
//   https://reservas.kartodromogranjaviana.com.br/reservaonline/
// Usa o seu próprio login (o token que o site já guardou no navegador), busca o
// histórico de corridas dos últimos 6 meses e baixa os 3 relatórios de cada uma.
// No fim, salva o arquivo kgv-backfill.json na pasta de downloads.
(async () => {
  const MESES = 6;
  const user = JSON.parse(localStorage.getItem('currentUser') || localStorage.getItem('kgv_user') || '{}');
  const token = localStorage.getItem('kgv_auth_token') || user.token_autenticacao;
  const idcliente = localStorage.getItem('login_id') || user.idcliente || user.id;
  if (!token || !idcliente) { console.error('Faça login na área do cliente primeiro.'); return; }
  const H = { Authorization: 'Bearer ' + token, Accept: 'application/json' };

  const json = async (url) => {
    const r = await fetch(url, { headers: H });
    const t = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status} em ${url}: ${t.slice(0, 200)}`);
    const i = t.indexOf('{'), k = t.indexOf('[');
    const start = i < 0 ? k : k < 0 ? i : Math.min(i, k);
    return JSON.parse(t.slice(start));
  };
  const unwrap = (d) => {
    let c = d && d.status === 'success' ? d.data : d;
    if (c && c.status === 'success' && 'data' in c) c = c.data;
    return c;
  };

  // histórico (o site aceita filtro por mês/ano; aqui pedimos mês a mês)
  const hoje = new Date();
  const vendas = [];
  for (let i = 0; i <= MESES; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const url = `/kgv/reserva_online/onHistoricoVendas/?idcliente=${idcliente}&mes=${d.getMonth() + 1}&ano=${d.getFullYear()}`;
    try {
      const lista = unwrap(await json(url));
      if (Array.isArray(lista)) vendas.push(...lista);
      console.log(`${d.getMonth() + 1}/${d.getFullYear()}: ${Array.isArray(lista) ? lista.length : 0} registro(s)`);
    } catch (e) { console.warn('histórico', url, e); }
  }

  const links = (v) => ({
    prova: (v.resultados_link || v.resultados_pista || '').trim(),
    tomada: (v.resultados_pista_tomada || '').trim(),
    voltas: (v.resultados_pista_volta_a_volta || '').trim(),
  });
  const baixar = async (ref) => {
    if (!ref) return null;
    const url = /^https?:\/\//i.test(ref) ? ref : `/kgv/reserva_online/obterResultadoPista/?file=${encodeURIComponent(ref)}`;
    const r = await fetch(url, { headers: H });
    const t = await r.text();
    if (t.trim().startsWith('<')) return t; // já é o HTML
    let d = JSON.parse(t.slice(t.indexOf('{')));
    if (d.status === 'success' && d.data && typeof d.data === 'object' && 'status' in d.data) d = d.data;
    const c = d.data || d;
    if (c.mode === 'base64') {
      const bin = atob(c.content), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    }
    throw new Error('resultado sem conteúdo: ' + t.slice(0, 200));
  };

  const vistos = new Set(), corridas = [];
  for (const v of vendas) {
    const l = links(v);
    if (!l.prova && !l.voltas) continue;
    const chave = l.prova + '|' + l.voltas;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const quando = v.horario_inicio || v.horario_inicio_fmt || '';
    try {
      const [prova, tomada, voltas] = await Promise.all([baixar(l.prova), baixar(l.tomada), baixar(l.voltas)]);
      corridas.push({ quando, item: v.nome_item || v.nomeitem || v.item || v.descricao || v.produto || '', prova, tomada, voltas });
      console.log('ok', quando);
    } catch (e) { console.warn('falhou', quando, e); }
  }

  const blob = new Blob([JSON.stringify({ gerado: new Date().toISOString(), corridas, campos: vendas[0] ? Object.keys(vendas[0]) : [] })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'kgv-backfill.json';
  a.click();
  console.log(`Pronto: ${corridas.length} corrida(s) em kgv-backfill.json`);
})();
