import { db, tem } from '../app.js';
import { EMPRESA } from '../config.js';
import { h, num, data, dataHora, chip, modal, chamar, ler, cadastros, opcoes, toast, pedirTexto, contem, formModal, ops, DESTINOS, imprimirHtml, hojeISO } from '../util.js';

// Fluxo da produção: Retorno da facção → Inspeção → Estamparia (OP) ou Estoque semi-acabado (liso); Estamparia → Estoque (estampado)
const estado = {};   // por tipo: { aba, busca }
const abertos = new Set(); // lotes/OPs expandidos (por padrão minimizados)
const marcados = new Set(); // etapas de estamparia selecionadas para a OP
const TITULO = { 'ESTAMPARIA': 'Estamparia', 'FINALIZAÇÃO': 'Revisão e Embalagem', 'INSPEÇÃO': 'Inspeção' };
const DESCR = {
  'INSPEÇÃO': 'O lote entra aqui assim que a Gestão de Facção lança o retorno. Pode lançar parte das peças: aprovadas vão para a Estamparia ou para o Estoque semi-acabado (liso); defeito volta para conserto na facção de origem; o restante fica em saldo.',
  'ESTAMPARIA': 'Chega aqui o que a Inspeção mandou estampar. Selecione os sublotes e gere a OP (envio por e-mail). A coleta pode ser parcial: o que voltar vai para o Estoque semi-acabado (estampado). As OPs feitas a partir do estoque liso ficam na aba "OPs do estoque".',
  'FINALIZAÇÃO': 'Estoque de peça lisa (semiacabada). Envie o que for preciso para a Estamparia ou, revisado e embalado, para o Estoque. Dá para enviar só uma parte: o restante continua aqui.',
};

