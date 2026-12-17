import { db, tem } from '../app.js';
import { h, moeda, chip, modal, ler, toast, msgErro, limparCache, formDados, confirmar, chamar } from '../util.js';

const TABELAS = {
  produtos: { nome: 'Produtos', ordem: 'nome', select: '*', campos: [
    { k: 'nome', r: 'Produto', req: true }, { k: 'codigo', r: 'Código de produção', fixo: true }, { k: 'codigo_estoque', r: 'Código de estoque', fixo: true },
    { k: 'valor_faccao', r: 'Valor pago à facção por peça (R$)', tipo: 'number' }, { k: 'preco', r: 'Preço de venda (R$)', tipo: 'number' },
    { k: 'estamparia_apos', r: 'Vai para estamparia depois da produção', tipo: 'bool' }, { k: 'foto_url', r: 'Link da foto' }, { k: 'obs', r: 'Observação' },
  ], colunas: (x) => [h(x.codigo || ''), h(x.codigo_estoque || ''), h(x.nome), x.valor_faccao != null ? moeda(x.valor_faccao) : '—', x.preco != null ? moeda(x.preco) : '—', x.estamparia_apos ? chip('Estampa após', 'acento') : ''],
    cab: ['Cód. produção', 'Cód. estoque', 'Produto', 'R$ facção', 'Preço', ''], novo: novoProduto },
  clientes: { nome: 'Clientes', ordem: 'nome', perfil: 'comercial', campos: [
    { k: 'nome', r: 'Cliente', req: true }, { k: 'telefone', r: 'Telefone' }, { k: 'documento', r: 'CPF/CNPJ' }, { k: 'obs', r: 'Observação' },
  ], colunas: (x) => [h(x.nome), h(x.telefone || ''), h(x.documento || '')], cab: ['Cliente', 'Telefone', 'Documento'] },
  faccoes: { nome: 'Facções', ordem: 'nome', campos: [
    { k: 'nome', r: 'Nome', req: true }, { k: 'numero', r: 'Nº', tipo: 'number' }, { k: 'telefone', r: 'Telefone' }, { k: 'endereco', r: 'Endereço' },
    { k: 'maquinas', r: 'Máquinas' }, { k: 'pix', r: 'PIX / dados bancários' }, { k: 'capacidade', r: 'Capacidade (peças)', tipo: 'number' },
    { k: 'interna', r: 'É a produção interna', tipo: 'bool' },
  ], colunas: (x) => [x.numero ?? '', h(x.nome), h(x.telefone || ''), h(x.maquinas || ''), h(x.pix || ''), x.interna ? chip('Interna', 'info') : ''], cab: ['Nº', 'Nome', 'Telefone', 'Máquinas', 'PIX', ''] },
  cores: { nome: 'Cores', ordem: 'nome', select: '*, base:cor_base_id(nome)', campos: [{ k: 'nome', r: 'Cor', req: true },
    { k: 'cor_base_id', r: 'Cor no estoque (se for tonalidade, ex.: CHOCOLATE 2 → CHOCOLATE)', tipo: 'ref', tabela: 'cores' },
    { k: 'codigo_sku', r: 'Código da etiqueta (gerado ao entrar na loja)', fixo: true }],
    colunas: (x) => [h(x.nome), x.base ? `${chip('tonalidade', 'info')} entra como <b>${h(x.base.nome)}</b>` : '', h(x.codigo_sku || '')], cab: ['Cor', 'Estoque', 'Cód. etiqueta'] },
  tamanhos: { nome: 'Tamanhos', ordem: 'ordem', campos: [{ k: 'nome', r: 'Tamanho', req: true }, { k: 'ordem', r: 'Ordem de exibição', tipo: 'number' }],
    colunas: (x) => [h(x.nome), x.ordem], cab: ['Tamanho', 'Ordem'] },
  operadores: { nome: 'Operadores', ordem: 'nome', campos: [{ k: 'nome', r: 'Nome', req: true }, { k: 'foto_url', r: 'Link da foto' }],
    colunas: (x) => [h(x.nome)], cab: ['Nome'] },
  processos: { nome: 'Operações', ordem: 'nome', campos: [{ k: 'nome', r: 'Operação', req: true }], colunas: (x) => [h(x.nome)], cab: ['Operação'] },
  motivos_parada: { nome: 'Motivos de parada', ordem: 'nome', campos: [{ k: 'nome', r: 'Motivo', req: true }, { k: 'duracao_min', r: 'Duração prevista (min)', tipo: 'number' },
    { k: 'produtiva', r: 'Conta como tempo produtivo', tipo: 'bool' }], colunas: (x) => [h(x.nome), x.duracao_min ?? '—', x.produtiva ? 'Sim' : 'Não'], cab: ['Motivo', 'Duração (min)', 'Produtiva'] },
  materias_primas: { nome: 'Matéria-prima', ordem: 'nome', select: '*, fornecedores(nome)', campos: [
    { k: 'nome', r: 'Matéria-prima', req: true }, { k: 'tipo', r: 'Tipo', tipo: 'select', opcoes: ['TECIDO', 'AVIAMENTO', 'ACESSÓRIO', 'EMBALAGEM', 'ESTAMPA', 'OUTRO'] },
    { k: 'unidade', r: 'Unidade', tipo: 'select', opcoes: ['KG', 'METRO', 'UNIDADE', 'ROLO', 'PACOTE', 'CONE'] }, { k: 'valor', r: 'Valor por unidade (R$)', tipo: 'number' },
    { k: 'rendimento', r: 'Rendimento', tipo: 'number' }, { k: 'largura', r: 'Largura (m)', tipo: 'number' }, { k: 'gramatura', r: 'Gramatura (g/m²)', tipo: 'number' },
    { k: 'fornecedor_id', r: 'Fornecedor', tipo: 'ref', tabela: 'fornecedores' },
  ], colunas: (x) => [h(x.nome), h(x.tipo), h(x.unidade), moeda(x.valor), x.rendimento ?? '—', h(x.fornecedores?.nome || x.fornecedor || '')], cab: ['Matéria-prima', 'Tipo', 'Unid.', 'Valor', 'Rend.', 'Fornecedor'] },
  fornecedores: { nome: 'Fornecedores', ordem: 'nome', campos: [
    { k: 'nome', r: 'Nome', req: true }, { k: 'razao_social', r: 'Razão social' }, { k: 'cnpj', r: 'CNPJ' }, { k: 'contato', r: 'Contato' },
    { k: 'telefone', r: 'Telefone' }, { k: 'email', r: 'E-mail' }, { k: 'cidade', r: 'Cidade' }, { k: 'uf', r: 'UF' }, { k: 'obs', r: 'Observações' },
  ], colunas: (x) => [h(x.nome), h(x.cnpj || ''), h(x.contato || ''), h(x.telefone || ''), h([x.cidade, x.uf].filter(Boolean).join('/'))], cab: ['Fornecedor', 'CNPJ', 'Contato', 'Telefone', 'Cidade'] },
};
let aba = 'produtos';
const t_perfil = (a) => TABELAS[a].perfil;
let mostrarInativos = false;

