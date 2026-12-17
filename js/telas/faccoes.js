// Capacidade e Qualidade das Facções: quanto cada facção comporta, quanto já está ocupado
// e como ela vem entregando (defeito, inspeção, prazo, avaliação manual).
import { db, tem } from '../app.js';
import { h, num, data, chip, chamar, toast, modal, ler, hojeISO } from '../util.js';

let aba = 'ocupacao';
let dias = 90;
let D = null;
const f = { q: '', ver: 'externas' };

const pode = () => tem('faccao') || tem('qualidade') || tem('supervisor');

export async function render(el) {
  if (!D) {
    el.innerHTML = '<div class="vazio"><div class="spinner" style="margin:auto"></div></div>';
    D = await chamar(db, 'painel_faccoes', { p_dias: dias });
    if (!D) { el.innerHTML = '<div class="card vazio">Não foi possível carregar o painel das facções.</div>'; return; }
  }
  const q = f.q.trim().toLowerCase();
  const todas = D.faccoes.filter(x => f.ver === 'todas' || (f.ver === 'externas' ? !x.interna : x.interna));
  const lista = todas.filter(x => !q || x.nome.toLowerCase().includes(q));
  const comCap = todas.filter(x => x.capacidade > 0);
  const cap = comCap.reduce((s, x) => s + x.capacidade, 0);
  const abertoCap = comCap.reduce((s, x) => s + x.em_aberto, 0);
  const aberto = todas.reduce((s, x) => s + x.em_aberto, 0);
  const acima = todas.filter(x => x.ocupacao_pct > 100).length;
  const semCap = todas.filter(x => !(x.capacidade > 0)).length;
  const ocupGeral = cap ? Math.round(100 * abertoCap / cap) : null;

  el.innerHTML = `
    <div class="cab"><div><h1>Capacidade e Qualidade das Facções</h1>
      <p>Quanto cada facção comporta, quanto já está ocupado com peças nossas e como ela vem entregando.</p></div>
      ${pode() ? '<div class="acoes"><button class="btn" id="fc-caps">✏️ Capacidades e prazos</button></div>' : ''}</div>
    <div class="grade g4 fc-kpis">
      <div class="kpi"><div class="rot">Peças nas facções agora</div><div class="val">${num(aberto)}</div><div class="peq muted">${cap ? `capacidade cadastrada: ${num(cap)}` : 'nenhuma capacidade cadastrada'}</div></div>
      <div class="kpi ${ocupGeral > 100 ? 'erro' : ocupGeral >= 85 ? 'alerta' : 'ok'}"><div class="rot">Ocupação geral</div><div class="val">${ocupGeral == null ? '—' : ocupGeral + '%'}</div><div class="peq muted">só das facções com capacidade</div></div>
      <div class="kpi ${acima ? 'erro' : ''}"><div class="rot">Acima da capacidade</div><div class="val">${acima}</div><div class="peq muted">facções com peças demais</div></div>
      <div class="kpi ${semCap ? 'alerta' : ''}"><div class="rot">Sem capacidade cadastrada</div><div class="val">${semCap}</div><div class="peq muted">${semCap ? 'cadastre para ver a ocupação' : 'tudo cadastrado'}</div></div>
    </div>
    <div class="abas">${[['ocupacao', '📦 Ocupação'], ['qualidade', '⭐ Qualidade']].map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${t}</button>`).join('')}</div>
    <div class="filtros">
      <label class="campo" style="flex:1 1 220px">Buscar facção<input id="fc-q" value="${h(f.q)}" placeholder="Nome…"></label>
      <label class="campo">Mostrar<select id="fc-ver">${[['externas', 'Facções externas'], ['internas', 'Produção interna'], ['todas', 'Todas']].map(([v, t]) => `<option value="${v}" ${f.ver === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${aba === 'qualidade' ? `<label class="campo">Período da qualidade<select id="fc-dias">${[30, 60, 90, 180, 365].map(d => `<option value="${d}" ${dias === d ? 'selected' : ''}>Últimos ${d} dias</option>`).join('')}</select></label>` : ''}
      <button class="btn peq" id="fc-rec" style="align-self:end;margin-bottom:6px" title="Recarregar">↻</button>
    </div>
    ${aba === 'ocupacao' ? ocupacao(lista) : qualidade(lista)}`;

  const re = () => render(el);
  const recarregar = () => { D = null; re(); };
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; re(); });
  el.querySelector('#fc-ver').onchange = (e) => { f.ver = e.target.value; re(); };
  el.querySelector('#fc-dias')?.addEventListener('change', (e) => { dias = Number(e.target.value); recarregar(); });
  el.querySelector('#fc-rec').onclick = recarregar;
  let t = null; el.querySelector('#fc-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; re(); const i = el.querySelector('#fc-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
  el.querySelector('#fc-caps')?.addEventListener('click', () => modalCapacidades(todas, recarregar));
  el.querySelectorAll('[data-cap]').forEach(b => b.onclick = (e) => { e.stopPropagation(); modalCapacidade(D.faccoes.find(x => x.id == b.dataset.cap), recarregar); });
  el.querySelectorAll('[data-aval]').forEach(b => b.onclick = (e) => { e.stopPropagation(); modalAvaliar(D.faccoes.find(x => x.id == b.dataset.aval), recarregar); });
  el.querySelectorAll('[data-det]').forEach(b => b.onclick = () => modalDetalhe(D.faccoes.find(x => x.id == b.dataset.det), recarregar));
}

