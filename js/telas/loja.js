import { db, tem } from '../app.js';
import { h, num, dataHora, chip, ler, toast, chamar, confirmar, pedirTexto, modal, imprimirHtml } from '../util.js';

// Estoque da loja (marketplace / produto acabado). Substitui a planilha ESTOQUE MALI e o web app de bipe.
// Etiqueta: 12 dígitos = modelo (3) + cor (4) + tamanho (4) + dígito verificador.
let aba = 'saldo';
let modo = 'ver';            // ver | ajuste | inventario | minimos
const f = { produto: '', cor: '', tam: '', sit: '', busca: '' };
let movBipe = 'SAIDA';
const bipes = new Map();     // sku -> { sku, item, qtd }
let fMov = { tipo: '', busca: '' };

const TIPOS = { CARGA: 'Carga inicial', ENTRADA: 'Entrada (bipe)', SAIDA: 'Saída (bipe)', AJUSTE: 'Ajuste (antigo)', INVENTARIO: 'Inventário', PRODUCAO: 'Entrada da produção' };

export function digitoSku(s11) {
  let t = 0;
  for (let i = 0; i < 11; i++) t += Number(s11[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (t % 10)) % 10;
}
const skuValido = (s) => /^\d{12}$/.test(s) && digitoSku(s) === Number(s[11]);

async function lerTudo(montar) {
  const out = []; const passo = 1000;
  for (let i = 0; ; i += passo) {
    const parte = await ler(montar().range(i, i + passo - 1));
    out.push(...parte);
    if (parte.length < passo) return out;
  }
}

function bip(ok) {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)();
    const o = a.createOscillator(); const g = a.createGain();
    o.frequency.value = ok ? 1200 : 220; g.gain.value = 0.15;
    o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? 0.08 : 0.35));
  } catch (_) { /* sem som */ }
}

