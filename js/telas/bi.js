// BI e Rastreabilidade: fluxo do período, onde está a produção agora, facções, gargalos e rastreio de lote (corte → expedição)
import { db } from '../app.js';
import { h, num, data, dataHora, chip, chamar, toast, cadastros } from '../util.js';

let aba = 'geral';
let periodo = '30';
let ini = null, fim = null;
let busca = '';

const hojeISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const diasAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const pct = (a, b) => (b > 0 ? `${num(100 * a / b, 0)}%` : '—');
const horas = (x) => (x == null ? '—' : x < 24 ? `${num(x, 1)} h` : `${num(x / 24, 1)} d`);

function intervalo() {
  if (periodo === 'mes') { const d = new Date(); return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, hojeISO()]; }
  if (periodo === 'livre') return [ini || diasAtras(30), fim || hojeISO()];
  return [diasAtras(Number(periodo) - 1), hojeISO()];
}

export async function render(el) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (q.get('lote')) { busca = q.get('lote'); aba = 'rastreio'; history.replaceState(null, '', '#/bi'); }
  const [a, b] = intervalo();
  el.innerHTML = `
    <div class="cab"><div><h1>BI e Rastreabilidade</h1><p>Da mesa de corte à expedição: o que passou por cada etapa, onde está cada peça agora e quanto tempo leva.</p></div></div>
    <div class="abas" id="bi-abas">${[['geral', '📊 Visão geral'], ['kanban', '🗂️ Kanban'], ['rastreio', '🔎 Rastrear lote'], ['faccoes', '🧵 Facções'], ['gargalos', '⏳ Gargalos']]
      .map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${t}</button>`).join('')}</div>
    ${aba === 'rastreio' || aba === 'kanban' ? '' : `<div class="filtros bi-filtros">
      <label class="campo">Período<select id="per">${[['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['mes', 'Mês atual'], ['livre', 'Escolher datas']]
        .map(([v, t]) => `<option value="${v}" ${periodo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${periodo === 'livre' ? `<label class="campo">De<input type="date" id="ini" value="${a}"></label><label class="campo">Até<input type="date" id="fim" value="${b}"></label>` : ''}
      <span class="muted peq" style="align-self:end;padding-bottom:10px">${data(a)} a ${data(b)}</span></div>`}
    <div id="bi-corpo"><div class="vazio"><div class="spinner" style="margin:auto"></div></div></div>`;
  el.querySelectorAll('[data-aba]').forEach(x => x.onclick = () => { aba = x.dataset.aba; render(el); });
  if (aba !== 'kanban' && kb.cheia) telaCheia(false, () => {});
  el.querySelector('#per')?.addEventListener('change', (e) => { periodo = e.target.value; render(el); });
  el.querySelector('#ini')?.addEventListener('change', (e) => { ini = e.target.value; render(el); });
  el.querySelector('#fim')?.addEventListener('change', (e) => { fim = e.target.value; render(el); });
  const corpo = el.querySelector('#bi-corpo');
  if (aba === 'rastreio') return rastreio(corpo, el);
  if (aba === 'kanban') return kanban(corpo, el);
  const r = await chamar(db, 'bi_resumo', { p_ini: a, p_fim: b });
  if (!r) { corpo.innerHTML = '<div class="card vazio">Não foi possível carregar o BI.</div>'; return; }
  if (aba === 'geral') geral(corpo, r);
  if (aba === 'faccoes') faccoes(corpo, r);
  if (aba === 'gargalos') gargalos(corpo, r, el);
}

// ---------- Visão geral ----------
function geral(el, r) {
  const f = r.fluxo, w = r.wip;
  const kpi = (rot, val, sub = '') => `<div class="kpi"><div class="rot">${h(rot)}</div><div class="val">${val}</div>${sub ? `<div class="peq muted">${sub}</div>` : ''}</div>`;
  const wip = [
    ['Aguardando envio', w.aguardando_envio, '#/lotes'],
    ['Em facção', w.em_faccao, '#/faccao', w.em_faccao_atrasado ? `${num(w.em_faccao_atrasado)} com prazo vencido` : ''],
    ['Em conserto', w.em_conserto, '#/consertos'],
    ['Inspeção', w.inspecao, '#/inspecao'],
    ['Estamparia — aguardando OP', w.estamparia_sem_op, '#/estamparia'],
    ['Estamparia — em OP', w.estamparia_em_op, '#/estamparia'],
    ['Revisão e Embalagem', w.revisao, '#/finalizacao'],
    ['Estoque (pronto)', w.estoque, '#/estoque'],
  ];
  const maxW = Math.max(1, ...wip.map(x => x[1]));
  el.innerHTML = `
    <h2 class="bi-tit">Fluxo do período</h2>
    <div class="grade g4 bi-kpis">
      ${kpi('Cortado', num(f.cortado), `${num(f.cortes)} corte${f.cortes === 1 ? '' : 's'}`)}
      ${kpi('Enviado às facções', num(f.enviado))}
      ${kpi('Retornado das facções', num(f.retornado), f.defeito_retorno ? `${num(f.defeito_retorno)} com defeito (${pct(f.defeito_retorno, f.retornado + f.defeito_retorno)})` : 'sem defeito registrado')}
      ${kpi('Aprovado na inspeção', num(f.aprovado_inspecao), f.inspecionado ? `${pct(f.aprovado_inspecao, f.inspecionado)} de ${num(f.inspecionado)} inspecionadas` : '')}
      ${kpi('Estampado', num(f.estampado))}
      ${kpi('Revisado e embalado', num(f.revisado))}
      ${kpi('Entrou no estoque', num(f.entrada_estoque))}
      ${kpi('Expedido', num(f.expedido), f.perdas ? `perdas no período: ${num(f.perdas)}` : '')}
    </div>

    <div class="grade g2" style="margin-top:16px">
      <div class="card"><div class="linha1"><h2>Onde está a produção agora</h2><span class="muted peq">peças</span></div>
        <div class="bi-barras">${wip.map(([rot, v, link, nota]) => `<a class="bi-barra" href="${link}" title="${h(rot)}: ${num(v)} peças">
          <span class="rot">${h(rot)}${nota ? ` <span class="chip erro">${h(nota)}</span>` : ''}</span>
          <span class="trilho"><span class="preench" style="width:${Math.max(v ? 1.5 : 0, 100 * v / maxW)}%"></span></span><b>${num(v)}</b></a>`).join('')}</div>
        <p class="muted peq" style="margin:10px 0 0">Clique numa linha para abrir a tela da etapa.</p></div>
      <div class="card"><div class="linha1"><h2>Movimento por dia</h2><span class="muted peq">peças/dia</span></div>
        ${colunas('Cortado', r.diario, 'cortado')}${colunas('Enviado às facções', r.diario, 'enviado')}${colunas('Retornado das facções', r.diario, 'retornado')}</div>
    </div>

    <div class="grade g2" style="margin-top:16px">
      <div class="card"><h2>Etapas internas no período</h2>
        <div class="tabela-wrap"><table><thead><tr><th>Etapa</th><th class="n">Peças</th><th class="n">Aprovadas</th><th class="n">Conserto</th><th class="n">Perda</th><th class="n" title="Da chegada na etapa até o início">Espera média</th><th class="n" title="Do início até a conclusão">Execução média</th></tr></thead>
        <tbody>${r.etapas.map(e => `<tr><td class="forte">${h(e.etapa)}</td><td class="n">${num(e.qtd)}</td><td class="n">${num(e.aprovada)} <span class="muted peq">${pct(e.aprovada, e.qtd)}</span></td>
          <td class="n">${num(e.conserto)}</td><td class="n">${num(e.perda)}</td><td class="n">${horas(e.horas_fila)}</td><td class="n">${horas(e.horas_execucao)}</td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Nenhuma etapa concluída no período.</td></tr>'}</tbody></table></div>
        <p class="muted peq" style="margin:8px 0 0">Etapas encerradas na implantação do app (03/12) ficam fora destes tempos.</p></div>
      <div class="card"><h2>Produtos no período</h2>
        <div class="tabela-wrap" style="max-height:360px"><table><thead><tr><th>Produto</th><th class="n">Cortado</th><th class="n">Retornado</th><th class="n">Defeito</th></tr></thead>
        <tbody>${r.produtos.map(p => `<tr><td>${p.codigo ? `<span class="muted peq">${h(p.codigo)}</span> ` : ''}${h(p.produto)}</td><td class="n">${num(p.cortado)}</td><td class="n">${num(p.retornado)}</td>
          <td class="n">${p.defeito ? `${num(p.defeito)} <span class="muted peq">${pct(p.defeito, p.retornado + p.defeito)}</span>` : '—'}</td></tr>`).join('') || '<tr><td colspan="4" class="vazio">Sem movimento no período.</td></tr>'}</tbody></table></div></div>
    </div>`;
}

// Colunas diárias de uma série (uma cor; valor no hover)
function colunas(titulo, dias, k) {
  const max = Math.max(1, ...dias.map(d => d[k]));
  const tot = dias.reduce((s, d) => s + d[k], 0);
  const passo = Math.ceil(dias.length / 6);
  return `<div class="bi-serie"><div class="bi-serie-cab"><span>${h(titulo)}</span><b>${num(tot)}</b></div>
    <div class="bi-cols">${dias.map(d => `<span class="col" data-tip="${data(d.dia)}: ${num(d[k])} peças"><span style="height:${d[k] ? Math.max(3, 100 * d[k] / max) : 0}%"></span></span>`).join('')}</div>
    <div class="bi-eixo">${dias.map((d, i) => `<span>${i % passo === 0 ? data(d.dia).slice(0, 5) : ''}</span>`).join('')}</div></div>`;
}

// ---------- Facções ----------
function faccoes(el, r) {
  const fs = r.faccoes, max = Math.max(1, ...fs.map(f => f.em_aberto));
  el.innerHTML = `<div class="card"><div class="linha1"><h2>Desempenho por facção</h2><button class="btn peq" id="csv">⬇ Exportar CSV</button></div>
    <p class="muted peq" style="margin-top:-4px">Enviado e retornado no período escolhido. “Em aberto” e “atrasado” são a situação de agora. Lead time = dias entre o envio e o retorno, ponderado pelas peças.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Facção</th><th class="n">Enviado</th><th class="n">Retornado</th><th class="n">Defeito</th><th class="n">Lead time</th><th class="n">No prazo</th><th style="min-width:200px">Em aberto agora</th><th class="n">Atrasado</th></tr></thead>
    <tbody>${fs.map(f => `<tr><td class="forte">${h(f.faccao)}${f.interna ? ` ${chip('interna', 'info')}` : ''}</td><td class="n">${num(f.enviado)}</td><td class="n">${num(f.retornado)}</td>
      <td class="n">${f.defeito ? `${num(f.defeito)} <span class="muted peq">${pct(f.defeito, f.retornado + f.defeito)}</span>` : '—'}</td>
      <td class="n">${f.lead_dias == null ? '—' : `${num(f.lead_dias, 1)} d`}</td>
      <td class="n">${f.pontual_pct == null ? '—' : chip(`${f.pontual_pct}%`, f.pontual_pct >= 90 ? 'ok' : f.pontual_pct >= 70 ? 'alerta' : 'erro')}</td>
      <td><span class="bi-mini"><span class="trilho"><span class="preench" style="width:${f.em_aberto ? Math.max(2, 100 * f.em_aberto / max) : 0}%"></span></span><b>${num(f.em_aberto)}</b></span></td>
      <td class="n">${f.atrasado ? chip(num(f.atrasado), 'erro') : '—'}</td></tr>`).join('') || '<tr><td colspan="8" class="vazio">Sem movimento de facção no período.</td></tr>'}</tbody></table></div></div>`;
  el.querySelector('#csv').onclick = () => baixarCsv('faccoes', ['Facção', 'Interna', 'Enviado', 'Retornado', 'Defeito', 'Lead time (dias)', 'No prazo (%)', 'Em aberto', 'Atrasado'],
    fs.map(f => [f.faccao, f.interna ? 'sim' : 'não', f.enviado, f.retornado, f.defeito, f.lead_dias ?? '', f.pontual_pct ?? '', f.em_aberto, f.atrasado]));
}

// ---------- Gargalos ----------
function gargalos(el, r, raiz) {
  const ps = r.parados;
  const porLocal = {};
  ps.forEach(p => { porLocal[p.onde] = (porLocal[p.onde] || 0) + p.qtd; });
  el.innerHTML = `<div class="card"><div class="linha1"><h2>Peças paradas há mais tempo</h2><button class="btn peq" id="csv">⬇ Exportar CSV</button></div>
    <p class="muted peq" style="margin-top:-4px">Os 40 itens abertos mais antigos (facção, etapas internas e cortes aguardando envio dos últimos 120 dias). Clique no sublote para ver o histórico completo.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Onde está</th><th>Sublote</th><th>Produto</th><th class="n">Peças</th><th>Desde</th><th class="n">Dias parado</th><th>Prazo</th></tr></thead>
    <tbody>${ps.map(p => `<tr><td>${h(p.onde)}</td><td><a href="#" data-lote="${h(p.sublote)}" class="forte">${h(p.sublote)}</a></td><td>${h(p.produto)} <span class="muted peq">${h(p.cor)} · ${h(p.tamanho)}</span></td>
      <td class="n">${num(p.qtd)}</td><td>${data(p.desde)}</td><td class="n">${chip(String(p.dias), p.dias > 15 ? 'erro' : p.dias > 7 ? 'alerta' : '')}</td>
      <td>${p.previsao ? `${data(p.previsao)}${p.atraso ? ` ${chip(`${p.atraso}d atraso`, 'erro')}` : ''}` : '—'}</td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Nada parado. 🎉</td></tr>'}</tbody></table></div></div>`;
  el.querySelectorAll('[data-lote]').forEach(a => a.onclick = (e) => { e.preventDefault(); busca = a.dataset.lote; aba = 'rastreio'; render(raiz); });
  el.querySelector('#csv').onclick = () => baixarCsv('gargalos', ['Onde está', 'Sublote', 'Produto', 'Cor', 'Tamanho', 'Peças', 'Desde', 'Dias parado', 'Previsão', 'Dias de atraso'],
    ps.map(p => [p.onde, p.sublote, p.produto, p.cor, p.tamanho, p.qtd, data(p.desde), p.dias, p.previsao ? data(p.previsao) : '', p.atraso ?? '']));
}

// ---------- Rastreio ----------
const ICONE = { CORTE: '✂️', ENVIO: '📦', RETORNO: '↩️', CONSERTO: '🛠️', 'INSPEÇÃO': '🔍', ESTAMPARIA: '🎨', 'FINALIZAÇÃO': '🪡', ESTOQUE: '🏬' };

async function rastreio(el, raiz) {
  el.innerHTML = `<div class="card"><form id="f-ras" class="bi-busca" autocomplete="off">
      <label class="campo" style="flex:1;margin:0">Lote, sublote ou produto<input id="q" value="${h(busca)}" placeholder="Ex.: 12-11 2026  ·  12-11 2026.21  ·  TOP CAROL" autofocus></label>
      <button class="btn acento" type="submit">Rastrear</button></form><div id="sugestoes"></div></div>
    <div id="ras"></div>`;
  const inp = el.querySelector('#q'), sug = el.querySelector('#sugestoes');
  let t = null;
  const sugerir = async () => {
    const v = inp.value.trim();
    if (v.length < 2) { sug.innerHTML = ''; return; }
    const lista = await chamar(db, 'rastreio_busca', { p_texto: v });
    if (!lista || inp.value.trim() !== v || document.activeElement !== inp) return;
    sug.innerHTML = lista.length ? `<div class="bi-sug">${lista.map(x => `<button type="button" data-l="${h(x.lote)}"><b>${h(x.lote)}</b> ${h(x.produto)} <span class="muted peq">${data(x.data)} · ${num(x.pecas || 0)} pç</span></button>`).join('')}</div>` : '';
    sug.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { inp.value = b.dataset.l; buscar(); });
  };
  inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(sugerir, 250); });
  const buscar = async () => {
    clearTimeout(t); busca = inp.value.trim(); sug.innerHTML = '';
    if (!busca) return;
    const r = await chamar(db, 'rastreio', { p_busca: busca });
    const alvo = el.querySelector('#ras');
    if (!r) { alvo.innerHTML = `<div class="card vazio">Nada encontrado para “${h(busca)}”. Digite o lote (ex.: 12-11 2026) ou o sublote (ex.: 12-11 2026.21) e escolha uma sugestão.</div>`; await sugerir(); return; }
    mostrarRastreio(alvo, r);
  };
  el.querySelector('#f-ras').onsubmit = (e) => { e.preventDefault(); buscar(); };
  if (busca) buscar();
}

