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
  if (sairSemSalvar) { window.removeEventListener('beforeunload', sairSemSalvar); sairSemSalvar = null; }
  st = null; el.onkeydown = null;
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

// ===================== Ficha do produto em tela única ("telão") =====================
// Igual ao app de Engenharia do Apps Script: tudo aberto e editável, "+" para incluir linhas,
// custo recalculado enquanto digita e "Salvar tudo" grava só as seções alteradas.
const SECOES = { prod: 'Informações', cores: 'Cores', ficha: 'Ficha do produto', med: 'Medidas', comp: 'Composição', mat: 'Materiais', rot: 'Processos' };
let st = null;             // estado da ficha aberta
let sairSemSalvar = null;  // listener de beforeunload

function sujo(sec) { st.sujo.add(sec); pintarSujo(); }
function pintarSujo() {
  const el = document.getElementById('fs-status'), bt = document.getElementById('fs-salvar');
  if (!el) return;
  const n = st.sujo.size;
  el.innerHTML = n ? `<b>Alterações não salvas:</b> ${[...st.sujo].map(k => SECOES[k]).join(', ')}` : 'Tudo salvo';
  el.classList.toggle('pendente', n > 0);
  bt.disabled = !n || st.salvando;
  document.querySelectorAll('[data-secao]').forEach(x => x.classList.toggle('alterada', st.sujo.has(x.dataset.secao)));
}
function podeSair() { return !st?.sujo.size || window.confirm('Há alterações não salvas nesta ficha. Sair sem salvar?'); }

