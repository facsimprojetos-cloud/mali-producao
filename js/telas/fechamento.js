import { db, tem } from '../app.js';
import { EMPRESA } from '../config.js';
import { h, num, moeda, data, chip, modal, chamar, ler, cadastros, opcoes, toast, hojeISO, confirmar, pedirTexto, imprimirHtml } from '../util.js';

let aba = 'abertos';
let fFac = '';
const marcados = new Set();   // 'r:<id>' retorno · 'c:<id>' conserto
const audAbertos = new Set();  // grupos abertos na auditoria: 'f:<facção>' e 'l:<facção>|<lote>'

export async function render(el) {
  const pode = tem('financeiro');
  const cad = await cadastros(db);
  const semValor = (await db.from('v_retornos').select('id', { count: 'exact', head: true }).eq('sem_valor', true)).count || 0;
  el.innerHTML = `
    <div class="cab"><div><h1>Fechamento de Facção</h1><p>Retorno = peças boas × valor por peça. Conserto de retorno é pago quando volta consertado. Retorno sem valor (R$ 0,00) vai para a Auditoria de valor.</p></div></div>
    <div class="abas">
      <button data-a="abertos" class="${aba === 'abertos' ? 'ativo' : ''}">A pagar</button>
      <button data-a="auditoria" class="${aba === 'auditoria' ? 'ativo' : ''}">Auditoria de valor${semValor ? ` <span class="chip alerta">${semValor}</span>` : ''}</button>
      <button data-a="pagos" class="${aba === 'pagos' ? 'ativo' : ''}">Pagamentos realizados</button>
    </div>
    <div class="filtros"><label class="campo">Facção<select id="ff">${opcoes(cad.faccoes, fFac, 'nome', 'id', aba === 'abertos' ? 'Todas (resumo)' : 'Todas')}</select></label></div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; marcados.clear(); render(el); });
  el.querySelector('#ff').onchange = (e) => { fFac = e.target.value; marcados.clear(); render(el); };
  const alvo = el.querySelector('#alvo');
  if (aba === 'pagos') return renderPagos(alvo, el);
  if (aba === 'auditoria') return renderAuditoria(alvo, el, cad);
  const avisoSemValor = semValor ? `<div class="aviso-box">Há <b>${semValor}</b> retorno(s) com valor R$ 0,00 que não aparecem aqui até o financeiro informar o valor.
    <button class="btn peq" id="ir-aud">Abrir auditoria</button></div>` : '';

  let qr = db.from('v_retornos').select('*').eq('pago', false).gt('valor_a_pagar', 0).order('data_retorno');
  let qc = db.from('v_consertos').select('*').eq('pago', false).not('recebido_em', 'is', null).gt('valor_a_pagar', 0).order('recebido_em');
  if (fFac) { qr = qr.eq('faccao_id', +fFac); qc = qc.eq('faccao_id', +fFac); }
  const [rets, cons] = await Promise.all([ler(qr), ler(qc)]);

  if (!fFac) {
    const porFac = new Map();
    const pega = (id, nome) => { if (!porFac.has(id)) porFac.set(id, { nome, n: 0, v: 0 }); return porFac.get(id); };
    rets.forEach(r => { const x = pega(r.faccao_id, r.faccao); x.n++; x.v += Number(r.valor_a_pagar); });
    cons.forEach(c => { const x = pega(c.faccao_id, c.faccao); x.n++; x.v += Number(c.valor_a_pagar); });
    alvo.innerHTML = avisoSemValor + `<div class="lista-cards">${[...porFac.entries()].sort((a, b) => b[1].v - a[1].v).map(([id, x]) => `<div class="item"><div class="tit">${h(x.nome)}</div>
      <div class="det">${x.n} lançamento(s)</div><div style="font-size:1.4rem;font-weight:900;margin:6px 0">${moeda(x.v)}</div>
      <button class="btn pri peq" data-fac="${id}">Abrir</button></div>`).join('') || '<div class="vazio">Nada a pagar.</div>'}</div>`;
    alvo.querySelectorAll('[data-fac]').forEach(b => b.onclick = () => { fFac = b.dataset.fac; render(el); });
    alvo.querySelector('#ir-aud')?.addEventListener('click', () => { aba = 'auditoria'; render(el); });
    return;
  }

  const emConserto = await ler(db.from('v_consertos').select('qtd').eq('faccao_id', +fFac).is('recebido_em', null).eq('origem', 'RETORNO'));
  const valorDe = (k) => k.startsWith('r:') ? Number(rets.find(r => 'r:' + r.id === k)?.valor_a_pagar || 0) : Number(cons.find(c => 'c:' + c.id === k)?.valor_a_pagar || 0);
  const total = () => [...marcados].reduce((a, k) => a + valorDe(k), 0);
  const ck = (k) => pode ? `<td><input type="checkbox" data-m="${k}" ${marcados.has(k) ? 'checked' : ''}></td>` : '';
  alvo.innerHTML = avisoSemValor + `
    ${emConserto.length ? `<div class="aviso-box">Esta facção ainda tem <b>${num(emConserto.reduce((a, c) => a + c.qtd, 0))}</b> peça(s) em conserto, que serão pagas quando voltarem.</div>` : ''}
    <div class="tabela-wrap"><table><thead><tr>${pode ? '<th><input type="checkbox" id="todos"></th>' : ''}<th>Tipo</th><th>Data</th><th>Sublote</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Peças</th><th class="n">R$ peça</th><th class="n">Valor</th></tr></thead>
    <tbody>${rets.map(r => `<tr>${ck('r:' + r.id)}<td>${chip('Retorno', 'info')}</td><td>${data(r.data_retorno)}</td><td>${h(r.lote)}</td><td>${h(r.produto)}</td><td>${h(r.cor)}</td><td>${h(r.tamanho)}</td>
        <td class="n">${num(r.qtd)}</td><td class="n">${moeda(r.valor_unit)}</td><td class="n forte">${moeda(r.valor_a_pagar)}</td></tr>`).join('')}
      ${cons.map(c => `<tr>${ck('c:' + c.id)}<td>${chip('Conserto', 'alerta')}</td><td>${data(c.recebido_em)}</td><td>${h(c.sublote)}</td><td>${h(c.produto)}</td><td>${h(c.cor)}</td><td>${h(c.tamanho)}</td>
        <td class="n">${num(c.qtd_recebida)}</td><td class="n">${moeda(c.valor_unit)}</td><td class="n forte">${moeda(c.valor_a_pagar)}</td></tr>`).join('')}
      ${rets.length + cons.length ? '' : '<tr><td colspan="10" class="vazio">Nada a pagar para esta facção.</td></tr>'}</tbody></table></div>
    ${pode && rets.length + cons.length ? `<div class="card" style="margin-top:12px"><div class="grade g4">
      <label class="campo">Selecionado<input id="tsel" readonly></label>
      <label class="campo">Desconto (R$)<input type="number" id="desc" min="0" step="0.01" value="0"></label>
      <label class="campo">Data do pagamento<input type="date" id="dt" value="${hojeISO()}"></label>
      <label class="campo">Observação<input id="obs"></label></div>
      <div class="acoes" style="margin-top:10px"><span id="tliq" class="forte"></span><button class="btn pri" id="pagar">Registrar pagamento</button></div></div>` : ''}`;
  const atualizar = () => {
    if (!pode) return;
    const t = total(), d = +(alvo.querySelector('#desc')?.value || 0);
    const ts = alvo.querySelector('#tsel'); if (ts) ts.value = `${marcados.size} item(ns) · ${moeda(t)}`;
    const tl = alvo.querySelector('#tliq'); if (tl) tl.textContent = `Total a pagar: ${moeda(Math.max(0, t - d))}`;
  };
  alvo.querySelector('#ir-aud')?.addEventListener('click', () => { aba = 'auditoria'; render(el); });
  alvo.querySelectorAll('[data-m]').forEach(cb => cb.onchange = () => { cb.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); atualizar(); });
  alvo.querySelector('#todos')?.addEventListener('change', (e) => { alvo.querySelectorAll('[data-m]').forEach(cb => { cb.checked = e.target.checked; e.target.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); }); atualizar(); });
  alvo.querySelector('#desc')?.addEventListener('input', atualizar);
  atualizar();
  alvo.querySelector('#pagar')?.addEventListener('click', async () => {
    if (!marcados.size) return toast('Selecione os itens.', 'erro');
    const d = +(alvo.querySelector('#desc').value || 0), t = total();
    if (d < 0 || d > t) return toast('Desconto inválido.', 'erro');
    const nome = cad.faccoes.find(f => String(f.id) === fFac)?.nome;
    if (!await confirmar('Registrar pagamento', `Pagar <b>${moeda(t - d)}</b> para <b>${h(nome)}</b>?`, 'Registrar')) return;
    const r = await chamar(db, 'registrar_fechamento', { p_faccao_id: +fFac, p_retornos: [...marcados].filter(k => k.startsWith('r:')).map(k => k.slice(2)),
      p_consertos: [...marcados].filter(k => k.startsWith('c:')).map(k => k.slice(2)), p_desconto: d, p_data: alvo.querySelector('#dt').value || null, p_obs: alvo.querySelector('#obs').value || null });
    if (!r) return;
    marcados.clear(); toast('Pagamento registrado.', 'ok');
    if (await confirmar('Recibo', 'Imprimir o recibo deste pagamento?', 'Imprimir')) recibo(r);
    render(el);
  });
}

// Retornos com R$ 0,00 ainda não pagos: o financeiro informa o valor por peça (ou confirma que não tem pagamento)
async function renderAuditoria(alvo, el, cad) {
  const pode = tem('financeiro');
  let q = db.from('v_retornos').select('*').eq('sem_valor', true).order('faccao').order('lote').limit(1000);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const lista = await ler(q);
  if (!lista.length) { alvo.innerHTML = '<div class="vazio">Nenhum retorno sem valor. 👍</div>'; return; }
  // sugestão: valor padrão do produto; senão, o último valor usado num envio
  const prods = [...new Set(lista.map(r => r.produto_id))];
  const hist = await ler(db.from('envios').select('produto_id, valor_unit').in('produto_id', prods).gt('valor_unit', 0).order('criado_em', { ascending: false }).limit(2000));
  const vf = await ler(db.from('faccao_valores').select('faccao_id, produto_id, valor').in('produto_id', prods).gt('valor', 0));
  const sugestao = (pid, fid) => {
    const c = vf.find(x => x.produto_id === pid && x.faccao_id === fid);
    if (c) return { v: Number(c.valor), de: 'Valores por Facção', cad: true };
    const p = cad.produtos.find(x => x.id === pid);
    if (p && Number(p.valor_faccao) > 0) return { v: Number(p.valor_faccao), de: 'padrão do produto' };
    const u = hist.find(x => x.produto_id === pid);
    return u ? { v: Number(u.valor_unit), de: 'último envio' } : null;
  };
  // Agrupa por facção e, dentro dela, por lote (corte). Lote = código do sublote sem o ".N" do final.
  const loteDe = (r) => String(r.lote || '').replace(/\.\d+$/, '');
  const chaveLote = (l) => { const m = l.match(/^(\d+)-(\d+)\s+(\d{4})/); return m ? [+m[3], +m[2], +m[1]] : [9999, 99, 9999]; };
  const cmpLote = (x, y) => { const a = chaveLote(x), b = chaveLote(y); for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return x.localeCompare(y); };
  const numSub = (r) => +(String(r.lote || '').match(/\.(\d+)$/)?.[1] || 0);
  const porFac = new Map();
  lista.forEach(r => {
    if (!porFac.has(r.faccao_id)) porFac.set(r.faccao_id, { nome: r.faccao, interna: r.interna, lotes: new Map() });
    const f = porFac.get(r.faccao_id), l = loteDe(r);
    if (!f.lotes.has(l)) f.lotes.set(l, []);
    f.lotes.get(l).push(r);
  });
  const cols = pode ? 10 : 9;
  const linhas = [...porFac.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome)).map(([fid, f]) => {
    const todos = [...f.lotes.values()].flat(), pecasF = todos.reduce((a, r) => a + r.qtd, 0);
    const fAb = audAbertos.has('f:' + fid);
    return `<tr class="grupo" data-abre="f:${fid}" style="cursor:pointer"><td colspan="${cols}" style="background:#e5e7eb">${pode ? `<input type="checkbox" data-selfac="${fid}" title="Selecionar a facção inteira"> ` : ''}<span data-seta>${fAb ? '▾' : '▸'}</span> <b>${h(f.nome)}</b>${f.interna ? ' ' + chip('Interna', 'info') : ''}
        · ${f.lotes.size} lote(s), ${todos.length} retorno(s), ${num(pecasF)} peças</td></tr>` +
      [...f.lotes.entries()].sort((a, b) => cmpLote(a[0], b[0])).map(([lote, rs]) => {
        rs.sort((x, y) => numSub(x) - numSub(y));
        const r0 = rs[0], g = fid + '|' + lote, sg = sugestao(r0.produto_id, fid), pecas = rs.reduce((a, r) => a + r.qtd, 0);
        const prods = [...new Set(rs.map(r => r.produto))].join(', ');
        const lAb = audAbertos.has('l:' + g);
        return `<tr class="grupo" data-abre="l:${h(g)}" data-pfac="${fid}" style="cursor:pointer;${fAb ? '' : 'display:none'}"><td colspan="${pode ? 8 : 7}" style="padding-left:24px">${pode ? `<input type="checkbox" data-sellote="${h(g)}" data-fac="${fid}" title="Selecionar o lote"> ` : ''}<span data-seta>${lAb ? '▾' : '▸'}</span> Lote <b>${h(lote)}</b> · ${h(prods)} · ${rs.length} sublote(s), ${num(pecas)} peças
            ${sg ? `<span class="muted peq"> · sugestão ${moeda(sg.v)} (${sg.de})</span>` : ''}</td>
          ${pode ? `<td colspan="2"><div class="acoes"><input class="inp num" type="number" min="0" step="0.01" placeholder="R$ p/ todos" data-todos="${h(g)}" value="${sg ? sg.v : ''}" style="width:100px">
            <button class="btn peq" data-aplicar="${h(g)}">Aplicar</button></div></td>` : '<td colspan="2"></td>'}</tr>` +
          rs.map(r => `<tr data-g="${h(g)}" data-pfac="${fid}" style="${fAb && lAb ? '' : 'display:none'}">${pode ? `<td><input type="checkbox" data-sel="${r.id}" data-fac="${fid}" data-lote="${h(g)}"></td>` : ''}<td>${data(r.data_retorno)}</td><td>${h(r.lote)}</td><td>${h(r.produto)}</td><td>${h(r.cor)}</td><td>${h(r.tamanho)}</td>
            <td class="n">${num(r.qtd)}</td><td class="peq">${h(r.obs || '')}</td>
            <td class="n">${pode ? `<input class="inp num" type="number" min="0" step="0.01" data-val="${r.id}" data-q="${r.qtd}" value="${sg && sg.cad ? sg.v.toFixed(2) : ''}" style="width:90px">` : moeda(0)}</td>
            <td class="n forte" data-tot="${r.id}">—</td></tr>`).join('');
      }).join('');
  }).join('');
  alvo.innerHTML = `
    <div class="aviso-box">Retornos registrados com valor por peça <b>R$ 0,00</b> (a facção estava sem valor cadastrado para o produto). Eles só entram em <b>A pagar</b> depois que o valor for informado aqui. Onde a facção já tem valor em <b>Valores por Facção</b>, a linha vem preenchida: confira e clique em Salvar valores.</div>
    <div class="acoes" style="margin:8px 0"><button class="btn peq" id="abrir-tudo">Expandir tudo</button><button class="btn peq" id="fechar-tudo">Recolher tudo</button></div>
    <div class="tabela-wrap"><table><thead><tr>${pode ? '<th><input type="checkbox" id="todos-aud"></th>' : ''}<th>Data</th><th>Sublote</th><th>Produto</th><th>Cor</th><th>Tam.</th><th class="n">Peças</th><th>Obs.</th><th class="n">R$ peça</th><th class="n">Valor</th></tr></thead>
    <tbody>${linhas}</tbody></table></div>
    ${pode ? `<div class="card" style="margin-top:12px;position:sticky;bottom:0;z-index:5;box-shadow:0 -4px 12px rgba(0,0,0,.08)"><div class="grade g2">
      <label class="campo"><span><input type="checkbox" id="padrao" checked> Gravar o valor no cadastro de Valores por Facção (próximos envios dessa facção já saem com ele)</span></label>
      <label class="campo">Observação<input id="obs-aud" placeholder="ex.: valor combinado com a facção"></label></div>
      <div class="acoes" style="margin-top:10px"><span id="tot-aud" class="forte"></span>
        <button class="btn" id="sem-pag">Selecionados: sem pagamento</button>
        <button class="btn pri" id="salvar-aud">Salvar valores</button></div>
      <p class="muted peq" style="margin-top:6px">Com sublotes marcados, <b>Salvar valores</b> grava só os marcados; sem nenhum marcado, grava todas as linhas que têm valor.</p></div>` : '<p class="muted">Somente o financeiro informa valores.</p>'}`;
  // abrir/fechar grupos (facção → lotes → sublotes) sem recarregar, para não perder valores digitados
  const mostrar = () => {
    alvo.querySelectorAll('[data-abre]').forEach(tr => { tr.querySelector('[data-seta]').textContent = audAbertos.has(tr.dataset.abre) ? '▾' : '▸'; });
    alvo.querySelectorAll('tr[data-pfac]').forEach(tr => {
      const fAb = audAbertos.has('f:' + tr.dataset.pfac);
      const lAb = tr.dataset.g ? audAbertos.has('l:' + tr.dataset.g) : true;
      tr.style.display = fAb && lAb ? '' : 'none';
    });
  };
  alvo.querySelectorAll('[data-abre]').forEach(tr => tr.addEventListener('click', (e) => {
    if (e.target.closest('input,button,select,label')) return;
    const k = tr.dataset.abre; audAbertos.has(k) ? audAbertos.delete(k) : audAbertos.add(k); mostrar();
  }));
  alvo.querySelector('#abrir-tudo').onclick = () => { alvo.querySelectorAll('[data-abre]').forEach(tr => audAbertos.add(tr.dataset.abre)); mostrar(); };
  alvo.querySelector('#fechar-tudo').onclick = () => { audAbertos.clear(); mostrar(); };
  if (!pode) return;
  const atualizar = () => {
    let t = 0, n = 0;
    alvo.querySelectorAll('[data-val]').forEach(i => {
      const v = i.value === '' ? null : +i.value, cel = alvo.querySelector(`[data-tot="${i.dataset.val}"]`);
      cel.textContent = v == null ? '—' : moeda(v * +i.dataset.q);
      if (v != null && v > 0) { t += v * +i.dataset.q; n++; }
    });
    const sel = alvo.querySelectorAll('[data-sel]:checked').length;
    alvo.querySelector('#tot-aud').textContent = n ? `${n} retorno(s) com valor · ${moeda(t)}` : '';
    alvo.querySelector('#salvar-aud').textContent = sel ? `Salvar valores dos ${sel} marcados` : 'Salvar valores';
  };
  alvo.querySelectorAll('[data-val]').forEach(i => i.addEventListener('input', atualizar));
  alvo.querySelectorAll('[data-aplicar]').forEach(b => b.onclick = () => {
    const v = alvo.querySelector(`[data-todos="${CSS.escape(b.dataset.aplicar)}"]`).value;
    alvo.querySelectorAll(`tr[data-g="${CSS.escape(b.dataset.aplicar)}"] [data-val]`).forEach(i => { i.value = v; });
    atualizar();
  });
  const marcar = (sel, v) => alvo.querySelectorAll(sel).forEach(cb => { cb.checked = v; });
  alvo.querySelector('#todos-aud').onchange = (e) => { marcar('[data-sel],[data-sellote],[data-selfac]', e.target.checked); atualizar(); };
  alvo.querySelectorAll('[data-selfac]').forEach(cb => cb.onchange = () => { marcar(`[data-fac="${cb.dataset.selfac}"]`, cb.checked); atualizar(); });
  alvo.querySelectorAll('[data-sellote]').forEach(cb => cb.onchange = () => { marcar(`[data-sel][data-lote="${CSS.escape(cb.dataset.sellote)}"]`, cb.checked); atualizar(); });
  alvo.querySelectorAll('[data-sel]').forEach(cb => cb.onchange = atualizar);
  const enviar = async (itens, padrao) => {
    const n = await chamar(db, 'definir_valor_retornos', { p_itens: itens, p_salvar_produto: padrao, p_obs: alvo.querySelector('#obs-aud').value || null });
    if (n) { toast(`${n} retorno(s) atualizado(s).`, 'ok'); render(el); }
  };
  alvo.querySelector('#salvar-aud').onclick = async () => {
    const marcados = new Set([...alvo.querySelectorAll('[data-sel]:checked')].map(c => c.dataset.sel));
    const campos = [...alvo.querySelectorAll('[data-val]')].filter(i => !marcados.size || marcados.has(i.dataset.val));
    const semValor = campos.filter(i => !(i.value !== '' && +i.value > 0));
    if (marcados.size && semValor.length) return toast(`${semValor.length} sublote(s) marcado(s) sem valor. Informe o valor ou desmarque.`, 'erro');
    const itens = campos.filter(i => i.value !== '' && +i.value > 0).map(i => ({ retorno_id: i.dataset.val, valor: +i.value }));
    if (!itens.length) return toast('Informe o valor por peça de ao menos um retorno.', 'erro');
    const t = itens.reduce((a, x) => a + x.valor * +alvo.querySelector(`[data-val="${x.retorno_id}"]`).dataset.q, 0);
    if (!await confirmar('Salvar valores', `Gravar valor em <b>${itens.length}</b> retorno(s), total <b>${moeda(t)}</b>? Eles passam para "A pagar".`, 'Salvar')) return;
    enviar(itens, alvo.querySelector('#padrao').checked);
  };
  alvo.querySelector('#sem-pag').onclick = async () => {
    const ids = [...alvo.querySelectorAll('[data-sel]:checked')].map(c => c.dataset.sel);
    if (!ids.length) return toast('Selecione os retornos.', 'erro');
    if (!await confirmar('Sem pagamento', `Confirmar que <b>${ids.length}</b> retorno(s) não têm pagamento? Eles saem da auditoria com valor R$ 0,00.`, 'Confirmar', 'perigo')) return;
    enviar(ids.map(id => ({ retorno_id: id, valor: 0 })), false);
  };
  atualizar();
}

async function renderPagos(alvo, el) {
  let q = db.from('v_fechamentos').select('*').order('data', { ascending: false }).limit(200);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const lista = await ler(q);
  const pode = tem('financeiro');
  alvo.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Nº</th><th>Data</th><th>Facção</th><th class="n">Peças</th><th class="n">Bruto</th><th class="n">Desconto</th><th class="n">Pago</th><th>Por</th><th></th></tr></thead>
    <tbody>${lista.map(f => `<tr><td class="forte">${f.numero}</td><td>${data(f.data)}</td><td>${h(f.faccao)}</td><td class="n">${num(f.pecas)}</td><td class="n">${moeda(f.total_bruto)}</td>
      <td class="n">${moeda(f.desconto)}</td><td class="n forte">${moeda(f.total)}</td><td class="peq">${h(f.usuario || '')}</td>
      <td><div class="acoes"><button class="btn peq" data-rec="${f.id}">🖨 Recibo</button>${pode ? `<button class="btn peq perigo" data-est="${f.id}">↩</button>` : ''}</div></td></tr>`).join('')
      || '<tr><td colspan="9" class="vazio">Nenhum pagamento.</td></tr>'}</tbody></table></div>`;
  alvo.querySelectorAll('[data-rec]').forEach(b => b.onclick = () => recibo(b.dataset.rec));
  alvo.querySelectorAll('[data-est]').forEach(b => b.onclick = async () => {
    const m = await pedirTexto('Estornar pagamento', 'Os itens voltam para "A pagar".', { botao: 'Estornar' });
    if (m && await chamar(db, 'estornar_fechamento', { p_fechamento_id: b.dataset.est, p_motivo: m })) { toast('Pagamento estornado.', 'ok'); render(el); }
  });
}