// ---------- Ocupação ----------
function situacao(x) {
  if (!(x.capacidade > 0)) return ['Sem capacidade', ''];
  const p = x.ocupacao_pct;
  if (p > 100) return ['Acima da capacidade', 'erro'];
  if (p >= 85) return ['Quase cheia', 'alerta'];
  if (p >= 40) return ['Ocupada', 'info'];
  return ['Com folga', 'ok'];
}

function ocupacao(lista) {
  if (!lista.length) return '<div class="card vazio">Nenhuma facção aqui.</div>';
  // Com peças primeiro; sem capacidade cadastrada conta como 100% para não sumir no fim da lista
  const peso = (x) => x.capacidade > 0 ? x.ocupacao_pct : 100;
  lista = [...lista].sort((a, b) => (b.em_aberto > 0) - (a.em_aberto > 0) || peso(b) - peso(a) || b.em_aberto - a.em_aberto || String(b.ultimo_envio || '').localeCompare(String(a.ultimo_envio || '')));
  return `<div class="fc-cards">${lista.map(x => {
    const [sit, cls] = situacao(x);
    const p = x.capacidade > 0 ? x.ocupacao_pct : null;
    const larg = p == null ? 0 : Math.min(p, 100);
    const livre = x.capacidade > 0 ? x.capacidade - x.em_aberto : null;
    return `<div class="card fc-card" data-det="${x.id}" title="Ver detalhes">
      <div class="fc-topo"><b class="fc-nome">${h(x.nome)}</b>${chip(sit, cls)}</div>
      <div class="fc-num"><span class="fc-big">${num(x.em_aberto)}</span><span class="muted"> / ${x.capacidade > 0 ? num(x.capacidade) : '—'} peças</span>
        ${p != null ? `<span class="fc-pct ${cls}">${num(p)}%</span>` : ''}</div>
      <div class="fc-barra ${cls}"><span style="width:${larg}%"></span>${p > 100 ? '<i class="fc-excesso"></i>' : ''}</div>
      <div class="fc-info peq">
        <span>${livre == null ? '' : livre >= 0 ? `Cabe mais <b>${num(livre)}</b>` : `<b class="txt-erro">${num(-livre)} acima</b>`}</span>
        ${x.em_aberto ? `<span>${num(x.envios_abertos)} envio(s)${x.em_conserto ? ` · ${num(x.em_conserto)} pç em conserto` : ''}</span>` : `<span>Nada com ela agora${x.ultimo_envio ? ` · último envio ${data(x.ultimo_envio)}` : ''}</span>`}
        ${x.atrasado ? `<span class="txt-erro">${num(x.atrasado)} atrasadas</span>` : ''}
        ${x.mais_antigo != null ? `<span>Mais antigo: ${num(x.mais_antigo)} dias</span>` : ''}
      </div>
      <div class="fc-rod">
        <span class="peq muted">${x.prazo_padrao ? `Prazo ${x.prazo_padrao} dias · ` : ''}${x.nota_geral != null ? `Nota ${nota(x.nota_geral)}` : 'Sem nota ainda'}</span>
        ${pode() ? `<span><button class="btn peq" data-cap="${x.id}">✏️ Capacidade/prazo</button> <button class="btn peq" data-aval="${x.id}">⭐ Avaliar</button></span>` : ''}
      </div>
    </div>`;
  }).join('')}</div>`;
}

