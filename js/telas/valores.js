import { db, tem } from '../app.js';
import { h, num, moeda, chip, ler, toast, chamar, confirmar } from '../util.js';

// Cadastro de valores: R$ por peça que cada facção recebe por produto.
// Facção nova (ou produto novo) entra sozinha aqui com R$ 0,00.
let fSel = '';
let busca = '';
let soZerados = false;

export async function render(el) {
  const pode = tem('financeiro');
  const [faccoes, produtos, valores] = await Promise.all([
    ler(db.from('faccoes').select('id, nome, interna, ativo').order('nome')),
    ler(db.from('produtos').select('id, nome, codigo, ativo').order('nome')),
    ler(db.from('faccao_valores').select('faccao_id, produto_id, valor, atualizado_em')),
  ]);
  const prodAtivos = produtos.filter(p => p.ativo !== false);
  const mapa = new Map(valores.map(v => [v.faccao_id + '|' + v.produto_id, v]));
  const comValor = (fid) => prodAtivos.filter(p => Number(mapa.get(fid + '|' + p.id)?.valor || 0) > 0).length;
  const facs = faccoes.filter(f => f.ativo !== false || String(f.id) === fSel);
  if (!fSel || !facs.some(f => String(f.id) === fSel)) fSel = String(facs[0]?.id || '');
  const fac = facs.find(f => String(f.id) === fSel);

  el.innerHTML = `
    <div class="cab"><div><h1>Valores por Facção</h1><p>Quanto cada facção recebe por peça de cada produto. Facção nova aparece aqui automaticamente com R$ 0,00.
      O envio para a facção já sai com este valor; retorno com R$ 0,00 vai para a Auditoria de valor do Fechamento.</p></div></div>
    <div class="lista-cards" style="margin-bottom:12px">${facs.map(f => {
      const n = comValor(f.id);
      return `<div class="item ${String(f.id) === fSel ? 'ativo-card' : ''}" data-f="${f.id}" style="cursor:pointer;${String(f.id) === fSel ? 'outline:2px solid var(--acento)' : ''}">
        <div class="tit">${h(f.nome)} ${f.interna ? chip('Interna', 'info') : ''}</div>
        <div class="det">${n}/${prodAtivos.length} produto(s) com valor</div>
        ${n < prodAtivos.length ? chip(`${prodAtivos.length - n} em R$ 0,00`, 'alerta') : chip('Completo', 'ok')}</div>`;
    }).join('')}</div>
    ${fac ? `<div class="card">
      <div class="grade g3">
        <label class="campo">Buscar produto<input id="busca" value="${h(busca)}" placeholder="nome ou código"></label>
        <label class="campo"><span><input type="checkbox" id="zer" ${soZerados ? 'checked' : ''}> Só os que estão em R$ 0,00</span></label>
        ${pode ? `<label class="campo">Copiar valores de<select id="copiar"><option value="">—</option>${faccoes.filter(f => f.id !== fac.id && comValor(f.id) > 0)
          .map(f => `<option value="${f.id}">${h(f.nome)}</option>`).join('')}</select></label>` : ''}
      </div>
      <h3 style="margin-top:10px">${h(fac.nome)}</h3>
      <div class="tabela-wrap"><table><thead><tr><th>Cód.</th><th>Produto</th><th class="n">Atual</th>${pode ? '<th class="n">Novo valor (R$ por peça)</th>' : ''}<th>Atualizado</th></tr></thead>
      <tbody id="linhas"></tbody></table></div>
      ${pode ? `<div class="acoes" style="margin-top:10px"><span id="mud" class="forte"></span>
        <button class="btn" id="desfazer">Desfazer</button><button class="btn pri" id="salvar">Salvar valores</button></div>` : '<p class="muted">Somente o financeiro altera valores.</p>'}
    </div>` : '<div class="vazio">Nenhuma facção cadastrada.</div>'}`;

  el.querySelectorAll('[data-f]').forEach(c => c.onclick = () => { fSel = c.dataset.f; render(el); });
  if (!fac) return;
  const novos = new Map(); // produto_id -> valor digitado
  const atual = (pid) => Number(mapa.get(fac.id + '|' + pid)?.valor || 0);
  const corpo = el.querySelector('#linhas');
  const desenhar = () => {
    const b = busca.trim().toLowerCase();
    const lista = prodAtivos.filter(p => (!b || (p.nome + ' ' + (p.codigo || '')).toLowerCase().includes(b)) && (!soZerados || atual(p.id) === 0));
    corpo.innerHTML = lista.map(p => {
      const v = mapa.get(fac.id + '|' + p.id);
      return `<tr><td>${h(p.codigo || '')}</td><td>${h(p.nome)}</td><td class="n ${atual(p.id) ? 'forte' : 'muted'}">${moeda(atual(p.id))}</td>
        ${pode ? `<td class="n"><input class="inp num" type="number" min="0" step="0.01" data-p="${p.id}" value="${novos.has(p.id) ? novos.get(p.id) : atual(p.id).toFixed(2)}"></td>` : ''}
        <td class="peq muted">${v && Number(v.valor) > 0 ? new Date(v.atualizado_em).toLocaleDateString('pt-BR') : ''}</td></tr>`;
    }).join('') || `<tr><td colspan="5" class="vazio">Nenhum produto.</td></tr>`;
    corpo.querySelectorAll('[data-p]').forEach(i => i.oninput = () => {
      const pid = +i.dataset.p;
      if (i.value !== '' && +i.value !== atual(pid)) novos.set(pid, i.value); else novos.delete(pid);
      marcar();
    });
  };
  const marcar = () => { const m = el.querySelector('#mud'); if (m) m.textContent = novos.size ? `${num(novos.size)} alteração(ões) não salva(s)` : ''; };
  el.querySelector('#busca').oninput = (e) => { busca = e.target.value; desenhar(); };
  el.querySelector('#zer').onchange = (e) => { soZerados = e.target.checked; desenhar(); };
  desenhar();
  if (!pode) return;

  el.querySelector('#copiar').onchange = (e) => {
    const de = +e.target.value; if (!de) return;
    let n = 0;
    prodAtivos.forEach(p => { const v = Number(mapa.get(de + '|' + p.id)?.valor || 0); if (v > 0 && v !== atual(p.id)) { novos.set(p.id, String(v)); n++; } });
    toast(n ? `${n} valor(es) copiado(s). Confira e clique em Salvar.` : 'Nada diferente para copiar.', n ? 'ok' : 'erro');
    e.target.value = ''; desenhar(); marcar();
  };
  el.querySelector('#desfazer').onclick = () => { novos.clear(); desenhar(); marcar(); };
  el.querySelector('#salvar').onclick = async () => {
    if (!novos.size) return toast('Nenhuma alteração.', 'erro');
    const itens = [...novos.entries()].map(([pid, v]) => ({ faccao_id: fac.id, produto_id: pid, valor: +v }));
    if (itens.some(x => !(x.valor >= 0))) return toast('Valor inválido.', 'erro');
    if (!await confirmar('Salvar valores', `Gravar <b>${itens.length}</b> valor(es) para <b>${h(fac.nome)}</b>? Vale para os próximos envios.`, 'Salvar')) return;
    const n = await chamar(db, 'salvar_valores_faccao', { p_itens: itens });
    if (n !== null) { toast(`${n} valor(es) salvo(s).`, 'ok'); render(el); }
  };
}