async function recibo(id) {
  const [f] = await ler(db.from('v_fechamentos').select('*').eq('id', id));
  const itens = await ler(db.from('fechamento_itens').select('*').eq('fechamento_id', id));
  const rIds = itens.filter(i => i.tipo === 'RETORNO').map(i => i.ref_id), cIds = itens.filter(i => i.tipo === 'CONSERTO').map(i => i.ref_id);
  const [rets, cons] = await Promise.all([
    rIds.length ? ler(db.from('v_retornos').select('id,lote,produto,cor,tamanho').in('id', rIds)) : [],
    cIds.length ? ler(db.from('v_consertos').select('id,sublote,produto,cor,tamanho').in('id', cIds)) : [],
  ]);
  const info = (i) => i.tipo === 'RETORNO' ? rets.find(r => r.id === i.ref_id) : (x => x && { ...x, lote: x.sublote })(cons.find(c => c.id === i.ref_id));
  imprimirHtml(`<div class="romaneio"><h1>${h(EMPRESA)} — RECIBO DE PAGAMENTO Nº ${f.numero}</h1>
    <p>Facção: <b>${h(f.faccao)}</b> · Data: <b>${data(f.data)}</b>${f.pix ? ` · PIX: ${h(f.pix)}` : ''}</p>
    <table><thead><tr><th>Tipo</th><th>Sublote</th><th>Produto</th><th>Cor</th><th>Tam.</th><th>Peças</th><th>R$ peça</th><th>Valor</th></tr></thead>
    <tbody>${itens.map(i => { const x = info(i) || {}; return `<tr><td>${i.tipo === 'RETORNO' ? 'Retorno' : 'Conserto'}</td><td>${h(x.lote || '')}</td><td>${h(x.produto || '')}</td><td>${h(x.cor || '')}</td><td>${h(x.tamanho || '')}</td>
      <td style="text-align:right">${num(i.qtd)}</td><td style="text-align:right">${moeda(i.valor_unit)}</td><td style="text-align:right">${moeda(i.valor)}</td></tr>`; }).join('')}</tbody>
    <tfoot><tr><th colspan="7" style="text-align:right">Bruto</th><th style="text-align:right">${moeda(f.total_bruto)}</th></tr>
      <tr><th colspan="7" style="text-align:right">Desconto</th><th style="text-align:right">${moeda(f.desconto)}</th></tr>
      <tr><th colspan="7" style="text-align:right">Total pago</th><th style="text-align:right">${moeda(f.total)}</th></tr></tfoot></table>
    ${f.obs ? `<p>Obs.: ${h(f.obs)}</p>` : ''}
    <div class="assin"><div>${h(EMPRESA)}</div><div>${h(f.faccao)}</div></div></div>`);
}
