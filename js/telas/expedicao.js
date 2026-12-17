import { db, tem } from '../app.js';
import { EMPRESA } from '../config.js';
import { h, num, moeda, data, dataHora, chip, chamar, ler, cadastros, toast, formModal, ops, pedirTexto, confirmar, contem, modal, imprimirHtml } from '../util.js';

// Expedição: pedidos de saída (vários produtos embalados), tipo de saída, folha e previsão de recebimento.
let aba = 'abertos';
let busca = '';
const COR = { Aberto: 'alerta', Fechado: 'ok', Cancelado: 'erro' };
const CAT = { LISO: 'Liso', ESTAMPADO: 'Estampado' };

export async function render(el) {
  const pode = tem('estoque') || tem('comercial'), sup = tem('supervisor');
  const podePreco = tem('comercial') || tem('financeiro') || tem('cadastros');
  const fin = tem('financeiro');
  el.innerHTML = `
    <div class="cab"><div><h1>Expedição</h1><p>Pedido de saída: junte as peças embaladas (vários produtos), escolha o tipo de saída e feche o pedido (sai a folha de separação).
      O financeiro coloca os preços na hora de imprimir o <b>romaneio de entrega</b> — aí entra na previsão de recebimento. Marketplace (loja própria) entra no estoque da loja aguardando conferência.</p></div>
      ${pode ? '<button class="btn acento" id="novo">+ Novo pedido de saída</button>' : ''}</div>
    <div class="abas">
      <button data-a="abertos" class="${aba === 'abertos' ? 'ativo' : ''}">Pedidos abertos</button>
      <button data-a="fechados" class="${aba === 'fechados' ? 'ativo' : ''}">Fechados</button>
      <button data-a="previsao" class="${aba === 'previsao' ? 'ativo' : ''}">Previsão de recebimento</button>
      <button data-a="precos" class="${aba === 'precos' ? 'ativo' : ''}">Preços por tipo de saída</button>
      <button data-a="tipos" class="${aba === 'tipos' ? 'ativo' : ''}">Tipos de saída</button>
      <button data-a="antigo" class="${aba === 'antigo' ? 'ativo' : ''}">Histórico (antigo)</button>
    </div>
    <div class="filtros"><label class="campo">Buscar<input id="busca" value="${h(busca)}" placeholder="Nº, cliente, tipo, produto…"></label></div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  el.querySelector('#busca').onchange = (e) => { busca = e.target.value; render(el); };
  el.querySelector('#novo')?.addEventListener('click', () => novoPedido(() => { aba = 'abertos'; render(el); }));
  const alvo = el.querySelector('#alvo');

  if (aba === 'precos') return renderPrecos(alvo, el, podePreco);
  if (aba === 'tipos') return renderTipos(alvo, el, podePreco);
  if (aba === 'antigo') return renderAntigo(alvo);
  if (aba === 'previsao') return renderPrevisao(alvo);

  let q = db.from('v_saidas').select('*').limit(400);
  q = aba === 'abertos' ? q.eq('status', 'Aberto').order('numero', { ascending: false }) : q.in('status', ['Fechado', 'Cancelado']).order('numero', { ascending: false });
  const lista = (await ler(q)).filter(s => contem(s, ['numero', 'cliente', 'destinatario', 'tipo_saida', 'obs'], busca));
  alvo.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Nº</th><th>Criado</th><th>Tipo de saída</th><th>Cliente / destinatário</th><th class="n">Itens</th><th class="n">Peças</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead>
    <tbody>${lista.map(s => `<tr><td class="forte">#${s.numero}</td><td class="peq">${dataHora(s.criado_em)}</td><td>${h(s.tipo_saida)}</td><td>${h(s.cliente || s.destinatario || '—')}</td>
      <td class="n">${num(s.itens)}</td><td class="n">${num(s.pecas)}</td><td class="n">${!s.gera_valor ? '<span class="muted">sem valor</span>' : s.precos_em ? moeda(s.valor_previsto) : (s.status === 'Fechado' ? chip('preço a definir', 'alerta') : '—')}</td>
      <td>${chip(s.status, COR[s.status])}${s.loja_aguardando ? ' ' + chip('loja: aguardando conferência', 'info') : ''}</td>
      <td><div class="acoes"><button class="btn peq pri" data-abrir="${s.id}">Abrir</button>${s.status === 'Fechado' ? `<button class="btn peq" data-folha="${s.id}">🖨 Folha</button>` : ''}
        ${s.status === 'Fechado' && fin ? `<button class="btn peq acento" data-rom="${s.id}">💲 Romaneio</button>` : ''}</div></td></tr>`).join('')
      || `<tr><td colspan="9" class="vazio">${aba === 'abertos' ? 'Nenhum pedido aberto. Envie peças embaladas pela tela de Embalagem ou crie um pedido novo.' : 'Nenhum pedido.'}</td></tr>`}</tbody></table></div>`;
  alvo.querySelectorAll('[data-abrir]').forEach(b => b.onclick = () => abrirPedido(b.dataset.abrir, () => render(el), { pode, sup }));
  alvo.querySelectorAll('[data-folha]').forEach(b => b.onclick = () => folha(b.dataset.folha));
  alvo.querySelectorAll('[data-rom]').forEach(b => b.onclick = () => romaneio(b.dataset.rom, () => render(el)));
}

