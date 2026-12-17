import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, SCHEMA, EMPRESA } from './config.js';
// Versão publicada: muda a cada atualização para o navegador não usar telas antigas do cache
const VERSAO = '202612171752'; // atualizar a cada publicação
import { h, toast } from './util.js';

export const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  db: { schema: SCHEMA },
  auth: { persistSession: true, autoRefreshToken: true }
});

export const ctx = { usuario: null, perfis: [], nome: '', email: '' };

export function tem(perfil) {
  return ctx.perfis.includes('admin') || ctx.perfis.includes(perfil);
}

// ---------- Menu / rotas ----------
const ROTAS = [
  { grupo: 'Início' },
  { hash: '#/painel', nome: 'Painel', ico: '📊', modulo: 'painel' },
  { hash: '#/pedidos', nome: 'Pedidos', ico: '🧾', modulo: 'pedidos', perfis: ['comercial'] },
  { grupo: 'Corte e distribuição' },
  { hash: '#/corte', nome: '1 - Corte', ico: '✂️', modulo: 'corte', perfis: ['corte'] },
  { hash: '#/lotes', nome: '2 - Lotes / Envio', ico: '📦', modulo: 'lotes', perfis: ['faccao'] },
  { hash: '#/faccao', nome: '3 - Gestão de Facção', ico: '🧵', modulo: 'faccao', perfis: ['faccao'] },
  { hash: '#/faccoes', nome: 'Capacidade e Qualidade', ico: '🏭', modulo: 'faccoes', perfis: ['faccao', 'qualidade', 'supervisor'] },
  { hash: '#/consertos', nome: 'Consertos', ico: '🛠️', modulo: 'consertos', perfis: ['faccao'] },
  { grupo: 'Produção' },
  { hash: '#/producao', nome: 'Produção Interna', ico: '⏱️', modulo: 'producao', perfis: ['producao'] },
  { hash: '#/inspecao', nome: 'Inspeção', ico: '🔍', modulo: 'etapas', tipo: 'INSPEÇÃO', perfis: ['qualidade'] },
  { hash: '#/estamparia', nome: 'Estamparia', ico: '🎨', modulo: 'etapas', tipo: 'ESTAMPARIA', perfis: ['estamparia', 'qualidade'] },
  { grupo: 'Estoque e entrega' },
  { hash: '#/estoque', nome: 'Estoque', ico: '🏬', modulo: 'estoque', perfis: ['estoque', 'estamparia'] },
  { hash: '#/embalagem', nome: 'Embalagem', ico: '🎁', modulo: 'embalagem', perfis: ['estoque'] },
  { hash: '#/loja', nome: 'Estoque da Loja', ico: '🛍️', modulo: 'loja', perfis: ['loja', 'estoque'] },
  { hash: '#/expedicao', nome: 'Expedição', ico: '🚚', modulo: 'expedicao', perfis: ['estoque', 'comercial', 'financeiro'] },
  { grupo: 'Gestão' },
  { hash: '#/bi', nome: 'BI e Rastreabilidade', ico: '📈', modulo: 'bi', perfis: ['supervisor', 'financeiro'] },
  { hash: '#/auditoria', nome: 'Auditoria', ico: '🧹', modulo: 'auditoria', perfis: ['supervisor'] },
  { hash: '#/fechamento', nome: 'Fechamento Facção', ico: '💰', modulo: 'fechamento', perfis: ['financeiro'] },
  { hash: '#/valores', nome: 'Valores por Facção', ico: '🏷️', modulo: 'valores', perfis: ['financeiro'] },
  { hash: '#/ficha', nome: 'Engenharia de Produto', ico: '📐', modulo: 'ficha', perfis: ['cadastros'] },
  { hash: '#/cadastros', nome: 'Cadastros', ico: '🗂️', modulo: 'cadastros', perfis: ['cadastros'] },
  { hash: '#/usuarios', nome: 'Usuários', ico: '👥', modulo: 'usuarios', perfis: ['admin'], soAdmin: true },
];

// Menu enxuto: cada pessoa só vê as telas dos perfis dela (admin vê tudo; supervisor só libera estornos, não telas)
function podeVer(r) {
  if (!r.perfis) return true;
  if (ctx.perfis.includes('admin')) return true;
  if (r.soAdmin) return false;
  return r.perfis.some(p => ctx.perfis.includes(p));
}

const cacheModulos = {};
async function carregarModulo(nome) {
  if (!cacheModulos[nome]) cacheModulos[nome] = await import(`./telas/${nome}.js?v=${VERSAO}`);
  return cacheModulos[nome];
}

