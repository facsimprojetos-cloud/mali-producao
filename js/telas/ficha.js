import { db, tem } from '../app.js';
import { EMPRESA } from '../config.js';
import { h, num, moeda, chip, modal, chamar, ler, cadastros, toast, msgErro, formModal, ops, contem, confirmar, imprimirHtml, limparCache } from '../util.js';
import { novoProduto } from './cadastros.js';

let produtoId = null;
let busca = '';

let soComFicha = false;
const min = (seg) => seg ? `${num(seg / 60, 1)} min` : '—';

export async function render(el) {
  const abrir = sessionStorage.getItem('mali_ficha_abrir');
  if (abrir) { sessionStorage.removeItem('mali_ficha_abrir'); produtoId = +abrir; }
  if (produtoId) return detalhe(el);
  const [todos, [par]] = await Promise.all([ler(db.from('v_custo_produto').select('*').eq('ativo', true).order('produto')), ler(db.from('parametros').select('*').eq('chave', 'custo_minuto'))]);
  const cm = Number(par?.valor?.valor || 0);
  const lista = todos.filter(p => contem(p, ['produto', 'codigo', 'codigo_estoque'], busca) && (!soComFicha || p.itens_mp || p.operacoes || p.componentes));
  el.innerHTML = `
    <div class="cab"><div><h1>Engenharia de Produto</h1><p>Ficha completa por produto: informações, ficha, medidas, composição, materiais e processos — com o custo da peça.</p></div>
      ${tem('cadastros') ? '<button class="btn acento" id="novo">+ Novo produto</button>' : ''}</div>
    <div class="card" style="margin-bottom:14px"><div class="linha1"><div><h2>Custo por minuto</h2>
      <p class="muted peq">Usado para o custo de costura: tempo da peça (min) × custo por minuto.${par?.atualizado_em ? ` Atualizado em ${new Date(par.atualizado_em).toLocaleDateString('pt-BR')}.` : ''}</p></div>
      <div style="display:flex;align-items:center;gap:12px"><span class="forte" style="font-size:1.6rem">${cm ? moeda(cm, 4) : 'não definido'}</span>
      ${tem('cadastros') || tem('financeiro') ? '<button class="btn" id="cm">Configurar</button>' : ''}</div></div></div>
    <div class="filtros"><label class="campo">Buscar<input id="busca" value="${h(busca)}" placeholder="Produto ou código…"></label>
      <label class="peq" style="align-self:end"><input type="checkbox" id="sf" ${soComFicha ? 'checked' : ''}> só produtos com ficha</label></div>
    <div class="tabela-wrap"><table><thead><tr><th>Cód. prod.</th><th>Cód. est.</th><th>Produto</th><th class="n">Operações</th><th class="n">Tempo/peça</th><th class="n">Custo MP</th><th class="n">Costura</th><th class="n">Custo interno</th><th class="n">Custo c/ facção</th><th class="n">Preço</th><th></th></tr></thead>
    <tbody>${lista.map(p => `<tr><td>${h(p.codigo || '')}</td><td>${h(p.codigo_estoque || '')}</td><td class="forte">${h(p.produto)}${p.componentes ? ` ${chip(p.componentes + ' comp.', 'info')}` : ''}</td>
      <td class="n">${p.operacoes || '—'}</td><td class="n">${min(p.tempo_seg)}</td><td class="n">${p.custo_mp > 0 ? moeda(p.custo_mp) : '—'}</td>
      <td class="n">${p.tempo_seg > 0 && cm ? moeda(p.custo_costura) : '—'}</td><td class="n forte">${p.custo_mp > 0 || p.tempo_seg > 0 ? moeda(p.custo_interno) : '—'}</td>
      <td class="n">${p.custo_faccao != null ? moeda(p.custo_faccao) : '—'}</td><td class="n">${p.preco != null ? moeda(p.preco) : '—'}</td>
      <td><button class="btn peq" data-p="${p.produto_id}">Abrir</button></td></tr>`).join('') || '<tr><td colspan="11" class="vazio">Nenhum produto.</td></tr>'}</tbody></table></div>`;
  el.querySelector('#busca').onchange = (e) => { busca = e.target.value; render(el); };
  el.querySelector('#sf').onchange = (e) => { soComFicha = e.target.checked; render(el); };
  el.querySelector('#novo')?.addEventListener('click', () => novoProduto(null, () => render(el)));
  el.querySelector('#cm')?.addEventListener('click', () => configurarCustoMinuto(par?.valor || {}, () => render(el)));
  el.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { produtoId = +b.dataset.p; render(el); });
}

