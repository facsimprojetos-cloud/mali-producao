// BI e Rastreabilidade: fluxo do período, onde está a produção agora, facções, gargalos e rastreio de lote (corte → expedição)
import { db } from '../app.js';
import { h, num, data, dataHora, chip, chamar, toast } from '../util.js';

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
    <div class="abas" id="bi-abas">${[['geral', '📊 Visão geral'], ['rastreio', '🔎 Rastrear lote'], ['faccoes', '🧵 Facções'], ['gargalos', '⏳ Gargalos']]
      .map(([k, t]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${t}</button>`).join('')}</div>
    ${aba === 'rastreio' ? '' : `<div class="filtros bi-filtros">
      <label class="campo">Período<select id="per">${[['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['mes', 'Mês atual'], ['livre', 'Escolher datas']]
        .map(([v, t]) => `<option value="${v}" ${periodo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      ${periodo === 'livre' ? `<label class="campo">De<input type="date" id="ini" value="${a}"></label><label class="campo">Até<input type="date" id="fim" value="${b}"></label>` : ''}
      <span class="muted peq" style="align-self:end;padding-bottom:10px">${data(a)} a ${data(b)}</span></div>`}
    <div id="bi-corpo"><div class="vazio"><div class="spinner" style="margin:auto"></div></div></div>`;
  el.querySelectorAll('[data-aba]').forEach(x => x.onclick = () => { aba = x.dataset.aba; render(el); });
  el.querySelector('#per')?.addEventListener('change', (e) => { periodo = e.target.value; render(el); });
  el.querySelector('#ini')?.addEventListener('change', (e) => { ini = e.target.value; render(el); });
  el.querySelector('#fim')?.addEventListener('change', (e) => { fim = e.target.value; render(el); });
  const corpo = el.querySelector('#bi-corpo');
  if (aba === 'rastreio') return rastreio(corpo, el);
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