function mostrarRastreio(el, r) {
  const subs = r.sublotes || [], evs = r.eventos || [];
  const soma = (k) => subs.reduce((s, x) => s + (Number(x[k]) || 0), 0);
  const emEtapa = subs.reduce((s, x) => s + Object.values(x.em_etapa || {}).reduce((a, b) => a + b, 0), 0);
  const cortada = soma('cortada');
  const passos = [
    ['Cortado', cortada], ['Enviado', soma('enviada')], ['Retornado', soma('retornada')],
    ['Entrou no estoque', soma('estoque')],
  ];
  const agora = [
    ['Aguardando envio', soma('aguardando_envio')], ['Na facção', soma('em_faccao')], ['Em conserto', soma('em_conserto')],
    ['Em etapa interna', emEtapa], ['No estoque', soma('estoque')], ['Perdas', soma('perdas')],
  ];
  const posicao = (x) => {
    const p = [];
    if (x.aguardando_envio) p.push(`${num(x.aguardando_envio)} aguardando envio`);
    if (x.em_faccao) p.push(`${num(x.em_faccao)} na facção`);
    if (x.em_conserto) p.push(`${num(x.em_conserto)} em conserto`);
    Object.entries(x.em_etapa || {}).forEach(([k, v]) => p.push(`${num(v)} em ${k.toLowerCase()}`));
    if (x.estoque) p.push(`${num(x.estoque)} no estoque`);
    return p.join(' · ') || 'concluído';
  };
  el.innerHTML = `
    ${(r.cortes || []).map(c => `<div class="card bi-corte"><div><div class="muted peq">LOTE</div><h2 style="margin:0">${h(c.lote)}</h2></div>
      <div><div class="muted peq">PRODUTO</div><b>${c.codigo ? h(c.codigo) + ' — ' : ''}${h(c.produto)}</b></div>
      <div><div class="muted peq">CORTE</div><b>${dataHora(c.cortado_em || c.data)}</b> ${chip(c.status, c.status === 'Cortado' ? 'ok' : '')}</div>
      <div><div class="muted peq">DESTINO</div><b>${h(c.destino || '—')}</b></div>
      ${c.pedido ? `<div><div class="muted peq">PEDIDO</div><b>Nº ${c.pedido}</b> <span class="muted">${h(c.cliente || '')}</span></div>` : ''}</div>`).join('')}
    <div class="grade g2" style="margin-top:14px">
      <div class="card"><h2>Caminho das peças</h2>
        <div class="bi-barras">${passos.map(([rot, v]) => `<div class="bi-barra"><span class="rot">${rot}</span><span class="trilho"><span class="preench" style="width:${cortada ? Math.max(v ? 1.5 : 0, 100 * v / cortada) : 0}%"></span></span><b>${num(v)}</b></div>`).join('')}</div>
        <h2 style="margin-top:16px">Onde está agora</h2>
        <div class="bi-agora">${agora.map(([rot, v]) => `<div class="${v ? '' : 'zero'}"><span>${rot}</span><b>${num(v)}</b></div>`).join('')}</div>
        ${soma('defeito') ? `<p class="peq" style="margin:10px 0 0">${chip(`${num(soma('defeito'))} peças voltaram com defeito`, 'alerta')}</p>` : ''}</div>
      <div class="card"><h2>Linha do tempo</h2>
        <ol class="bi-tempo">${evs.map(e => `<li class="t-${h(e.tipo.toLowerCase())}"><span class="ic">${ICONE[e.tipo] || '•'}</span>
          <div><div class="quando">${dataHora(e.quando)}</div><div class="forte">${h(e.titulo)}${e.qtd != null ? ` — ${num(e.qtd)} pç` : ''}</div>
          ${e.detalhe ? `<div class="muted peq">${h(e.detalhe)}</div>` : ''}${e.sublotes > 1 ? `<div class="muted peq">${e.sublotes} sublotes</div>` : ''}</div></li>`).join('') || '<li class="vazio">Sem eventos.</li>'}</ol></div>
    </div>
    <div class="card" style="margin-top:14px"><div class="linha1"><h2>Sublotes</h2><button class="btn peq" id="csv">⬇ Exportar CSV</button></div>
      <div class="tabela-wrap"><table><thead><tr><th>Sublote</th><th>Cor</th><th>Tam.</th><th class="n">Cortada</th><th class="n">Enviada</th><th class="n">Retornada</th><th class="n">Defeito</th><th>Facção</th><th>Onde está agora</th></tr></thead>
      <tbody>${subs.map(x => `<tr><td class="forte">${h(x.codigo)}</td><td>${h(x.cor)}</td><td>${h(x.tamanho)}</td><td class="n">${num(x.cortada)}</td><td class="n">${num(x.enviada)}</td>
        <td class="n">${num(x.retornada)}</td><td class="n">${x.defeito ? num(x.defeito) : '—'}</td><td>${h(x.faccoes || '—')}</td><td class="peq">${h(posicao(x))}</td></tr>`).join('')}</tbody></table></div></div>`;
  el.querySelector('#csv').onclick = () => baixarCsv(`rastreio-${(r.cortes?.[0]?.lote || 'lote').replace(/\s+/g, '_')}`,
    ['Sublote', 'Cor', 'Tamanho', 'Cortada', 'Enviada', 'Retornada', 'Defeito', 'Facção', 'Onde está agora'],
    subs.map(x => [x.codigo, x.cor, x.tamanho, x.cortada, x.enviada, x.retornada, x.defeito, x.faccoes || '', posicao(x)]));
}