// ---------- Qualidade ----------
const pct = (v) => v == null ? '<span class="muted">—</span>' : `${num(v, 1)}%`;
function nota(v) {
  if (v == null) return '<span class="muted">—</span>';
  const cls = v >= 8 ? 'ok' : v >= 6 ? 'alerta' : 'erro';
  return `<span class="fc-nota ${cls}">${num(v, 1)}</span>`;
}
const estrelas = (v) => v == null ? '<span class="muted">—</span>' : `<span class="fc-est" title="${num(v, 1)} de 5">${'★'.repeat(Math.round(v))}<span class="muted">${'★'.repeat(5 - Math.round(v))}</span></span>`;

function qualidade(lista) {
  const ord = [...lista].sort((a, b) => (b.nota_geral ?? -1) - (a.nota_geral ?? -1) || b.retornado - a.retornado);
  return `
    <details class="card fc-como"><summary>Como a nota é calculada</summary>
      <p class="peq">A nota geral (0 a 10) é a média de até três partes, usando só as que têm dados no período:</p>
      <ul class="peq">
        <li><b>Qualidade</b>: usa o pior entre o % de defeito no retorno e o % reprovado na inspeção (conserto + perda). 0% vale 10, e cada 1% tira meio ponto (20% ou mais vale 0).</li>
        <li><b>Prazo</b>: % das peças devolvidas até a data de previsão ÷ 10.</li>
        <li><b>Avaliação</b>: média das últimas 5 avaliações manuais (acabamento, prazo e comunicação, de 1 a 5) × 2.</li>
      </ul></details>
    <div class="tabela-wrap"><table class="fc-tab"><thead><tr>
      <th>Facção</th><th class="n">Retornou</th><th class="n">Defeito no retorno</th><th class="n">Reprovado na inspeção</th>
      <th class="n">No prazo</th><th class="n">Dias médios</th><th class="n">Ocorrências</th><th>Avaliação</th><th class="n">Nota</th><th></th></tr></thead>
      <tbody>${ord.map(x => `<tr data-det="${x.id}" class="clicavel">
        <td><b>${h(x.nome)}</b></td>
        <td class="n">${num(x.retornado)}</td>
        <td class="n">${pct(x.defeito_pct)}${x.defeito ? `<div class="peq muted">${num(x.defeito)} pç</div>` : ''}</td>
        <td class="n">${pct(x.reprov_pct)}${x.inspecionado ? `<div class="peq muted">de ${num(x.inspecionado)} pç</div>` : ''}</td>
        <td class="n">${x.pontual_pct == null ? '<span class="muted">—</span>' : num(x.pontual_pct) + '%'}</td>
        <td class="n">${x.lead_dias == null ? '<span class="muted">—</span>' : num(x.lead_dias, 1)}</td>
        <td class="n">${x.ocorrencias || '<span class="muted">0</span>'}</td>
        <td>${estrelas(x.aval_media)}${x.aval_ultima ? `<div class="peq muted">${x.aval_n} aval. · última ${data(x.aval_ultima)}</div>` : ''}</td>
        <td class="n">${nota(x.nota_geral)}</td>
        <td class="nowrap">${pode() ? `<button class="btn peq" data-aval="${x.id}">⭐ Avaliar</button>` : ''}</td>
      </tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhuma facção aqui.</td></tr>'}</tbody></table></div>
    <p class="peq muted">Período: últimos ${D.dias} dias. Clique numa facção para ver os envios em aberto e o histórico de avaliações.</p>`;
}

// ---------- Modais ----------
function modalCapacidade(x, depois) {
  modal({
    titulo: `Capacidade e prazo · ${x.nome}`,
    corpo: `<div class="grade g2">
        <label class="campo">Capacidade (peças ao mesmo tempo)<input id="cap-v" type="number" min="0" step="10" value="${x.capacidade ?? ''}" placeholder="Ex.: 500"></label>
        <label class="campo">Prazo padrão (dias)<input id="cap-p" type="number" min="1" max="120" value="${x.prazo_padrao ?? ''}" placeholder="Ex.: 12"></label></div>
      <p class="peq muted">Hoje ela está com <b>${num(x.em_aberto)}</b> peças nossas. A previsão de retorno de cada envio usa o prazo padrão; se com o lote novo ela passar da capacidade, o prazo aumenta na mesma proporção. Vazio = sem limite / 7 dias.</p>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'pri', acao: async (el) => {
      const v = el.querySelector('#cap-v').value, pz = el.querySelector('#cap-p').value;
      const r = await chamar(db, 'definir_faccao_parametros', { p_faccao_id: x.id, p_capacidade: v === '' ? null : Number(v), p_prazo: pz === '' ? null : Number(pz) });
      if (r === null) return false;
      toast('Capacidade e prazo salvos.', 'ok'); depois();
    } }],
    aoAbrir: (el) => el.querySelector('#cap-v').select()
  });
}

