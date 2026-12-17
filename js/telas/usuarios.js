import { db, ctx, emailParaLogin } from '../app.js';
import { h, dataHora, chip, modal, ler, toast, msgErro, chamar } from '../util.js';

const PERFIS = [
  ['admin', 'Administrador (tudo)'], ['supervisor', 'Supervisor (estornar e excluir lançamentos)'], ['cadastros', 'Cadastros e ficha técnica'],
  ['comercial', 'Comercial (pedidos e clientes)'], ['corte', 'Corte'], ['faccao', 'Facção / envios / retornos / consertos'],
  ['producao', 'Produção interna (apontamentos)'], ['estamparia', 'Estamparia'], ['qualidade', 'Finalização e inspeção'],
  ['estoque', 'Estoque e expedição'], ['loja', 'Estoque da loja (bipe, inventário, entradas)'], ['financeiro', 'Financeiro (fechamento)'],
];

export async function render(el) {
  const [usuarios, pendentes] = await Promise.all([
    ler(db.from('usuarios').select('*').order('nome')),
    chamar(db, 'contas_pendentes', {}).then(r => r || []),
  ]);
  el.innerHTML = `
    <div class="cab"><div><h1>Usuários</h1><p>Crie o acesso em <b>+ Novo usuário</b> ou libere quem pediu acesso pelo app da MALI. Sem perfil, a pessoa só consulta.</p></div>
      <button class="btn acento" id="novo-usuario">+ Novo usuário</button></div>
    ${pendentes.length ? `<div class="card"><h2>Aguardando liberação</h2>
      <div class="tabela-wrap"><table><thead><tr><th>E-mail</th><th>Criada em</th><th></th></tr></thead>
      <tbody>${pendentes.map(p => `<tr><td>${h(emailParaLogin(p.email))}</td><td>${dataHora(p.criado_em)}</td><td><button class="btn pri peq" data-lib="${p.id}">Liberar</button> <button class="btn peq" data-rec="${p.id}">Remover</button></td></tr>`).join('')}</tbody></table></div></div>` : ''}
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Perfis</th><th>Status</th><th></th></tr></thead>
      <tbody>${usuarios.map(u => `<tr><td class="forte">${h(u.nome)}</td><td>${h(emailParaLogin(u.email))}</td><td>${u.perfis.map(p => chip(p, p === 'admin' ? 'acento' : 'info')).join(' ')}</td>
        <td>${u.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td><td><button class="btn peq" data-ed="${u.id}">Editar</button> <button class="btn peq" data-senha="${u.id}">Trocar senha</button></td></tr>`).join('')}</tbody></table></div>`;
  el.querySelectorAll('[data-lib]').forEach(b => b.onclick = () => form(null, pendentes.find(p => p.id === b.dataset.lib), () => render(el)));
  el.querySelectorAll('[data-rec]').forEach(b => b.onclick = async () => {
    if (!confirm('Remover este pedido de acesso? A pessoa não terá acesso à MALI.')) return;
    const { error } = await db.rpc('recusar_acesso', { p_id: b.dataset.rec });
    if (error) return toast(msgErro(error), 'erro');
    render(el);
  });
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(usuarios.find(u => u.id === b.dataset.ed), null, () => render(el)));
  el.querySelector('#novo-usuario').onclick = () => formNovo(() => render(el));
  el.querySelectorAll('[data-senha]').forEach(b => b.onclick = () => formSenha(usuarios.find(u => u.id === b.dataset.senha)));
}

async function funcaoUsuarios(corpo) {
  const { data, error } = await db.functions.invoke('mali-usuarios', { body: corpo });
  if (error) {
    let msg = error.message;
    try { const j = await error.context.json(); if (j?.error) msg = j.error; } catch { /* resposta sem corpo */ }
    toast(msg, 'erro'); return null;
  }
  if (data?.error) { toast(data.error, 'erro'); return null; }
  return data;
}

function formNovo(depois) {
  modal({
    titulo: 'Novo usuário',
    corpo: `<form id="fn" class="grade">
      <label class="campo">Nome<input name="nome" required></label>
      <label class="campo">Login<input name="email" required autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="ex.: corte, faccao, expedicao"><small>Pode ser só um nome de usuário (sem e-mail) ou um e-mail.</small></label>
      <label class="campo">Senha inicial<input name="senha" type="text" minlength="6" required autocomplete="new-password"><small>Mínimo 6 caracteres. A pessoa entra com o login e esta senha.</small></label>
      <div><b>Perfis</b>${PERFIS.map(([k, r]) => `<label style="display:block;margin:6px 0"><input type="checkbox" name="perfil" value="${k}"> ${r}</label>`).join('')}</div>
    </form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Criar usuário', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fn'); if (!f.reportValidity()) return false;
        const r = await funcaoUsuarios({ acao: 'criar', nome: f.nome.value.trim(), email: f.email.value.trim(), senha: f.senha.value,
          perfis: [...f.querySelectorAll('[name=perfil]:checked')].map(i => i.value) });
        if (!r) return false;
        toast(r.aviso || `Usuário criado. Login: ${emailParaLogin(r.email)}`, 'ok'); depois();
      }
    }]
  });
}

function formSenha(u) {
  modal({
    titulo: `Trocar senha de ${u.nome}`,
    corpo: `<form id="fs" class="grade"><label class="campo">Nova senha<input name="senha" type="text" minlength="6" required autocomplete="new-password"></label></form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar senha', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fs'); if (!f.reportValidity()) return false;
        if (!await funcaoUsuarios({ acao: 'senha', email: u.email, senha: f.senha.value })) return false;
        toast('Senha alterada.', 'ok');
      }
    }]
  });
}

function form(u, pend, depois) {
  const perfis = u?.perfis || [];
  modal({
    titulo: u ? `Editar ${u.nome}` : `Liberar ${emailParaLogin(pend.email)}`,
    corpo: `<form id="fu" class="grade">
      <label class="campo">Nome<input name="nome" value="${h(u?.nome || '')}" required></label>
      <div><b>Perfis</b>${PERFIS.map(([k, r]) => `<label style="display:block;margin:6px 0"><input type="checkbox" name="perfil" value="${k}" ${perfis.includes(k) ? 'checked' : ''}> ${r}</label>`).join('')}</div>
      ${u ? `<label><input type="checkbox" name="ativo" ${u.ativo ? 'checked' : ''}> Acesso ativo</label>` : ''}
    </form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fu'); if (!f.reportValidity()) return false;
        const sel = [...f.querySelectorAll('[name=perfil]:checked')].map(i => i.value);
        if (u && u.id === ctx.usuario.id && (!sel.includes('admin') || !f.ativo.checked)) { toast('Você não pode remover o seu próprio acesso de administrador.', 'erro'); return false; }
        if (!await chamar(db, 'salvar_usuario', { p_id: u ? u.id : pend.id, p_nome: f.nome.value.trim(), p_perfis: sel, p_ativo: u ? f.ativo.checked : true })) return false;
        toast('Usuário salvo.', 'ok'); depois();
      }
    }]
  });
}