export async function render(el) {
  const t = TABELAS[aba], admin = tem('cadastros') || (t_perfil(aba) && tem(t_perfil(aba)));
  let q = db.from(aba).select(t.select || '*').order(t.ordem);
  if (!mostrarInativos) q = q.eq('ativo', true);
  const lista = await ler(q);
  el.innerHTML = `
    <div class="cab"><div><h1>Cadastros</h1><p>${admin ? 'Você pode incluir e alterar cadastros.' : 'Consulta (sem permissão de edição).'}</p></div>
      ${admin ? `<button class="btn acento" id="novo">+ Novo</button>` : ''}</div>
    <div class="abas" style="flex-wrap:wrap">${Object.entries(TABELAS).map(([k, v]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${v.nome}</button>`).join('')}</div>
    <label class="peq"><input type="checkbox" id="inat" ${mostrarInativos ? 'checked' : ''}> mostrar inativos</label>
    <div class="tabela-wrap" style="margin-top:8px"><table><thead><tr>${t.cab.map(c => `<th>${c}</th>`).join('')}<th>Status</th>${admin ? '<th></th>' : ''}</tr></thead>
      <tbody>${lista.map(x => `<tr>${t.colunas(x).map(c => `<td>${c}</td>`).join('')}<td>${x.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td>
        ${admin ? `<td><div class="acoes"><button class="btn peq" data-ed="${x.id}">Editar</button><button class="btn peq perigo" data-del="${x.id}">🗑</button></div></td>` : ''}</tr>`).join('') || '<tr><td colspan="9" class="vazio">Nenhum registro.</td></tr>'}</tbody></table></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  el.querySelector('#inat').onchange = (e) => { mostrarInativos = e.target.checked; render(el); };
  el.querySelector('#novo')?.addEventListener('click', () => (t.novo || form)(null, () => render(el)));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(lista.find(x => String(x.id) === b.dataset.ed), () => render(el)));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const x = lista.find(r => String(r.id) === b.dataset.del);
    if (!await confirmar('Excluir cadastro', `Excluir <b>${h(x.nome)}</b> de ${t.nome}?`, 'Excluir', 'perigo')) return;
    const { error } = await db.from(aba).delete().eq('id', x.id);
    if (error) {
      if (/foreign key|violates/i.test(error.message)) toast(`"${x.nome}" já foi usado em lançamentos e não pode ser excluído. Edite e desmarque "Ativo" para escondê-lo.`, 'erro');
      else toast(msgErro(error), 'erro');
      return;
    }
    limparCache(); toast('Excluído.', 'ok'); render(el);
  });
}