export async function render(el, rota) {
  const tipo = rota.tipo;
  const abas = tipo === 'ESTAMPARIA'
    ? [['aguardando', 'Aguardando OP'], ['andamento', 'Na estamparia (OPs)'], ['ops', 'OPs do estoque'], ['concluidas', 'Concluídas']]
    : [['andamento', tipo === 'INSPEÇÃO' ? 'Em inspeção' : 'Em revisão'], ['concluidas', 'Concluídas']];
  const st = estado[tipo] ||= { aba: abas[0][0], busca: '' };
  const perfil = tipo === 'ESTAMPARIA' ? 'estamparia' : 'qualidade';
  const pode = tem(perfil), sup = tem('supervisor');
  const podeOp = tem('estamparia') || tem('qualidade');
  const cabHtml = `
    <div class="cab"><div><h1>${TITULO[tipo]}</h1><p>${DESCR[tipo]}</p></div>
      ${tipo === 'ESTAMPARIA' && st.aba === 'aguardando' && podeOp ? `<button class="btn acento" id="gerar-op" ${marcados.size ? '' : 'disabled'}>Gerar OP de estamparia (${marcados.size})</button>` : ''}
</div>
    <div class="abas">${abas.map(([k, r]) => `<button data-a="${k}" class="${st.aba === k ? 'ativo' : ''}">${r}</button>`).join('')}</div>
    <div class="filtros"><label class="campo">Buscar<input id="busca" value="${h(st.busca)}" placeholder="Lote, produto, cor, facção…"></label>
      ${st.aba !== 'ops' ? '<button class="btn peq" id="abrir-todos" style="align-self:end">Expandir todos</button><button class="btn peq" id="fechar-todos" style="align-self:end">Minimizar todos</button>' : ''}</div>`;
  const ligar = () => {
    el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { st.aba = b.dataset.a; render(el, rota); });
    el.querySelector('#busca').onchange = (e) => { st.busca = e.target.value; render(el, rota); };
  };
  if (st.aba === 'ops') return renderOps(el, rota, cabHtml, ligar, st);

  let q = db.from('v_etapas').select('*').eq('tipo', tipo).limit(1500);
  if (st.aba === 'aguardando') q = q.is('fim', null).is('op_lote_id', null).order('criado_em');
  if (st.aba === 'andamento') q = (tipo === 'ESTAMPARIA' ? q.not('op_lote_id', 'is', null) : q).is('fim', null).order('criado_em');
  // registros antigos do AppSheet encerrados na implantação não aparecem
  if (st.aba === 'concluidas') q = q.not('fim', 'is', null).or('obs.is.null,obs.not.ilike.*implantação*').order('fim', { ascending: false }).limit(300);
  const lista = (await ler(q)).filter(x => contem(x, ['sublote', 'lote', 'produto', 'cor', 'tamanho', 'faccao', 'responsavel', 'op_numero'], st.busca));
  for (const id of marcados) if (!lista.some(x => x.id === id) && st.aba === 'aguardando') marcados.delete(id);

  // grupos: por OP (estamparia em andamento) ou por lote
  const porOp = tipo === 'ESTAMPARIA' && st.aba === 'andamento';
  const grupos = new Map();
  lista.forEach(x => { const k = porOp ? `OP ${x.op_numero}` : x.lote; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x); });
  const aberto = (k) => !!st.busca || abertos.has(tipo + k);
  const concl = st.aba === 'concluidas';
  const sel = tipo === 'ESTAMPARIA' && st.aba === 'aguardando' && podeOp;
  const ncol = 7 + (sel ? 1 : 0) + (concl ? 3 : 0);

  el.innerHTML = `${cabHtml}
    <p class="muted peq">${num(lista.length)} sublote(s) · ${num(lista.reduce((a, x) => a + x.qtd, 0))} peças</p>
    <div class="tabela-wrap"><table>
      <thead><tr>${sel ? '<th></th>' : ''}<th>Sublote</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Origem</th>
        ${concl ? '<th class="n">Aprov.</th><th class="n">Conserto</th><th class="n">Perda</th><th>Destino</th>' : '<th>Responsável</th>'}<th></th></tr></thead>
      <tbody>${[...grupos.entries()].map(([k, itens]) => {
        const x0 = itens[0], tot = itens.reduce((a, x) => a + x.qtd, 0), nm = itens.filter(x => marcados.has(x.id)).length;
        const tit = porOp ? `OP ${x0.op_numero} · enviada ${data(x0.op_data)}${x0.op_previsao ? ` · previsão ${data(x0.op_previsao)}` : ''}${x0.op_estampa ? ` · ${h(x0.op_estampa)}` : ''} · ${num(tot)} peças`
          : `Lote ${h(k)} · ${h(x0.produto)} · ${num(tot)} peças · ${itens.length} sublotes`;
        return `<tr class="grupo" data-toggle="${h(k)}" style="cursor:pointer"><td colspan="${ncol}"><span class="seta">${aberto(k) ? '▾' : '▸'}</span> ${tit}${nm ? ` · <b>${nm} selecionado(s)</b>` : ''}
          ${sel ? `<button class="btn peq" data-sel-lote="${h(k)}" style="margin-left:8px">Selecionar lote</button>` : ''}
          ${porOp && pode ? `<button class="btn pri peq" data-ret-op="${x0.op_lote_id}" style="margin-left:8px">Coletar (retorno da OP)</button>` : ''}
          ${porOp ? `<button class="btn peq" data-imp-op="${x0.op_lote_id}" style="margin-left:4px">🖨 / ✉ OP</button>` : ''}
          ${porOp && sup ? `<button class="btn peq perigo" data-canc-op="${x0.op_lote_id}" style="margin-left:4px">↩</button>` : ''}
          ${!porOp && !concl && pode && tipo !== 'ESTAMPARIA' && (itens.length > 1 || tipo === 'FINALIZAÇÃO') ? `<button class="btn pri peq" data-fim-lote="${h(k)}" style="margin-left:8px">${tipo === 'FINALIZAÇÃO' ? 'Enviar lote todo' : '✔ Lançar lote'}</button>` : ''}</td></tr>
        ${itens.map(x => `<tr data-do="${h(k)}" ${aberto(k) ? '' : 'hidden'}>
          ${sel ? `<td><input type="checkbox" data-mk="${x.id}" ${marcados.has(x.id) ? 'checked' : ''}></td>` : ''}
          <td class="forte">${h(x.sublote)}${porOp ? `<div class="muted peq">${h(x.produto)}</div>` : ''}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td class="n forte">${num(x.qtd)}</td>
          <td class="peq">${h(origem(x))}</td>
          ${concl ? `<td class="n">${num(x.qtd_aprovada)}</td><td class="n">${num(x.qtd_conserto)}</td><td class="n">${num(x.qtd_perda)}</td><td>${x.destino ? chip(rotDestino(x.destino)) : '—'}</td>`
            : `<td>${h(x.responsavel || '')}</td>`}
          <td><div class="acoes">
            ${pode && !x.fim && tipo === 'INSPEÇÃO' ? `<button class="btn pri peq" data-fim="${x.id}">✔ Lançar</button>` : ''}
            ${pode && !x.fim && tipo === 'FINALIZAÇÃO' ? `<button class="btn peq" data-env="${x.id}" data-dest="ESTAMPARIA">→ Estamparia</button><button class="btn pri peq" data-env="${x.id}" data-dest="ESTOQUE">→ Estoque</button>` : ''}
            ${sup && x.fim ? `<button class="btn peq perigo" data-est="${x.id}" title="Estornar conclusão">↩</button>` : ''}
          </div></td></tr>`).join('')}`;
      }).join('') || `<tr><td colspan="${ncol}" class="vazio">Nada por aqui.</td></tr>`}</tbody></table></div>`;
  ligar();
  const acha = (id) => lista.find(x => x.id === id);
  el.querySelectorAll('[data-toggle]').forEach(tr => tr.onclick = (ev) => {
    if (ev.target.closest('button')) return;
    const k = tr.dataset.toggle, abrir = !aberto(k);
    abrir ? abertos.add(tipo + k) : abertos.delete(tipo + k);
    tr.querySelector('.seta').textContent = abrir ? '▾' : '▸';
    el.querySelectorAll('[data-do]').forEach(r => { if (r.dataset.do === k) r.hidden = !abrir; });
  });
  el.querySelector('#abrir-todos').onclick = () => { grupos.forEach((_, k) => abertos.add(tipo + k)); render(el, rota); };
  el.querySelector('#fechar-todos').onclick = () => { [...abertos].filter(k => k.startsWith(tipo)).forEach(k => abertos.delete(k)); render(el, rota); };
  el.querySelectorAll('[data-mk]').forEach(cb => cb.onchange = () => { cb.checked ? marcados.add(cb.dataset.mk) : marcados.delete(cb.dataset.mk); render(el, rota); });
  el.querySelectorAll('[data-sel-lote]').forEach(b => b.onclick = () => {
    const its = grupos.get(b.dataset.selLote); const todos = its.every(x => marcados.has(x.id));
    its.forEach(x => todos ? marcados.delete(x.id) : marcados.add(x.id)); render(el, rota);
  });
  el.querySelector('#gerar-op')?.addEventListener('click', () => gerarOp(lista.filter(x => marcados.has(x.id)), () => { marcados.clear(); st.aba = 'andamento'; render(el, rota); }));
  el.querySelectorAll('[data-ret-op]').forEach(b => b.onclick = () => retornoOp(lista.filter(x => x.op_lote_id === b.dataset.retOp), () => render(el, rota)));
  el.querySelectorAll('[data-imp-op]').forEach(b => b.onclick = () => enviarOp(b.dataset.impOp));
  el.querySelectorAll('[data-canc-op]').forEach(b => b.onclick = async () => {
    const m = await pedirTexto('Desfazer OP', 'Os sublotes voltam para "Aguardando OP". Só é possível se nada retornou ainda.', { botao: 'Desfazer OP' });
    if (m && await chamar(db, 'cancelar_op_estampa_lote', { p_op_id: b.dataset.cancOp, p_motivo: m })) { toast('OP desfeita.', 'ok'); render(el, rota); }
  });
  el.querySelectorAll('[data-fim]').forEach(b => b.onclick = () => concluir([acha(b.dataset.fim)], () => render(el, rota)));
  el.querySelectorAll('[data-env]').forEach(b => b.onclick = async () => {
    const x = acha(b.dataset.env), dest = b.dataset.dest;
    const v = await formModal({ titulo: `${x.sublote} → ${DESTINOS[dest]}`, texto: `${h(x.cor)} ${h(x.tamanho)} · ${x.qtd} peças na revisão. O que não for enviado continua aqui.`, botao: 'Enviar',
      campos: [{ k: 'qtd', r: 'Quantidade', tipo: 'number', valor: x.qtd, min: 1, max: x.qtd, req: true }, { k: 'obs', r: 'Observação' }],
      validar: (v) => !(v.qtd >= 1 && v.qtd <= x.qtd) ? `Quantidade entre 1 e ${x.qtd}.` : null });
    if (v && await chamar(db, 'retirar_da_etapa', { p_etapa_id: x.id, p_qtd: +v.qtd, p_destino: dest, p_obs: v.obs || null })) { toast(`${v.qtd} peça(s) → ${DESTINOS[dest]}.`, 'ok'); render(el, rota); }
  });
  el.querySelectorAll('[data-fim-lote]').forEach(b => b.onclick = () => concluir(grupos.get(b.dataset.fimLote).filter(x => !x.fim), () => render(el, rota)));
  el.querySelectorAll('[data-est]').forEach(b => b.onclick = async () => {
    const x = acha(b.dataset.est);
    const m = await pedirTexto(`Estornar ${x.sublote}`, 'A conclusão será desfeita (só se o destino ainda não usou as peças).', { botao: 'Estornar' });
    if (m && await chamar(db, 'estornar_etapa', { p_etapa_id: x.id, p_motivo: m })) { toast('Estornado.', 'ok'); render(el, rota); }
  });
}

