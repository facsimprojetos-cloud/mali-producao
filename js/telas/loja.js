import { db, tem } from '../app.js';
import { h, num, dataHora, chip, ler, toast, chamar, confirmar, pedirTexto } from '../util.js';

// Estoque da loja (marketplace / produto acabado). Substitui a planilha ESTOQUE MALI e o web app de bipe.
// Etiqueta: 12 dígitos = modelo (3) + cor (4) + tamanho (4) + dígito verificador.
let aba = 'saldo';
let modo = 'ver';            // ver | ajuste | inventario | minimos
const f = { produto: '', cor: '', tam: '', sit: '', busca: '' };
let movBipe = 'SAIDA';
const bipes = new Map();     // sku -> { sku, item, qtd }
let fMov = { tipo: '', busca: '' };

const TIPOS = { CARGA: 'Carga inicial', ENTRADA: 'Entrada (bipe)', SAIDA: 'Saída (bipe)', AJUSTE: 'Ajuste', INVENTARIO: 'Inventário', PRODUCAO: 'Entrada da produção' };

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
    <div class="cab"><div><h1>Estoque da Loja</h1><p>Produto acabado da loja / marketplace. Bipe de entrada e saída, ajustes, inventário e conferência do que chega da produção.</p></div></div>
    <div class="abas">
      <button data-a="saldo" class="${aba === 'saldo' ? 'ativo' : ''}">Saldo</button>
      <button data-a="bipar" class="${aba === 'bipar' ? 'ativo' : ''}">Bipar</button>
      <button data-a="entradas" class="${aba === 'entradas' ? 'ativo' : ''}">Entradas da produção ${aguardando ? chip(String(aguardando), 'alerta') : ''}</button>
      <button data-a="mov" class="${aba === 'mov' ? 'ativo' : ''}">Movimentos</button>
    </div>
    <div id="conteudo"><div class="vazio">Carregando…</div></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; modo = 'ver'; render(el); });
  const c = el.querySelector('#conteudo');
  if (aba === 'saldo') return saldo(c, el, pode);
  if (aba === 'bipar') return bipar(c, el, pode);
  if (aba === 'entradas') return entradas(c, el, pode);
  return movimentos(c);
}