function montarLayout() {
  const app = document.getElementById('app');
  const visiveis = ROTAS.filter(r => r.grupo || podeVer(r))
    .filter((r, i, a) => !r.grupo || (a[i + 1] && !a[i + 1].grupo)); // some com títulos de grupo vazios
  const itens = visiveis.map(r => r.grupo
    ? `<div class="grupo">${h(r.grupo)}</div>`
    : `<a href="${r.hash}" data-hash="${r.hash}" title="${h(r.nome)}"><span class="ico">${r.ico}</span><span class="rot">${h(r.nome)}</span></a>`).join('');
  const iniciais = (ctx.nome || '?').split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase();
  app.innerHTML = `
    <div class="topo-mobile"><button id="abre-menu" aria-label="Abrir menu">☰</button><span class="t">${h(EMPRESA)}</span></div>
    <div class="layout">
      <aside class="lateral" id="lateral">
        <div class="marca"><span class="logo">${h(EMPRESA.slice(0, 1))}</span><span class="marca-txt">${h(EMPRESA)}<small>Gestão de Produção</small></span>
          <button class="recolher" id="recolher" type="button" title="Recolher menu">‹</button></div>
        <nav class="menu">${itens}</nav>
        <div class="usuario-box">
          <span class="avatar" title="${h(ctx.nome)}">${h(iniciais)}</span>
          <div class="usuario-txt"><div class="nome">${h(ctx.nome)}</div><div class="perfis">${h(ctx.perfis.join(', '))}</div></div>
          <button class="sair" id="sair" title="Sair">⏻</button>
        </div>
      </aside>
      <main class="conteudo" id="conteudo"></main>
    </div>`;
  document.getElementById('sair').onclick = async () => { await db.auth.signOut(); location.hash = ''; location.reload(); };
  const lateral = document.getElementById('lateral');
  const recolher = (v) => {
    document.body.classList.toggle('menu-recolhido', v);
    const b = document.getElementById('recolher'); b.textContent = v ? '›' : '‹'; b.title = v ? 'Expandir menu' : 'Recolher menu';
    try { localStorage.setItem('mali-menu-recolhido', v ? '1' : '0'); } catch (e) { /* sem armazenamento */ }
  };
  let recolhido = false; try { recolhido = localStorage.getItem('mali-menu-recolhido') === '1'; } catch (e) { /* sem armazenamento */ }
  recolher(recolhido);
  document.getElementById('recolher').onclick = () => recolher(!document.body.classList.contains('menu-recolhido'));
  document.getElementById('abre-menu').onclick = () => {
    lateral.classList.add('aberta');
    const f = document.createElement('div'); f.className = 'fundo-menu';
    f.onclick = () => { lateral.classList.remove('aberta'); f.remove(); };
    document.body.appendChild(f);
  };
  lateral.querySelectorAll('.menu a').forEach(a => a.addEventListener('click', () => {
    lateral.classList.remove('aberta'); document.querySelector('.fundo-menu')?.remove();
  }));
}

let navSeq = 0;
async function navegar() {
  const hash = location.hash || '#/painel';
  const rota = ROTAS.find(r => r.hash && hash.startsWith(r.hash)) || ROTAS[1];
  document.querySelectorAll('.menu a').forEach(a => a.classList.toggle('ativo', a.dataset.hash === rota.hash));
  const el = document.getElementById('conteudo');
  if (!podeVer(rota)) {
    const primeira = ROTAS.find(r => r.hash && podeVer(r));
    if (primeira && primeira !== rota) { location.hash = primeira.hash; return; }
    el.innerHTML = '<div class="card">Acesso restrito.</div>'; return;
  }
  const seq = ++navSeq;
  el.innerHTML = '<div class="vazio"><div class="spinner" style="margin:auto"></div></div>';
  try {
    const mod = await carregarModulo(rota.modulo);
    if (seq !== navSeq) return;
    await mod.render(el, rota);
  } catch (e) {
    console.error(e);
    el.innerHTML = `<div class="card erro-box">Erro ao abrir a tela: ${h(e.message || e)}</div>`;
  }
}
export function recarregarTela() { navegar(); }

// Aviso de versão nova: a cada 3 min (e ao voltar para a aba) compara a versão publicada com a carregada
let avisoVersao = false;
async function checarVersao() {
  if (avisoVersao || document.hidden) return;
  try {
    const t = await fetch(`js/app.js?check=${Date.now()}`, { cache: 'no-store' }).then(r => r.text());
    const v = t.match(/const VERSAO = '(\d+)'/)?.[1];
    if (v && v !== VERSAO) {
      avisoVersao = true;
      const b = document.createElement('div');
      b.className = 'aviso-versao';
      b.innerHTML = '🔄 Há uma versão nova do sistema. <button class="btn peq acento">Atualizar agora</button>';
      b.querySelector('button').onclick = () => location.reload();
      document.body.appendChild(b);
    }
  } catch (e) { /* sem rede: tenta de novo depois */ }
}
setInterval(checarVersao, 180000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checarVersao(); });