function origem(x) {
  if (x.origem === 'CORTE') return 'Corte (antes da costura)';
  if (x.origem === 'RETORNO') return `Retorno ${x.faccao || ''}`;
  if (x.origem === 'CONSERTO') return `Conserto ${x.faccao || ''}`;
  return { 'INSPEÇÃO': 'Inspeção', 'ESTAMPARIA': 'Estamparia', 'FINALIZAÇÃO': 'Revisão' }[x.tipo] ? 'Etapa anterior' : 'Etapa anterior';
}
const rotDestino = (d) => d === 'FACÇÃO' ? 'Liberado p/ costura' : DESTINOS[d];

// Destinos por etapa: Inspeção → Revisão e Embalagem ou Estamparia; Revisão → Estoque (ou Estamparia)
function destinosDe(tipo, origemCorte) {
  if (tipo === 'INSPEÇÃO') return [['ESTOQUE', 'Estoque semi-acabado (liso)'], ['ESTAMPARIA', 'Estamparia']];
  return origemCorte ? [['FACÇÃO', 'Liberar para costura (facção)']] : [['ESTOQUE', 'Estoque semi-acabado (estampado)']];
}

// Conclui um ou vários sublotes (lote todo). Conserto vai sempre para a facção de origem.
async function concluir(itens, depois) {
  if (!itens.length) return;
  const x = itens[0], varios = itens.length > 1;
  const semFac = itens.some(i => !i.faccao_id);
  const cad = semFac ? await cadastros(db) : null;
  const destinos = destinosDe(x.tipo, x.origem === 'CORTE');
  modal({
    titulo: varios ? `Concluir ${TITULO[x.tipo].toLowerCase()} — lote ${x.lote}` : `Concluir ${TITULO[x.tipo].toLowerCase()} — ${x.sublote}`,
    largo: varios,
    corpo: `<form id="fe">
      <div class="tabela-wrap"><table><thead><tr><th>Sublote</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th class="n">Aprovadas</th><th class="n">Conserto</th><th class="n">Perda / descarte</th></tr></thead>
      <tbody>${itens.map(i => `<tr data-it="${i.id}"><td class="forte">${h(i.sublote)}</td><td>${h(i.cor)}</td><td>${h(i.tamanho)}</td><td class="n">${num(i.qtd)}</td>
        <td class="n"><input class="inp num" type="number" data-k="ap" min="0" max="${i.qtd}" value="${i.qtd}"></td>
        <td class="n"><input class="inp num" type="number" data-k="co" min="0" max="${i.qtd}" value="0"></td>
        <td class="n"><input class="inp num" type="number" data-k="pe" min="0" max="${i.qtd}" value="0"></td></tr>`).join('')}</tbody></table></div>
      <div class="grade g3" style="margin-top:10px">
        <label class="campo">Destino das aprovadas<select name="dest">${destinos.map(([k, r], n) => `<option value="${k}" ${n === 0 ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
        ${semFac ? `<label class="campo">Facção do conserto<select name="fac">${opcoes(cad.faccoes.filter(f => f.ativo), null)}</select></label>` : ''}
        <label class="campo">Observação<input name="obs"></label>
      </div>
      <p class="muted peq">Pode lançar só parte das peças: o que não for lançado continua aqui em saldo. ${semFac ? '' : 'Peças para conserto voltam para a facção de onde vieram.'}</p>
    </form>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Concluir', classe: 'pri', acao: async (m) => {
      const f = m.querySelector('#fe');
      const linhas = itens.map(i => { const tr = f.querySelector(`[data-it="${i.id}"]`), v = (k) => +tr.querySelector(`[data-k=${k}]`).value || 0; return { i, ap: v('ap'), co: v('co'), pe: v('pe') }; });
      const ruim = linhas.find(l => l.ap < 0 || l.co < 0 || l.pe < 0 || l.ap + l.co + l.pe > l.i.qtd);
      if (ruim) { toast(`${ruim.i.sublote}: aprovadas + conserto + perda não pode passar de ${ruim.i.qtd}.`, 'erro'); return false; }
      const lancar = linhas.filter(l => l.ap + l.co + l.pe > 0);
      if (!lancar.length) { toast('Informe a quantidade de ao menos um sublote.', 'erro'); return false; }
      const saldo = lancar.reduce((a, l) => a + l.i.qtd - l.ap - l.co - l.pe, 0);
      if (semFac && linhas.some(l => l.co > 0 && !l.i.faccao_id) && !f.fac.value) { toast('Escolha a facção que fará o conserto.', 'erro'); return false; }
      for (const l of lancar) {
        const ok = await chamar(db, 'concluir_etapa', { p_etapa_id: l.i.id, p_aprovada: l.ap, p_conserto: l.co, p_perda: l.pe, p_destino: l.ap > 0 ? f.dest.value : null,
          p_faccao_conserto: l.co > 0 && !l.i.faccao_id ? +f.fac.value : null, p_obs: f.obs.value || null });
        if (!ok) { depois(); return false; }
      }
      toast(`${lancar.length} lançamento(s) registrado(s).${saldo ? ` ${saldo} peça(s) continuam em saldo na ${TITULO[x.tipo].toLowerCase()}.` : ''}`, 'ok'); depois();
    } }]
  });
}