function configurarCustoMinuto(v, depois) {
  const f = (k) => h(v[k] ?? '');
  modal({
    titulo: 'Custo por minuto',
    corpo: `<p class="muted">Calcule pelo custo mensal da produção interna ou informe o valor direto.</p>
      <div class="abas"><button type="button" data-m="calculo" class="${v.modo !== 'direto' ? 'ativo' : ''}">Calcular</button><button type="button" data-m="direto" class="${v.modo === 'direto' ? 'ativo' : ''}">Informar valor</button></div>
      <form id="fcm" class="grade g2">
        <div data-bloco="calculo" class="grade g2" style="grid-column:1/-1">
          <label class="campo">Folha mensal da produção (salários + encargos) R$<input name="folha" type="number" step="any" value="${f('folha')}"></label>
          <label class="campo">Outros custos fixos da produção no mês R$<input name="fixos" type="number" step="any" value="${f('fixos')}"></label>
          <label class="campo">Nº de costureiras/operadoras<input name="pessoas" type="number" step="any" value="${f('pessoas')}"></label>
          <label class="campo">Horas trabalhadas por dia<input name="horas_dia" type="number" step="any" value="${f('horas_dia') || '8.8'}"></label>
          <label class="campo">Dias trabalhados no mês<input name="dias_mes" type="number" step="any" value="${f('dias_mes') || '22'}"></label>
          <label class="campo">Eficiência média (%)<input name="eficiencia" type="number" step="any" value="${f('eficiencia') || '80'}"></label>
        </div>
        <label class="campo" data-bloco="direto">Custo por minuto (R$)<input name="valor" type="number" step="any" value="${f('valor')}"></label>
      </form><p class="forte" id="prev"></p>`,
    aoAbrir: (m) => {
      let modo = v.modo === 'direto' ? 'direto' : 'calculo';
      const fm = m.querySelector('#fcm');
      const atual = () => {
        m.querySelectorAll('[data-bloco]').forEach(b => b.style.display = b.dataset.bloco === modo ? '' : 'none');
        m.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('ativo', b.dataset.m === modo));
        const g = (k) => Number(fm[k].value) || 0;
        const minutos = g('pessoas') * g('horas_dia') * 60 * g('dias_mes') * g('eficiencia') / 100;
        m.querySelector('#prev').textContent = modo === 'calculo'
          ? (minutos > 0 ? `${num(minutos, 0)} minutos produtivos/mês → ${moeda((g('folha') + g('fixos')) / minutos, 4)} por minuto` : '')
          : '';
        m.dataset.modo = modo;
      };
      m.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { modo = b.dataset.m; atual(); });
      fm.addEventListener('input', atual); atual();
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'pri', acao: async (m) => {
      const fm = m.querySelector('#fcm'), d = { modo: m.dataset.modo };
      ['folha', 'fixos', 'pessoas', 'horas_dia', 'dias_mes', 'eficiencia', 'valor'].forEach(k => { d[k] = fm[k].value; });
      if (d.modo === 'direto') ['folha', 'fixos', 'pessoas', 'horas_dia', 'dias_mes', 'eficiencia'].forEach(k => delete d[k]); else delete d.valor;
      const r = await chamar(db, 'salvar_custo_minuto', { p_dados: d });
      if (r == null) return false;
      toast(`Custo por minuto: ${moeda(r, 4)}.`, 'ok'); depois();
    } }]
  });
}