function campo(c, v, refs) {
  const val = v?.[c.k];
  if (c.fixo) return `<label class="campo">${c.r}<input value="${h(val ?? '')}" disabled title="Gerado no cadastro; não muda depois"></label>`;
  if (c.tipo === 'ref') return `<label class="campo">${c.r}<select name="${c.k}"><option value="">—</option>${(refs[c.tabela] || []).filter(o => o.ativo || o.id === val).map(o => `<option value="${o.id}" ${o.id === val ? 'selected' : ''}>${h(o.nome)}</option>`).join('')}</select></label>`;
  if (c.tipo === 'select') return `<label class="campo">${c.r}<select name="${c.k}">${c.opcoes.map(o => `<option ${val === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  if (c.tipo === 'bool') return `<label class="campo"><input type="checkbox" name="${c.k}" ${val ? 'checked' : ''} style="width:auto;min-height:0"> ${c.r}</label>`;
  return `<label class="campo">${c.r}<input name="${c.k}" ${c.tipo === 'number' ? 'type="number" step="any"' : ''} value="${h(val ?? '')}" ${c.req ? 'required' : ''}></label>`;
}

async function refsDe(t) {
  const refs = {};
  for (const c of t.campos.filter(c => c.tipo === 'ref')) refs[c.tabela] = await ler(db.from(c.tabela).select('id, nome, ativo').order('nome'));
  return refs;
}

// Produto novo: igual ao app de Engenharia — escolhe o tipo e o sistema gera o código de produção (prefixo + sequência) e o de estoque (numérico)
export async function novoProduto(_, depois) {
  const [tipos, prox] = await Promise.all([ler(db.from('tipos_produto').select('*').order('ordem')), chamar(db, 'proximos_codigos', {})]);
  if (!prox) return;
  modal({
    titulo: 'Novo produto',
    corpo: `<form id="fnp" class="grade g2">
      <label class="campo">Produto<input name="nome" required></label>
      <label class="campo">Tipo (gera o código de produção)<select name="prefixo" required><option value="">Selecione…</option>${tipos.map(t => `<option value="${t.prefixo}">${t.prefixo} — ${h(t.nome)}</option>`).join('')}</select></label>
      <label class="campo">Código de produção<input id="cprod" disabled placeholder="escolha o tipo"></label>
      <label class="campo">Código de estoque<input name="codigo_estoque" value="${h(prox.estoque)}" inputmode="numeric" pattern="[0-9]+"></label>
      <label class="campo">Valor pago à facção por peça (R$)<input name="valor_faccao" type="number" step="any"></label>
      <label class="campo">Preço de venda (R$)<input name="preco" type="number" step="any"></label>
      <label class="campo"><span><input type="checkbox" name="estamparia_apos" style="width:auto;min-height:0"> Vai para estamparia depois da produção</span></label>
      <label class="campo">Link da foto<input name="foto_url"></label></form>
      <p class="muted peq">O código de estoque sugerido é o próximo livre. Se o produto já tem código na planilha CÓDIGOS MALI, use o mesmo número.</p>`,
    aoAbrir: (m) => {
      // código de produção = prefixo do tipo + código de estoque (ex.: CM032)
      const atual = () => { const p = m.querySelector('[name=prefixo]').value, e = m.querySelector('[name=codigo_estoque]').value.trim();
        m.querySelector('#cprod').value = p && /^[0-9]+$/.test(e) ? p + e.padStart(3, '0') : ''; };
      m.querySelector('[name=prefixo]').onchange = atual; m.querySelector('[name=codigo_estoque]').oninput = atual;
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Cadastrar e abrir ficha', classe: 'pri', acao: async (m) => {
      const f = m.querySelector('#fnp'); if (!f.reportValidity()) return false;
      const d = formDados(f); d.estamparia_apos = f.estamparia_apos.checked;
      const r = await chamar(db, 'criar_produto', { p_dados: d });
      if (!r) return false;
      limparCache(); toast(`Produto cadastrado: ${r.codigo} · estoque ${r.codigo_estoque}.`, 'ok');
      sessionStorage.setItem('mali_ficha_abrir', r.id); location.hash = '#/ficha';
    } }]
  });
}

async function form(reg, depois) {
  const t = TABELAS[aba], refs = await refsDe(t);
  modal({
    titulo: `${reg ? 'Editar' : 'Novo'} — ${t.nome}`,
    corpo: `<form id="fcad" class="grade">${t.campos.map(c => campo(c, reg, refs)).join('')}
      ${reg ? `<label class="campo"><input type="checkbox" name="ativo" ${reg.ativo ? 'checked' : ''} style="width:auto;min-height:0"> Ativo</label>` : ''}</form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fcad'); if (!f.reportValidity()) return false;
        const d = formDados(f), dados = {};
        t.campos.filter(c => !c.fixo).forEach(c => {
          if (c.tipo === 'ref') dados[c.k] = d[c.k] === '' ? null : Number(d[c.k]);
          else if (c.tipo === 'bool') dados[c.k] = f[c.k].checked;
          else if (c.tipo === 'number') dados[c.k] = d[c.k] === '' ? null : Number(d[c.k]);
          else dados[c.k] = d[c.k] === '' ? null : d[c.k];
        });
        if (reg) dados.ativo = f.ativo.checked;
        const { error } = reg ? await db.from(aba).update(dados).eq('id', reg.id) : await db.from(aba).insert(dados);
        if (error) { toast(msgErro(error), 'erro'); return false; }
        limparCache(); toast('Salvo.', 'ok'); depois();
      }
    }]
  });
}