// ---------------- Saldo ----------------
async function saldo(c, el, pode) {
  const linhas = await lerTudo(() => db.from('v_loja_estoque').select('*').order('produto').order('cor').order('tamanho_ordem'));
  const uniq = (k) => [...new Set(linhas.map(x => x[k]))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
  const tams = [...new Map(linhas.map(x => [x.tamanho, x.tamanho_ordem])).entries()].sort((a, b) => a[1] - b[1]).map(x => x[0]);
  const tot = linhas.reduce((s, x) => s + x.saldo, 0);
  const abaixo = linhas.filter(x => x.minimo > 0 && x.saldo < x.minimo).length;
  const neg = linhas.filter(x => x.saldo < 0);
  const sel = (id, rot, vals, atual, vazio = 'Todos') => `<label class="campo">${rot}<select id="${id}"><option value="">${vazio}</option>${vals.map(v => `<option ${String(v) === atual ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></label>`;
  const editando = modo !== 'ver';
  const colEd = { ajuste: 'Ajuste (+/−)', inventario: 'Contado', minimos: 'Novo mínimo' }[modo];

  c.innerHTML = `
    <div class="kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px">
      <div class="card"><div class="muted peq">Peças em estoque</div><div class="forte" style="font-size:1.4em">${num(tot)}</div></div>
      <div class="card"><div class="muted peq">Combinações</div><div class="forte" style="font-size:1.4em">${num(linhas.length)}</div></div>
      <div class="card"><div class="muted peq">Abaixo do mínimo</div><div class="forte" style="font-size:1.4em">${num(abaixo)}</div></div>
      <div class="card"><div class="muted peq">Saldo negativo</div><div class="forte" style="font-size:1.4em">${num(neg.length)} <span class="peq muted">(${num(neg.reduce((s, x) => s + x.saldo, 0))} pç)</span></div></div>
    </div>
    <div class="card">
      <div class="grade g3">
        ${sel('fp', 'Produto', uniq('produto'), f.produto)}
        ${sel('fc', 'Cor', uniq('cor'), f.cor)}
        ${sel('ft', 'Tamanho', tams, f.tam)}
        <label class="campo">Situação<select id="fs">
          ${[['', 'Todos'], ['saldo', 'Com saldo'], ['abaixo', 'Abaixo do mínimo'], ['neg', 'Negativos'], ['zero', 'Zerados']].map(([v, r]) => `<option value="${v}" ${f.sit === v ? 'selected' : ''}>${r}</option>`).join('')}
        </select></label>
        <label class="campo">Buscar (nome ou código de barras)<input id="fb" value="${h(f.busca)}"></label>
      </div>
      ${pode ? `<div class="acoes" style="margin-top:8px">
        ${editando ? `<span class="forte">Modo: ${colEd}</span><span id="mud" class="muted"></span>
          <button class="btn" id="cancelar">Cancelar</button><button class="btn pri" id="gravar">Gravar</button>`
        : `<button class="btn" data-m="ajuste">± Ajuste em massa</button><button class="btn" data-m="inventario">📋 Inventário</button><button class="btn" data-m="minimos">Estoque mínimo</button>`}
      </div>` : ''}
      ${modo === 'inventario' ? '<p class="muted peq">Digite só o que foi contado. Linhas em branco ficam como estão; o sistema lança a diferença.</p>' : ''}
      ${modo === 'ajuste' ? '<p class="muted peq">Digite a quantidade a somar (positivo) ou tirar (negativo). Vai pedir o motivo ao gravar.</p>' : ''}
      <div class="tabela-wrap" style="margin-top:8px"><table><thead><tr><th>Código</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Saldo</th><th class="n">Mínimo</th><th>Última mov.</th>${editando ? `<th class="n">${colEd}</th>` : ''}</tr></thead>
      <tbody id="linhas"></tbody></table></div>
    </div>`;

  const ed = new Map(); // chave -> valor
  const chave = (x) => `${x.produto_id}|${x.cor_id}|${x.tamanho_id}`;
  const corpo = c.querySelector('#linhas');
  const desenhar = () => {
    const b = f.busca.trim().toLowerCase();
    const lista = linhas.filter(x => (!f.produto || x.produto === f.produto) && (!f.cor || x.cor === f.cor) && (!f.tam || x.tamanho === f.tam)
      && (!b || (x.produto + ' ' + x.sku).toLowerCase().includes(b))
      && (f.sit === '' || (f.sit === 'saldo' && x.saldo > 0) || (f.sit === 'abaixo' && x.minimo > 0 && x.saldo < x.minimo) || (f.sit === 'neg' && x.saldo < 0) || (f.sit === 'zero' && x.saldo === 0)));
    const mostra = lista.slice(0, 1500);
    const somaSaldo = lista.reduce((s, x) => s + x.saldo, 0);
    corpo.innerHTML = mostra.map(x => {
      const k = chave(x);
      const cls = x.saldo < 0 ? 'style="color:var(--perigo,#c0392b)"' : (x.minimo > 0 && x.saldo < x.minimo ? 'style="color:var(--alerta,#d68910)"' : '');
      const vEd = ed.has(k) ? ed.get(k) : (modo === 'minimos' ? x.minimo : '');
      return `<tr><td class="peq">${h(x.sku)}</td><td>${h(x.produto)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td>
        <td class="n forte" ${cls}>${num(x.saldo)}</td><td class="n muted">${x.minimo ? num(x.minimo) : ''}</td><td class="peq muted">${x.ultima_mov ? dataHora(x.ultima_mov) : ''}</td>
        ${editando ? `<td class="n"><input class="inp num" type="number" step="1" ${modo !== 'ajuste' ? 'min="0"' : ''} data-k="${k}" value="${vEd}" style="width:90px"></td>` : ''}</tr>`;
    }).join('') + (lista.length ? `<tr><td colspan="4" class="forte">Total (${num(lista.length)} linha(s))${lista.length > mostra.length ? ` — mostrando ${num(mostra.length)}, use os filtros` : ''}</td><td class="n forte">${num(somaSaldo)}</td><td colspan="${editando ? 3 : 2}"></td></tr>` : `<tr><td colspan="8" class="vazio">Nada encontrado.</td></tr>`);
    corpo.querySelectorAll('[data-k]').forEach(i => i.oninput = () => {
      const x = linhas.find(l => chave(l) === i.dataset.k);
      if (i.value === '' || (modo === 'minimos' && +i.value === x.minimo) || (modo === 'ajuste' && +i.value === 0)) ed.delete(i.dataset.k); else ed.set(i.dataset.k, i.value);
      const m = c.querySelector('#mud'); if (m) m.textContent = ed.size ? `${num(ed.size)} linha(s) alterada(s)` : '';
    });
  };
  const liga = (id, k) => c.querySelector('#' + id).onchange = c.querySelector('#' + id).oninput = (e) => { f[k] = e.target.value; desenhar(); };
  liga('fp', 'produto'); liga('fc', 'cor'); liga('ft', 'tam'); liga('fs', 'sit'); liga('fb', 'busca');
  desenhar();
  c.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { modo = b.dataset.m; saldo(c, el, pode); });
  c.querySelector('#cancelar')?.addEventListener('click', () => { modo = 'ver'; saldo(c, el, pode); });
  c.querySelector('#gravar')?.addEventListener('click', async () => {
    if (!ed.size) return toast('Nada alterado.', 'erro');
    const itens = [...ed.entries()].map(([k, v]) => { const [p, co, t] = k.split('|').map(Number); return { produto_id: p, cor_id: co, tamanho_id: t, v: Math.trunc(+v) }; });
    let r;
    if (modo === 'ajuste') {
      const motivo = await pedirTexto('Ajuste em massa', `${num(itens.length)} linha(s), total ${num(itens.reduce((s, x) => s + x.v, 0))} peça(s).`, { rotulo: 'Motivo do ajuste', botao: 'Lançar ajuste', classe: 'pri' });
      if (!motivo) return;
      r = await chamar(db, 'loja_ajustar', { p_itens: itens.map(x => ({ produto_id: x.produto_id, cor_id: x.cor_id, tamanho_id: x.tamanho_id, qtd: x.v })), p_obs: motivo });
    } else if (modo === 'inventario') {
      if (!await confirmar('Inventário', `Gravar a contagem de ${num(itens.length)} linha(s)? O sistema lança a diferença entre o contado e o saldo.`, 'Gravar contagem')) return;
      r = await chamar(db, 'loja_inventario', { p_itens: itens.map(x => ({ produto_id: x.produto_id, cor_id: x.cor_id, tamanho_id: x.tamanho_id, contado: x.v })), p_obs: 'Inventário' });
    } else {
      r = await chamar(db, 'loja_salvar_minimos', { p_itens: itens.map(x => ({ produto_id: x.produto_id, cor_id: x.cor_id, tamanho_id: x.tamanho_id, minimo: Math.max(0, x.v) })) });
    }
    if (r === null) return;
    toast(modo === 'inventario' ? `${num(r)} diferença(s) lançada(s).` : 'Gravado.', 'ok');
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
      <p class="muted peq">Chegam aqui os pedidos de saída do tipo marketplace fechados na Expedição. Confira as peças, ajuste a quantidade se vier diferente e confirme: só então entram no saldo da loja.</p>
      ${grupos.size ? [...grupos.entries()].map(([n, l]) => `
        <div style="margin-top:12px"><div class="acoes"><b>Pedido ${h(n)}</b><span class="muted peq">fechado ${l[0].fechado_em ? dataHora(l[0].fechado_em) : ''} · ${num(l.reduce((s, x) => s + x.qtd, 0))} peça(s)</span>
          ${pode ? `<button class="btn pri" data-tudo="${h(n)}">Confirmar pedido inteiro</button>` : ''}</div>
        <div class="tabela-wrap"><table><thead><tr><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th>${pode ? '<th class="n">Recebido</th><th></th>' : ''}</tr></thead><tbody>
        ${l.map(e => `<tr><td>${h(e.produto)}</td><td>${h(e.cor)}</td><td>${h(e.tamanho)}</td><td class="n forte">${num(e.qtd)}</td>
          ${pode ? `<td class="n"><input class="inp num" type="number" min="0" step="1" data-r="${e.id}" value="${e.qtd}" style="width:80px"></td><td><button class="btn" data-c="${e.id}">Confirmar</button></td>` : ''}</tr>`).join('')}
        </tbody></table></div></div>`).join('') : '<div class="vazio">Nada aguardando.</div>'}
    </div>
    <div class="card" style="margin-top:12px"><h3>Conferidas (últimas 200)</h3>
      <div class="tabela-wrap"><table><thead><tr><th>Pedido</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Enviado</th><th class="n">Recebido</th><th>Situação</th><th>Conferido</th></tr></thead><tbody>
      ${feitas.map(e => `<tr><td>${h(e.saida_numero)}</td><td>${h(e.produto)}</td><td>${h(e.cor)}</td><td>${h(e.tamanho)}</td><td class="n">${num(e.qtd)}</td><td class="n">${num(e.qtd_recebida)}</td>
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