async function detalhe(el) {
  const pode = tem('cadastros');
  const cad = await cadastros(db);
  const [[custo], fichaArr, roteiro, ft, medidas, mps, comp, todos, forn, pcores, paisDe, tipos] = await Promise.all([
    ler(db.from('v_custo_produto').select('*').eq('produto_id', produtoId)),
    ler(db.from('fichas_produto').select('*').eq('produto_id', produtoId)),
    ler(db.from('produto_processos').select('*, processos(nome)').eq('produto_id', produtoId).order('sequencia')),
    ler(db.from('ficha_tecnica').select('*, materias_primas(nome, unidade, valor, tipo, fornecedor, fornecedores(nome))').eq('produto_id', produtoId)),
    ler(db.from('ficha_medidas').select('*').eq('produto_id', produtoId).order('ordem').order('id')),
    ler(db.from('materias_primas').select('*, fornecedores(nome)').order('nome')),
    ler(db.from('composicao').select('*').eq('produto_id', produtoId).order('id')),
    ler(db.from('v_custo_produto').select('produto_id, produto, codigo, codigo_estoque, custo_mp, tempo_seg, custo_interno, valor_faccao, ativo').order('produto')),
    ler(db.from('fornecedores').select('id, nome, ativo').order('nome')),
    ler(db.from('produto_cores').select('cor_id').eq('produto_id', produtoId)),
    ler(db.from('composicao').select('produto_id, qtd, ativo').eq('componente_id', produtoId)),
    ler(db.from('tipos_produto').select('*').order('ordem')),
  ]);
  const prod = cad.produtos.find(p => p.id === produtoId);
  if (!prod) { produtoId = null; return render(el); }
  const fp = fichaArr[0] || {};
  const tams = cad.tamanhos.filter(t => t.ativo).map(t => t.nome);
  const porId = new Map(todos.map(x => [x.produto_id, x]));
  const mpPorId = new Map(mps.map(m => [m.id, m]));
  st = {
    sujo: new Set(), salvando: false, pode, tams, porId, mpPorId, mps, forn, cm: Number(custo.custo_minuto || 0),
    prod: { nome: prod.nome, prefixo: prod.prefixo || '', preco: prod.preco, valor_faccao: prod.valor_faccao, estamparia_apos: prod.estamparia_apos, obs: prod.obs },
    cores: new Set(pcores.map(c => c.cor_id)), coresTodas: cad.cores, filtroCor: '',
    ficha: { referencia: fp.referencia || '', criacao: fp.criacao || '', pilotagem: fp.pilotagem || '', grade: fp.grade || '', info_corte: fp.info_corte || '', obs: fp.obs || '' },
    med: medidas.map(m => ({ id: m.id, descricao: m.descricao, v: { ...(m.medidas || {}) } })),
    comp: comp.map(c => ({ id: c.id, componente_id: c.componente_id, qtd: c.qtd, ativo: c.ativo })),
    mat: ft.map(x => ({ id: x.id, materia_prima_id: x.materia_prima_id, consumo: x.consumo, obs: x.obs || '' })),
    rot: roteiro.map(r => ({ nome: r.processos?.nome || '', tempo: r.tempo_seg })),
  };
  const dis = pode ? '' : 'disabled';
  const inp = (sec, k, v, extra = '') => `<input class="inp" data-s="${sec}" data-k="${k}" value="${h(v ?? '')}" ${dis} ${extra}>`;
  el.innerHTML = `
    <div class="fs-topo">
      <button class="btn peq" id="voltar">← Produtos</button>
      <label class="campo fs-busca">Abrir outro produto<select id="trocar">${todos.filter(x => x.ativo || x.produto_id === produtoId).map(x => `<option value="${x.produto_id}" ${x.produto_id === produtoId ? 'selected' : ''}>${h((x.codigo ? x.codigo + ' — ' : '') + x.produto)}</option>`).join('')}</select></label>
      ${pode ? '<button class="btn" id="novo-prod">+ Novo produto</button>' : ''}
      <div class="acoes" style="margin-left:auto"><button class="btn pri" id="imp-faccao" title="Para enviar à facção: fotos, medidas, materiais e operações — sem custos">🖨 Ficha técnica (facção)</button>
        <button class="btn" id="imp-interna" title="Uso interno: com custos de matéria-prima e mão de obra">💰 Ficha de custos (interna)</button></div>
    </div>
    <div class="cab" style="margin-bottom:10px"><div><h1 id="fs-titulo">${h(prod.nome)}</h1>
      <p>${[prod.codigo ? `Produção <b>${h(prod.codigo)}</b>` : '', prod.codigo_estoque ? `Estoque <b>${h(prod.codigo_estoque)}</b>` : ''].filter(Boolean).join(' · ') || 'Sem código'}</p></div></div>
    <div class="custo-faixa" id="fs-kpis"></div>

    <section class="card fs-sec" data-secao="prod"><div class="linha1"><h2><span class="secao-num">1</span>Informações do produto</h2></div>
      <div class="grade g4">
        <label class="campo" style="grid-column:span 2">Nome do produto${inp('prod', 'nome', st.prod.nome, 'required')}</label>
        <label class="campo">Tipo do produto<select class="inp" data-s="prod" data-k="prefixo" ${dis}><option value="">—</option>${tipos.map(t => `<option value="${t.prefixo}" ${t.prefixo === st.prod.prefixo ? 'selected' : ''}>${t.prefixo} — ${h(t.nome)}</option>`).join('')}</select></label>
        <label class="campo">Código de produção<input class="inp" value="${h(prod.codigo || '')}" disabled title="${prod.codigo ? 'Gerado no cadastro; não muda' : 'Produto filho: sai sozinho (tipo + código de estoque do pai) quando o produto entra na composição de um pai'}"></label>
        <label class="campo">Código de estoque<input class="inp" value="${h(prod.codigo_estoque || '')}" disabled title="Gerado no cadastro; não muda"></label>
        <label class="campo">Preço de venda (R$)${inp('prod', 'preco', st.prod.preco, 'type="number" step="0.01" min="0"')}</label>
        <label class="campo">Valor pago à facção/peça (R$)${inp('prod', 'valor_faccao', st.prod.valor_faccao, 'type="number" step="0.01" min="0"')}</label>
        <label class="campo">Estamparia após produção?<select class="inp" data-s="prod" data-k="estamparia_apos" ${dis}><option value="1" ${st.prod.estamparia_apos ? 'selected' : ''}>SIM</option><option value="0" ${st.prod.estamparia_apos ? '' : 'selected'}>NÃO</option></select></label>
        <label class="campo">Observação${inp('prod', 'obs', st.prod.obs)}</label>
      </div></section>

    <section class="card fs-sec" data-secao="cores"><div class="linha1"><h2><span class="secao-num">1b</span>Cores do produto <span class="chip" id="n-cores"></span></h2>
      <label class="campo" style="margin:0;min-width:220px"><input class="inp" id="filtro-cor" placeholder="Filtrar cores…"></label></div>
      <p class="muted peq" style="margin-top:-4px">Cores em que este produto é feito. Toda cor marcada aparece no estoque, mesmo zerada.</p>
      <div id="lista-cores" class="cores-grade" style="display:flex;flex-wrap:wrap;gap:6px 14px"></div></section>

    <section class="card fs-sec" data-secao="ficha"><div class="linha1"><h2><span class="secao-num">2</span>Ficha do produto</h2></div>
      <div class="fs-ficha"><div class="fotos" style="margin-top:0">${fotoSlot(fp, 'frente', pode)}${fotoSlot(fp, 'costas', pode)}</div>
        <div class="grade g3" style="flex:1;align-content:start">
          <label class="campo">Referência${inp('ficha', 'referencia', st.ficha.referencia)}</label>
          <label class="campo">Criação${inp('ficha', 'criacao', st.ficha.criacao)}</label>
          <label class="campo">Pilotagem${inp('ficha', 'pilotagem', st.ficha.pilotagem)}</label>
          <label class="campo">Grade${inp('ficha', 'grade', st.ficha.grade, 'placeholder="P, M, G, GG"')}</label>
          <label class="campo" style="grid-column:span 2">Informação de corte<textarea class="inp" rows="2" data-s="ficha" data-k="info_corte" ${dis}>${h(st.ficha.info_corte)}</textarea></label>
          <label class="campo" style="grid-column:1/-1">Observações<textarea class="inp" rows="2" data-s="ficha" data-k="obs" ${dis}>${h(st.ficha.obs)}</textarea></label>
        </div></div>
      ${pode ? '<p class="muted peq" style="margin:8px 0 0">Fotos: toque no quadro para enviar ou trocar (são salvas na hora).</p>' : ''}</section>

    <section class="card fs-sec" data-secao="med"><div class="linha1"><h2><span class="secao-num">3</span>Ficha de medidas <span class="muted peq">(cm)</span></h2>${pode ? '<button class="btn peq" data-add="med">+ Adicionar medida</button>' : ''}</div>
      <div class="tabela-wrap"><table class="fs-tab"><thead><tr><th>Descrição</th>${tams.map(t => `<th class="n" style="width:110px">${h(t)}</th>`).join('')}<th style="width:44px"></th></tr></thead><tbody id="tb-med"></tbody></table></div></section>

    <section class="card fs-sec" data-secao="comp"><div class="linha1"><h2><span class="secao-num">4</span>Produto pai e filhos (composição) <span class="chip">opcional</span></h2>${pode ? '<button class="btn peq" data-add="comp">+ Adicionar componente</button>' : ''}</div>
      <p class="muted peq" style="margin-top:-4px">O produto pai é o que a loja vende (ex.: CONJUNTO CAROL); os filhos são o que a produção faz (TOP CAROL + SHORT CAROL). Produto sem filhos é pai dele mesmo.
        Filho sem código ganha o código tipo + código de estoque do pai (CJ012 → TP012 / SH012). Na produção (corte) só aparecem os filhos e os produtos sem filhos.</p>
      ${paisDe.length ? `<p class="peq" style="margin:0 0 8px">Este produto é <b>filho</b> de: ${paisDe.map(x => { const pp = st.porId.get(x.produto_id) || {}; return `<a href="#" data-abrir="${x.produto_id}">${h((pp.codigo ? pp.codigo + ' — ' : '') + (pp.produto || '#' + x.produto_id))}</a>${x.ativo ? '' : ' (inativo)'}`; }).join(', ')}</p>` : ''}
      <div class="tabela-wrap"><table class="fs-tab"><thead><tr><th>Componente</th><th class="n" style="width:110px">Qtd</th><th class="n">MP</th><th class="n">Tempo</th><th class="n">Custo interno</th><th style="width:90px">Ativo</th><th style="width:44px"></th></tr></thead><tbody id="tb-comp"></tbody></table></div></section>

    <section class="card fs-sec" data-secao="mat"><div class="linha1"><h2><span class="secao-num">5</span>Ficha de materiais</h2>
      ${pode ? '<div class="acoes"><button class="btn peq" id="novo-mat">+ Novo material</button><button class="btn peq acento" data-add="mat">+ Adicionar linha</button></div>' : ''}</div>
      <div class="tabela-wrap"><table class="fs-tab"><thead><tr><th style="width:110px">Tipo</th><th>Material</th><th style="width:80px">Un.</th><th class="n" style="width:120px">Consumo</th><th class="n">Valor unit.</th><th>Fornecedor</th><th class="n">Custo</th><th>Obs.</th><th style="width:44px"></th></tr></thead>
        <tbody id="tb-mat"></tbody><tfoot><tr class="grupo"><td colspan="6">Custo de materiais da peça</td><td class="n" id="tot-mat"></td><td colspan="2"></td></tr></tfoot></table></div>
      <p class="muted peq" style="margin:8px 0 0">Tipo, unidade, valor e fornecedor vêm do cadastro da matéria-prima — mudou o preço lá, a ficha acompanha.</p></section>

    <section class="card fs-sec" data-secao="rot"><div class="linha1"><h2><span class="secao-num">6</span>Ficha de processos</h2>${pode ? '<button class="btn peq acento" data-add="rot">+ Adicionar processo</button>' : ''}</div>
      <datalist id="lista-proc">${cad.processos.filter(p => p.ativo).map(p => `<option value="${h(p.nome)}">`).join('')}</datalist>
      <div class="tabela-wrap"><table class="fs-tab"><thead><tr><th style="width:96px">Seq.</th><th>Operação</th><th class="n" style="width:130px">Tempo (s)</th><th class="n">min/pç</th><th class="n">Custo</th><th style="width:44px"></th></tr></thead>
        <tbody id="tb-rot"></tbody><tfoot><tr class="grupo"><td colspan="2">Total da peça</td><td class="n" id="tot-seg"></td><td class="n" id="tot-min"></td><td class="n" id="tot-mo"></td><td></td></tr></tfoot></table></div></section>

    ${pode ? `<div class="fs-rodape"><span id="fs-status"></span><button class="btn" id="fs-descartar">Descartar alterações</button><button class="btn acento" id="fs-salvar">💾 Salvar tudo <span class="muted peq" style="color:inherit;opacity:.8">(Ctrl+S)</span></button></div>` : ''}`;

  desenharMed(); desenharComp(); desenharMat(); desenharRot(); desenharCores(); totais(); if (pode) pintarSujo();
  el.querySelector('#filtro-cor').oninput = (e) => { st.filtroCor = e.target.value; desenharCores(); };
  el.querySelector('#lista-cores').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-cor]'); if (!cb) return;
    const id = +cb.dataset.cor; cb.checked ? st.cores.add(id) : st.cores.delete(id); sujo('cores'); desenharCores();
  });

  // edição dos campos simples e das linhas (sem redesenhar a tela, para não perder o foco)
  el.addEventListener('input', (e) => {
    const t = e.target, s = t.dataset.s; if (!s) return;
    if (s === 'prod' || s === 'ficha') {
      st[s][t.dataset.k] = t.dataset.k === 'estamparia_apos' ? t.value === '1' : t.value;
      if (s === 'prod' && t.dataset.k === 'nome') document.getElementById('fs-titulo').textContent = t.value;
    } else {
      const lin = st[s][+t.dataset.i]; if (!lin) return;
      if (s === 'med' && t.dataset.k.startsWith('t_')) lin.v[t.dataset.k.slice(2)] = t.value;
      else lin[t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
      if (s === 'mat' && t.dataset.k === 'materia_prima_id') { lin.materia_prima_id = +t.value || null; desenharMat(); }
      if (s === 'comp' && t.dataset.k === 'componente_id') { lin.componente_id = +t.value || null; desenharComp(); }
    }
    sujo(s); totais();
  });
  el.addEventListener('change', (e) => { if (e.target.matches('select[data-s], input[type=checkbox][data-s]')) e.target.dispatchEvent(new Event('input', { bubbles: true })); });
  el.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]'), rm = e.target.closest('[data-rm]'), mv = e.target.closest('[data-mv]');
    if (add) {
      const s = add.dataset.add;
      if (s === 'med') st.med.push({ id: null, descricao: '', v: {} });
      if (s === 'comp') st.comp.push({ id: null, componente_id: null, qtd: 1, ativo: true });
      if (s === 'mat') st.mat.push({ id: null, materia_prima_id: null, consumo: '', obs: '' });
      if (s === 'rot') st.rot.push({ nome: '', tempo: '' });
      sujo(s); redesenhar(s); totais();
      const linhas = document.querySelectorAll(`#tb-${s} tr`); linhas[linhas.length - 1]?.querySelector('input,select')?.focus();
    }
    if (rm) { const [s, i] = rm.dataset.rm.split(':'); st[s].splice(+i, 1); sujo(s); redesenhar(s); totais(); }
    if (mv) { const [i, d] = mv.dataset.mv.split(':').map(Number), j = i + d; if (j < 0 || j >= st.rot.length) return; [st.rot[i], st.rot[j]] = [st.rot[j], st.rot[i]]; sujo('rot'); desenharRot(); totais(); }
    const ab = e.target.closest('[data-abrir]'); if (ab) { e.preventDefault(); if (podeSair()) { st.sujo.clear(); produtoId = +ab.dataset.abrir; render(el); } }
  });

  const re = () => { st.sujo.clear(); render(el); };
  el.querySelector('#voltar').onclick = () => { if (podeSair()) { st.sujo.clear(); produtoId = null; render(el); } };
  el.querySelector('#trocar').onchange = (e) => { if (podeSair()) { st.sujo.clear(); produtoId = +e.target.value; render(el); } else e.target.value = produtoId; };
  el.querySelector('#novo-prod')?.addEventListener('click', () => { if (podeSair()) novoProduto(null, re); });
  const imp = (interna) => {
    if (st.sujo.size && !window.confirm('A ficha impressa usa o que está salvo. Há alterações não salvas — imprimir mesmo assim?')) return;
    imprimirFicha(interna, prod, fp, roteiro, ft, medidas, tams, custo, comp, porId);
  };
  el.querySelector('#imp-faccao').onclick = () => imp(false);
  el.querySelector('#imp-interna').onclick = () => imp(true);
  el.querySelectorAll('[data-foto]').forEach(x => x.onclick = (e) => { if (e.target.closest('[data-delfoto]')) return; if (pode) escolherFoto(x.dataset.foto, fp, () => recarregarMantendo(el)); });
  el.querySelectorAll('[data-delfoto]').forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    if (!await confirmar('Remover foto', `Remover a foto ${b.dataset.delfoto === 'frente' ? 'da frente' : 'das costas'}?`, 'Remover', 'perigo')) return;
    await trocarFoto(b.dataset.delfoto, fp, null); recarregarMantendo(el);
  });
  el.querySelector('#novo-mat')?.addEventListener('click', () => novoMaterial());
  el.querySelector('#fs-salvar')?.addEventListener('click', () => salvarTudo(el));
  el.querySelector('#fs-descartar')?.addEventListener('click', async () => { if (st.sujo.size && await confirmar('Descartar', 'Descartar as alterações não salvas?', 'Descartar', 'perigo')) re(); });
  if (sairSemSalvar) window.removeEventListener('beforeunload', sairSemSalvar);
  sairSemSalvar = (e) => { if (st?.sujo.size && document.getElementById('fs-salvar')) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', sairSemSalvar);
  el.onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (st.sujo.size) salvarTudo(el); } };
}