// ---------- Autenticação ----------
function telaLogin(msg = '', tipo = 'erro') {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="login"><div class="card">
      <div class="marca-login">${h(EMPRESA)}</div>
      <div class="sub">Gestão de Produção</div>
      ${msg ? `<div class="${tipo}-box">${h(msg)}</div>` : ''}
      <form id="f-login" class="grade">
        <label class="campo">Usuário ou e-mail<input type="text" name="email" required autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="ex.: corte"></label>
        <label class="campo">Senha<input type="password" name="senha" required minlength="6" autocomplete="current-password"></label>
        <button class="btn pri" type="submit">Entrar</button>
        <button class="btn" type="button" id="criar">Criar conta</button>
        <button class="btn peq" type="button" id="esqueci" style="border:0">Esqueci minha senha</button>
      </form>
    </div></div>`;
  const f = document.getElementById('f-login');
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const { email, senha } = Object.fromEntries(new FormData(f));
    const { error } = await db.auth.signInWithPassword({ email: loginParaEmail(email), password: senha });
    if (error) telaLogin(traduzErroAuth(error.message));
  };
  document.getElementById('criar').onclick = async () => {
    const { email, senha } = Object.fromEntries(new FormData(f));
    if (!email || !senha || senha.length < 6) return telaLogin('Preencha e-mail e uma senha de pelo menos 6 caracteres para criar a conta.');
    const { data, error } = await db.auth.signUp({ email, password: senha, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return telaLogin(traduzErroAuth(error.message));
    if (!data.session) telaLogin('Conta criada. Confirme pelo link enviado ao seu e-mail e depois entre.', 'ok');
  };
  document.getElementById('esqueci').onclick = async () => {
    const { email } = Object.fromEntries(new FormData(f));
    if (!email) return telaLogin('Digite seu e-mail para receber o link de redefinição.');
    const { error } = await db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    telaLogin(error ? traduzErroAuth(error.message) : 'Se o e-mail existir, enviamos um link de redefinição.', error ? 'erro' : 'ok');
  };
}

function traduzErroAuth(m) {
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link recebido antes de entrar.';
  if (/already registered/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar".';
  if (/Password should be/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  return m;
}

// Login por setor (sem e-mail): "corte" vira "corte@mali.app" no Auth
export const DOMINIO_LOGIN = 'mali.app';
export const loginParaEmail = (v) => { const t = String(v || '').trim().toLowerCase(); return t.includes('@') ? t : `${t}@${DOMINIO_LOGIN}`; };
export const emailParaLogin = (e) => String(e || '').replace(new RegExp(`@${DOMINIO_LOGIN.replace('.', '\\.')}$`, 'i'), '');

function telaSemAcesso(status, email) {
  const app = document.getElementById('app');
  const semAdmin = !status.tem_admin;
  app.innerHTML = `
    <div class="login"><div class="card">
      <div class="marca-login">${h(EMPRESA)}</div>
      <div class="sub">${h(email)}</div>
      ${semAdmin ? `
        <div class="aviso-box">Nenhum administrador configurado ainda. Como primeiro acesso, você pode se tornar o administrador.</div>
        <form id="f-boot" class="grade">
          <label class="campo">Seu nome<input name="nome" required></label>
          <button class="btn pri">Tornar-me administrador</button>
        </form>` : status.usuario && !status.usuario.ativo
        ? `<div class="erro-box">Seu acesso está desativado. Fale com o administrador.</div>`
        : `<div class="aviso-box">Sua conta foi criada, mas ainda não foi liberada. Peça ao administrador para liberar seu acesso em <b>Usuários</b>.</div>`}
      <button class="btn" id="sair2" style="margin-top:10px;width:100%">Sair</button>
    </div></div>`;
  document.getElementById('sair2').onclick = async () => { await db.auth.signOut(); location.reload(); };
  // registra o pedido de acesso para aparecer em Usuários → Aguardando liberação
  if (!semAdmin && !status.usuario) db.rpc('solicitar_acesso').then(() => {}, () => {});
  const fb = document.getElementById('f-boot');
  if (fb) fb.onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = await db.rpc('bootstrap_admin', { p_nome: new FormData(fb).get('nome') });
    if (error) return toast(error.message, 'erro');
    location.reload();
  };
}

let iniciando = false;
async function iniciar() {
  if (iniciando) return;
  iniciando = true;
  try { await iniciarSessao(); } finally { iniciando = false; }
}
async function iniciarSessao() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return telaLogin();
  const { data: status, error } = await db.rpc('status_sistema');
  if (error) {
    const msg = /schema must be one of|Invalid schema/i.test(error.message)
      ? 'O schema "mali" ainda não foi liberado na API do Supabase (Settings → Data API → Exposed schemas).'
      : error.message;
    document.getElementById('app').innerHTML = `<div class="login"><div class="card"><div class="erro-box">${h(msg)}</div>
      <button class="btn" onclick="location.reload()">Tentar novamente</button></div></div>`;
    return;
  }
  if (!status.usuario || !status.usuario.ativo) return telaSemAcesso(status, session.user.email);
  ctx.usuario = session.user; ctx.email = session.user.email;
  ctx.nome = status.usuario.nome; ctx.perfis = status.usuario.perfis || [];
  montarLayout();
  window.addEventListener('hashchange', navegar);
  navegar();
}

db.auth.onAuthStateChange((evento) => {
  if (evento === 'SIGNED_IN' && !ctx.usuario) iniciar();
  if (evento === 'PASSWORD_RECOVERY') {
    const nova = prompt('Digite a nova senha (mínimo 6 caracteres):');
    if (nova) db.auth.updateUser({ password: nova }).then(({ error }) => toast(error ? error.message : 'Senha alterada.', error ? 'erro' : 'ok'));
  }
});

iniciar();