// ---------- OP de estamparia (sublotes inspecionados) ----------
async function emailEstamparia() {
  const [p] = await ler(db.from('parametros').select('valor').eq('chave', 'email_estamparia'));
  return p?.valor || '';
}

async function gerarOp(itens, depois) {
  if (!itens.length) return;
  const email = await emailEstamparia();
  const tot = itens.reduce((a, x) => a + x.qtd, 0);
  const v = await formModal({ titulo: 'Gerar OP de estamparia', texto: `${itens.length} sublote(s) · ${num(tot)} peças. Os sublotes passam para "Na estamparia".`, botao: 'Gerar OP', campos: [
    { k: 'prev', r: 'Previsão de retorno', tipo: 'date' },
    { k: 'estampa', r: 'Estampa' },
    { k: 'obs', r: 'Observação' },
    { k: 'email', r: 'E-mail da estamparia', valor: email }] });
  if (!v) return;
  const r = await chamar(db, 'gerar_op_estampa_lote', { p_etapas: itens.map(x => x.id), p_previsao: v.prev || null, p_estampa: v.estampa || null, p_obs: v.obs || null });
  if (!r) return;
  if ((v.email || '') !== email && v.email) await chamar(db, 'salvar_email_estamparia', { p_email: v.email });
  toast(`OP ${r.numero} gerada.`, 'ok');
  depois();
  enviarOp(r.id);
}

