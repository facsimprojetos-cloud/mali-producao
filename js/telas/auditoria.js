// Auditoria: revisar corte a corte (aguardando envio) e remessa a remessa (em aberto na facção).
// Cada item pode ser CONFERIDO (existe de fato) ou OCULTO (sai do BI/Kanban; nada é apagado). Casos mais estranhos primeiro.
import { db } from '../app.js';
import { h, num, data, chip, chamar, toast, modal } from '../util.js';

let aba = 'cortes';
const f = { sit: 'pendente', q: '', fac: '', dias: '' };
let dados = { cortes: null, faccao: null };
let sel = new Set();
let abertos = new Set();

const MOTIVOS = ['Não existe mais fisicamente', 'Já foi produzido/entregue (faltou lançar no sistema)', 'Lançamento de teste', 'Duplicado', 'Cancelado', 'Outro'];

export async function render(el) {
  if (!dados[aba]) {
    el.innerHTML = '<div class="vazio"><div class="spinner" style="margin:auto"></div></div>';
    dados[aba] = await chamar(db, aba === 'cortes' ? 'auditoria_cortes' : 'auditoria_faccao', {});
    if (!dados[aba]) { el.innerHTML = '<div class="card vazio">Não foi possível carregar a auditoria.</div>'; return; }
  }
  const D = dados[aba];
  const cortes = aba === 'cortes';
  const q = f.q.trim().toUpperCase();
  const lista = D.filter(x =>
    (f.sit === 'todos' || (f.sit === 'pendente' ? ['PENDENTE', 'PARCIAL'].includes(x.situacao) : x.situacao === f.sit.toUpperCase()))
    && (!f.dias || x.dias >= Number(f.dias))
    && (!f.fac || x.faccao === f.fac)
    && (!q || JSON.stringify([x.lote, x.lotes, x.produto, x.produtos, x.codigo, x.faccao, x.remessa]).toUpperCase().includes(q)));
  const conta = (s) => D.filter(x => s === 'PENDENTE' ? ['PENDENTE', 'PARCIAL'].includes(x.situacao) : x.situacao === s);
  const pecas = (arr) => arr.reduce((s, x) => s + x.pecas, 0);
  const facs = cortes ? [] : [...new Set(D.map(x => x.faccao))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  sel = new Set([...sel].filter(id => lista.some(x => chave(x) === id)));
  const LIM = 300;
  el.innerHTML = `
    <div class="cab"><div><h1>Auditoria</h1><p>Confira corte a corte e remessa a remessa o que está parado. <b>Conferir</b> confirma que existe de fato; <b>Ocultar</b> tira do BI e do Kanban sem apagar nada (dá para desfazer). Os casos mais estranhos aparecem primeiro.</p></div></div>
    <div class="abas">${[['cortes', '✂️ Cortes parados (aguardando envio)'], ['faccao', '🧵 Em aberto nas facções']].map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${t}</button>`).join('')}</div>
    <div class="grade g3 au-kpis">
      ${[['PENDENTE', 'A auditar', 'pendente'], ['CONFERIDO', 'Conferidos (ativos)', 'conferido'], ['OCULTO', 'Ocultos', 'oculto']].map(([s, r, k]) => {
        const a = conta(s); return `<button class="kpi ${f.sit === k ? 'sel' : ''}" data-sit="${k}"><div class="rot">${r}</div><div class="val">${num(a.length)} <small>${cortes ? 'cortes' : 'remessas'}</small></div><div class="peq muted">${num(pecas(a))} peças</div></button>`;
      }).join('')}
    </div>
    <div class="filtros">
      <label class="campo" style="flex:1 1 240px">Buscar<input id="au-q" value="${h(f.q)}" placeholder="${cortes ? 'Lote, produto…' : 'Facção, remessa, lote, produto…'}"></label>
      ${cortes ? '' : `<label class="campo">Facção<select id="au-fac"><option value="">Todas</option>${facs.map(x => `<option ${x === f.fac ? 'selected' : ''}>${h(x)}</option>`).join('')}</select></label>`}
      <label class="campo">Parado há<select id="au-dias">${[['', 'Qualquer tempo'], ['30', '30+ dias'], ['60', '60+ dias'], ['90', '90+ dias'], ['180', '180+ dias'], ['300', '300+ dias']].map(([v, t]) => `<option value="${v}" ${f.dias === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="campo">Situação<select id="au-sit">${[['pendente', 'A auditar'], ['conferido', 'Conferidos'], ['oculto', 'Ocultos'], ['todos', 'Todos']].map(([v, t]) => `<option value="${v}" ${f.sit === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <button class="btn peq" id="au-rec" style="align-self:end;margin-bottom:6px" title="Recarregar">↻</button>
    </div>
    <div class="tabela-wrap"><table class="au-tab"><thead><tr><th style="width:34px"><input type="checkbox" id="au-todos" title="Selecionar todos da lista"></th><th>Sinais</th>
      ${cortes ? '<th>Lote</th><th>Produto</th><th>Cortado em</th>' : '<th>Facção</th><th>Remessa</th><th>Lotes / produtos</th><th>Enviado em</th><th>Previsão</th>'}
      <th class="n">Dias</th><th class="n">Peças ${cortes ? 'paradas' : 'em aberto'}</th><th>Situação</th><th style="width:200px"></th></tr></thead>
      <tbody>${lista.slice(0, LIM).map(x => linha(x, cortes)).join('') || `<tr><td colspan="${cortes ? 9 : 11}" class="vazio">Nada aqui com esses filtros.</td></tr>`}</tbody></table></div>
    ${lista.length > LIM ? `<p class="muted peq">Mostrando ${LIM} de ${num(lista.length)}. Use os filtros para ver o resto.</p>` : ''}
    <div class="au-barra" id="au-barra" hidden><span id="au-sel"></span>
      <button class="btn" data-acao="CONFERIDO">✓ Conferir</button><button class="btn perigo" data-acao="OCULTO">🙈 Ocultar…</button><button class="btn" data-acao="DESFAZER">↺ Desfazer</button><button class="btn peq" id="au-limpar">Limpar seleção</button></div>`;

  const re = () => render(el);
  el.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { aba = b.dataset.aba; sel.clear(); abertos.clear(); f.fac = ''; re(); });
  el.querySelectorAll('[data-sit]').forEach(b => b.onclick = () => { f.sit = b.dataset.sit; sel.clear(); re(); });
  el.querySelector('#au-sit').onchange = (e) => { f.sit = e.target.value; sel.clear(); re(); };
  el.querySelector('#au-dias').onchange = (e) => { f.dias = e.target.value; re(); };
  el.querySelector('#au-fac')?.addEventListener('change', (e) => { f.fac = e.target.value; re(); });
  let t = null; el.querySelector('#au-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value; re(); const i = el.querySelector('#au-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); });
  el.querySelector('#au-rec').onclick = () => { dados[aba] = null; re(); };
  const visiveis = lista.slice(0, LIM);
  const todos = el.querySelector('#au-todos');
  todos.checked = visiveis.length > 0 && visiveis.every(x => sel.has(chave(x)));
  todos.onchange = () => { visiveis.forEach(x => todos.checked ? sel.add(chave(x)) : sel.delete(chave(x))); re(); };
  el.querySelectorAll('[data-sel]').forEach(c => c.onchange = () => { c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); c.closest('tr').classList.toggle('au-sel', c.checked); barra(); });
  el.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => { const k = b.dataset.abrir; abertos.has(k) ? abertos.delete(k) : abertos.add(k); re(); });
  el.querySelectorAll('[data-um]').forEach(b => b.onclick = () => { const [k, acao] = b.dataset.um.split('|'); aplicar([D.find(x => chave(x) === k)], acao, re); });
  el.querySelectorAll('[data-acao]').forEach(b => b.onclick = () => aplicar(D.filter(x => sel.has(chave(x))), b.dataset.acao, re));
  el.querySelector('#au-limpar').onclick = () => { sel.clear(); re(); };
  const barra = () => {
    const b = el.querySelector('#au-barra'), it = D.filter(x => sel.has(chave(x)));
    b.hidden = !it.length;
    el.querySelector('#au-sel').innerHTML = `<b>${it.length}</b> selecionado${it.length === 1 ? '' : 's'} · ${num(pecas(it))} peças`;
  };
  barra();
}

const chave = (x) => x.corte_id || x.remessa_id;

function sinais(x, cortes) {
  const s = [];
  if (x.dias >= 300) s.push(chip(`${x.dias}+ dias`, 'erro')); else if (x.dias >= 90) s.push(chip(`${x.dias} dias`, 'alerta'));
  if (cortes) {
    if (x.sem_cadastro) s.push(chip('Sem produto/cor/tamanho', 'erro'));
    if (x.produto_inativo) s.push(chip('Produto inativo', 'erro'));
    if (x.importado) s.push(chip('Veio do AppSheet', ''));
    if (x.parcial) s.push(chip('Parte já foi enviada', 'info'));
  } else {
    if (x.teste) s.push(chip('Facção de teste', 'erro'));
    if (!x.faccao_ativa) s.push(chip('Facção inativa', 'erro'));
    if (x.atraso) s.push(chip(`${x.atraso}d de atraso`, x.atraso > 30 ? 'erro' : 'alerta'));
    if (x.nada_voltou) s.push(chip('Nada voltou', 'alerta')); else s.push(chip(`voltaram ${num(x.voltaram)} de ${num(x.enviadas)}`, 'info'));
    if (x.importado) s.push(chip('Veio do AppSheet', ''));
  }
  return s.join(' ');
}

function situacao(x) {
  const m = { PENDENTE: ['A auditar', ''], PARCIAL: ['Parcial', 'alerta'], CONFERIDO: ['✓ Conferido', 'ok'], OCULTO: ['Oculto', 'erro'] }[x.situacao];
  return `${chip(m[0], m[1])}${x.motivo && x.situacao !== 'PENDENTE' ? `<div class="muted peq">${h(x.motivo)}</div>` : ''}${x.aud_em ? `<div class="muted peq">${data(x.aud_em)}</div>` : ''}`;
}

function linha(x, cortes) {
  const k = chave(x), ab = abertos.has(k);
  const acoes = `<div class="acoes">
    ${x.situacao !== 'CONFERIDO' ? `<button class="btn peq" data-um="${k}|CONFERIDO" title="Existe de fato: continua no BI">✓</button>` : ''}
    ${x.situacao !== 'OCULTO' ? `<button class="btn peq perigo" data-um="${k}|OCULTO" title="Tirar do BI e do Kanban">Ocultar</button>` : ''}
    ${x.situacao !== 'PENDENTE' ? `<button class="btn peq" data-um="${k}|DESFAZER" title="Voltar para 'a auditar'">↺</button>` : ''}
    <button class="btn peq" data-abrir="${k}" title="Ver itens">${ab ? '▾' : '▸'}</button></div>`;
  const cols = cortes
    ? `<td class="forte"><a href="#/bi?lote=${encodeURIComponent(x.lote)}" title="Rastrear o lote">${h(x.lote)}</a></td><td>${x.codigo ? `<span class="muted peq">${h(x.codigo)}</span> ` : ''}${h(x.produto)}</td><td>${data(x.data)}</td>`
    : `<td class="forte">${h(x.faccao)}${x.interna ? ` ${chip('interna', 'info')}` : ''}</td><td>Nº ${x.remessa}</td><td class="peq">${h(x.lotes)}<div class="muted">${h(x.produtos)}</div></td><td>${data(x.data)}</td><td>${x.previsao ? data(x.previsao) : '—'}</td>`;
  const det = !ab ? '' : `<tr class="au-det"><td></td><td colspan="${cortes ? 8 : 10}"><div class="au-itens">${x.itens.map(i => cortes
    ? `<span class="${i.sit ? 'sit-' + i.sit.toLowerCase() : ''}"><b>${h(i.sub)}</b> ${h(i.cor)} ${h(i.tam)} · <b>${num(i.qtd)}</b> de ${num(i.cortada)} pç parado${i.qtd === 1 ? '' : 's'}</span>`
    : `<span class="${i.sit ? 'sit-' + i.sit.toLowerCase() : ''}"><b>${h(i.sub)}</b> ${h(i.produto)} ${h(i.cor)} ${h(i.tam)} · enviadas ${num(i.qtd)}, voltaram ${num(i.voltou)}, <b>faltam ${num(i.saldo)}</b></span>`).join('')}</div></td></tr>`;
  return `<tr class="${sel.has(k) ? 'au-sel' : ''} au-${x.situacao.toLowerCase()}"><td><input type="checkbox" data-sel="${k}" ${sel.has(k) ? 'checked' : ''}></td><td class="au-sinais">${sinais(x, cortes)}</td>
    ${cols}<td class="n">${num(x.dias)}</td><td class="n forte">${num(x.pecas)}</td><td>${situacao(x)}</td><td>${acoes}</td></tr>${det}`;
}

async function aplicar(itens, acao, re) {
  itens = itens.filter(Boolean);
  if (!itens.length) return;
  const ids = itens.flatMap(x => x.itens.map(i => i.id));
  const tipo = aba === 'cortes' ? 'SUBLOTE' : 'ENVIO';
  const pc = itens.reduce((s, x) => s + x.pecas, 0);
  const fazer = async (situacao, motivo) => {
    const n = await chamar(db, 'auditar', { p_tipo: tipo, p_ids: ids, p_situacao: situacao, p_motivo: motivo || null });
    if (n == null) return false;
    toast(acao === 'DESFAZER' ? 'Voltou para "a auditar".' : acao === 'OCULTO' ? `${itens.length} ocultado(s): ${num(pc)} peças saem do BI e do Kanban.` : `${itens.length} conferido(s).`, 'ok');
    dados[aba] = null; sel.clear(); re();
  };
  if (acao === 'CONFERIDO') return fazer('CONFERIDO', 'Conferido: existe de fato');
  if (acao === 'DESFAZER') return fazer(null);
  modal({
    titulo: `Ocultar ${itens.length} ${aba === 'cortes' ? 'corte' : 'remessa'}${itens.length === 1 ? '' : 's'} (${num(pc)} peças)`,
    corpo: `<p class="muted">Sai do BI, do Kanban e das contagens de "aguardando envio" / "na facção". Nada é apagado e dá para desfazer aqui na Auditoria.</p>
      <form id="au-f" class="grade"><label class="campo">Motivo<select name="m">${MOTIVOS.map(m => `<option>${h(m)}</option>`).join('')}</select></label>
      <label class="campo">Observação (opcional)<input name="o" placeholder="Ex.: contado no estoque em 10/12, não achamos"></label></form>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Ocultar', classe: 'perigo', acao: async (m) => {
      const fm = m.querySelector('#au-f'), mot = [fm.m.value, fm.o.value.trim()].filter(Boolean).join(' — ');
      return (await fazer('OCULTO', mot)) !== false;
    } }],
  });
}