function modalCapacidades(lista, depois) {
  const ord = [...lista].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const inp = (k, x, v, extra) => `<input type="number" ${extra} data-k="${k}" data-fid="${x.id}" data-orig="${v ?? ''}" value="${v ?? ''}" style="width:100px;text-align:right">`;
  modal({
    titulo: 'Capacidades e prazos', largo: true,
    corpo: `<p class="peq muted">Capacidade = peças que a facção comporta ao mesmo tempo. Prazo padrão = dias que ela costuma levar dentro da capacidade. Os valores atuais das principais facções vêm do estudo de capacidade de 17/12/2026. Altere só o que precisar.</p>
      <div class="tabela-wrap"><table><thead><tr><th>Facção</th><th>Máquinas</th><th class="n">Com ela agora</th><th class="n">Capacidade (peças)</th><th class="n">Prazo padrão (dias)</th></tr></thead>
      <tbody>${ord.map(x => `<tr><td><b>${h(x.nome)}</b></td><td class="peq muted">${h(x.maquinas || '')}</td><td class="n">${num(x.em_aberto)}</td>
        <td class="n">${inp('cap', x, x.capacidade, 'min="0" step="10"')}</td><td class="n">${inp('prazo', x, x.prazo_padrao, 'min="1" max="120"')}</td></tr>`).join('')}</tbody></table></div>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'pri', acao: async (el) => {
      const ids = [...new Set([...el.querySelectorAll('[data-fid]')].filter(i => i.value !== i.dataset.orig).map(i => i.dataset.fid))];
      if (!ids.length) { toast('Nada foi alterado.'); return; }
      for (const id of ids) {
        const cap = el.querySelector(`[data-k=cap][data-fid="${id}"]`).value, pz = el.querySelector(`[data-k=prazo][data-fid="${id}"]`).value;
        const r = await chamar(db, 'definir_faccao_parametros', { p_faccao_id: Number(id), p_capacidade: cap === '' ? null : Number(cap), p_prazo: pz === '' ? null : Number(pz) });
        if (r === null) return false;
        el.querySelectorAll(`[data-fid="${id}"]`).forEach(i => { i.dataset.orig = i.value; });
      }
      toast(`${ids.length} facção(ões) atualizada(s).`, 'ok'); depois();
    } }]
  });
}

const CRIT = [['acabamento', 'Acabamento / costura'], ['prazo', 'Cumprimento de prazo'], ['comunicacao', 'Comunicação / organização']];
function modalAvaliar(x, depois) {
  const v = {};
  modal({
    titulo: `Avaliar · ${x.nome}`,
    corpo: `${CRIT.map(([k, r]) => `<div class="campo fc-crit"><span>${r}</span><div class="fc-estrelas" data-k="${k}">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-n="${n}" title="${n}">★</button>`).join('')}<span class="peq muted" data-rot></span></div></div>`).join('')}
      <div class="grade g2"><label class="campo">Data<input id="av-data" type="date" value="${hojeISO()}"></label></div>
      <label class="campo">Observação (opcional)<textarea id="av-obs" rows="3" placeholder="Ex.: lote 12-11 veio com costura torta no ombro"></textarea></label>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar avaliação', classe: 'pri', acao: async (el) => {
      if (CRIT.some(([k]) => !v[k])) { toast('Dê de 1 a 5 estrelas nos três itens.', 'erro'); return false; }
      const r = await chamar(db, 'avaliar_faccao', { p_faccao_id: x.id, p_acabamento: v.acabamento, p_prazo: v.prazo, p_comunicacao: v.comunicacao,
        p_obs: el.querySelector('#av-obs').value, p_data: el.querySelector('#av-data').value || null });
      if (!r) return false;
      toast('Avaliação salva.', 'ok'); depois();
    } }],
    aoAbrir: (el) => {
      const ROT = ['', 'Ruim', 'Fraco', 'Regular', 'Bom', 'Ótimo'];
      el.querySelectorAll('.fc-estrelas').forEach(g => g.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
        const n = Number(b.dataset.n); v[g.dataset.k] = n;
        g.querySelectorAll('[data-n]').forEach(o => o.classList.toggle('on', Number(o.dataset.n) <= n));
        g.querySelector('[data-rot]').textContent = ROT[n];
      }));
    }
  });
}

async function modalDetalhe(x, depois) {
  const [envios, avals] = await Promise.all([
    ler(db.from('v_envios').select('id,lote,produto,cor,tamanho,saldo,remessa_data,previsao,atraso,dias_atraso').eq('faccao_id', x.id).is('data_retorno', null).order('remessa_data')),
    ler(db.from('avaliacoes_faccao').select('*').eq('faccao_id', x.id).order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(30))
  ]);
  const ab = (envios || []).filter(e => e.saldo > 0);
  const [sit, cls] = situacao(x);
  const m = modal({
    titulo: x.nome, largo: true,
    corpo: `
      <div class="grade g4 fc-kpis">
        <div class="kpi"><div class="rot">Com ela agora</div><div class="val">${num(x.em_aberto)}</div>${x.em_conserto ? `<div class="peq muted">${num(x.em_producao)} em produção + ${num(x.em_conserto)} em conserto</div>` : ''}<div class="peq muted">capacidade ${x.capacidade > 0 ? num(x.capacidade) : '—'} · ${chip(sit, cls)}</div></div>
        <div class="kpi"><div class="rot">Defeito no retorno</div><div class="val">${pct(x.defeito_pct)}</div><div class="peq muted">últimos ${D.dias} dias</div></div>
        <div class="kpi"><div class="rot">No prazo</div><div class="val">${x.pontual_pct == null ? '—' : num(x.pontual_pct) + '%'}</div><div class="peq muted">${x.lead_dias == null ? '' : `${num(x.lead_dias, 1)} dias em média`}</div></div>
        <div class="kpi"><div class="rot">Nota geral</div><div class="val">${x.nota_geral == null ? '—' : num(x.nota_geral, 1)}</div><div class="peq muted">qualidade ${x.nota_qualidade ?? '—'} · prazo ${x.nota_prazo ?? '—'} · avaliação ${x.nota_avaliacao ?? '—'}</div></div>
      </div>
      <h3 class="fc-h3">Peças com ela agora (${ab.length} envio${ab.length === 1 ? '' : 's'})</h3>
      <div class="tabela-wrap" style="max-height:280px"><table><thead><tr><th>Sublote</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Peças</th><th>Enviado</th><th>Previsão</th><th>Prazo</th></tr></thead>
        <tbody>${ab.map(e => `<tr><td><b>${h(e.lote)}</b></td><td>${h(e.produto)}</td><td>${h(e.cor)}</td><td>${h(e.tamanho)}</td><td class="n">${num(e.saldo)}</td>
          <td>${data(e.remessa_data)}</td><td>${data(e.previsao)}</td><td>${e.dias_atraso > 0 ? chip(`${e.dias_atraso} dias de atraso`, 'erro') : chip(e.atraso || 'No prazo', 'ok')}</td></tr>`).join('')
          || '<tr><td colspan="8" class="vazio">Nenhuma peça com ela agora.</td></tr>'}</tbody></table></div>
      <h3 class="fc-h3">Avaliações</h3>
      ${(avals || []).length ? `<div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Acabamento</th><th>Prazo</th><th>Comunicação</th><th>Observação</th><th></th></tr></thead>
        <tbody>${avals.map(a => `<tr><td>${data(a.data)}</td><td>${estrelas(a.acabamento)}</td><td>${estrelas(a.prazo)}</td><td>${estrelas(a.comunicacao)}</td><td class="peq">${h(a.obs || '')}</td>
          <td>${pode() ? `<button class="btn peq" data-delav="${a.id}" title="Excluir avaliação">🗑</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted peq">Nenhuma avaliação ainda.</p>'}`,
    botoes: [{ texto: 'Fechar' }, ...(pode() ? [
      { texto: '✏️ Capacidade', acao: (el, fechar) => { fechar(); modalCapacidade(x, depois); } },
      { texto: '⭐ Avaliar', classe: 'pri', acao: (el, fechar) => { fechar(); modalAvaliar(x, depois); } }] : [])],
  });
  m.el.querySelectorAll('[data-delav]').forEach(b => b.onclick = async () => {
    if (!confirm('Excluir esta avaliação?')) return;
    const r = await chamar(db, 'excluir_avaliacao_faccao', { p_id: b.dataset.delav });
    if (r === null) return;
    toast('Avaliação excluída.', 'ok'); m.fechar(); depois();
  });
}