// Financeiro: coloca os preços e imprime o romaneio de entrega (recalcula a previsão de recebimento)
async function romaneio(id, depois) {
  const [[s], itens] = await Promise.all([ler(db.from('v_saidas').select('*').eq('id', id)), ler(db.from('v_saida_itens').select('*').eq('saida_id', id).order('produto').order('cor').order('tamanho_ordem'))]);
  const soma = (m) => itens.reduce((a, i) => a + i.qtd * (+m.querySelector(`[data-pr="${i.id}"]`).value || 0), 0);
  modal({
    titulo: `Romaneio de entrega — pedido #${s.numero}`, largo: true,
    corpo: `<p class="peq">${h(s.tipo_saida)} · ${h(s.cliente || s.destinatario || '—')}${s.gera_valor ? '' : ' · <b>tipo sem valor</b>: o romaneio sai com os preços, mas não entra na previsão de recebimento.'}</p>
      <div class="tabela-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th class="n">R$ unit.</th><th class="n">Total</th></tr></thead>
      <tbody>${itens.map(i => `<tr><td>${h(i.codigo || '')}</td><td>${h(i.produto)}</td><td>${h(i.cor)}</td><td>${h(i.tamanho)}</td><td class="n">${num(i.qtd)}</td>
        <td class="n"><input class="inp num" type="number" min="0" step="0.01" style="width:100px" data-pr="${i.id}" value="${Number(i.preco_unit) ? Number(i.preco_unit).toFixed(2) : ''}"></td><td class="n" data-tt="${i.id}"></td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6" class="forte">Total</td><td class="n forte" id="rom-tot"></td></tr></tfoot></table></div>
      <p class="muted peq">Os campos vêm com o preço da aba "Preços por tipo de saída", quando houver. Pode digitar um preço para todos os itens do mesmo produto e depois ajustar.</p>`,
    aoAbrir: (m) => {
      const at = () => { itens.forEach(i => { m.querySelector(`[data-tt="${i.id}"]`).textContent = moeda(i.qtd * (+m.querySelector(`[data-pr="${i.id}"]`).value || 0)); }); m.querySelector('#rom-tot').textContent = moeda(soma(m)); };
      m.addEventListener('input', (e) => {
        const inp = e.target.closest('[data-pr]'); if (!inp) return;
        const it = itens.find(i => i.id === inp.dataset.pr);
        // mesmo produto ainda sem preço recebe o valor digitado
        itens.filter(i => i.produto_id === it.produto_id && i.id !== it.id).forEach(i => { const o = m.querySelector(`[data-pr="${i.id}"]`); if (!o.value || o.dataset.auto) { o.value = inp.value; o.dataset.auto = '1'; } });
        at();
      });
      at();
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar preços e imprimir romaneio', classe: 'pri', acao: async (m) => {
      const lista = itens.map(i => ({ item_id: i.id, preco: +m.querySelector(`[data-pr="${i.id}"]`).value || 0 }));
      if (lista.some(x => !(x.preco > 0)) && !await confirmar('Itens sem preço', 'Há itens com preço zero. Imprimir assim mesmo?', 'Imprimir')) return false;
      if (await chamar(db, 'definir_precos_saida', { p_saida_id: id, p_itens: lista }) === null) return false;
      toast('Preços salvos.', 'ok'); folha(id, true); depois();
    } }],
  });
}

async function novoPedido(depois) {
  const [tipos, cad] = await Promise.all([ler(db.from('tipos_saida').select('*').eq('ativo', true).order('ordem')), cadastros(db)]);
  const v = await formModal({ titulo: 'Novo pedido de saída', texto: 'Depois inclua as peças embaladas (tela Embalagem → Embalados → Enviar para pedido).', botao: 'Criar pedido', campos: [
    { k: 'tipo', r: 'Tipo de saída', tipo: 'select', opcoes: tipos.map(t => [t.id, t.nome]), req: true },
    { k: 'cli', r: 'Cliente cadastrado', tipo: 'select', opcoes: ops(cad.clientes), vazio: '—' },
    { k: 'dest', r: 'Destinatário (se não for cliente cadastrado)' },
    { k: 'prev', r: 'Previsão de recebimento', tipo: 'date' },
    { k: 'obs', r: 'Observação' }] });
  if (v && await chamar(db, 'criar_saida', { p_tipo_saida_id: +v.tipo, p_cliente_id: v.cli ? +v.cli : null, p_destinatario: v.dest || null, p_obs: v.obs || null, p_previsao: v.prev || null })) {
    toast('Pedido criado.', 'ok'); depois();
  }
}

async function abrirPedido(id, depois, { pode, sup }) {
  const [[s], itens, tipos, cad] = await Promise.all([
    ler(db.from('v_saidas').select('*').eq('id', id)),
    ler(db.from('v_saida_itens').select('*').eq('saida_id', id).order('produto').order('cor').order('tamanho_ordem')),
    ler(db.from('tipos_saida').select('*').order('ordem')), cadastros(db)]);
  const aberto = s.status === 'Aberto' && pode;
  const total = itens.reduce((a, i) => a + i.qtd * i.preco_unit, 0);
  modal({
    titulo: `Pedido de saída #${s.numero} — ${s.status}`, largo: true,
    corpo: `<form id="fp">
      <div class="grade g3">
        <label class="campo">Tipo de saída<select name="tipo" ${aberto ? '' : 'disabled'}>${tipos.filter(t => t.ativo || t.id === s.tipo_saida_id).map(t => `<option value="${t.id}" ${t.id === s.tipo_saida_id ? 'selected' : ''}>${h(t.nome)}${t.gera_valor ? '' : ' (sem valor)'}</option>`).join('')}</select></label>
        <label class="campo">Cliente<select name="cli" ${aberto ? '' : 'disabled'}><option value="">—</option>${cad.clientes.map(c => `<option value="${c.id}" ${c.id === s.cliente_id ? 'selected' : ''}>${h(c.nome)}</option>`).join('')}</select></label>
        <label class="campo">Destinatário<input name="dest" value="${h(s.destinatario || '')}" ${aberto ? '' : 'disabled'}></label>
        <label class="campo">Previsão de recebimento<input type="date" name="prev" value="${s.previsao_recebimento || ''}" ${aberto ? '' : 'disabled'}></label>
        <label class="campo" style="grid-column:span 2">Observação<input name="obs" value="${h(s.obs || '')}" ${aberto ? '' : 'disabled'}></label>
      </div>
      <div class="tabela-wrap" style="margin-top:10px"><table><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th>Categoria</th><th class="n">Qtd</th><th class="n">R$ unit.</th><th class="n">Total</th>${aberto ? '<th></th>' : ''}</tr></thead>
      <tbody>${itens.map(i => `<tr><td>${h(i.codigo || '')}</td><td class="forte">${h(i.produto)}</td><td>${h(i.cor)}</td><td>${h(i.tamanho)}</td><td>${h(CAT[i.categoria] || i.categoria)}</td><td class="n">${num(i.qtd)}</td>
        <td class="n">${s.precos_em ? moeda(i.preco_unit) : '—'}</td>
        <td class="n">${s.precos_em ? moeda(i.qtd * i.preco_unit) : '—'}</td>${aberto ? `<td><button type="button" class="btn peq perigo" data-rem="${i.id}" title="Tirar do pedido (volta para Embalados)">×</button></td>` : ''}</tr>`).join('')
        || '<tr><td colspan="9" class="vazio">Pedido vazio. Inclua peças pela tela de Embalagem (aba Embalados).</td></tr>'}</tbody>
      <tfoot><tr><td colspan="5" class="forte">Total</td><td class="n forte">${num(itens.reduce((a, i) => a + i.qtd, 0))}</td><td></td><td class="n forte">${s.precos_em ? moeda(total) : '—'}</td>${aberto ? '<td></td>' : ''}</tr></tfoot></table></div>
      <p class="muted peq">${s.precos_em ? `Preços definidos pelo financeiro em ${dataHora(s.precos_em)}.` : 'Os preços são colocados pelo financeiro ao imprimir o romaneio de entrega (depois de fechar o pedido).'}${s.gera_valor ? '' : ' Tipo de saída sem valor: não gera previsão de recebimento.'}</p>
      ${s.entrada_loja ? '<p class="muted peq">Marketplace (loja própria): ao fechar, as peças entram no estoque da loja aguardando a conferência do pessoal do estoque.</p>' : ''}
    </form>`,
    botoes: [
      ...(aberto ? [{ texto: 'Cancelar pedido', classe: 'perigo', acao: async () => {
        const m = await pedirTexto('Cancelar pedido', 'As peças voltam para Embalados.', { botao: 'Cancelar pedido' });
        if (m && await chamar(db, 'cancelar_saida', { p_saida_id: id, p_motivo: m })) { toast('Pedido cancelado.', 'ok'); depois(); return true; }
        return false; } }] : []),
      ...(sup && s.status === 'Fechado' ? [{ texto: 'Reabrir', acao: async () => {
        const m = await pedirTexto('Reabrir pedido', 'Só é possível se a loja ainda não conferiu.', { botao: 'Reabrir' });
        if (m && await chamar(db, 'reabrir_saida', { p_saida_id: id, p_motivo: m })) { toast('Pedido reaberto.', 'ok'); depois(); return true; }
        return false; } }] : []),
      ...(s.status === 'Fechado' ? [{ texto: '🖨 Folha', acao: () => { folha(id); return false; } }] : []),
      { texto: 'Fechar janela' },
      ...(aberto ? [{ texto: 'Salvar', acao: async (m) => { if (await salvarCab(m, id)) { toast('Salvo.', 'ok'); depois(); } } },
        { texto: 'Fechar pedido e gerar folha', classe: 'pri', acao: async (m) => {
          if (!itens.length) { toast('O pedido está vazio.', 'erro'); return false; }
          if (!await salvarCab(m, id)) return false;
          const tipo = tipos.find(t => t.id === +m.querySelector('[name=tipo]').value);
          if (!await confirmar('Fechar pedido', `Fechar o pedido #${s.numero} (${h(tipo?.nome || '')}) com ${num(itens.reduce((a, i) => a + i.qtd, 0))} peça(s)? Sai a folha de separação; os preços o financeiro coloca no romaneio de entrega. Depois de fechado não dá para mudar os itens.`, 'Fechar pedido')) return false;
          if (!await chamar(db, 'fechar_saida', { p_saida_id: id })) return false;
          toast('Pedido fechado.', 'ok'); folha(id); depois();
        } }] : []),
    ],
    aoAbrir: (m) => {
      m.querySelectorAll('[data-rem]').forEach(b => b.onclick = async () => {
        if (await chamar(db, 'remover_da_saida', { p_item_id: b.dataset.rem })) { toast('Item retirado do pedido.', 'ok'); m.remove(); abrirPedido(id, depois, { pode, sup }); depois(); }
      });
    },
  });
}