function baixarCsv(nome, cab, linhas) {
  const esc = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const txt = '﻿' + [cab, ...linhas].map(l => l.map(esc).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  a.download = `${nome}-${hojeISO()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Arquivo gerado.', 'ok');
}

// ---------- Kanban ----------
// Uma coluna por etapa; cartões por produto/cor (planejamento) ou por lote (o que está onde)
const COLUNAS = [
  ['PROGRAMADO', 'Corte programado', '✂️'], ['AGUARDANDO_ENVIO', 'Aguardando envio', '📦'], ['FACCAO', 'Na facção', '🧵'],
  ['CONSERTO', 'Em conserto', '🛠️'], ['INSPECAO', 'Inspeção', '🔍'], ['ESTAMPARIA', 'Estamparia', '🎨'],
  ['REVISAO', 'Revisão e Embalagem', '🪡'], ['ESTOQUE', 'Estoque', '🏬'],
];
const EM_PROCESSO = ['AGUARDANDO_ENVIO', 'FACCAO', 'CONSERTO', 'INSPECAO', 'ESTAMPARIA', 'REVISAO'];
const kb = { cheia: false, timer: null, ouvintes: false, re: null, modo: 'produto', fac: '', prod: '', cor: '', idade: '', q: '', porCor: true, dados: null, em: 0 };

async function kanban(el, raiz) {
  if (!kb.dados || Date.now() - kb.em > 60000) {
    el.innerHTML = '<div class="vazio"><div class="spinner" style="margin:auto"></div></div>';
    const [cad, linhas] = await Promise.all([cadastros(db), chamar(db, 'bi_kanban', {})]);
    if (!linhas) { el.innerHTML = '<div class="card vazio">Não foi possível carregar o Kanban.</div>'; return; }
    const P = new Map(cad.produtos.map(x => [x.id, x])), C = new Map(cad.cores.map(x => [x.id, x])), T = new Map(cad.tamanhos.map(x => [x.id, x])), F = new Map(cad.faccoes.map(x => [x.id, x]));
    const hoje = hojeISO();
    kb.dados = linhas.map(([st, lote, sub, p, c, t, f, qtd, desde, prev, op]) => ({
      st, lote, sub, qtd, desde, prev, op, produto_id: p, cor_id: c, fac_id: f,
      produto: P.get(p)?.nome || '?', codigo: P.get(p)?.codigo || '', cor: C.get(c)?.nome || '?', tam: T.get(t)?.nome || '?', tamOrd: T.get(t)?.ordem ?? 99,
      faccao: f ? (F.get(f)?.nome || '?') : '', dias: desde ? Math.round((new Date(hoje) - new Date(desde)) / 86400000) : 0,
      atrasado: !!(prev && prev < hoje && (st === 'FACCAO' || st === 'ESTAMPARIA')),
    }));
    kb.em = Date.now();
  }
  const D = kb.dados;
  const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const facs = uniq(D.map(x => x.faccao)), prods = uniq(D.map(x => x.produto)), cores = uniq(D.filter(x => !kb.prod || x.produto === kb.prod).map(x => x.cor));
  const q = kb.q.trim().toUpperCase();
  const F = D.filter(x => (!kb.fac || x.faccao === kb.fac) && (!kb.prod || x.produto === kb.prod) && (!kb.cor || x.cor === kb.cor)
    && (!kb.idade || x.st === 'ESTOQUE' || x.dias <= Number(kb.idade))
    && (!q || `${x.lote || ''} ${x.sub || ''} ${x.produto} ${x.codigo} ${x.cor} ${x.faccao}`.toUpperCase().includes(q)));
  const tot = (st) => F.filter(x => x.st === st).reduce((s, x) => s + x.qtd, 0);
  const sel = (id, rot, val, opcoes, todos = 'Todos') => `<label class="campo">${rot}<select id="${id}"><option value="">${todos}</option>${opcoes.map(o => `<option ${o === val ? 'selected' : ''}>${h(o)}</option>`).join('')}</select></label>`;
  el.innerHTML = `
    <div class="kb-topo">
      <div class="abas kb-modo">${[['produto', 'Por produto'], ['lote', 'Por lote'], ['matriz', 'Tabela por produto']].map(([k, t]) => `<button data-modo="${k}" class="${kb.modo === k ? 'ativo' : ''}">${t}</button>`).join('')}</div>
      <div class="kb-resumo"><span>Em processo <b>${num(EM_PROCESSO.reduce((s, st) => s + tot(st), 0))}</b></span><span>Na rua (facção + conserto) <b>${num(tot('FACCAO') + tot('CONSERTO'))}</b></span><span>Estoque <b>${num(tot('ESTOQUE'))}</b></span>
        <button class="btn peq" id="kb-atualizar" title="Recarregar">↻</button>
        <button class="btn peq ${kb.cheia ? 'acento' : ''}" id="kb-cheia" title="${kb.cheia ? 'Sair da tela cheia (Esc)' : 'Tela cheia — bom para TV; atualiza sozinho a cada 2 min'}">${kb.cheia ? '✕ Sair da tela cheia' : '⛶ Tela cheia'}</button></div>
    </div>
    <div class="filtros kb-filtros">
      <label class="campo kb-q">Buscar<input id="kb-q" value="${h(kb.q)}" placeholder="Lote, sublote, produto, cor, facção…"></label>
      ${sel('kb-fac', 'Facção', kb.fac, facs, 'Todas')}${sel('kb-prod', 'Produto', kb.prod, prods)}${sel('kb-cor', 'Cor', kb.cor, cores, 'Todas')}
      <label class="campo">Idade<select id="kb-idade">${[['', 'Tudo'], ['30', 'Até 30 dias'], ['60', 'Até 60 dias'], ['90', 'Até 90 dias'], ['180', 'Até 180 dias']].map(([v, t]) => `<option value="${v}" ${kb.idade === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${kb.modo !== 'lote' ? `<label class="peq kb-chk"><input type="checkbox" id="kb-porcor" ${kb.porCor ? 'checked' : ''}> separar por cor</label>` : ''}
      ${kb.fac || kb.prod || kb.cor || kb.idade || kb.q ? '<button class="btn peq" id="kb-limpar">Limpar filtros</button>' : ''}
    </div>
    ${kb.fac ? '<p class="muted peq" style="margin:-4px 0 8px">Com facção escolhida aparecem só as peças ligadas a ela (na facção, em conserto e nas etapas depois do retorno dela).</p>' : ''}
    <div id="kb-corpo"></div>`;
  const corpo = el.querySelector('#kb-corpo');
  if (kb.modo === 'matriz') matriz(corpo, F); else quadro(corpo, F, raiz);
  const re = () => kanban(el, raiz);
  el.querySelectorAll('[data-modo]').forEach(b => b.onclick = () => { kb.modo = b.dataset.modo; re(); });
  const liga = (id, k, f = (v) => v) => el.querySelector('#' + id)?.addEventListener('change', (e) => { kb[k] = f(e.target.value, e.target); if (k === 'prod') kb.cor = ''; re(); });
  liga('kb-fac', 'fac'); liga('kb-prod', 'prod'); liga('kb-cor', 'cor'); liga('kb-idade', 'idade'); liga('kb-porcor', 'porCor', (_, t) => t.checked);
  let tq = null; el.querySelector('#kb-q').addEventListener('input', (e) => { clearTimeout(tq); tq = setTimeout(() => { kb.q = e.target.value; re(); setTimeout(() => { const i = el.querySelector('#kb-q'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 0); }, 300); });
  el.querySelector('#kb-limpar')?.addEventListener('click', () => { Object.assign(kb, { fac: '', prod: '', cor: '', idade: '', q: '' }); re(); });
  el.querySelector('#kb-atualizar').onclick = () => { kb.dados = null; re(); };
  el.querySelector('#kb-cheia').onclick = () => telaCheia(!kb.cheia, re);
  if (kb.cheia) document.getElementById('kb-hora')?.remove(), el.querySelector('.kb-resumo').insertAdjacentHTML('afterbegin', `<span id="kb-hora" class="muted">atualizado ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>`);
}

// Tela cheia: esconde menu e cabeçalhos, usa a tela inteira (Fullscreen do navegador) e atualiza sozinho a cada 2 minutos
function telaCheia(ligar, re) {
  kb.cheia = ligar;
  document.body.classList.toggle('kb-cheia', ligar);
  clearInterval(kb.timer); kb.timer = null;
  if (ligar) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    kb.timer = setInterval(() => { if (location.hash.startsWith('#/bi') && aba === 'kanban') { kb.dados = null; re(); } }, 120000);
    if (!kb.ouvintes) {
      kb.ouvintes = true;
      document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && kb.cheia) telaCheia(false, kb.re); });
      window.addEventListener('hashchange', () => { if (kb.cheia && !location.hash.startsWith('#/bi')) telaCheia(false, () => {}); });
    }
  } else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  kb.re = re;
  re();
}

// Barra de rolagem espelhada em cima do quadro + arrastar o quadro para os lados com o mouse
function ligarRolagem(el) {
  const q = el.querySelector('.kb-quadro'), topo = el.querySelector('.kb-rolagem-topo');
  const barra = el.querySelector('.kb-rolagem');
  const ajusta = () => { topo.firstElementChild.style.width = q.scrollWidth + 'px'; barra.style.display = q.scrollWidth > q.clientWidth + 2 ? '' : 'none'; };
  barra.querySelectorAll('[data-rolar]').forEach(b => b.onclick = () => q.scrollBy({ left: Number(b.dataset.rolar) * (q.querySelector('.kb-col')?.offsetWidth + 12 || 300), behavior: 'smooth' }));
  ajusta(); new ResizeObserver(ajusta).observe(q);
  let sync = false;
  topo.onscroll = () => { if (sync) { sync = false; return; } sync = true; q.scrollLeft = topo.scrollLeft; };
  q.onscroll = () => { if (sync) { sync = false; return; } sync = true; topo.scrollLeft = q.scrollLeft; };
  if (kb.scroll) q.scrollLeft = topo.scrollLeft = kb.scroll;
  q.addEventListener('scroll', () => { kb.scroll = q.scrollLeft; });
  q.addEventListener('mousedown', (e) => { if (e.button !== 0) return; kb.drag = { q, x0: e.pageX, s0: q.scrollLeft }; kb.arrastou = false; });
  if (!kb.dragOuvinte) {
    kb.dragOuvinte = true;
    window.addEventListener('mousemove', (e) => { const d = kb.drag; if (!d) return; const dx = e.pageX - d.x0; if (Math.abs(dx) > 6) { kb.arrastou = true; d.q.classList.add('arrastando'); d.q.scrollLeft = d.s0 - dx; } });
    window.addEventListener('mouseup', () => { const d = kb.drag; if (!d) return; kb.drag = null; d.q.classList.remove('arrastando'); setTimeout(() => { kb.arrastou = false; }, 0); });
  }
}

// agrupa itens por chave, somando grade por tamanho, lotes, facções, idade e atraso
function agrupar(itens, chave) {
  const g = new Map();
  for (const x of itens) {
    const k = chave(x);
    let c = g.get(k);
    if (!c) { c = { k, x, qtd: 0, grade: new Map(), lotes: new Map(), facs: new Map(), cores: new Map(), dias: 0, atraso: 0, ops: new Set() }; g.set(k, c); }
    c.qtd += x.qtd; c.dias = Math.max(c.dias, x.dias); if (x.atrasado) c.atraso += x.qtd; if (x.op) c.ops.add(x.op);
    c.grade.set(x.tam, { q: (c.grade.get(x.tam)?.q || 0) + x.qtd, o: x.tamOrd });
    if (x.lote) c.lotes.set(x.lote, (c.lotes.get(x.lote) || 0) + x.qtd);
    if (x.faccao) c.facs.set(x.faccao, (c.facs.get(x.faccao) || 0) + x.qtd);
    c.cores.set(x.cor, (c.cores.get(x.cor) || 0) + x.qtd);
  }
  return [...g.values()];
}
const gradeTxt = (c) => [...c.grade.entries()].sort((a, b) => a[1].o - b[1].o).map(([t, v]) => `<span><i>${h(t)}</i>${num(v.q)}</span>`).join('');
const topo = (m, n = 3) => [...m.entries()].sort((a, b) => b[1] - a[1]);

function quadro(el, F, raiz) {
  const porLote = kb.modo === 'lote';
  const chave = porLote ? (x) => `${x.lote || 'Estoque'}|${x.produto}${x.st === 'ESTOQUE' && kb.porCor ? '|' + x.cor : ''}`
    : (x) => kb.porCor ? `${x.produto}|${x.cor}` : x.produto;
  el.innerHTML = `<div class="kb-rolagem"><button class="btn peq" data-rolar="-1" title="Colunas à esquerda">◀</button><div class="kb-rolagem-topo" title="Role para os lados"><div></div></div><button class="btn peq" data-rolar="1" title="Colunas à direita">▶</button></div><div class="kb-quadro">${COLUNAS.map(([st, nome, ic]) => {
    const itens = F.filter(x => x.st === st);
    const cards = agrupar(itens, chave).sort(porLote && st !== 'ESTOQUE' ? (a, b) => b.dias - a.dias : (a, b) => b.qtd - a.qtd);
    const total = itens.reduce((s, x) => s + x.qtd, 0);
    const LIM = 120;
    return `<section class="kb-col kb-${st.toLowerCase()}"><header><span>${ic} ${h(nome)}</span><b>${num(total)}</b><small>${cards.length} ${porLote && st !== 'ESTOQUE' ? 'lote' : 'cartõe'}${cards.length === 1 ? (porLote && st !== 'ESTOQUE' ? '' : 'o') : 's'}</small></header>
      <div class="kb-cards">${cards.slice(0, LIM).map(c => cartao(c, st, porLote)).join('') || '<div class="kb-vazio">—</div>'}
      ${cards.length > LIM ? `<div class="kb-vazio">+ ${cards.length - LIM} cartões (use os filtros)</div>` : ''}</div></section>`;
  }).join('')}</div>`;
  ligarRolagem(el);
  el.querySelectorAll('[data-lote]').forEach(a => a.onclick = () => { if (kb.arrastou) return; busca = a.dataset.lote; aba = 'rastreio'; render(raiz); });
  el.querySelectorAll('[data-prod]').forEach(a => a.onclick = () => { if (kb.arrastou) return; kb.prod = a.dataset.prod; kb.cor = a.dataset.cor || ''; kb.modo = 'lote'; render(raiz); });
}

function cartao(c, st, porLote) {
  const x = c.x;
  const facs = topo(c.facs), lotes = topo(c.lotes), cores = topo(c.cores);
  const idade = st === 'ESTOQUE' ? '' : `<span class="kb-dias ${c.dias > 15 ? 'erro' : c.dias > 7 ? 'alerta' : ''}" title="Item mais antigo do cartão">${c.dias}d</span>`;
  if (porLote && st !== 'ESTOQUE') {
    return `<article class="kb-card" data-lote="${h(x.lote)}" title="Abrir rastreio do lote">
      <div class="kb-l1"><b>${h(x.lote)}</b>${idade}</div>
      <div class="kb-prod">${x.codigo ? `<span class="muted">${h(x.codigo)}</span> ` : ''}${h(x.produto)}</div>
      <div class="kb-qtd">${num(c.qtd)} <small>pç</small></div>
      <div class="kb-cores">${cores.slice(0, 4).map(([n, q]) => `<span>${h(n)} <i>${num(q)}</i></span>`).join('')}${cores.length > 4 ? `<span>+${cores.length - 4}</span>` : ''}</div>
      <div class="kb-grade">${gradeTxt(c)}</div>
      ${facs.length ? `<div class="kb-fac">🧵 ${facs.map(([n]) => h(n)).join(', ')}</div>` : ''}
      ${c.ops.size ? `<div class="kb-fac">OP ${[...c.ops].join(', ')}</div>` : ''}
      ${c.atraso ? `<div>${chip(`${num(c.atraso)} pç com prazo vencido`, 'erro')}</div>` : ''}</article>`;
  }
  return `<article class="kb-card" ${st !== 'ESTOQUE' ? `data-prod="${h(x.produto)}" ${kb.porCor ? `data-cor="${h(x.cor)}"` : ''} title="Ver os lotes deste produto"` : ''}>
    <div class="kb-l1"><span class="kb-prod">${x.codigo ? `<span class="muted">${h(x.codigo)}</span> ` : ''}${h(x.produto)}</span>${idade}</div>
    ${kb.porCor || porLote ? `<div class="kb-cor">${h(x.cor)}</div>` : `<div class="kb-cores">${cores.slice(0, 4).map(([n, q]) => `<span>${h(n)} <i>${num(q)}</i></span>`).join('')}${cores.length > 4 ? `<span>+${cores.length - 4}</span>` : ''}</div>`}
    <div class="kb-qtd">${num(c.qtd)} <small>pç</small></div>
    <div class="kb-grade">${gradeTxt(c)}</div>
    ${lotes.length ? `<div class="kb-meta">${lotes.length} lote${lotes.length === 1 ? '' : 's'}${facs.length ? ` · ${facs.length} facç${facs.length === 1 ? 'ão' : 'ões'}` : ''}</div>` : ''}
    ${st === 'FACCAO' || st === 'CONSERTO' ? `<div class="kb-facs">${facs.slice(0, 3).map(([n, q]) => `<span>${h(n)} <i>${num(q)}</i></span>`).join('')}${facs.length > 3 ? `<span>+${facs.length - 3}</span>` : ''}</div>` : ''}
    ${c.atraso ? `<div>${chip(`${num(c.atraso)} pç com prazo vencido`, 'erro')}</div>` : ''}</article>`;
}

// Tabela produto (× cor) × etapa — para planejar estoque e produção
function matriz(el, F) {
  const chave = (x) => kb.porCor ? `${x.produto}|${x.cor}` : x.produto;
  const linhas = new Map();
  for (const x of F) {
    const k = chave(x);
    let l = linhas.get(k); if (!l) { l = { produto: x.produto, codigo: x.codigo, cor: kb.porCor ? x.cor : '', v: {} }; linhas.set(k, l); }
    l.v[x.st] = (l.v[x.st] || 0) + x.qtd;
  }
  const ls = [...linhas.values()].map(l => ({ ...l, proc: EM_PROCESSO.reduce((s, st) => s + (l.v[st] || 0), 0) }))
    .sort((a, b) => a.produto.localeCompare(b.produto, 'pt-BR') || a.cor.localeCompare(b.cor, 'pt-BR'));
  const soma = (st) => ls.reduce((s, l) => s + (l.v[st] || 0), 0);
  const cel = (v) => v ? num(v) : '<span class="muted">·</span>';
  el.innerHTML = `<div class="card"><div class="linha1"><h2>Produtos por etapa</h2><button class="btn peq" id="kb-csv">⬇ Exportar CSV</button></div>
    <p class="muted peq" style="margin-top:-4px">“Em processo” soma tudo que já foi cortado e ainda não chegou ao estoque. “Total” = em processo + estoque. Os filtros de cima valem aqui também.</p>
    <div class="tabela-wrap" style="max-height:70vh"><table class="kb-matriz"><thead><tr><th>Produto</th>${kb.porCor ? '<th>Cor</th>' : ''}${COLUNAS.map(([, n]) => `<th class="n">${h(n)}</th>`).join('')}<th class="n">Em processo</th><th class="n">Total</th></tr></thead>
    <tbody>${ls.map(l => `<tr><td>${l.codigo ? `<span class="muted peq">${h(l.codigo)}</span> ` : ''}${h(l.produto)}</td>${kb.porCor ? `<td>${h(l.cor)}</td>` : ''}
      ${COLUNAS.map(([st]) => `<td class="n">${cel(l.v[st])}</td>`).join('')}<td class="n forte">${cel(l.proc)}</td><td class="n forte">${cel(l.proc + (l.v.ESTOQUE || 0))}</td></tr>`).join('') || `<tr><td colspan="${COLUNAS.length + 4}" class="vazio">Nada com esses filtros.</td></tr>`}</tbody>
    <tfoot><tr class="grupo"><td ${kb.porCor ? 'colspan="2"' : ''}>Total</td>${COLUNAS.map(([st]) => `<td class="n">${num(soma(st))}</td>`).join('')}<td class="n">${num(EM_PROCESSO.reduce((s, st) => s + soma(st), 0))}</td><td class="n">${num(EM_PROCESSO.reduce((s, st) => s + soma(st), 0) + soma('ESTOQUE'))}</td></tr></tfoot></table></div></div>`;
  el.querySelector('#kb-csv').onclick = () => baixarCsv('produtos-por-etapa', ['Código', 'Produto', ...(kb.porCor ? ['Cor'] : []), ...COLUNAS.map(([, n]) => n), 'Em processo', 'Total'],
    ls.map(l => [l.codigo, l.produto, ...(kb.porCor ? [l.cor] : []), ...COLUNAS.map(([st]) => l.v[st] || 0), l.proc, l.proc + (l.v.ESTOQUE || 0)]));
}