async function detalhe(el) {
  const pode = tem('cadastros');
  const cad = await cadastros(db);
  const [[custo], fichaArr, roteiro, ft, medidas, mps, comp, todos] = await Promise.all([
    ler(db.from('v_custo_produto').select('*').eq('produto_id', produtoId)),
    ler(db.from('fichas_produto').select('*').eq('produto_id', produtoId)),
    ler(db.from('produto_processos').select('*, processos(nome)').eq('produto_id', produtoId).order('sequencia')),
    ler(db.from('ficha_tecnica').select('*, materias_primas(nome, unidade, valor, tipo, fornecedor, fornecedores(nome))').eq('produto_id', produtoId)),
    ler(db.from('ficha_medidas').select('*').eq('produto_id', produtoId).order('ordem').order('id')),
    ler(db.from('materias_primas').select('*').eq('ativo', true).order('nome')),
    ler(db.from('composicao').select('*').eq('produto_id', produtoId).order('id')),
    ler(db.from('v_custo_produto').select('produto_id, produto, codigo, codigo_estoque, custo_mp, tempo_seg, custo_interno, ativo').order('produto')),
  ]);
  const prod = cad.produtos.find(p => p.id === produtoId);
  const fp = fichaArr[0] || {};
  const tams = cad.tamanhos.filter(t => t.ativo).map(t => t.nome);
  const cm = Number(custo.custo_minuto || 0);
  const porId = new Map(todos.map(x => [x.produto_id, x]));
  const fornec = (m) => m.fornecedores?.nome || m.fornecedor || '';
  el.innerHTML = `
    <div class="cab"><div><button class="btn peq" id="voltar">← Produtos</button><h1 style="margin-top:8px">${h(prod.nome)}</h1>
      <p>${[prod.codigo ? `Produção <b>${h(prod.codigo)}</b>` : '', prod.codigo_estoque ? `Estoque <b>${h(prod.codigo_estoque)}</b>` : ''].filter(Boolean).join(' · ')} ${prod.estamparia_apos ? chip('Estampa após produção', 'acento') : ''}</p></div>
      <div class="acoes"><button class="btn pri" id="imp-faccao" title="Para enviar à facção: fotos, medidas, materiais e operações — sem custos">🖨 Ficha técnica (facção)</button>
      <button class="btn" id="imp-interna" title="Uso interno: a ficha completa com custos de matéria-prima e mão de obra">💰 Ficha de custos (interna)</button></div></div>
    <div class="grade g4">
      <div class="kpi"><div class="rot">Custo matéria-prima</div><div class="val">${moeda(custo.custo_mp)}</div>${custo.componentes ? `<div class="peq muted">próprio ${moeda(custo.custo_mp_proprio)} + componentes ${moeda(custo.custo_mp_componentes)}</div>` : ''}</div>
      <div class="kpi"><div class="rot">Tempo por peça</div><div class="val">${num(custo.tempo_seg / 60, 1)} min</div><div class="peq muted">${num(custo.tempo_seg)} s</div></div>
      <div class="kpi"><div class="rot">Custo interno (MP + costura)</div><div class="val">${moeda(custo.custo_interno)}</div><div class="peq muted">costura ${moeda(custo.custo_costura)}${cm ? ` · ${moeda(cm, 4)}/min` : ' · defina o custo por minuto'}</div></div>
      <div class="kpi"><div class="rot">Custo com facção (MP + facção)</div><div class="val">${custo.custo_faccao != null ? moeda(custo.custo_faccao) : '—'}</div><div class="peq muted">facção ${prod.valor_faccao != null ? moeda(prod.valor_faccao) : '—'}</div></div>
    </div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">1</span>Informações do produto</h2>${pode ? '<button class="btn peq" id="ed-info">Editar</button>' : ''}</div>
      <div class="grade g3 peq">
        <div><b>Produto:</b> ${h(prod.nome)}</div><div><b>Código de produção:</b> ${h(prod.codigo || '—')}</div><div><b>Código de estoque:</b> ${h(prod.codigo_estoque || '—')}</div>
        <div><b>Preço de venda:</b> ${prod.preco != null ? moeda(prod.preco) : '—'}</div><div><b>Valor facção/peça:</b> ${prod.valor_faccao != null ? moeda(prod.valor_faccao) : '—'}</div>
        <div><b>Estamparia após produção:</b> ${prod.estamparia_apos ? 'Sim' : 'Não'}</div>
      </div>${prod.foto_url ? `<div style="margin-top:10px"><a href="${h(prod.foto_url)}" target="_blank" rel="noopener"><img src="${h(prod.foto_url)}" alt="" style="max-height:140px;border-radius:8px;border:1px solid var(--linha)"></a></div>` : ''}</div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">2</span>Ficha do produto</h2>${pode ? '<button class="btn peq" id="ed-ficha">Editar</button>' : ''}</div>
      <div class="grade g3 peq">
        <div><b>Referência:</b> ${h(fp.referencia || '—')}</div><div><b>Criação:</b> ${h(fp.criacao || '—')}</div><div><b>Pilotagem:</b> ${h(fp.pilotagem || '—')}</div>
        <div><b>Grade:</b> ${h(fp.grade || '—')}</div><div style="grid-column:span 2"><b>Informação de corte:</b> ${h(fp.info_corte || '—')}</div>
        ${fp.obs ? `<div style="grid-column:1/-1"><b>Obs.:</b> ${h(fp.obs)}</div>` : ''}
      </div>
      <div class="fotos">${fotoSlot(fp, 'frente', pode)}${fotoSlot(fp, 'costas', pode)}<p class="muted peq" style="flex:1 1 200px;max-width:320px;align-self:flex-end">As fotos de frente e costas saem grandes na ficha técnica impressa (facção e interna).${pode ? ' Toque no quadro para enviar ou trocar.' : ''}</p></div>
    </div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">3</span>Ficha de medidas (cm)</h2>${pode ? '<button class="btn peq" id="add-med">+ Adicionar medida</button>' : ''}</div>
      <div class="tabela-wrap"><table><thead><tr><th>Descrição</th>${tams.map(t => `<th class="n">${h(t)}</th>`).join('')}<th></th></tr></thead>
      <tbody>${medidas.map(m => `<tr><td>${h(m.descricao)}</td>${tams.map(t => `<td class="n">${h(m.medidas?.[t] ?? '')}</td>`).join('')}
        <td>${pode ? `<div class="acoes"><button class="btn peq" data-edmed="${m.id}">Editar</button><button class="btn peq perigo" data-delmed="${m.id}">🗑</button></div>` : ''}</td></tr>`).join('') || `<tr><td colspan="${tams.length + 2}" class="vazio">Sem medidas.</td></tr>`}</tbody></table></div></div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">4</span>Composição do produto</h2>${pode ? '<button class="btn peq" id="add-comp">Vincular componente</button>' : ''}</div>
      <p class="muted peq">Para conjuntos e kits: vincule as peças que compõem este produto. Materiais e processos são de cada componente; o custo do conjunto soma componente × quantidade.</p>
      <div class="tabela-wrap"><table><thead><tr><th>Componente</th><th>Código</th><th class="n">Qtd</th><th class="n">MP</th><th class="n">Tempo</th><th class="n">Custo interno</th><th>Status</th><th></th></tr></thead>
      <tbody>${comp.map(c => { const x = porId.get(c.componente_id) || {}; return `<tr><td class="forte"><a href="#" data-abrir="${c.componente_id}">${h(x.produto || '?')}</a></td><td>${h(x.codigo || '')}${x.codigo_estoque ? ` · ${h(x.codigo_estoque)}` : ''}</td>
        <td class="n">${num(c.qtd)}</td><td class="n">${moeda(x.custo_mp)}</td><td class="n">${min(x.tempo_seg)}</td><td class="n">${moeda(c.qtd * (x.custo_interno || 0))}</td>
        <td>${c.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td>
        <td>${pode ? `<div class="acoes"><button class="btn peq" data-edcomp="${c.id}">Editar</button><button class="btn peq" data-tgcomp="${c.id}">${c.ativo ? 'Inativar' : 'Reativar'}</button></div>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="vazio">Sem componentes (produto simples).</td></tr>'}</tbody></table></div></div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">5</span>Ficha de materiais</h2>${pode ? '<button class="btn peq" id="add-mp">+ Adicionar linha</button>' : ''}</div>
      <div class="tabela-wrap"><table><thead><tr><th>Tipo</th><th>Material</th><th>Un.</th><th class="n">Consumo</th><th class="n">Valor unitário</th><th>Fornecedor</th><th class="n">Custo</th><th></th></tr></thead>
      <tbody>${ft.map(x => `<tr><td>${h(x.materias_primas.tipo || '')}</td><td>${h(x.materias_primas.nome)}</td><td>${h(x.materias_primas.unidade)}</td><td class="n">${num(x.consumo, 4)}</td><td class="n">${moeda(x.materias_primas.valor)}</td><td>${h(fornec(x.materias_primas))}</td>
        <td class="n forte">${moeda(x.consumo * x.materias_primas.valor)}</td><td>${pode ? `<div class="acoes"><button class="btn peq" data-edmp="${x.id}">Editar</button><button class="btn peq perigo" data-delmp="${x.id}">🗑</button></div>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Sem materiais.</td></tr>'}</tbody>
      <tfoot><tr class="grupo"><td colspan="6">Custo de materiais da peça</td><td class="n">${moeda(custo.custo_mp_proprio)}</td><td></td></tr></tfoot></table></div>
      <p class="muted peq">O custo usa sempre o valor atual da matéria-prima: mudou o preço no cadastro, todas as fichas se atualizam.</p></div>

    <div class="card" style="margin-top:14px"><div class="linha1"><h2><span class="secao-num">6</span>Ficha de processos</h2>${pode ? '<button class="btn peq" id="ed-rot">Editar processos</button>' : ''}</div>
      <div class="tabela-wrap"><table><thead><tr><th>#</th><th>Operação</th><th class="n">Tempo (s)</th><th class="n">Custo${cm ? ` (${moeda(cm, 4)}/min)` : ''}</th></tr></thead>
      <tbody>${roteiro.map(r => `<tr><td>${r.sequencia}</td><td>${h(r.processos?.nome)}</td><td class="n">${num(r.tempo_seg)}</td><td class="n">${cm ? moeda(r.tempo_seg / 60 * cm, 4) : '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="vazio">Sem processos.</td></tr>'}</tbody>
      <tfoot><tr class="grupo"><td colspan="2">Total da peça</td><td class="n">${num(custo.tempo_proprio)} s (${num(custo.tempo_proprio / 60, 1)} min)</td><td class="n">${cm ? moeda(custo.tempo_proprio / 60 * cm) : '—'}</td></tr></tfoot></table></div></div>`;

  const re = () => render(el);
  el.querySelector('#voltar').onclick = () => { produtoId = null; render(el); };
  const imp = (interna) => imprimirFicha(interna, prod, fp, roteiro, ft, medidas, tams, custo, comp, porId);
  el.querySelector('#imp-faccao').onclick = () => imp(false);
  el.querySelector('#imp-interna').onclick = () => imp(true);
  el.querySelectorAll('[data-foto]').forEach(x => x.onclick = (e) => {
    if (e.target.closest('[data-delfoto]')) return;
    if (pode) escolherFoto(x.dataset.foto, fp, re);
  });
  el.querySelectorAll('[data-delfoto]').forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    if (!await confirmar('Remover foto', `Remover a foto ${b.dataset.delfoto === 'frente' ? 'da frente' : 'das costas'}?`, 'Remover', 'perigo')) return;
    await trocarFoto(b.dataset.delfoto, fp, null); re();
  });
  el.querySelectorAll('[data-abrir]').forEach(a => a.onclick = (e) => { e.preventDefault(); produtoId = +a.dataset.abrir; render(el); });
  el.querySelector('#ed-info')?.addEventListener('click', async () => {
    const v = await formModal({ titulo: 'Informações do produto', texto: `Códigos: produção <b>${h(prod.codigo || '—')}</b> · estoque <b>${h(prod.codigo_estoque || '—')}</b> (não mudam depois do cadastro).`, campos: [
      { k: 'nome', r: 'Produto', valor: prod.nome, req: true }, { k: 'preco', r: 'Preço de venda (R$)', tipo: 'number', valor: prod.preco },
      { k: 'valor_faccao', r: 'Valor pago à facção por peça (R$)', tipo: 'number', valor: prod.valor_faccao }, { k: 'foto_url', r: 'Link da foto', valor: prod.foto_url },
      { k: 'estamparia_apos', r: 'Vai para estamparia depois da produção', tipo: 'bool', valor: prod.estamparia_apos }, { k: 'obs', r: 'Observação', valor: prod.obs }] });
    if (!v) return;
    v.nome = v.nome.toUpperCase().replace(/\s+/g, ' ');
    const { error } = await db.from('produtos').update(v).eq('id', produtoId);
    if (error) return toast(msgErro(error), 'erro');
    limparCache(); toast('Produto salvo.', 'ok'); re();
  });
  const formComp = async (c) => {
    const opc = todos.filter(x => x.produto_id !== produtoId && (x.ativo || x.produto_id === c?.componente_id)).map(x => [x.produto_id, `${x.produto}${x.codigo ? ` (${x.codigo})` : ''}`]);
    const v = await formModal({ titulo: c ? 'Editar componente' : 'Vincular componente', campos: [
      { k: 'componente_id', r: 'Componente', tipo: 'select', opcoes: opc, valor: c?.componente_id, req: true },
      { k: 'qtd', r: 'Quantidade no conjunto/kit', tipo: 'number', min: 0.001, valor: c?.qtd ?? 1, req: true }, { k: 'obs', r: 'Observação', valor: c?.obs }] });
    if (!v) return;
    const dados = { produto_id: produtoId, componente_id: +v.componente_id, qtd: v.qtd, obs: v.obs, ativo: true };
    const { error } = c ? await db.from('composicao').update(dados).eq('id', c.id) : await db.from('composicao').upsert(dados, { onConflict: 'produto_id,componente_id' });
    if (error) return toast(msgErro(error), 'erro');
    toast('Composição salva.', 'ok'); re();
  };
  el.querySelector('#add-comp')?.addEventListener('click', () => formComp(null));
  el.querySelectorAll('[data-edcomp]').forEach(b => b.onclick = () => formComp(comp.find(x => String(x.id) === b.dataset.edcomp)));
  el.querySelectorAll('[data-tgcomp]').forEach(b => b.onclick = async () => {
    const c = comp.find(x => String(x.id) === b.dataset.tgcomp);
    const { error } = await db.from('composicao').update({ ativo: !c.ativo }).eq('id', c.id);
    if (error) return toast(msgErro(error), 'erro'); re();
  });
  el.querySelector('#ed-ficha')?.addEventListener('click', async () => {
    const v = await formModal({ titulo: 'Ficha do produto', largo: true, campos: [
      { k: 'referencia', r: 'Referência', valor: fp.referencia }, { k: 'criacao', r: 'Criação', valor: fp.criacao }, { k: 'pilotagem', r: 'Pilotagem', valor: fp.pilotagem },
      { k: 'grade', r: 'Grade', valor: fp.grade },
      { k: 'info_corte', r: 'Informação de corte', tipo: 'textarea', valor: fp.info_corte }, { k: 'obs', r: 'Observações', tipo: 'textarea', valor: fp.obs }] });
    if (!v) return;
    const { error } = await db.from('fichas_produto').upsert({ produto_id: produtoId, ...v, atualizado_em: new Date().toISOString() });
    if (error) return toast(msgErro(error), 'erro');
    toast('Ficha salva.', 'ok'); re();
  });
  el.querySelector('#ed-rot')?.addEventListener('click', () => editarRoteiro(cad, roteiro, re));
  const formMp = async (x) => {
    const v = await formModal({ titulo: x ? 'Editar consumo' : 'Adicionar matéria-prima', campos: [
      { k: 'mp', r: 'Matéria-prima', tipo: 'select', opcoes: mps.map(m => [m.id, `${m.tipo} · ${m.nome} (${m.unidade} · ${moeda(m.valor)})`]), valor: x?.materia_prima_id, req: true },
      { k: 'consumo', r: 'Consumo por peça (na unidade da matéria-prima)', tipo: 'number', min: 0.0001, valor: x?.consumo, req: true }, { k: 'obs', r: 'Observação', valor: x?.obs }] });
    if (!v) return;
    const dados = { produto_id: produtoId, materia_prima_id: +v.mp, consumo: v.consumo, obs: v.obs };
    const { error } = x ? await db.from('ficha_tecnica').update(dados).eq('id', x.id) : await db.from('ficha_tecnica').insert(dados);
    if (error) return toast(msgErro(error), 'erro');
    toast('Salvo.', 'ok'); re();
  };
  el.querySelector('#add-mp')?.addEventListener('click', () => formMp(null));
  el.querySelectorAll('[data-edmp]').forEach(b => b.onclick = () => formMp(ft.find(x => String(x.id) === b.dataset.edmp)));
  el.querySelectorAll('[data-delmp]').forEach(b => b.onclick = async () => {
    if (!await confirmar('Remover', 'Remover esta matéria-prima da ficha?', 'Remover', 'perigo')) return;
    const { error } = await db.from('ficha_tecnica').delete().eq('id', +b.dataset.delmp);
    if (error) return toast(msgErro(error), 'erro'); re();
  });
  const formMed = async (m) => {
    const v = await formModal({ titulo: m ? 'Editar medida' : 'Nova medida', campos: [{ k: 'descricao', r: 'Descrição', valor: m?.descricao, req: true },
      ...tams.map(t => ({ k: 't_' + t, r: t, valor: m?.medidas?.[t] })), { k: 'ordem', r: 'Ordem', tipo: 'number', valor: m?.ordem ?? medidas.length + 1 }] });
    if (!v) return;
    const med = {}; tams.forEach(t => { if (v['t_' + t]) med[t] = v['t_' + t]; });
    const dados = { produto_id: produtoId, descricao: v.descricao, medidas: med, ordem: v.ordem || 0 };
    const { error } = m ? await db.from('ficha_medidas').update(dados).eq('id', m.id) : await db.from('ficha_medidas').insert(dados);
    if (error) return toast(msgErro(error), 'erro');
    toast('Salvo.', 'ok'); re();
  };
  el.querySelector('#add-med')?.addEventListener('click', () => formMed(null));
  el.querySelectorAll('[data-edmed]').forEach(b => b.onclick = () => formMed(medidas.find(x => String(x.id) === b.dataset.edmed)));
  el.querySelectorAll('[data-delmed]').forEach(b => b.onclick = async () => {
    if (!await confirmar('Remover', 'Remover esta medida?', 'Remover', 'perigo')) return;
    const { error } = await db.from('ficha_medidas').delete().eq('id', +b.dataset.delmed);
    if (error) return toast(msgErro(error), 'erro'); re();
  });
}

function linhaRot(cad, r = {}) {
  return `<tr><td><button type="button" class="btn peq" data-up>↑</button><button type="button" class="btn peq" data-down>↓</button></td>
    <td><input class="inp" list="lista-proc" data-c="proc" placeholder="escolha da lista de operações" value="${h(r.processos?.nome || r.nome || '')}" style="width:100%;min-width:260px"></td>
    <td><input class="inp num" type="number" min="0" step="any" data-c="tempo" value="${h(r.tempo_seg ?? '')}"></td>
    <td><button type="button" class="btn peq perigo" data-rm>×</button></td></tr>`;
}

function editarRoteiro(cad, roteiro, depois) {
  modal({
    titulo: 'Ficha de processos', largo: true,
    corpo: `<p class="muted">Digite o nome da operação (escolha da lista ou crie uma nova) e o tempo padrão em <b>segundos por peça</b>. A ordem das linhas é a sequência.</p>
      <datalist id="lista-proc">${cad.processos.filter(p => p.ativo).map(p => `<option value="${h(p.nome)}">`).join('')}</datalist>
      <div class="tabela-wrap"><table><thead><tr><th></th><th>Operação</th><th>Tempo (s)</th><th></th></tr></thead><tbody id="rot">${(roteiro.length ? roteiro : [{}]).map(r => linhaRot(cad, r)).join('')}</tbody></table></div>
      <button type="button" class="btn peq" id="add" style="margin-top:8px">+ Operação</button> <span class="forte" id="tot" style="margin-left:10px"></span>`,
    aoAbrir: (m) => {
      const tb = m.querySelector('#rot');
      const tot = () => { const s = [...tb.querySelectorAll('[data-c=tempo]')].reduce((a, i) => a + (+i.value || 0), 0); m.querySelector('#tot').textContent = `Total: ${num(s)} s (${num(s / 60, 1)} min)`; };
      m.addEventListener('input', tot); tot();
      m.querySelector('#add').onclick = () => tb.insertAdjacentHTML('beforeend', linhaRot(cad));
      m.addEventListener('click', (e) => {
        const tr = e.target.closest('tr');
        if (e.target.matches('[data-rm]') && tb.children.length > 1) { tr.remove(); tot(); }
        if (e.target.matches('[data-up]') && tr.previousElementSibling) tr.parentNode.insertBefore(tr, tr.previousElementSibling);
        if (e.target.matches('[data-down]') && tr.nextElementSibling) tr.parentNode.insertBefore(tr.nextElementSibling, tr);
      });
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar roteiro', classe: 'pri', acao: async (m) => {
      const itens = [...m.querySelectorAll('#rot tr')].map(tr => ({ processo: tr.querySelector('[data-c=proc]').value.trim(), tempo_seg: tr.querySelector('[data-c=tempo]').value })).filter(i => i.processo);
      const nomes = itens.map(i => i.processo.toUpperCase());
      if (new Set(nomes).size !== nomes.length) { toast('Há operações repetidas.', 'erro'); return false; }
      const porNome = new Map(cad.processos.map(p => [p.nome.toUpperCase(), p.id]));
      const r = await chamar(db, 'salvar_roteiro', { p_produto_id: produtoId, p_itens: itens.map(i => ({ processo_id: porNome.get(i.processo.toUpperCase()) || null, processo: i.processo, tempo_seg: i.tempo_seg === '' ? 0 : +i.tempo_seg })) });
      if (!r) return false;
      limparCache(); toast('Processos salvos.', 'ok'); depois();
    } }]
  });
}

const BUCKET = 'mali-produtos';
const urlFoto = (u) => (u && /^https?:\/\//.test(u) ? u : '');
function fotoSlot(fp, lado, pode) {
  const u = urlFoto(fp['foto_' + lado]), rot = lado === 'frente' ? 'Frente' : 'Costas';
  return `<div class="foto-slot ${u ? 'tem' : ''} ${pode ? '' : 'so-ver'}" data-foto="${lado}" title="${pode ? (u ? 'Trocar foto' : 'Adicionar foto') : rot}">
    ${u ? `<img src="${h(u)}" alt="${rot}">` : `<span>📷 ${rot}</span><small>${pode ? 'toque para adicionar' : 'sem foto'}</small>`}
    <b class="tag">${rot}</b>${u && pode ? `<button class="del" data-delfoto="${lado}" title="Remover foto">×</button>` : ''}</div>`;
}
function reduzirImagem(file, max = 1400, q = 0.82) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = () => rej(new Error('Não foi possível ler a imagem.'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => rej(new Error('O arquivo não é uma imagem válida.'));
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height)), w = Math.round(img.width * k), hh = Math.round(img.height * k);
        const c = document.createElement('canvas'); c.width = w; c.height = hh;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); x.drawImage(img, 0, 0, w, hh);
        c.toBlob(b => b ? res(b) : rej(new Error('Falha ao preparar a imagem.')), 'image/jpeg', q);
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function escolherFoto(lado, fp, depois) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  i.onchange = async () => {
    const f = i.files?.[0]; if (!f) return;
    toast('Enviando foto…');
    try {
      const blob = await reduzirImagem(f);
      const caminho = `produtos/${produtoId}/${lado}-${Date.now()}.jpg`;
      const { error } = await db.storage.from(BUCKET).upload(caminho, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
      if (error) throw error;
      const { data } = db.storage.from(BUCKET).getPublicUrl(caminho);
      if (await trocarFoto(lado, fp, data.publicUrl)) { toast(`Foto (${lado}) salva.`, 'ok'); depois(); }
    } catch (e) { toast(msgErro(e), 'erro'); }
  };
  i.click();
}
// Grava a nova URL na ficha e apaga o arquivo antigo do bucket (se era nosso)
async function trocarFoto(lado, fp, url) {
  const antigo = fp['foto_' + lado];
  const { error } = await db.from('fichas_produto').upsert({ produto_id: produtoId, ['foto_' + lado]: url, atualizado_em: new Date().toISOString() });
  if (error) { toast(msgErro(error), 'erro'); return false; }
  const m = /\/object\/public\/mali-produtos\/(.+)$/.exec(antigo || '');
  if (m) await db.storage.from(BUCKET).remove([decodeURIComponent(m[1])]);
  return true;
}

// Ficha impressa no padrão do GUT PPCP: "facção" (sem custos) ou "interna" (com custos)
function imprimirFicha(interna, prod, fp, roteiro, ft, medidas, tams, custo, comp, porId) {
  const cm = Number(custo.custo_minuto || 0), hoje = new Date().toLocaleDateString('pt-BR');
  const n4 = (v) => num(v, 4), min2 = (s) => num(s / 60, 2);
  const ordem = { TECIDO: 1, AVIAMENTO: 2, 'ACESSÓRIO': 3, ESTAMPA: 4, EMBALAGEM: 5, OUTRO: 6 };
  const rotulo = { TECIDO: 'Tecidos', AVIAMENTO: 'Aviamentos', 'ACESSÓRIO': 'Acessórios', ESTAMPA: 'Estampa', EMBALAGEM: 'Embalagem', OUTRO: 'Outros' };
  const mats = ft.map(x => ({ ...x, m: x.materias_primas })).sort((a, b) => (ordem[a.m.tipo] || 9) - (ordem[b.m.tipo] || 9) || a.m.nome.localeCompare(b.m.nome, 'pt-BR'));
  const grupos = []; mats.forEach(x => { let g = grupos.find(y => y.t === x.m.tipo); if (!g) { g = { t: x.m.tipo, itens: [] }; grupos.push(g); } g.itens.push(x); });
  const tot = Number(custo.tempo_proprio || 0), colsMat = interna ? 7 : 5;
  const foto = (lado, rot) => { const u = urlFoto(fp['foto_' + lado]); return `<figure class="ft-foto">${u ? `<img src="${h(u)}" alt="${rot}">` : '<div class="ft-semfoto">sem foto</div>'}<figcaption>${rot}</figcaption></figure>`; };
  const ativos = comp.filter(c => c.ativo);
  const pctMp = custo.custo_interno > 0 ? Math.round(custo.custo_mp / custo.custo_interno * 100) : 0;
  imprimirHtml(`<div class="ft-doc">
    <header class="ft-head"><div><div class="ft-brand">${h(EMPRESA)} • ${interna ? 'Ficha de custos do produto — uso interno' : 'Ficha técnica do produto'}</div><h1>${h(prod.nome)}</h1>
      <div class="ft-sub">${prod.codigo ? `<b>Código:</b> ${h(prod.codigo)} &nbsp; ` : ''}${prod.codigo_estoque ? `<b>Estoque:</b> ${h(prod.codigo_estoque)} &nbsp; ` : ''}${fp.referencia ? `<b>Ref.:</b> ${h(fp.referencia)} &nbsp; ` : ''}${fp.grade ? `<b>Grade:</b> ${h(fp.grade)}` : ''}</div></div>
      <div class="ft-meta"><div><span>Emitida em</span><b>${hoje}</b></div>${fp.atualizado_em ? `<div><span>Última alteração</span><b>${new Date(fp.atualizado_em).toLocaleDateString('pt-BR')}</b></div>` : ''}</div></header>
    ${interna ? '<div class="ft-interno">DOCUMENTO INTERNO — CONTÉM CUSTOS • NÃO ENVIAR PARA FACÇÃO</div>' : ''}
    <section class="ft-fotos">${foto('frente', 'Frente')}${foto('costas', 'Costas')}</section>
    <div class="ft-info"><div><b>Criação:</b> ${h(fp.criacao || '—')}</div><div><b>Pilotagem:</b> ${h(fp.pilotagem || '—')}</div><div><b>Estamparia após produção:</b> ${prod.estamparia_apos ? 'Sim' : 'Não'}</div>
      ${fp.info_corte ? `<div style="grid-column:1/-1"><b>Informação de corte:</b> ${h(fp.info_corte)}</div>` : ''}${fp.obs ? `<div style="grid-column:1/-1"><b>Observações:</b> ${h(fp.obs)}</div>` : ''}</div>
    <section class="ft-kpis"><div><span>Tempo padrão total</span><b>${min2(tot)} min/pç</b><small>${num(tot)} s</small></div><div><span>Operações</span><b>${roteiro.length}</b></div><div><span>Matérias-primas</span><b>${mats.length}</b></div><div><span>Medidas</span><b>${medidas.length}</b></div></section>
    ${interna ? `<section class="ft-kpis custo"><div><span>Matéria-prima</span><b>${moeda(custo.custo_mp)}</b><small>${custo.componentes ? 'inclui componentes' : 'consumo × valor atual'}</small></div>
      <div><span>Mão de obra</span><b>${moeda(custo.custo_costura)}</b><small>${num(custo.tempo_seg / 60, 2)} min × ${moeda(cm, 4)}</small></div>
      <div><span>Custo com facção</span><b>${custo.custo_faccao != null ? moeda(custo.custo_faccao) : '—'}</b><small>facção ${prod.valor_faccao != null ? moeda(prod.valor_faccao) : '—'}/pç</small></div>
      <div class="tot"><span>Custo da peça (interno)</span><b>${moeda(custo.custo_interno)}</b><small>${custo.custo_interno > 0 ? `MP ${pctMp}% • MO ${100 - pctMp}%` : ''}</small></div></section>
      ${!cm ? '<div class="ft-nota" style="color:#b45309"><b>Atenção:</b> custo por minuto não definido — mão de obra fora do custo.</div>' : ''}` : ''}
    ${medidas.length ? `<h2>Tabela de medidas <small>em cm</small></h2><table class="ft-table"><thead><tr><th>Descrição</th>${tams.map(t => `<th class="c">${h(t)}</th>`).join('')}</tr></thead>
      <tbody>${medidas.map(m => `<tr><td>${h(m.descricao)}</td>${tams.map(t => `<td class="c">${h(m.medidas?.[t] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
    ${ativos.length ? `<h2>Composição <small>peças que formam o conjunto/kit</small></h2><table class="ft-table"><thead><tr><th>Componente</th><th>Código</th><th class="r">Qtd</th>${interna ? '<th class="r">Custo interno</th>' : ''}</tr></thead>
      <tbody>${ativos.map(c => { const x = porId.get(c.componente_id) || {}; return `<tr><td>${h(x.produto || '')}</td><td>${h(x.codigo || '')}</td><td class="r">${num(c.qtd)}</td>${interna ? `<td class="r">${moeda(c.qtd * (x.custo_interno || 0))}</td>` : ''}</tr>`; }).join('')}</tbody></table>` : ''}
    <h2>Matérias-primas e aviamentos <small>consumo por peça</small></h2>
    <table class="ft-table"><thead><tr><th>Material</th><th class="r">Consumo</th><th>Un.</th><th>Fornecedor</th>${interna ? '<th class="r">Valor unit.</th><th class="r">R$/pç</th>' : ''}<th>Observação</th></tr></thead>
      <tbody>${grupos.map(g => `<tr class="ft-grp"><td colspan="${colsMat}">${h(rotulo[g.t] || g.t)}</td></tr>` + g.itens.map(x => `<tr><td>${h(x.m.nome)}</td><td class="r"><b>${n4(x.consumo)}</b></td><td>${h(x.m.unidade)}</td><td>${h(x.m.fornecedores?.nome || x.m.fornecedor || '')}</td>
        ${interna ? `<td class="r">${moeda(x.m.valor)}</td><td class="r"><b>${moeda(x.consumo * x.m.valor)}</b></td>` : ''}<td>${h(x.obs || '')}</td></tr>`).join('')).join('') || `<tr><td colspan="${colsMat}" class="ft-vazio">Sem matérias-primas cadastradas.</td></tr>`}</tbody>
      ${interna ? `<tfoot><tr><td colspan="5">Total matéria-prima da peça</td><td class="r">${moeda(custo.custo_mp_proprio)}</td><td></td></tr></tfoot>` : ''}</table>
    <h2>Sequência operacional <small>tempos padrão por peça</small></h2>
    <table class="ft-table"><thead><tr><th class="c">#</th><th>Operação</th><th class="r">Tempo (s)</th><th class="r">min/pç</th><th class="r">% total</th>${interna ? '<th class="r">R$/pç</th>' : ''}</tr></thead>
      <tbody>${roteiro.map((r, i) => { const sg = Number(r.tempo_seg || 0); return `<tr><td class="c"><b>${i + 1}</b></td><td>${h(r.processos?.nome)}</td><td class="r">${sg ? num(sg) : 'a cronometrar'}</td><td class="r">${sg ? min2(sg) : '—'}</td><td class="r">${tot && sg ? num(sg / tot * 100, 1) + '%' : '—'}</td>${interna ? `<td class="r">${sg && cm ? moeda(sg / 60 * cm, 4) : '—'}</td>` : ''}</tr>`; }).join('') || `<tr><td colspan="${interna ? 6 : 5}" class="ft-vazio">Sem operações cadastradas.</td></tr>`}</tbody>
      <tfoot><tr><td colspan="2">Total</td><td class="r">${num(tot)}</td><td class="r">${min2(tot)}</td><td class="r">100%</td>${interna ? `<td class="r">${moeda(tot / 60 * cm)}</td>` : ''}</tr></tfoot></table>
    <footer class="ft-assin"><div>Elaborado por</div><div>Aprovado por</div><div>Data</div></footer></div>`);
}