// Foto enviada: recarrega a ficha sem perder o que ainda não foi salvo nas outras seções
async function recarregarMantendo(el) {
  if (st.sujo.size) { toast('Foto salva. Salve também as outras alterações.', 'ok'); return; }
  render(el);
}

function redesenhar(s) { ({ med: desenharMed, comp: desenharComp, mat: desenharMat, rot: desenharRot })[s](); }
const rmBtn = (s, i) => st.pode ? `<button class="btn peq perigo" data-rm="${s}:${i}" title="Remover linha">×</button>` : '';
const dis = () => st.pode ? '' : 'disabled';

function desenharMed() {
  document.getElementById('tb-med').innerHTML = st.med.map((m, i) => `<tr>
    <td><input class="inp" data-s="med" data-i="${i}" data-k="descricao" value="${h(m.descricao)}" placeholder="Ex.: CAVA DOBRADA" ${dis()}></td>
    ${st.tams.map(t => `<td><input class="inp n" data-s="med" data-i="${i}" data-k="t_${h(t)}" value="${h(m.v[t] ?? '')}" ${dis()}></td>`).join('')}<td>${rmBtn('med', i)}</td></tr>`).join('')
    || `<tr><td colspan="${st.tams.length + 2}" class="vazio">Nenhuma medida. Use “+ Adicionar medida”.</td></tr>`;
}
function desenharCores() {
  const f = (st.filtroCor || '').trim().toUpperCase();
  const todas = st.coresTodas.filter(c => c.ativo || st.cores.has(c.id));
  const lista = todas.filter(c => !f || c.nome.toUpperCase().includes(f))
    .sort((a, b) => (st.cores.has(b.id) - st.cores.has(a.id)) || a.nome.localeCompare(b.nome));
  document.getElementById('lista-cores').innerHTML = lista.map(c => `<label class="peq" style="min-width:150px"><input type="checkbox" data-cor="${c.id}" ${st.cores.has(c.id) ? 'checked' : ''} ${st.pode ? '' : 'disabled'}> ${st.cores.has(c.id) ? `<b>${h(c.nome)}</b>` : h(c.nome)}</label>`).join('') || '<span class="muted peq">Nenhuma cor.</span>';
  document.getElementById('n-cores').textContent = `${st.cores.size} cor(es)`;
}
function desenharComp() {
  const opc = [...st.porId.values()].filter(x => x.produto_id !== produtoId && x.ativo);
  document.getElementById('tb-comp').innerHTML = st.comp.map((c, i) => {
    const x = st.porId.get(c.componente_id) || {};
    return `<tr><td><select class="inp" data-s="comp" data-i="${i}" data-k="componente_id" ${dis()}><option value="">Selecione o componente…</option>${opc.map(o => `<option value="${o.produto_id}" ${o.produto_id === c.componente_id ? 'selected' : ''}>${h((o.codigo ? o.codigo + ' — ' : '') + o.produto)}</option>`).join('')}</select>
      ${c.componente_id ? `<a href="#" class="peq" data-abrir="${c.componente_id}">abrir ficha do componente →</a>` : ''}</td>
      <td><input class="inp n" type="number" min="0.001" step="any" data-s="comp" data-i="${i}" data-k="qtd" value="${h(c.qtd)}" ${dis()}></td>
      <td class="n">${c.componente_id ? moeda(x.custo_mp) : '—'}</td><td class="n">${c.componente_id ? min(x.tempo_seg) : '—'}</td><td class="n" data-ci="${i}"></td>
      <td><label class="peq"><input type="checkbox" data-s="comp" data-i="${i}" data-k="ativo" ${c.ativo ? 'checked' : ''} ${dis()}> ativo</label></td><td>${rmBtn('comp', i)}</td></tr>`;
  }).join('') || '<tr><td colspan="7" class="vazio">Produto simples (sem componentes).</td></tr>';
}
function opcoesMat(sel) {
  const grupos = {};
  st.mps.filter(m => m.ativo || m.id === sel).forEach(m => (grupos[m.tipo] = grupos[m.tipo] || []).push(m));
  return Object.keys(grupos).sort().map(g => `<optgroup label="${h(g)}">${grupos[g].map(m => `<option value="${m.id}" ${m.id === sel ? 'selected' : ''}>${h(m.nome)}</option>`).join('')}</optgroup>`).join('');
}
function desenharMat() {
  document.getElementById('tb-mat').innerHTML = st.mat.map((l, i) => {
    const m = st.mpPorId.get(l.materia_prima_id);
    return `<tr><td>${m ? chip(m.tipo) : '—'}</td>
      <td><select class="inp" data-s="mat" data-i="${i}" data-k="materia_prima_id" ${dis()}><option value="">Selecione o material…</option>${opcoesMat(l.materia_prima_id)}</select></td>
      <td>${h(m?.unidade || '—')}</td>
      <td><input class="inp n" type="number" min="0" step="any" data-s="mat" data-i="${i}" data-k="consumo" value="${h(l.consumo)}" ${dis()}></td>
      <td class="n">${m ? moeda(m.valor) : '—'}</td><td>${h(m?.fornecedores?.nome || m?.fornecedor || '')}</td>
      <td class="n forte" data-mi="${i}"></td>
      <td><input class="inp" data-s="mat" data-i="${i}" data-k="obs" value="${h(l.obs)}" ${dis()}></td><td>${rmBtn('mat', i)}</td></tr>`;
  }).join('') || '<tr><td colspan="9" class="vazio">Nenhum material. Use “+ Adicionar linha”.</td></tr>';
}
function desenharRot() {
  document.getElementById('tb-rot').innerHTML = st.rot.map((r, i) => `<tr>
    <td class="fs-seq"><b>${i + 1}</b>${st.pode ? `<button class="mv" data-mv="${i}:-1" title="Subir">▲</button><button class="mv" data-mv="${i}:1" title="Descer">▼</button>` : ''}</td>
    <td><input class="inp" list="lista-proc" data-s="rot" data-i="${i}" data-k="nome" value="${h(r.nome)}" placeholder="escolha ou digite a operação" ${dis()}></td>
    <td><input class="inp n" type="number" min="0" step="any" data-s="rot" data-i="${i}" data-k="tempo" value="${h(r.tempo)}" ${dis()}></td>
    <td class="n" data-ri="${i}"></td><td class="n" data-rc="${i}"></td><td>${rmBtn('rot', i)}</td></tr>`).join('')
    || '<tr><td colspan="6" class="vazio">Nenhum processo. Use “+ Adicionar processo”.</td></tr>';
}