// Monta o resumo da OP: e-mail (abre o programa de e-mail já preenchido) e impressão
async function enviarOp(opId) {
  const its = await ler(db.from('v_etapas').select('*').eq('op_lote_id', opId).order('lote').order('tamanho_ordem'));
  if (!its.length) return;
  const o = its[0], email = await emailEstamparia(), tot = its.reduce((a, x) => a + x.qtd, 0);
  const lotes = new Map(); its.forEach(x => { const k = x.lote + '|' + x.produto; if (!lotes.has(k)) lotes.set(k, []); lotes.get(k).push(x); });
  const produtos = [...new Set(its.map(x => x.produto))].join(' / ');
  // Mesmo texto do AppSheet (ação "ABRIR CHAT" da tabela OP ESTAMPARIA)
  const assunto = `OP ${o.op_numero} - ${produtos} - ESTAMPARIA`;
  const tams = [...new Map(its.map(x => [x.tamanho, x.tamanho_ordem ?? 0])).entries()].sort((p, q) => p[1] - q[1]).map(t => t[0]);
  const variosLotes = lotes.size > 1;
  const linhas = [...lotes.values()].flatMap(l => [...(variosLotes ? [`Lote ${l[0].lote} · ${l[0].produto}`] : []),
    ...l.map(x => `${x.tamanho} — ${x.cor} — ${x.qtd} un.`), ...(variosLotes ? [''] : [])]);
  const texto = [`📦 OP ${o.op_numero} – ${produtos}`, '', `📅 Data: ${data(o.op_data)}`, `⏳ Previsão: ${o.op_previsao ? data(o.op_previsao) : ''}`,
    `🖨️ Estampa: ${o.op_estampa || ''}`, '', 'GRADE / COR / QTD', '', ...linhas, '', '📊 TOTAL POR GRADE', '',
    ...tams.map(t => `${t}: ${its.filter(x => x.tamanho === t).reduce((a, x) => a + x.qtd, 0)}`), '', `📊 TOTAL OP: ${tot} peças`].join('\n');
  modal({
    titulo: `OP de estamparia nº ${o.op_numero}`,
    corpo: `<p><b>Assunto:</b> ${h(assunto)}</p><pre style="white-space:pre-wrap;font-size:12px;max-height:340px;overflow:auto;background:#f8fafc;padding:10px;border-radius:8px">${h(texto)}</pre>
      ${email ? `<p class="muted peq">Será enviado para <b>${h(email)}</b>.</p>` : '<p class="muted peq">Nenhum e-mail da estamparia cadastrado: informe ao gerar a próxima OP.</p>'}`,
    botoes: [{ texto: 'Fechar' },
      { texto: '🖨 Imprimir', acao: async () => { imprimirOp(o, lotes, tot); } },
      { texto: '✉ Enviar por e-mail', classe: 'pri', acao: async () => {
        location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(texto)}`;
      } }]
  });
}

function imprimirOp(o, lotes, tot) {
  imprimirHtml(`<div class="romaneio"><h1>${h(EMPRESA)} — OP DE ESTAMPARIA Nº ${o.op_numero}</h1>
    <div>Envio: <b>${data(o.op_data)}</b>${o.op_previsao ? ` · Previsão: <b>${data(o.op_previsao)}</b>` : ''}${o.op_estampa ? ` · Estampa: <b>${h(o.op_estampa)}</b>` : ''} · Total: <b>${num(tot)} peças</b></div>
    <table><thead><tr><th>Lote</th><th>Produto</th><th>Sublote</th><th>Cor</th><th>Tam.</th><th>Qtd</th></tr></thead>
    <tbody>${[...lotes.values()].flat().map(x => `<tr><td>${h(x.lote)}</td><td>${h(x.produto)}</td><td>${h(x.sublote)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td style="text-align:right">${num(x.qtd)}</td></tr>`).join('')}</tbody></table>
    <div class="assin"><div>Enviado por</div><div>Estamparia — recebido em ___/___/____</div></div></div>`);
}

async function retornoOp(itens, depois) {
  const x = itens[0], todosCorte = itens.every(i => i.origem === 'CORTE');
  const destinos = todosCorte ? [['FACÇÃO', 'Liberar para costura (facção)']] : [['ESTOQUE', 'Estoque semi-acabado (estampado)']];
  modal({
    titulo: `Retorno da OP ${x.op_numero}`, largo: true,
    corpo: `<form id="fr"><div class="tabela-wrap"><table><thead><tr><th>Lote</th><th>Sublote</th><th>Cor</th><th>Tam.</th><th class="n">Na OP</th><th class="n">Coletadas</th><th class="n">Perda</th></tr></thead>
      <tbody>${itens.map(i => `<tr data-it="${i.id}"><td>${h(i.lote)}</td><td class="forte">${h(i.sublote)}</td><td>${h(i.cor)}</td><td>${h(i.tamanho)}</td><td class="n">${num(i.qtd)}</td>
        <td class="n"><input class="inp num" type="number" data-k="ok" min="0" max="${i.qtd}" value="${i.qtd}"></td>
        <td class="n"><input class="inp num" type="number" data-k="pe" min="0" max="${i.qtd}" value="0"></td></tr>`).join('')}</tbody></table></div>
      <p class="muted peq" style="margin-top:8px">Coleta parcial: lance só o que voltou agora; o restante continua na OP.</p>
      <label class="campo" style="margin-top:6px;max-width:320px">Destino das peças estampadas<select name="dest">${destinos.map(([k, r]) => `<option value="${k}">${r}</option>`).join('')}</select></label></form>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Registrar retorno', classe: 'pri', acao: async (m) => {
      const f = m.querySelector('#fr');
      const its = itens.map(i => { const tr = f.querySelector(`[data-it="${i.id}"]`); return { i, ok: +tr.querySelector('[data-k=ok]').value || 0, pe: +tr.querySelector('[data-k=pe]').value || 0 }; });
      const ruim = its.find(l => l.ok < 0 || l.pe < 0 || l.ok + l.pe > l.i.qtd);
      if (ruim) { toast(`${ruim.i.sublote}: coletadas + perda não pode passar de ${ruim.i.qtd}.`, 'erro'); return false; }
      if (!its.some(l => l.ok + l.pe > 0)) { toast('Informe a quantidade coletada de ao menos um sublote.', 'erro'); return false; }
      if (!await chamar(db, 'retorno_op_estampa_lote', { p_op_id: x.op_lote_id, p_itens: its.map(l => ({ etapa_id: l.i.id, ok: l.ok, perda: l.pe })), p_destino: f.dest.value })) return false;
      toast('Retorno da OP registrado.', 'ok'); depois();
    } }]
  });
}

