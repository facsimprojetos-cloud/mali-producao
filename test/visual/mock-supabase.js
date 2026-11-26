// supabase-js falso para conferir as telas sem banco (usado só no teste visual)
const D = {
  produtos: [
    { id: 1, codigo: 'TP001', codigo_estoque: '009', nome: 'TOP VIRGÍNIA', preco: 11.4, valor_faccao: 1.6, estamparia_apos: true, ativo: true },
    { id: 2, codigo: 'SH008', codigo_estoque: '010', nome: 'SHORT VIRGINIA', preco: 14.9, valor_faccao: 1.8, estamparia_apos: true, ativo: true },
    { id: 3, codigo: 'CJ006', codigo_estoque: '011', nome: 'CONJUNTO VIRGÍNIA', preco: 24.9, valor_faccao: null, estamparia_apos: false, ativo: true },
  ],
  tamanhos: [{ id: 1, nome: 'P', ordem: 1, ativo: true }, { id: 2, nome: 'M', ordem: 2, ativo: true }, { id: 3, nome: 'G', ordem: 3, ativo: true }, { id: 4, nome: 'GG', ordem: 4, ativo: true }],
  cores: [], faccoes: [], operadores: [], clientes: [], motivos_parada: [],
  processos: [{ id: 1, nome: 'PASSAR ELÁSTICO NO MEIO', ativo: true }, { id: 2, nome: 'PREGAR FORRO', ativo: true }, { id: 3, nome: 'FECHAR LATERAL DIREITA', ativo: true }, { id: 4, nome: 'EMBALAR', ativo: true }],
  parametros: [{ chave: 'custo_minuto', valor: { valor: 0.3935, modo: 'calculo', folha: 20000, fixos: 4000, pessoas: 7, horas_dia: 8.8, dias_mes: 22, eficiencia: 75 }, atualizado_em: '2026-11-26T15:00:00Z' }],
  fichas_produto: [{ produto_id: 1, referencia: '009', criacao: 'RAMON FREITAS', pilotagem: 'CRISTIANE CASTRO', grade: 'P , M , G , GG', info_corte: 'NÃO ENFESTAR ESPELHADO / COSTAS PARA ESTAMPARIA', foto_frente: 'https://picsum.photos/seed/frente/600/800', foto_costas: null, atualizado_em: '2026-11-20T12:00:00Z' }],
  produto_processos: [
    { id: 1, produto_id: 1, sequencia: 1, tempo_seg: 129, processos: { nome: 'PASSAR ELÁSTICO NO MEIO' } },
    { id: 2, produto_id: 1, sequencia: 2, tempo_seg: 45, processos: { nome: 'PREGAR FORRO' } },
    { id: 3, produto_id: 1, sequencia: 3, tempo_seg: 60, processos: { nome: 'FECHAR LATERAL DIREITA' } },
    { id: 4, produto_id: 1, sequencia: 4, tempo_seg: 0, processos: { nome: 'EMBALAR' } },
  ],
  ficha_tecnica: [
    { id: 1, produto_id: 1, materia_prima_id: 1, consumo: 0.09, materias_primas: { nome: 'BLACKOUT', unidade: 'KG', valor: 39.9, tipo: 'TECIDO', fornecedores: { nome: 'Fornecedor 1' } } },
    { id: 2, produto_id: 1, materia_prima_id: 2, consumo: 0.8, materias_primas: { nome: 'ELÁSTICO /20', unidade: 'METRO', valor: 0.17, tipo: 'AVIAMENTO', fornecedor: 'Elásticos SP' } },
    { id: 3, produto_id: 1, materia_prima_id: 3, consumo: 1, materias_primas: { nome: 'TRANSFER', unidade: 'UNIDADE', valor: 0.6, tipo: 'ESTAMPA' } },
  ],
  ficha_medidas: [{ id: 1, produto_id: 1, descricao: 'CAVA DOBRADA', medidas: { P: '22', M: '23', G: '24', GG: '25' }, ordem: 1 }, { id: 2, produto_id: 1, descricao: 'BASE', medidas: { P: '32', M: '34', G: '36', GG: '38' }, ordem: 2 }],
  materias_primas: [{ id: 1, nome: 'BLACKOUT', tipo: 'TECIDO', unidade: 'KG', valor: 39.9, ativo: true, fornecedores: { nome: 'Fornecedor 1' } }, { id: 2, nome: 'ELÁSTICO /20', tipo: 'AVIAMENTO', unidade: 'METRO', valor: 0.17, ativo: true }, { id: 3, nome: 'TRANSFER', tipo: 'ESTAMPA', unidade: 'UNIDADE', valor: 0.6, ativo: true }, { id: 4, nome: 'SUPLEX', tipo: 'TECIDO', unidade: 'KG', valor: 50, ativo: true }],
  composicao: [{ id: 1, produto_id: 3, componente_id: 1, qtd: 1, ativo: true }, { id: 2, produto_id: 3, componente_id: 2, qtd: 1, ativo: true }],
  tipos_produto: [{ prefixo: 'TP', nome: 'Top', ordem: 1 }],
  fornecedores: [{ id: 1, nome: 'Fornecedor 1', ativo: true }],
};
const cm = 0.3935;
D.v_custo_produto = [
  { produto_id: 1, produto: 'TOP VIRGÍNIA', codigo: 'TP001', codigo_estoque: '009', preco: 11.4, valor_faccao: 1.6, ativo: true, custo_mp_proprio: 4.33, custo_mp_componentes: 0, custo_mp: 4.33, tempo_proprio: 234, tempo_seg: 234, operacoes: 4, itens_mp: 3, componentes: 0, custo_minuto: cm, custo_costura: 1.53, custo_interno: 5.86, custo_faccao: 5.93 },
  { produto_id: 2, produto: 'SHORT VIRGINIA', codigo: 'SH008', codigo_estoque: '010', preco: 14.9, valor_faccao: 1.8, ativo: true, custo_mp_proprio: 11.01, custo_mp_componentes: 0, custo_mp: 11.01, tempo_proprio: 0, tempo_seg: 0, operacoes: 0, itens_mp: 3, componentes: 0, custo_minuto: cm, custo_costura: 0, custo_interno: 11.01, custo_faccao: 12.81 },
  { produto_id: 3, produto: 'CONJUNTO VIRGÍNIA', codigo: 'CJ006', codigo_estoque: '011', preco: 24.9, valor_faccao: null, ativo: true, custo_mp_proprio: 0, custo_mp_componentes: 15.34, custo_mp: 15.34, tempo_proprio: 0, tempo_seg: 234, operacoes: 0, itens_mp: 0, componentes: 2, custo_minuto: cm, custo_costura: 1.53, custo_interno: 16.87, custo_faccao: 18.74 },
];
function q(t) {
  let rows = (D[t] || []).slice();
  const o = { select() { return o; }, order() { return o; }, eq(k, v) { rows = rows.filter(r => String(r[k]) === String(v)); return o; }, in() { return o; }, is() { return o; }, limit() { return o; },
    insert() { return o; }, update() { return o; }, upsert() { return o; }, delete() { return o; }, single() { return o; },
    then(res) { return Promise.resolve({ data: rows, error: null }).then(res); } };
  return o;
}
export function createClient() {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { email: 'adm@mali' } } } }), onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; }, signOut: async () => ({}) },
    rpc: async (fn, a) => { window.__rpc = (window.__rpc || []).concat([[fn, a]]); return ({ data: fn === 'status_sistema' ? { usuario: { nome: 'Gutemberg Admin', ativo: true, perfis: ['admin'] } } : fn === 'proximos_codigos' ? { producao: { TP: 'TP010' }, estoque: '064' } : fn === 'painel' ? {} : null, error: null }); },
    from: q,
    storage: { from: () => ({ upload: async () => ({}), getPublicUrl: () => ({ data: { publicUrl: '' } }), remove: async () => ({}) }) },
  };
}