// Custos ao vivo (mesma conta da view v_custo_produto)
function totais() {
  const cm = st.cm;
  let mp = 0;
  st.mat.forEach((l, i) => { const m = st.mpPorId.get(l.materia_prima_id), c = m ? (Number(l.consumo) || 0) * Number(m.valor) : 0; mp += c; const td = document.querySelector(`[data-mi="${i}"]`); if (td) td.textContent = m ? moeda(c) : '—'; });
  let seg = 0; st.rot.forEach(r => { seg += Number(r.tempo) || 0; });
  st.rot.forEach((r, i) => { const s = Number(r.tempo) || 0, a = document.querySelector(`[data-ri="${i}"]`), b = document.querySelector(`[data-rc="${i}"]`);
    if (a) a.textContent = s ? `${num(s / 60, 2)} · ${seg ? num(s / seg * 100, 0) : 0}%` : '—'; if (b) b.textContent = s && cm ? moeda(s / 60 * cm, 4) : '—'; });
  let cMp = 0, cSeg = 0, cFac = 0;
  st.comp.forEach((c, i) => { const x = st.porId.get(c.componente_id), q = Number(c.qtd) || 0, td = document.querySelector(`[data-ci="${i}"]`);
    if (x && c.ativo) { cMp += q * Number(x.custo_mp || 0); cSeg += q * Number(x.tempo_seg || 0); cFac += q * Number(x.valor_faccao || 0); }
    if (td) td.textContent = x ? moeda(q * Number(x.custo_interno || 0)) : '—'; });
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set('tot-mat', moeda(mp)); set('tot-seg', `${num(seg)} s`); set('tot-min', `${num(seg / 60, 2)} min`); set('tot-mo', cm ? moeda(seg / 60 * cm) : '—');
  const mpT = mp + cMp, segT = seg + cSeg, costura = Math.round(segT / 60 * cm * 100) / 100, interno = mpT + costura;
  const vf = st.prod.valor_faccao === '' || st.prod.valor_faccao == null ? null : Number(st.prod.valor_faccao);
  const fac = vf != null ? mpT + vf : (cFac > 0 ? mpT + cFac : null);
  document.getElementById('fs-kpis').innerHTML = `
    <div class="kpi"><div class="rot">Matéria-prima</div><div class="val">${moeda(mpT)}</div><div class="peq muted">${cMp ? `própria ${moeda(mp)} + componentes ${moeda(cMp)}` : `${st.mat.length} ite${st.mat.length === 1 ? 'm' : 'ns'}`}</div></div>
    <div class="kpi"><div class="rot">Tempo por peça</div><div class="val">${num(segT / 60, 2)} min</div><div class="peq muted">${num(segT)} s · ${st.rot.length} operações</div></div>
    <div class="kpi"><div class="rot">Custo interno (MP + costura)</div><div class="val">${moeda(interno)}</div><div class="peq muted">${cm ? `costura ${moeda(costura)} · ${moeda(cm, 4)}/min` : 'defina o custo por minuto'}</div></div>
    <div class="kpi"><div class="rot">Custo com facção</div><div class="val">${fac != null ? moeda(fac) : '—'}</div><div class="peq muted">${vf != null ? `facção ${moeda(vf)}/pç` : 'informe o valor da facção'}</div></div>`;
}