export async function render(el) {
  const pode = tem('loja') || tem('estoque');
  const { count: aguardando } = await db.from('loja_entradas').select('id', { count: 'exact', head: true }).eq('status', 'AGUARDANDO');
  el.innerHTML = `
    <div class="cab"><div><h1>Estoque da Loja</h1><p>Produto acabado da loja / marketplace. Bipe de entrada e saída, inventário e conferência do que chega da produção.</p></div></div>
    <div class="abas">
      <button data-a="saldo" class="${aba === 'saldo' ? 'ativo' : ''}">Saldo</button>
      <button data-a="bipar" class="${aba === 'bipar' ? 'ativo' : ''}">Bipar</button>
      <button data-a="entradas" class="${aba === 'entradas' ? 'ativo' : ''}">Entradas da produção ${aguardando ? chip(String(aguardando), 'alerta') : ''}</button>
      <button data-a="inv" class="${aba === 'inv' ? 'ativo' : ''}">Inventários</button>
      <button data-a="mov" class="${aba === 'mov' ? 'ativo' : ''}">Movimentos</button>
    </div>
    <div id="conteudo"><div class="vazio">Carregando…</div></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; modo = 'ver'; render(el); });
  const c = el.querySelector('#conteudo');
  if (aba === 'saldo') return saldo(c, el, pode);
  if (aba === 'bipar') return bipar(c, el, pode);
  if (aba === 'entradas') return entradas(c, el, pode);
  if (aba === 'inv') return inventarios(c);
  return movimentos(c);
}

// ---------------- Saldo ----------------
let visao = 'cards';   // cards | tabela
let prodSel = null;    // produto_id aberto nos cards
const COR_SIT = (x) => x.saldo < 0 ? 'erro' : (x.minimo > 0 && x.saldo < x.minimo ? 'alerta' : (x.saldo > 0 ? 'ok' : ''));

function estiloLoja() {
  if (document.getElementById('estilo-loja')) return;
  const st = document.createElement('style'); st.id = 'estilo-loja';
  st.textContent = `
  .lj-prods{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}
  .lj-prod{background:var(--card);border:1px solid var(--linha);border-radius:var(--raio);padding:12px;cursor:pointer;text-align:left;font:inherit;color:inherit}
  .lj-prod:hover{border-color:var(--acento)} .lj-prod.sel{outline:2px solid var(--acento);border-color:var(--acento)}
  .lj-prod .nm{font-weight:700;line-height:1.2} .lj-prod .cd{font-size:.75rem;color:var(--sub)}
  .lj-prod .tt{font-size:1.4rem;font-weight:800;margin:4px 0}
  .lj-vars{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px;margin-top:10px}
  .lj-var{border:1px solid var(--linha);border-radius:var(--raio);padding:10px;background:var(--card)}
  .lj-var .cab-v{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px}
  .lj-tams{display:grid;grid-template-columns:repeat(auto-fit,minmax(54px,1fr));gap:6px}
  .lj-tam{border-radius:8px;padding:6px 4px;text-align:center;background:var(--bg);border:1px solid var(--linha)}
  .lj-tam .t{font-size:.72rem;color:var(--sub);font-weight:700} .lj-tam .q{font-size:1.15rem;font-weight:800}
  .lj-tam .m{font-size:.68rem;color:var(--sub)} .lj-tam input{width:100%;margin-top:4px;text-align:center}
  .lj-tam.ok{background:var(--ok-bg)} .lj-tam.alerta{background:var(--alerta-bg)} .lj-tam.erro{background:var(--erro-bg)}
  .lj-tam.erro .q{color:var(--erro)} .lj-tam.alerta .q{color:var(--alerta)}`;
  document.head.appendChild(st);
}

async function saldo(c, el, pode) {
  estiloLoja();
  const linhas = await lerTudo(() => db.from('v_loja_estoque').select('*').order('produto').order('cor').order('tamanho_ordem'));
  const uniq = (k) => [...new Set(linhas.map(x => x[k]))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
  const tams = [...new Map(linhas.map(x => [x.tamanho, x.tamanho_ordem])).entries()].sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const tot = linhas.reduce((s, x) => s + x.saldo, 0);
  const abaixo = linhas.filter(x => x.minimo > 0 && x.saldo < x.minimo).length;
  const neg = linhas.filter(x => x.saldo < 0);
  const sel = (id, rot, vals, atual, vazio = 'Todos') => `<label class="campo">${rot}<select id="${id}"><option value="">${vazio}</option>${vals.map(v => `<option ${String(v) === atual ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></label>`;
  const editando = modo !== 'ver';
  const colEd = { inventario: 'Contado', minimos: 'Novo mínimo' }[modo];
  const kpi = (rot, val, cls = '', sub = '') => `<div class="kpi ${cls}"><div class="rot">${rot}</div><div class="val">${val}</div>${sub ? `<div class="peq muted">${sub}</div>` : ''}</div>`;

  c.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin-bottom:12px">
      ${kpi('Peças em estoque', num(tot))}
      ${kpi('Produtos / variações', `${num(new Set(linhas.map(x => x.produto_id)).size)} / ${num(new Set(linhas.map(x => x.produto_id + '|' + x.cor_id)).size)}`)}
      ${kpi('Abaixo do mínimo', num(abaixo), abaixo ? 'alerta' : 'ok')}
      ${kpi('Saldo negativo', num(neg.length), neg.length ? 'erro' : 'ok', `${num(neg.reduce((s, x) => s + x.saldo, 0))} peça(s)`)}
    </div>
    <div class="card">
      <div class="grade g3">
        <label class="campo">Visão<select id="fv"><option value="cards" ${visao === 'cards' ? 'selected' : ''}>Produtos e variações (cards)</option><option value="tabela" ${visao === 'tabela' ? 'selected' : ''}>Tabela</option></select></label>
        <label class="campo">Situação<select id="fs">
          ${[['', 'Todos'], ['saldo', 'Com saldo'], ['abaixo', 'Abaixo do mínimo'], ['neg', 'Negativos'], ['zero', 'Zerados']].map(([v, r]) => `<option value="${v}" ${f.sit === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select></label>
        <label class="campo">Buscar (produto, cor ou código de barras)<input id="fb" value="${h(f.busca)}"></label>
        ${visao === 'tabela' ? sel('fp', 'Produto', uniq('produto'), f.produto) + sel('fc', 'Cor', uniq('cor'), f.cor) + sel('ft', 'Tamanho', tams, f.tam) : ''}
      </div>
      ${pode && !editando ? `<div class="acoes" style="margin-top:8px">
        <button class="btn" data-m="inventario" title="Digitar o que foi contado na prateleira; o sistema corrige o saldo">📋 Inventário</button>
        <button class="btn" data-m="minimos" title="Definir o estoque mínimo de cada cor e tamanho">Estoque mínimo</button>
      </div>
      <p class="muted peq" style="margin-top:4px"><b>Inventário</b>: digita o que foi contado e o sistema corrige o saldo; fica registrado quem contou, quando e cada diferença (aba Inventários). <b>Estoque mínimo</b>: define o mínimo de cada tamanho (fica amarelo quando o saldo está abaixo).</p>` : ''}
      ${pode && editando ? `<div class="aviso-box" style="position:sticky;top:0;z-index:5;margin-top:10px">
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
          <div><b style="font-size:1.05em">${{ inventario: '📋 Inventário', minimos: 'Estoque mínimo' }[modo]}</b> <span id="mud" class="forte"></span><br>
          ${{ inventario: 'Abra um produto e digite em cada tamanho a quantidade contada. Tamanho em branco não muda. Pode passar por vários produtos antes de gravar; ao gravar pede uma observação e registra quem fez.',
              minimos: 'Abra um produto e digite o estoque mínimo de cada tamanho. Pode passar por vários produtos antes de gravar.' }[modo]}</div>
          <div class="acoes"><button class="btn" id="cancelar">Cancelar</button><button class="btn pri" id="gravar">Gravar</button></div>
        </div></div>` : ''}
      <div id="area" style="margin-top:10px"></div>
    </div>`;

  const ed = new Map();
  const chave = (x) => `${x.produto_id}|${x.cor_id}|${x.tamanho_id}`;
  const area = c.querySelector('#area');
  const passaSit = (x) => f.sit === '' || (f.sit === 'saldo' && x.saldo > 0) || (f.sit === 'abaixo' && x.minimo > 0 && x.saldo < x.minimo) || (f.sit === 'neg' && x.saldo < 0) || (f.sit === 'zero' && x.saldo === 0);
  const passaBusca = (x) => { const b = f.busca.trim().toLowerCase(); return !b || (x.produto + ' ' + x.cor + ' ' + x.sku + ' ' + (x.codigo_estoque || '')).toLowerCase().includes(b); };
  const inpEd = (x) => { const k = chave(x); const v = ed.has(k) ? ed.get(k) : (modo === 'minimos' ? x.minimo : '');
    return `<input class="inp num" type="number" step="1" ${modo !== 'ajuste' ? 'min="0"' : ''} data-k="${k}" value="${v}">`; };
  const ligaInputs = () => area.querySelectorAll('[data-k]').forEach(i => i.oninput = () => {
    const x = linhas.find(l => chave(l) === i.dataset.k);
    if (i.value === '' || (modo === 'minimos' && +i.value === x.minimo) || (modo === 'ajuste' && +i.value === 0)) ed.delete(i.dataset.k); else ed.set(i.dataset.k, i.value);
    const m = c.querySelector('#mud'); if (m) m.textContent = ed.size ? `${num(ed.size)} alteração(ões)` : '';
  });

  const desenharCards = () => {
    // agrupa produto → variação (cor) → tamanhos
    const prods = new Map();
    linhas.forEach(x => {
      if (!prods.has(x.produto_id)) prods.set(x.produto_id, { id: x.produto_id, nome: x.produto, cod: x.codigo_estoque, linhas: [], vars: new Map() });
      const p = prods.get(x.produto_id); p.linhas.push(x);
      if (!p.vars.has(x.cor_id)) p.vars.set(x.cor_id, { cor: x.cor, linhas: [] });
      p.vars.get(x.cor_id).linhas.push(x);
    });
    // variação aparece se algum tamanho passa no filtro de situação e na busca (busca também casa pelo nome do produto)
    const varOk = (v) => v.linhas.some(x => passaSit(x) && passaBusca(x));
    const lista = [...prods.values()].filter(p => [...p.vars.values()].some(varOk))
      .sort((a, b) => String(a.cod || '').localeCompare(String(b.cod || ''), 'pt-BR', { numeric: true }));
    if (prodSel && !lista.some(p => p.id === prodSel)) prodSel = null;
    const resumo = (p) => {
      const t = p.linhas.reduce((s, x) => s + x.saldo, 0);
      const ab = p.linhas.filter(x => x.minimo > 0 && x.saldo < x.minimo).length, ng = p.linhas.filter(x => x.saldo < 0).length;
      return `<button class="lj-prod ${p.id === prodSel ? 'sel' : ''}" data-p="${p.id}">
        <div class="cd">${h(p.cod || '')} · ${num(p.vars.size)} variação(ões)</div><div class="nm">${h(p.nome)}</div>
        <div class="tt">${num(t)} <span class="peq muted">pç</span></div>
        ${ng ? chip(`${ng} negativo(s)`, 'erro') : ''} ${ab ? chip(`${ab} abaixo do mín.`, 'alerta') : ''} ${!ng && !ab ? chip('OK', 'ok') : ''}</button>`;
    };
    const p = lista.find(x => x.id === prodSel);
    const cardsVar = p ? [...p.vars.values()].filter(varOk).sort((a, b) => a.cor.localeCompare(b.cor, 'pt-BR')).map(v => {
      const t = v.linhas.reduce((s, x) => s + x.saldo, 0);
      return `<div class="lj-var"><div class="cab-v"><b>${h(v.cor)}</b><span class="forte">${num(t)} pç</span></div>
        <div class="lj-tams">${v.linhas.sort((a, b) => a.tamanho_ordem - b.tamanho_ordem).map(x => `
          <div class="lj-tam ${COR_SIT(x)}" title="${h(x.sku)}${x.ultima_mov ? ' · última mov. ' + dataHora(x.ultima_mov) : ''}">
            <div class="t">${h(x.tamanho)}</div><div class="q">${num(x.saldo)}</div><div class="m">${x.minimo ? 'mín ' + num(x.minimo) : '&nbsp;'}</div>
            ${editando ? inpEd(x) : ''}</div>`).join('')}</div></div>`;
    }).join('') : '';
    area.innerHTML = lista.length ? `
      <div class="lj-prods">${lista.map(resumo).join('')}</div>
      ${p ? `<h3 style="margin-top:16px">${h(p.cod || '')} · ${h(p.nome)} <button class="btn peq" id="fechar-p">Fechar</button></h3>
        <p class="muted peq">Passe o mouse num tamanho para ver o código de barras. Verde: com saldo · amarelo: abaixo do mínimo · vermelho: negativo.</p>
        <div class="lj-vars">${cardsVar}</div>` : `<p class="${editando ? 'forte' : 'muted peq'}" style="margin-top:10px">${editando ? '👆 Clique num produto para digitar as quantidades nos tamanhos.' : 'Clique num produto para ver as variações (cor × tamanho).'}</p>`}`
      : '<div class="vazio">Nada encontrado.</div>';
    area.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { prodSel = prodSel === +b.dataset.p ? null : +b.dataset.p; desenhar(); area.querySelector('.lj-vars')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
    area.querySelector('#fechar-p')?.addEventListener('click', () => { prodSel = null; desenhar(); });
    ligaInputs();
  };

  const desenharTabela = () => {
    const lista = linhas.filter(x => (!f.produto || x.produto === f.produto) && (!f.cor || x.cor === f.cor) && (!f.tam || x.tamanho === f.tam) && passaBusca(x) && passaSit(x));
    const mostra = lista.slice(0, 1500);
    area.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Saldo</th><th class="n">Mínimo</th><th>Última mov.</th>${editando ? `<th class="n">${colEd}</th>` : ''}</tr></thead><tbody>
      ${mostra.map(x => `<tr><td class="peq">${h(x.sku)}</td><td>${h(x.produto)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td>
        <td class="n forte" ${x.saldo < 0 ? 'style="color:var(--erro)"' : (x.minimo > 0 && x.saldo < x.minimo ? 'style="color:var(--alerta)"' : '')}>${num(x.saldo)}</td>
        <td class="n muted">${x.minimo ? num(x.minimo) : ''}</td><td class="peq muted">${x.ultima_mov ? dataHora(x.ultima_mov) : ''}</td>
        ${editando ? `<td class="n" style="width:100px">${inpEd(x)}</td>` : ''}</tr>`).join('')}
      ${lista.length ? `<tr><td colspan="4" class="forte">Total (${num(lista.length)} linha(s))</td><td class="n forte">${num(lista.reduce((s, x) => s + x.saldo, 0))}</td><td colspan="${editando ? 3 : 2}"></td></tr>` : '<tr><td colspan="8" class="vazio">Nada encontrado.</td></tr>'}
      </tbody></table></div>`;
    ligaInputs();
  };
  const desenhar = () => visao === 'cards' ? desenharCards() : desenharTabela();

  c.querySelector('#fv').onchange = (e) => { visao = e.target.value; saldo(c, el, pode); };
  c.querySelector('#fs').onchange = (e) => { f.sit = e.target.value; desenhar(); };
  c.querySelector('#fb').oninput = (e) => { f.busca = e.target.value; desenhar(); };
  [['fp', 'produto'], ['fc', 'cor'], ['ft', 'tam']].forEach(([id, k]) => { const i = c.querySelector('#' + id); if (i) i.onchange = (e) => { f[k] = e.target.value; desenhar(); }; });
  desenhar();

  c.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { modo = b.dataset.m; saldo(c, el, pode); });
  c.querySelector('#cancelar')?.addEventListener('click', () => { modo = 'ver'; saldo(c, el, pode); });
  c.querySelector('#gravar')?.addEventListener('click', async () => {
    if (!ed.size) return toast('Nada alterado.', 'erro');
    const itens = [...ed.entries()].map(([k, v]) => { const [p, co, t] = k.split('|').map(Number); return { produto_id: p, cor_id: co, tamanho_id: t, v: Math.trunc(+v) }; });
    let r;
    if (modo === 'inventario') {
      const obs = await pedirTexto('Gravar inventário', `${num(itens.length)} tamanho(s) contado(s). O sistema lança a diferença entre o contado e o saldo e registra quem fez.`,
        { rotulo: 'Observação (ex.: contagem da prateleira A)', botao: 'Gravar inventário', classe: 'pri' });
      if (!obs) return;
      r = await chamar(db, 'loja_inventario', { p_itens: itens.map(x => ({ produto_id: x.produto_id, cor_id: x.cor_id, tamanho_id: x.tamanho_id, contado: x.v })), p_obs: obs });
    } else {
      r = await chamar(db, 'loja_salvar_minimos', { p_itens: itens.map(x => ({ produto_id: x.produto_id, cor_id: x.cor_id, tamanho_id: x.tamanho_id, minimo: Math.max(0, x.v) })) });
    }
    if (r === null) return;
    toast(modo === 'inventario' ? `Inventário gravado: ${num(r)} diferença(s) lançada(s).` : 'Gravado.', 'ok');
    modo = 'ver'; saldo(c, el, pode);
  });
}

// ---------------- Bipar ----------------
async function bipar(c, el, pode) {
  if (!pode) { c.innerHTML = '<div class="vazio">Somente o perfil loja ou estoque bipa.</div>'; return; }
  const itens = await lerTudo(() => db.from('v_loja_estoque').select('sku, produto, cor, tamanho, saldo'));
  const porSku = new Map(itens.map(x => [x.sku, x]));
  c.innerHTML = `
    <div class="card">
      <div class="grade g3">
        <label class="campo">Movimento<select id="mov">
          <option value="SAIDA" ${movBipe === 'SAIDA' ? 'selected' : ''}>Saída (venda / envio)</option>
          <option value="ENTRADA" ${movBipe === 'ENTRADA' ? 'selected' : ''}>Entrada (devolução / avulsa)</option></select></label>
        <label class="campo" style="grid-column:span 2">Código de barras (bipe ou digite e Enter)<input id="cod" inputmode="numeric" autocomplete="off" style="font-size:1.3em"></label>
      </div>
      <div id="ultimo" style="min-height:28px;margin:6px 0"></div>
      <p class="muted peq">Entrada vinda da produção não se bipa aqui: confira na aba "Entradas da produção".</p>
      <div class="tabela-wrap"><table><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Saldo atual</th><th class="n">Qtd</th><th></th></tr></thead><tbody id="lista"></tbody></table></div>
      <div class="acoes" style="margin-top:10px"><span id="tot" class="forte"></span>
        <button class="btn" id="limpar">Limpar</button><button class="btn pri" id="enviar">Enviar</button></div>
    </div>`;
  const inp = c.querySelector('#cod');
  const desenhar = () => {
    const l = [...bipes.values()];
    c.querySelector('#lista').innerHTML = l.map(b => `<tr><td class="peq">${h(b.sku)}</td><td>${h(b.item.produto)}</td><td>${h(b.item.cor)}</td><td>${h(b.item.tamanho)}</td>
      <td class="n muted">${num(b.item.saldo)}</td><td class="n"><input class="inp num" type="number" min="1" step="1" data-s="${b.sku}" value="${b.qtd}" style="width:80px"></td>
      <td><button class="btn peq" data-x="${b.sku}">✕</button></td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Nenhum código bipado.</td></tr>';
    c.querySelector('#tot').textContent = l.length ? `${num(l.reduce((s, b) => s + b.qtd, 0))} peça(s) em ${num(l.length)} código(s)` : '';
    c.querySelectorAll('[data-s]').forEach(i => i.onchange = () => { const b = bipes.get(i.dataset.s); b.qtd = Math.max(1, Math.trunc(+i.value || 1)); desenhar(); });
    c.querySelectorAll('[data-x]').forEach(x => x.onclick = () => { bipes.delete(x.dataset.x); desenhar(); inp.focus(); });
  };
  const aviso = (txt, ok) => { c.querySelector('#ultimo').innerHTML = ok ? chip(txt, 'ok') : chip(txt, 'perigo'); bip(ok); };
  inp.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const s = inp.value.replace(/\D/g, ''); inp.value = '';
    if (!s) return;
    if (s.length !== 12) return aviso(`${s}: o código tem ${s.length} dígitos (precisa de 12)`, false);
    if (!skuValido(s)) return aviso(`${s}: dígito verificador não confere — bipe de novo`, false);
    const item = porSku.get(s);
    if (!item) return aviso(`${s}: código não cadastrado (produto, cor ou tamanho sem código)`, false);
    const b = bipes.get(s) || { sku: s, item, qtd: 0 };
    b.qtd++; bipes.delete(s); bipes.set(s, b);
    aviso(`${item.produto} · ${item.cor} · ${item.tamanho} (${b.qtd})`, true);
    desenhar();
  };
  c.querySelector('#mov').onchange = (e) => { movBipe = e.target.value; inp.focus(); };
  c.querySelector('#limpar').onclick = async () => { if (bipes.size && !await confirmar('Limpar', 'Descartar os códigos bipados?', 'Limpar', 'perigo')) return; bipes.clear(); desenhar(); inp.focus(); };
  c.querySelector('#enviar').onclick = async () => {
    if (!bipes.size) return toast('Nenhum código bipado.', 'erro');
    const l = [...bipes.values()];
    const r = await chamar(db, 'loja_bipar', { p_itens: l.map(b => ({ sku: b.sku, qtd: b.qtd })), p_movimento: movBipe, p_obs: null });
    if (r === null) return;
    toast(`${num(r)} peça(s) lançada(s) como ${movBipe === 'SAIDA' ? 'saída' : 'entrada'}.`, 'ok');
    bipes.clear(); bipar(c, el, pode);
  };
  desenhar(); inp.focus();
}

// ---------------- Entradas da produção ----------------
async function entradas(c, el, pode) {
  const [pend, feitas] = await Promise.all([
    ler(db.from('v_loja_entradas').select('*').eq('status', 'AGUARDANDO').order('saida_numero').order('produto').order('cor').order('tamanho_ordem')),
    ler(db.from('v_loja_entradas').select('*').neq('status', 'AGUARDANDO').order('confirmado_em', { ascending: false }).limit(200)),
  ]);
  const grupos = new Map();
  pend.forEach(e => { const k = String(e.saida_numero); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(e); });
  c.innerHTML = `
    <div class="card"><h3>Aguardando conferência</h3>
      <p class="muted peq">Chegam aqui os pedidos de saída do tipo marketplace fechados na Expedição. Confira as peças, ajuste a quantidade se vier diferente e confirme: só então entram no saldo da loja. A tonalidade não conta no estoque: CHOCOLATE 2 entra como CHOCOLATE.</p>
      ${grupos.size ? [...grupos.entries()].map(([n, l]) => `
        <div style="margin-top:12px"><div class="acoes"><b>Pedido ${h(n)}</b><span class="muted peq">fechado ${l[0].fechado_em ? dataHora(l[0].fechado_em) : ''} · ${num(l.reduce((s, x) => s + x.qtd, 0))} peça(s)</span>
          ${pode ? `<button class="btn pri" data-tudo="${h(n)}">Confirmar pedido inteiro</button>` : ''}</div>
        <div class="tabela-wrap"><table><thead><tr><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th>${pode ? '<th class="n">Recebido</th><th></th>' : ''}</tr></thead><tbody>
        ${l.map(e => `<tr><td>${h(e.produto)}</td><td>${h(e.cor_loja)}${e.cor_loja !== e.cor ? ` <span class="peq muted">(${h(e.cor)})</span>` : ''}</td><td>${h(e.tamanho)}</td><td class="n forte">${num(e.qtd)}</td>
          ${pode ? `<td class="n"><input class="inp num" type="number" min="0" step="1" data-r="${e.id}" value="${e.qtd}" style="width:80px"></td><td><button class="btn" data-c="${e.id}">Confirmar</button></td>` : ''}</tr>`).join('')}
        </tbody></table></div></div>`).join('') : '<div class="vazio">Nada aguardando.</div>'}
    </div>
    <div class="card" style="margin-top:12px"><h3>Conferidas (últimas 200)</h3>
      <div class="tabela-wrap"><table><thead><tr><th>Pedido</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th><th class="n">Recebido</th><th>Situação</th><th>Conferido</th></tr></thead><tbody>
      ${feitas.map(e => `<tr><td>${h(e.saida_numero)}</td><td>${h(e.produto)}</td><td>${h(e.cor_loja)}${e.cor_loja !== e.cor ? ` <span class="peq muted">(${h(e.cor)})</span>` : ''}</td><td>${h(e.tamanho)}</td><td class="n">${num(e.qtd)}</td><td class="n">${num(e.qtd_recebida)}</td>
        <td>${e.status === 'CONFIRMADA' ? chip('Confirmada', 'ok') : chip('Divergente', 'alerta')}${e.obs ? ` <span class="peq muted">${h(e.obs)}</span>` : ''}</td>
        <td class="peq muted">${h(e.conferido_por || '')} ${e.confirmado_em ? dataHora(e.confirmado_em) : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Nenhuma ainda.</td></tr>'}
      </tbody></table></div></div>`;
  if (!pode) return;
  const conferir = async (id) => {
    const e = pend.find(x => x.id === id);
    const rec = Math.trunc(+c.querySelector(`[data-r="${id}"]`).value);
    if (!(rec >= 0)) { toast('Quantidade recebida inválida.', 'erro'); return null; }
    let obs = null;
    if (rec !== e.qtd) {
      obs = await pedirTexto('Divergência', `${h(e.produto)} ${h(e.cor)} ${h(e.tamanho)}: enviado ${e.qtd}, recebido ${rec}.`, { rotulo: 'Observação', botao: 'Confirmar com divergência', classe: 'pri' });
      if (!obs) return null;
    }
    return chamar(db, 'loja_conferir_entrada', { p_id: id, p_qtd_recebida: rec, p_obs: obs });
  };
  c.querySelectorAll('[data-c]').forEach(b => b.onclick = async () => { if (await conferir(b.dataset.c) !== null) { toast('Entrada conferida.', 'ok'); render(el); } });
  c.querySelectorAll('[data-tudo]').forEach(b => b.onclick = async () => {
    const l = grupos.get(b.dataset.tudo);
    if (!await confirmar('Confirmar pedido', `Confirmar a entrada de ${num(l.length)} linha(s) com as quantidades digitadas?`, 'Confirmar')) return;
    for (const e of l) { if (await conferir(e.id) === null) break; }
    toast('Pedido conferido.', 'ok'); render(el);
  });
}

// ---------------- Movimentos ----------------
async function movimentos(c) {
  let q = db.from('v_loja_mov').select('*').neq('tipo', 'CARGA').order('em', { ascending: false }).limit(500);
  if (fMov.tipo) q = q.eq('tipo', fMov.tipo);
  const l = await ler(q);
  c.innerHTML = `<div class="card">
    <div class="grade g3">
      <label class="campo">Tipo<select id="mt"><option value="">Todos</option>${Object.entries(TIPOS).filter(([k]) => k !== 'CARGA').map(([k, r]) => `<option value="${k}" ${fMov.tipo === k ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="campo">Buscar<input id="mb" value="${h(fMov.busca)}" placeholder="produto, cor, código, usuário"></label>
    </div>
    <p class="muted peq">Últimos 500 movimentos (a carga inicial da planilha não aparece aqui).</p>
    <div class="tabela-wrap"><table><thead><tr><th>Quando</th><th>Tipo</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Qtd</th><th>Usuário</th><th>Obs.</th></tr></thead><tbody id="ml"></tbody></table></div></div>`;
  const desenhar = () => {
    const b = fMov.busca.trim().toLowerCase();
    const v = l.filter(m => !b || [m.produto, m.cor, m.tamanho, m.sku, m.usuario, m.obs].join(' ').toLowerCase().includes(b));
    c.querySelector('#ml').innerHTML = v.map(m => `<tr><td class="peq">${dataHora(m.em)}</td><td>${h(TIPOS[m.tipo] || m.tipo)}</td><td>${h(m.produto)}</td><td>${h(m.cor)}</td><td>${h(m.tamanho)}</td>
      <td class="n forte" ${m.qtd < 0 ? 'style="color:var(--perigo,#c0392b)"' : ''}>${m.qtd > 0 ? '+' : ''}${num(m.qtd)}</td><td class="peq">${h(m.usuario || '')}</td><td class="peq muted">${h(m.obs || '')}</td></tr>`).join('')
      || '<tr><td colspan="8" class="vazio">Nenhum movimento.</td></tr>';
  };
  c.querySelector('#mt').onchange = (e) => { fMov.tipo = e.target.value; movimentos(c); };
  c.querySelector('#mb').oninput = (e) => { fMov.busca = e.target.value; desenhar(); };
  desenhar();
}

// ---------------- Inventários (documentação) ----------------
async function inventarios(c) {
  const l = await ler(db.from('v_loja_inventarios').select('*').order('em', { ascending: false }).limit(300));
  c.innerHTML = `<div class="card"><h3>Inventários gravados</h3>
    <p class="muted peq">Cada contagem fica registrada com quem fez, quando, a observação e todos os tamanhos contados (saldo do sistema × contado). Clique para ver o detalhe ou imprimir.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Quando</th><th>Quem fez</th><th>Observação</th><th class="n">Tamanhos contados</th><th class="n">Com diferença</th><th class="n">Sobra</th><th class="n">Falta</th><th></th></tr></thead><tbody>
    ${l.map(i => `<tr><td>${dataHora(i.em)}</td><td class="forte">${h(i.usuario || i.usuario_email || '—')}</td><td>${h(i.obs)}</td><td class="n">${num(i.itens)}</td>
      <td class="n">${i.itens_diferenca ? chip(num(i.itens_diferenca), 'alerta') : chip('0', 'ok')}</td><td class="n">${i.pecas_mais ? '+' + num(i.pecas_mais) : ''}</td><td class="n" style="color:var(--erro)">${i.pecas_menos ? '−' + num(i.pecas_menos) : ''}</td>
      <td><button class="btn peq" data-i="${i.id}">Ver</button></td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Nenhum inventário gravado ainda.</td></tr>'}
    </tbody></table></div></div>`;
  c.querySelectorAll('[data-i]').forEach(b => b.onclick = () => detalheInventario(l.find(x => x.id === b.dataset.i)));
}

async function detalheInventario(inv) {
  const itens = await ler(db.from('v_loja_inventario_itens').select('*').eq('inventario_id', inv.id).order('produto').order('cor').order('tamanho_ordem'));
  const tabela = (imp) => `<table ${imp ? 'style="width:100%;border-collapse:collapse;font-size:11px" border="1" cellpadding="4"' : ''}><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th>Sistema</th><th>Contado</th><th>Diferença</th></tr></thead><tbody>
    ${itens.map(x => `<tr><td>${h(x.sku || '')}</td><td>${h(x.produto)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td class="n">${num(x.saldo_sistema)}</td><td class="n">${num(x.contado)}</td>
      <td class="n forte" ${x.diferenca < 0 ? 'style="color:#b91c1c"' : ''}>${x.diferenca ? (x.diferenca > 0 ? '+' : '') + num(x.diferenca) : '—'}</td></tr>`).join('')}</tbody></table>`;
  const cab = `<p><b>Data:</b> ${dataHora(inv.em)} &nbsp; <b>Responsável:</b> ${h(inv.usuario || inv.usuario_email || '—')}<br><b>Observação:</b> ${h(inv.obs)}<br>
    <b>Tamanhos contados:</b> ${num(inv.itens)} &nbsp; <b>Com diferença:</b> ${num(inv.itens_diferenca)} &nbsp; <b>Sobra:</b> +${num(inv.pecas_mais)} &nbsp; <b>Falta:</b> −${num(inv.pecas_menos)}</p>`;
  modal({ titulo: 'Inventário', largo: true, corpo: cab + `<div class="tabela-wrap">${tabela(false)}</div>`, botoes: [
    { texto: 'Fechar' },
    { texto: '🖨 Imprimir', classe: 'pri', fecha: false, acao: () => { imprimirHtml(`<div style="font-family:sans-serif;padding:10mm"><h2>MALI — Inventário do estoque da loja</h2>${cab}${tabela(true)}
      <p style="margin-top:20mm">_______________________________<br>Assinatura do responsável</p></div>`); return false; } },
  ] });
}
