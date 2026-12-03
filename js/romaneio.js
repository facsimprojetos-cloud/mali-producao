import { db } from './app.js';
import { h, num, data, ler, imprimirHtml } from './util.js';

// Folha de envio para a facção em 2 vias ("1ª VIA - FACÇÃO" e "2ª VIA - MALI"), no modelo do painel antigo:
// cabeçalho (facção, lote cupom, produto, datas, qtd) + grade cor × tamanho + aviamentos.
// Uma folha por lote/produto da remessa.
export async function imprimirRomaneio(remessaId) {
  const [rem] = await ler(db.from('v_remessas').select('*').eq('id', remessaId));
  const itens = await ler(db.from('v_envios').select('*').eq('remessa_id', remessaId));
  if (!rem) return;

  const blocos = new Map(); // lote cupom + produto
  itens.forEach(e => {
    const lote = String(e.lote || '').split('.')[0];
    const k = lote + '|' + e.produto;
    if (!blocos.has(k)) blocos.set(k, { lote, produto: e.produto, itens: [] });
    blocos.get(k).itens.push(e);
  });

  const av = [['VIÉS', rem.vies], ['LINHA', rem.linha], ['ALÇA', rem.alca], ['ETIQUETA', rem.etiqueta], ['ELÁSTICO', rem.elastico]];
  if (rem.fio != null) av.push(['FIO', rem.fio]);
  const vAv = (v) => (v == null || +v === 0) ? '-' : num(v, Number.isInteger(+v) ? 0 : 2);

  const folha = (b, via) => {
    const tams = [...new Map(b.itens.map(e => [e.tamanho, e.tamanho_ordem ?? 0])).entries()].sort((a, c) => a[1] - c[1]).map(x => x[0]);
    const cores = [...new Set(b.itens.map(e => e.cor))];
    const q = (cor, t) => b.itens.filter(e => e.cor === cor && e.tamanho === t).reduce((a, e) => a + e.qtd, 0);
    const totCor = (cor) => tams.reduce((a, t) => a + q(cor, t), 0);
    const totTam = (t) => cores.reduce((a, c) => a + q(c, t), 0);
    cores.sort((a, c) => totCor(c) - totCor(a));
    const total = cores.reduce((a, c) => a + totCor(c), 0);
    return `<div class="rf">
      <div class="rf-topo">
        <div class="rf-logo">MALI <span>▷</span></div>
        <div class="rf-tit">${via}</div>
        <div class="rf-qtd"><small>QTD</small><b>${num(total)}</b></div>
      </div>
      <table class="rf-cab"><thead><tr><th>Facção</th><th>LOTE CUPOM</th><th>PRODUTO</th><th>Data de Envio</th><th>Previsão</th><th>QTD</th></tr></thead>
        <tbody><tr><td>${h(rem.faccao)}</td><td>${h(b.lote)}</td><td>${h(b.produto)}</td><td>${data(rem.data)}</td><td>${data(rem.previsao)}</td><td>${num(total)}</td></tr></tbody></table>
      <table class="rf-grade"><thead><tr><th class="e">COR.</th>${tams.map(t => `<th>${h(t)}</th>`).join('')}<th class="tg">Total geral</th></tr></thead>
        <tbody>${cores.map(c => `<tr><td class="e">${h(c)}</td>${tams.map(t => `<td>${q(c, t) ? num(q(c, t)) : '-'}</td>`).join('')}<td class="tg">${num(totCor(c))}</td></tr>`).join('')}</tbody>
        <tfoot><tr><td class="e">Total geral</td>${tams.map(t => `<td>${num(totTam(t))}</td>`).join('')}<td class="tg">${num(total)}</td></tr></tfoot></table>
      <table class="rf-av"><thead><tr>${av.map(([n]) => `<th>${n}</th>`).join('')}</tr></thead>
        <tbody><tr>${av.map(([, v]) => `<td>${vAv(v)}</td>`).join('')}</tr></tbody></table>
      ${rem.obs ? `<p class="rf-obs">Obs.: ${h(rem.obs)}</p>` : ''}
      <div class="rf-assin"><div>Responsável pelo envio</div><div>Facção — recebido em ___/___/____</div></div>
    </div>`;
  };

  imprimirHtml(`<div class="romaneio-facc">${[...blocos.values()].map(b => `<div class="rf-par">${folha(b, '1ª VIA - FACÇÃO')}<div class="rf-corte">✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -</div>${folha(b, '2ª VIA - MALI')}</div>`).join('')}</div>`);
}