// ---------- OP de estamparia a partir do estoque ----------
async function renderOps(el, rota, cabHtml, ligar, st) {
  const lista = (await ler(db.from('v_ops_estamparia').select('*').order('data', { ascending: false }).limit(300)))
    .filter(o => contem(o, ['numero', 'produto', 'cor', 'estampa', 'pedido_numero'], st.busca));
  const pode = tem('estamparia'), sup = tem('supervisor');
  el.innerHTML = `${cabHtml}
    <div class="tabela-wrap"><table><thead><tr><th>OP</th><th>Data</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Estampa</th><th>Pedido</th><th>Previsão</th><th>Status</th><th></th></tr></thead>
    <tbody>${lista.map(o => `<tr><td class="forte">${o.numero}</td><td>${data(o.data)}</td><td>${h(o.produto)}</td><td>${h(o.cor)}</td><td>${h(o.tamanho)}</td>
      <td class="n">${num(o.qtd)}${o.qtd_retorno || o.qtd_perda ? ` <span class="muted peq">(${num(o.qtd_retorno || 0)} coletadas${o.qtd_perda ? `, ${num(o.qtd_perda)} perda` : ''})</span>` : ''}</td><td>${h(o.estampa || '')}</td><td>${o.pedido_numero || ''}</td>
      <td>${data(o.previsao)}</td><td>${chip(o.status, o.status === 'Concluída' ? 'ok' : o.status === 'Atrasada' ? 'erro' : 'alerta')}</td>
      <td><div class="acoes">${pode && !o.retorno_em ? `<button class="btn pri peq" data-ret="${o.id}">Coletar</button>` : ''}
        ${sup ? `<button class="btn peq perigo" data-canc="${o.id}">↩</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="11" class="vazio">Nenhuma OP.</td></tr>'}</tbody></table></div>`;
  ligar();
  el.querySelector('#nova-op')?.addEventListener('click', () => novaOp(() => render(el, rota)));
  el.querySelectorAll('[data-ret]').forEach(b => b.onclick = async () => {
    const o = lista.find(x => x.id === b.dataset.ret);
    const pend = o.qtd - (o.qtd_retorno || 0) - (o.qtd_perda || 0);
    const v = await formModal({ titulo: `Coletar OP ${o.numero}`, texto: `${h(o.produto)} ${h(o.cor)} ${h(o.tamanho)} · ${pend} peça(s) na estamparia. Pode coletar só uma parte: o restante continua na OP.`, botao: 'Registrar coleta', campos: [
      { k: 'ok', r: 'Peças estampadas (vão para o estoque estampado)', tipo: 'number', valor: pend, min: 0, max: pend }, { k: 'perda', r: 'Perdidas', tipo: 'number', valor: 0, min: 0, max: pend }],
      validar: (v) => { const t = (v.ok || 0) + (v.perda || 0); return t < 1 || t > pend ? `Coletadas + perdidas entre 1 e ${pend}.` : null; } });
    if (v && await chamar(db, 'concluir_op_estamparia', { p_op_id: o.id, p_qtd: v.ok || 0, p_perda: v.perda || 0 })) { toast('Retorno registrado.', 'ok'); render(el, rota); }
  });
  el.querySelectorAll('[data-canc]').forEach(b => b.onclick = async () => {
    const m = await pedirTexto('Cancelar / estornar OP', 'Se a OP já retornou, o retorno é desfeito; se não, a OP é apagada e as peças voltam ao estoque.', { botao: 'Confirmar' });
    if (m && await chamar(db, 'cancelar_op_estamparia', { p_op_id: b.dataset.canc, p_motivo: m })) { toast('Feito.', 'ok'); render(el, rota); }
  });
}

export async function novaOp(depois, pre = {}) {
  const cad = await cadastros(db);
  const pedidos = await ler(db.from('v_pedidos').select('id,numero,cliente').eq('status', 'Aberto').order('numero', { ascending: false }));
  const v = await formModal({ titulo: 'Nova OP de estamparia', texto: 'As peças saem do estoque liso agora e voltam como estampadas na coleta da OP (aba OPs do estoque da Estamparia).', botao: 'Criar OP', campos: [
    { k: 'produto', r: 'Produto', tipo: 'select', opcoes: ops(cad.produtos, pre.produto_id), valor: pre.produto_id, req: true },
    { k: 'cor', r: 'Cor', tipo: 'select', opcoes: ops(cad.cores, pre.cor_id), valor: pre.cor_id, req: true },
    { k: 'tam', r: 'Tamanho', tipo: 'select', opcoes: ops(cad.tamanhos, pre.tamanho_id), valor: pre.tamanho_id, req: true },
    { k: 'qtd', r: 'Quantidade', tipo: 'number', min: 1, req: true, valor: pre.qtd },
    { k: 'estampa', r: 'Estampa', req: true },
    { k: 'prev', r: 'Previsão de retorno', tipo: 'date' },
    { k: 'pedido', r: 'Pedido (opcional)', tipo: 'select', opcoes: pedidos.map(p => [p.id, `${p.numero} · ${p.cliente}`]), vazio: 'Sem pedido' },
    { k: 'obs', r: 'Observação' }] });
  if (!v) return;
  if (await chamar(db, 'criar_op_estamparia', { p_produto_id: +v.produto, p_cor_id: +v.cor, p_tamanho_id: +v.tam, p_qtd: v.qtd, p_estampa: v.estampa, p_previsao: v.prev, p_pedido_id: v.pedido, p_obs: v.obs })) {
    toast('OP criada.', 'ok'); depois && depois();
  }
}
