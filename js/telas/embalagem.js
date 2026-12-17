import { db, tem } from '../app.js';
import { h, num, dataHora, chip, chamar, ler, cadastros, toast, formModal, ops, pedirTexto, contem } from '../util.js';

// Embalagem: o estoque semi-acabado libera peças (liso ou estampado) para embalar; embalado vai para um pedido de saída (Expedição).
let aba = 'embalar';
let busca = '';
const marcados = new Set();
const CAT = { LISO: 'Liso', ESTAMPADO: 'Estampado' };

export async function render(el) {
  const pode = tem('estoque');
  el.innerHTML = `
    <div class="cab"><div><h1>Embalagem</h1><p>Embala-se quando há pedido em vista. As peças chegam aqui pelo botão <b>📦 Embalar</b> do Estoque (ou por <b>Embalar conjunto</b>, que baixa os produtos filhos).
      Depois de embaladas, marque e envie para um pedido de saída na Expedição.</p></div>
      ${pode ? '<button class="btn acento" id="liberar">+ Liberar do estoque</button>' : ''}</div>
    <div class="abas">
      <button data-a="embalar" class="${aba === 'embalar' ? 'ativo' : ''}">A embalar</button>
      <button data-a="embalados" class="${aba === 'embalados' ? 'ativo' : ''}">Embalados (prontos para pedido)</button>
      <button data-a="pedido" class="${aba === 'pedido' ? 'ativo' : ''}">Em pedido / expedidos</button>
    </div>
    <div class="filtros"><label class="campo">Buscar<input id="busca" value="${h(busca)}" placeholder="Produto, cor, tamanho…"></label></div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; marcados.clear(); render(el); });
  el.querySelector('#busca').onchange = (e) => { busca = e.target.value; render(el); };
  el.querySelector('#liberar')?.addEventListener('click', () => liberar({}, () => { aba = 'embalar'; render(el); }));
  const alvo = el.querySelector('#alvo');

  const status = { embalar: ['A EMBALAR'], embalados: ['EMBALADO'], pedido: ['NO PEDIDO', 'EXPEDIDO'] }[aba];
  let q = db.from('v_embalagens').select('*').in('status', status).limit(800);
  q = aba === 'pedido' ? q.order('criado_em', { ascending: false }) : q.order('produto').order('cor').order('tamanho_ordem');
  const lista = (await ler(q)).filter(x => contem(x, ['produto', 'cor', 'tamanho', 'codigo'], busca));
  for (const id of [...marcados]) if (!lista.some(x => x.id === id)) marcados.delete(id);
  const sel = aba === 'embalados' && pode;

  alvo.innerHTML = `
    <p class="muted peq">${num(lista.length)} embalagem(ns) · ${num(lista.reduce((a, x) => a + x.qtd, 0))} peças</p>
    ${sel ? `<div class="acoes" style="margin-bottom:8px"><button class="btn pri" id="enviar" ${marcados.size ? '' : 'disabled'}>🚚 Enviar ${marcados.size || ''} para pedido de saída</button></div>` : ''}
    <div class="tabela-wrap"><table><thead><tr>${sel ? '<th><input type="checkbox" id="todos"></th>' : ''}<th>Nº</th><th>Produto</th><th>Cor</th><th>Tam.</th><th>Categoria</th><th class="n">Qtd</th><th>Liberado</th>
      ${aba === 'pedido' ? '<th>Pedido</th><th>Situação</th>' : ''}<th></th></tr></thead>
    <tbody>${lista.map(x => `<tr>${sel ? `<td><input type="checkbox" data-mk="${x.id}" ${marcados.has(x.id) ? 'checked' : ''}></td>` : ''}
      <td>${x.numero}</td><td class="forte">${h(x.produto)}${x.eh_conjunto ? ' ' + chip('conjunto', 'info') : ''}<div class="muted peq">${h(x.codigo || '')}</div></td>
      <td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td>${chip(CAT[x.categoria], x.categoria === 'ESTAMPADO' ? 'info' : '')}</td><td class="n forte">${num(x.qtd)}</td>
      <td class="peq">${dataHora(x.criado_em)}</td>
      ${aba === 'pedido' ? `<td>${x.saida_numero ? '#' + x.saida_numero : ''}</td><td>${chip(x.status === 'EXPEDIDO' ? 'Expedido' : 'No pedido (aberto)', x.status === 'EXPEDIDO' ? 'ok' : 'alerta')}</td>` : ''}
      <td><div class="acoes">
        ${pode && x.status === 'A EMBALAR' ? `<button class="btn pri peq" data-ok="${x.id}">✔ Embalado</button>` : ''}
        ${pode && ['A EMBALAR', 'EMBALADO'].includes(x.status) ? `<button class="btn peq perigo" data-canc="${x.id}" title="Devolver ao estoque">↩</button>` : ''}
      </div></td></tr>`).join('') || `<tr><td colspan="11" class="vazio">Nada por aqui.</td></tr>`}</tbody></table></div>
    ${aba === 'embalar' && lista.length > 1 && pode ? '<div class="acoes" style="margin-top:8px"><button class="btn" id="todos-ok">✔ Marcar todos como embalados</button></div>' : ''}`;

  alvo.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => { if (await chamar(db, 'concluir_embalagem', { p_id: b.dataset.ok })) { toast('Embalado.', 'ok'); render(el); } });
  alvo.querySelector('#todos-ok')?.addEventListener('click', async () => {
    for (const x of lista) if (!await chamar(db, 'concluir_embalagem', { p_id: x.id })) break;
    toast('Embalagens concluídas.', 'ok'); render(el);
  });
  alvo.querySelectorAll('[data-canc]').forEach(b => b.onclick = async () => {
    const m = await pedirTexto('Devolver ao estoque', 'A embalagem é desfeita e as peças voltam para o estoque semi-acabado (mesma categoria).', { botao: 'Devolver' });
    if (m && await chamar(db, 'cancelar_embalagem', { p_id: b.dataset.canc, p_motivo: m })) { toast('Peças devolvidas ao estoque.', 'ok'); render(el); }
  });
  alvo.querySelectorAll('[data-mk]').forEach(cb => cb.onchange = () => { cb.checked ? marcados.add(cb.dataset.mk) : marcados.delete(cb.dataset.mk); render(el); });
  alvo.querySelector('#todos')?.addEventListener('change', (e) => { lista.forEach(x => e.target.checked ? marcados.add(x.id) : marcados.delete(x.id)); render(el); });
  alvo.querySelector('#enviar')?.addEventListener('click', () => enviarParaPedido([...marcados], () => { marcados.clear(); render(el); }));
}

// Libera peças do estoque semi-acabado para a embalagem. pre: { produto_id, cor_id, tamanho_id, categoria, qtd }
export async function liberar(pre, depois) {
  const cad = await cadastros(db);
  const comp = await ler(db.from('composicao').select('produto_id').eq('ativo', true));
  const pais = new Set(comp.map(c => c.produto_id));
  const v = await formModal({ titulo: 'Liberar para embalagem', texto: 'As peças saem do estoque semi-acabado agora. Conjunto (produto pai) baixa os produtos filhos da mesma cor e tamanho.', botao: 'Liberar',
    campos: [
      { k: 'p', r: 'Produto (ou conjunto)', tipo: 'select', opcoes: cad.produtos.filter(p => p.ativo || p.id === pre.produto_id).map(p => [p.id, `${p.codigo ? p.codigo + ' — ' : ''}${p.nome}${pais.has(p.id) ? ' (conjunto)' : ''}`]), valor: pre.produto_id, req: true },
      { k: 'c', r: 'Cor', tipo: 'select', opcoes: ops(cad.cores, pre.cor_id), valor: pre.cor_id, req: true },
      { k: 't', r: 'Tamanho', tipo: 'select', opcoes: ops(cad.tamanhos, pre.tamanho_id), valor: pre.tamanho_id, req: true },
      { k: 'cat', r: 'Do estoque', tipo: 'select', opcoes: [['LISO', 'Liso'], ['ESTAMPADO', 'Estampado']], valor: pre.categoria || 'LISO', req: true, vazio: false },
      { k: 'q', r: 'Quantidade', tipo: 'number', min: 1, step: 1, valor: pre.qtd, req: true },
      { k: 'obs', r: 'Observação (ex.: pedido do cliente)' }],
    validar: (v) => !(v.q >= 1) ? 'Informe a quantidade.' : null });
  if (v && await chamar(db, 'liberar_embalagem', { p_produto_id: +v.p, p_cor_id: +v.c, p_tamanho_id: +v.t, p_categoria: v.cat, p_qtd: +v.q, p_obs: v.obs || null })) {
    toast(`${v.q} peça(s) liberada(s) para embalagem.`, 'ok'); depois && depois();
  }
}

// Envia embalados para um pedido de saída aberto ou cria um novo
async function enviarParaPedido(ids, depois) {
  const [abertos, tipos, cad] = await Promise.all([
    ler(db.from('v_saidas').select('*').eq('status', 'Aberto').order('numero', { ascending: false })),
    ler(db.from('tipos_saida').select('*').eq('ativo', true).order('ordem')),
    cadastros(db)]);
  const v = await formModal({ titulo: `Enviar ${ids.length} embalagem(ns) para a expedição`, texto: 'Inclua num pedido de saída que já está aberto ou gere um pedido novo. O pedido só dá saída quando for fechado na Expedição (aí sai a folha).', botao: 'Enviar',
    campos: [
      { k: 'ped', r: 'Pedido de saída', tipo: 'select', opcoes: [['novo', '➕ Gerar pedido novo'], ...abertos.map(s => [s.id, `#${s.numero} · ${s.tipo_saida}${s.cliente || s.destinatario ? ' · ' + (s.cliente || s.destinatario) : ''} · ${s.pecas} pç`])], valor: 'novo', req: true, vazio: false },
      { k: 'tipo', r: 'Tipo de saída (pedido novo)', tipo: 'select', opcoes: tipos.map(t => [t.id, t.nome]), valor: tipos[0]?.id },
      { k: 'cli', r: 'Cliente cadastrado (pedido novo)', tipo: 'select', opcoes: ops(cad.clientes), vazio: '—' },
      { k: 'dest', r: 'Destinatário / observação (pedido novo)' }],
    validar: (v) => v.ped === 'novo' && !v.tipo ? 'Escolha o tipo de saída.' : null });
  if (!v) return;
  let sid = v.ped;
  if (sid === 'novo') {
    sid = await chamar(db, 'criar_saida', { p_tipo_saida_id: +v.tipo, p_cliente_id: v.cli ? +v.cli : null, p_destinatario: v.dest || null, p_obs: null });
    if (!sid) return;
  }
  if (await chamar(db, 'incluir_na_saida', { p_saida_id: sid, p_embalagens: ids })) { toast('Enviado para o pedido de saída. Feche o pedido na Expedição.', 'ok'); depois(); }
}