async function salvarCab(m, id) {
  const f = m.querySelector('#fp');
  return !!await chamar(db, 'editar_saida', { p_saida_id: id, p_tipo_saida_id: +f.tipo.value, p_cliente_id: f.cli.value ? +f.cli.value : null,
    p_destinatario: f.dest.value || null, p_obs: f.obs.value || null, p_previsao: f.prev.value || null });
}

// Folha de saída (romaneio) para imprimir
async function folha(id, comPreco) {
  const [[s], itens] = await Promise.all([ler(db.from('v_saidas').select('*').eq('id', id)), ler(db.from('v_saida_itens').select('*').eq('saida_id', id).order('produto').order('cor').order('tamanho_ordem'))]);
  const pecas = itens.reduce((a, i) => a + i.qtd, 0), total = itens.reduce((a, i) => a + i.qtd * i.preco_unit, 0);
  const pr = comPreco === true;
  imprimirHtml(`<div style="font-family:Arial,sans-serif;font-size:12px;padding:16px">
    <h2 style="margin:0">${h(EMPRESA)} — ${pr ? 'Romaneio de entrega' : 'Folha de separação'} nº ${s.numero}</h2>
    <p style="margin:4px 0">Tipo de saída: <b>${h(s.tipo_saida)}</b> · ${s.status === 'Fechado' ? `Fechado em ${dataHora(s.fechado_em)}` : `Situação: ${h(s.status)}`}</p>
    <p style="margin:4px 0">Cliente / destinatário: <b>${h(s.cliente || s.destinatario || '—')}</b>${s.previsao_recebimento ? ` · Previsão de recebimento: ${data(s.previsao_recebimento)}` : ''}</p>
    ${s.obs ? `<p style="margin:4px 0">Obs.: ${h(s.obs)}</p>` : ''}
    <table style="width:100%;border-collapse:collapse;margin-top:10px" border="1" cellpadding="4">
      <thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th>Qtd</th>${pr ? '<th>R$ unit.</th><th>Total</th>' : ''}</tr></thead>
      <tbody>${itens.map(i => `<tr><td>${h(i.codigo || '')}</td><td>${h(i.produto)}</td><td>${h(i.cor)}</td><td>${h(i.tamanho)}</td><td style="text-align:right">${num(i.qtd)}</td>
        ${pr ? `<td style="text-align:right">${moeda(i.preco_unit)}</td><td style="text-align:right">${moeda(i.qtd * i.preco_unit)}</td>` : ''}</tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="4" style="text-align:left">Total</th><th style="text-align:right">${num(pecas)}</th>${pr ? `<th></th><th style="text-align:right">${moeda(total)}</th>` : ''}</tr></tfoot>
    </table>
    <p style="margin-top:40px">Conferido por: ______________________________ &nbsp;&nbsp; Data: ____/____/______</p></div>`);
}

async function renderPrevisao(alvo) {
  const todos = (await ler(db.from('v_saidas').select('*').eq('status', 'Fechado').eq('gera_valor', true).order('fechado_em', { ascending: false }).limit(1000)))
    .filter(s => contem(s, ['numero', 'cliente', 'destinatario', 'tipo_saida'], busca));
  const lista = todos.filter(s => s.precos_em), semPreco = todos.filter(s => !s.precos_em);
  const porMes = new Map();
  lista.forEach(s => { const d = s.previsao_recebimento || (s.fechado_em || '').slice(0, 10); const k = d.slice(0, 7); porMes.set(k, (porMes.get(k) || 0) + Number(s.valor_previsto)); });
  const porTipo = new Map();
  lista.forEach(s => porTipo.set(s.tipo_saida, (porTipo.get(s.tipo_saida) || 0) + Number(s.valor_previsto)));
  alvo.innerHTML = `
    <div class="lista-cards" style="margin-bottom:12px">${[...porTipo.entries()].map(([t, v]) => `<div class="item"><div class="tit">${h(t)}</div><div class="det forte">${moeda(v)}</div></div>`).join('') || ''}</div>
    ${semPreco.length ? `<div class="aviso-box">${semPreco.length} pedido(s) fechado(s) ainda sem preço (${semPreco.map(s => '#' + s.numero).join(', ')}): entram aqui quando o financeiro imprimir o romaneio.</div>` : ''}
    <p class="muted peq">Mês = previsão de recebimento informada no pedido (ou o mês em que foi fechado).</p>
    <div class="tabela-wrap"><table><thead><tr><th>Mês</th><th class="n">Previsto</th></tr></thead><tbody>${[...porMes.entries()].sort().reverse().map(([k, v]) => `<tr><td>${k.split('-').reverse().join('/')}</td><td class="n forte">${moeda(v)}</td></tr>`).join('') || '<tr><td colspan="2" class="vazio">Nenhum pedido com valor fechado.</td></tr>'}</tbody></table></div>
    <h3 style="margin-top:14px">Pedidos</h3>
    <div class="tabela-wrap"><table><thead><tr><th>Nº</th><th>Fechado</th><th>Tipo</th><th>Cliente / destinatário</th><th>Previsão</th><th class="n">Peças</th><th class="n">Valor</th></tr></thead>
    <tbody>${lista.map(s => `<tr><td>#${s.numero}</td><td class="peq">${dataHora(s.fechado_em)}</td><td>${h(s.tipo_saida)}</td><td>${h(s.cliente || s.destinatario || '—')}</td><td>${data(s.previsao_recebimento)}</td><td class="n">${num(s.pecas)}</td><td class="n forte">${moeda(s.valor_previsto)}</td></tr>`).join('')
      || '<tr><td colspan="7" class="vazio">Nada por aqui.</td></tr>'}</tbody></table></div>`;
}

async function renderPrecos(alvo, el, pode) {
  const [tipos, prods, precos] = await Promise.all([
    ler(db.from('tipos_saida').select('*').eq('ativo', true).eq('gera_valor', true).order('ordem')),
    ler(db.from('produtos').select('id, nome, codigo, preco, ativo').eq('ativo', true).order('nome')),
    ler(db.from('produto_precos').select('*'))]);
  const mapa = new Map(precos.map(p => [p.produto_id + '|' + p.tipo_saida_id, Number(p.preco)]));
  const lista = prods.filter(p => contem(p, ['nome', 'codigo'], busca));
  alvo.innerHTML = `<p class="muted peq">Preço de venda por tipo de saída (vale para os próximos itens incluídos nos pedidos). Em branco usa o preço do cadastro do produto. O conjunto (produto pai) tem preço próprio.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th class="n">Preço cadastro</th>${tipos.map(t => `<th class="n">${h(t.nome)}</th>`).join('')}</tr></thead>
    <tbody>${lista.map(p => `<tr><td>${h(p.codigo || '')}</td><td>${h(p.nome)}</td><td class="n muted">${p.preco ? moeda(p.preco) : '—'}</td>
      ${tipos.map(t => `<td class="n">${pode ? `<input class="inp num" type="number" min="0" step="0.01" style="width:90px" data-pp="${p.id}|${t.id}" value="${mapa.has(p.id + '|' + t.id) ? mapa.get(p.id + '|' + t.id).toFixed(2) : ''}">` : (mapa.has(p.id + '|' + t.id) ? moeda(mapa.get(p.id + '|' + t.id)) : '—')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${pode ? '<div class="acoes" style="margin-top:10px;position:sticky;bottom:0"><span id="pp-n" class="forte"></span><button class="btn pri" id="pp-salvar">Salvar preços</button></div>' : ''}`;
  if (!pode) return;
  const mud = () => [...alvo.querySelectorAll('[data-pp]')].filter(i => i.value !== i.defaultValue);
  alvo.addEventListener('input', () => { alvo.querySelector('#pp-n').textContent = mud().length ? `${mud().length} alteração(ões)` : ''; });
  alvo.querySelector('#pp-salvar').onclick = async () => {
    const itens = mud().map(i => { const [p, t] = i.dataset.pp.split('|'); return { produto_id: +p, tipo_saida_id: +t, preco: +i.value || 0 }; });
    if (!itens.length) return toast('Nenhuma alteração.', 'erro');
    if (await chamar(db, 'salvar_precos_saida', { p_itens: itens })) { toast('Preços salvos.', 'ok'); render(el); }
  };
}

async function renderTipos(alvo, el, pode) {
  const tipos = await ler(db.from('tipos_saida').select('*').order('ordem'));
  alvo.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Tipo de saída</th><th>Gera valor (previsão)</th><th>Entra no estoque da loja</th><th>Ativo</th><th></th></tr></thead>
    <tbody>${tipos.map(t => `<tr><td class="forte">${h(t.nome)}</td><td>${t.gera_valor ? '✔' : '—'}</td><td>${t.entrada_loja ? '✔ (aguarda conferência)' : '—'}</td><td>${t.ativo ? '✔' : '—'}</td>
      <td>${pode ? `<button class="btn peq" data-ed="${t.id}">Editar</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
    ${pode ? '<div class="acoes" style="margin-top:8px"><button class="btn" id="novo-tipo">+ Novo tipo de saída</button></div>' : ''}`;
  const editar = async (t = {}) => {
    const v = await formModal({ titulo: t.id ? 'Editar tipo de saída' : 'Novo tipo de saída', botao: 'Salvar', campos: [
      { k: 'nome', r: 'Nome', valor: t.nome || '', req: true },
      { k: 'gv', r: 'Gera valor (previsão de recebimento)', tipo: 'bool', valor: t.id ? t.gera_valor : true },
      { k: 'el', r: 'Entra no estoque da loja (aguarda conferência)', tipo: 'bool', valor: !!t.entrada_loja },
      { k: 'at', r: 'Ativo', tipo: 'bool', valor: t.id ? t.ativo : true }] });
    if (v && await chamar(db, 'salvar_tipo_saida', { p_id: t.id || null, p_nome: v.nome, p_gera_valor: !!v.gv, p_entrada_loja: !!v.el, p_ativo: !!v.at })) { toast('Salvo.', 'ok'); render(el); }
  };
  alvo.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => editar(tipos.find(t => t.id === +b.dataset.ed)));
  alvo.querySelector('#novo-tipo')?.addEventListener('click', () => editar());
}

async function renderAntigo(alvo) {
  const lista = (await ler(db.from('v_expedicoes').select('*').order('criado_em', { ascending: false }).limit(400))).filter(x => contem(x, ['numero', 'cliente', 'produto', 'cor', 'pedido_numero'], busca));
  alvo.innerHTML = `<p class="muted peq">Expedições do fluxo antigo (até 19/11/2026), só consulta.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Pedido</th><th>Cliente</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Situação</th></tr></thead>
    <tbody>${lista.map(x => `<tr><td>${x.numero}</td><td class="peq">${dataHora(x.criado_em)}</td><td>${x.pedido_numero || ''}</td><td>${h(x.cliente || '')}</td><td>${h(x.produto)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td class="n">${num(x.qtd)}</td><td>${h(x.status || '')}</td></tr>`).join('') || '<tr><td colspan="9" class="vazio">—</td></tr>'}</tbody></table></div>`;
}