function novoMaterial() {
  modal({
    titulo: 'Cadastrar matéria-prima',
    corpo: `<form id="fmat" class="grade g2">
      <label class="campo">Material *<input name="nome" required></label>
      <label class="campo">Tipo<select name="tipo">${['TECIDO', 'AVIAMENTO', 'ACESSÓRIO', 'ESTAMPA', 'EMBALAGEM', 'OUTRO'].map(t => `<option>${t}</option>`).join('')}</select></label>
      <label class="campo">Unidade *<select name="unidade">${['KG', 'METRO', 'UNIDADE', 'ROLO', 'PACOTE', 'CONE'].map(t => `<option>${t}</option>`).join('')}</select></label>
      <label class="campo">Valor unitário (R$)<input name="valor" type="number" step="any" min="0"></label>
      <label class="campo">Fornecedor<select name="fornecedor_id"><option value="">—</option>${st.forn.filter(f => f.ativo).map(f => `<option value="${f.id}">${h(f.nome)}</option>`).join('')}</select></label>
      <label class="campo">Rendimento<input name="rendimento" type="number" step="any"></label>
      <label class="campo">Largura (m)<input name="largura" type="number" step="any"></label>
      <label class="campo">Gramatura (g/m²)<input name="gramatura" type="number" step="any"></label></form>
      <p class="muted peq">O material entra no cadastro e já é adicionado como nova linha desta ficha.</p>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar e adicionar', classe: 'pri', acao: async (m) => {
      const f = m.querySelector('#fmat'); if (!f.reportValidity()) return false;
      const d = {}; new FormData(f).forEach((v, k) => { d[k] = String(v).trim() === '' ? null : String(v).trim(); });
      d.nome = d.nome.toUpperCase(); ['valor', 'rendimento', 'largura', 'gramatura', 'fornecedor_id'].forEach(k => { if (d[k] != null) d[k] = Number(d[k]); });
      d.valor = d.valor ?? 0;
      const { data, error } = await db.from('materias_primas').insert(d).select('*, fornecedores(nome)').single();
      if (error) { toast(msgErro(error), 'erro'); return false; }
      st.mps.push(data); st.mpPorId.set(data.id, data);
      st.mat.push({ id: null, materia_prima_id: data.id, consumo: '', obs: '' }); sujo('mat'); desenharMat(); totais();
      toast('Material cadastrado e adicionado. Informe o consumo.', 'ok');
      setTimeout(() => { const l = document.querySelectorAll('#tb-mat tr'); l[l.length - 1]?.querySelector('[data-k=consumo]')?.focus(); }, 50);
    } }]
  });
}

// Grava só as seções alteradas, na ordem do app de Engenharia
async function salvarTudo(el) {
  if (st.salvando || !st.sujo.size) return;
  // validações antes de gravar qualquer coisa
  if (st.sujo.has('prod') && !String(st.prod.nome || '').trim()) return toast('Informe o nome do produto.', 'erro');
  if (st.sujo.has('mat')) {
    const ls = st.mat.filter(l => l.materia_prima_id);
    if (ls.some(l => !(Number(l.consumo) > 0))) return toast('Materiais: informe um consumo maior que zero em todas as linhas.', 'erro');
    const ids = ls.map(l => l.materia_prima_id); if (new Set(ids).size !== ids.length) return toast('Materiais: o mesmo material aparece em duas linhas — some o consumo numa só.', 'erro');
  }
  if (st.sujo.has('comp')) {
    const ids = st.comp.filter(c => c.componente_id).map(c => c.componente_id);
    if (new Set(ids).size !== ids.length) return toast('Composição: componente repetido.', 'erro');
    if (st.comp.some(c => c.componente_id && !(Number(c.qtd) > 0))) return toast('Composição: quantidade deve ser maior que zero.', 'erro');
  }
  if (st.sujo.has('rot')) {
    const ns = st.rot.filter(r => r.nome.trim()).map(r => r.nome.trim().toUpperCase());
    if (new Set(ns).size !== ns.length) return toast('Processos: operação repetida.', 'erro');
  }
  st.salvando = true; pintarSujo();
  const bt = document.getElementById('fs-salvar'); bt.textContent = 'Salvando…';
  const ok = [], falha = (sec, e) => { throw new Error(`${SECOES[sec]}: ${msgErro(e)}`); };
  try {
    if (st.sujo.has('prod')) {
      const d = { nome: st.prod.nome.trim().toUpperCase().replace(/\s+/g, ' '), prefixo: st.prod.prefixo || null, preco: st.prod.preco === '' || st.prod.preco == null ? null : Number(st.prod.preco),
        valor_faccao: st.prod.valor_faccao === '' || st.prod.valor_faccao == null ? null : Number(st.prod.valor_faccao), estamparia_apos: !!st.prod.estamparia_apos, obs: st.prod.obs || null };
      const { error } = await db.from('produtos').update(d).eq('id', produtoId); if (error) falha('prod', error);
      ok.push('prod'); limparCache();
    }
    if (st.sujo.has('ficha')) {
      const d = { produto_id: produtoId, atualizado_em: new Date().toISOString() };
      Object.entries(st.ficha).forEach(([k, v]) => { d[k] = String(v || '').trim() || null; });
      const { error } = await db.from('fichas_produto').upsert(d); if (error) falha('ficha', error);
      ok.push('ficha');
    }
    // listas: regrava a seção inteira (apaga e insere de novo) — repetir o salvamento nunca duplica
    const regravar = async (sec, tabela, linhas) => {
      const { error: e1 } = await db.from(tabela).delete().eq('produto_id', produtoId); if (e1) falha(sec, e1);
      if (linhas.length) { const { error: e2 } = await db.from(tabela).insert(linhas); if (e2) falha(sec, e2); }
      ok.push(sec);
    };
    if (st.sujo.has('med')) await regravar('med', 'ficha_medidas', st.med.filter(m => m.descricao.trim()).map((m, i) => {
      const v = {}; st.tams.forEach(t => { if (String(m.v[t] ?? '').trim()) v[t] = String(m.v[t]).trim(); });
      return { produto_id: produtoId, descricao: m.descricao.trim().toUpperCase(), medidas: v, ordem: i + 1 };
    }));
    if (st.sujo.has('comp')) await regravar('comp', 'composicao', st.comp.filter(c => c.componente_id).map(c => ({ produto_id: produtoId, componente_id: c.componente_id, qtd: Number(c.qtd), ativo: !!c.ativo })));
    if (st.sujo.has('cores')) await regravar('cores', 'produto_cores', [...st.cores].map(cor_id => ({ produto_id: produtoId, cor_id })));
    if (st.sujo.has('mat')) await regravar('mat', 'ficha_tecnica', st.mat.filter(l => l.materia_prima_id).map(l => ({ produto_id: produtoId, materia_prima_id: l.materia_prima_id, consumo: Number(l.consumo), obs: l.obs || null })));
    if (st.sujo.has('rot')) {
      const cad = await cadastros(db), porNome = new Map(cad.processos.map(p => [p.nome.toUpperCase(), p.id]));
      const itens = st.rot.filter(r => r.nome.trim()).map(r => ({ processo_id: porNome.get(r.nome.trim().toUpperCase()) || null, processo: r.nome.trim(), tempo_seg: Number(r.tempo) || 0 }));
      const { error } = await db.rpc('salvar_roteiro', { p_produto_id: produtoId, p_itens: itens }); if (error) falha('rot', error);
      ok.push('rot'); limparCache();
    }
    st.sujo.clear(); st.salvando = false;
    toast('Ficha salva.', 'ok');
    render(el);
  } catch (e) {
    ok.forEach(s => st.sujo.delete(s)); st.salvando = false;
    toast(`Não foi possível salvar — ${e.message}${ok.length ? ` (já salvo: ${ok.map(s => SECOES[s]).join(', ')})` : ''}`, 'erro');
    bt.innerHTML = '💾 Salvar tudo'; pintarSujo();
  }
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
