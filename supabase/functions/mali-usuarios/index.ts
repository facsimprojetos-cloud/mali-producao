// MALI — criação de usuários e troca de senha pelo administrador.
// A chave service-role existe só aqui (variável da própria Supabase), nunca no navegador.
// Só quem é admin no schema mali pode usar; perfis e auditoria passam pela função mali.salvar_usuario.
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authH = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authH } }, db: { schema: "mali" } });
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false }, db: { schema: "mali" } });

    const { data: me, error: meErr } = await caller.auth.getUser();
    if (meErr || !me?.user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
    const { data: st, error: stErr } = await caller.rpc("status_sistema");
    if (stErr) return json({ error: stErr.message }, 403);
    const u = st?.usuario;
    if (!u?.ativo || !(u.perfis ?? []).includes("admin")) return json({ error: "Só o administrador pode gerenciar usuários." }, 403);

    const body = await req.json().catch(() => ({}));
    const acao = String(body.acao ?? "");
    // Login por setor (sem e-mail): "corte" vira "corte@mali.app" no Auth
    const login = String(body.email ?? "").trim().toLowerCase();
    if (!login.includes("@") && !/^[a-z0-9][a-z0-9._-]{1,39}$/.test(login))
      return json({ error: "Login inválido: use letras, números, ponto, traço ou _ (sem espaço nem acento)." }, 400);
    const email = login.includes("@") ? login : `${login}@mali.app`;
    const senha = String(body.senha ?? "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Informe um login ou e-mail válido." }, 400);
    if (senha && senha.length < 6) return json({ error: "A senha precisa ter pelo menos 6 caracteres." }, 400);

    if (acao === "criar") {
      const nome = String(body.nome ?? "").trim();
      const perfis = Array.isArray(body.perfis) ? body.perfis.map(String) : [];
      if (!nome) return json({ error: "Informe o nome." }, 400);
      if (!senha) return json({ error: "Defina uma senha inicial." }, 400);
      let id: string | null = null, novo = true;
      const { data: c, error: cErr } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true, user_metadata: { nome } });
      if (cErr) {
        if (!/already|registered|exists/i.test(cErr.message)) return json({ error: cErr.message }, 400);
        novo = false; // conta já existe em outro app do projeto: só libera o acesso à MALI, sem trocar a senha
        for (let page = 1; page <= 20 && !id; page++) {
          const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
          if (error) return json({ error: error.message }, 400);
          id = data.users.find((x) => x.email?.toLowerCase() === email)?.id ?? null;
          if (data.users.length < 200) break;
        }
        if (!id) return json({ error: "Não encontrei a conta deste e-mail." }, 404);
      } else id = c.user.id;
      const { error: sErr } = await caller.rpc("salvar_usuario", { p_id: id, p_nome: nome, p_perfis: perfis, p_ativo: true });
      if (sErr) return json({ error: sErr.message }, 400);
      await admin.from("pedidos_acesso").delete().eq("id", id);
      return json({ ok: true, novo, email, aviso: novo ? null : "Este login já tinha conta em outro app: o acesso à MALI foi liberado e a senha dele foi mantida." });
    }

    if (acao === "senha") {
      if (!senha) return json({ error: "Informe a nova senha." }, 400);
      const { data: alvo } = await admin.from("usuarios").select("id").eq("email", email).maybeSingle();
      if (!alvo) return json({ error: "Este login não é usuário da MALI." }, 404);
      const { error: uErr } = await admin.auth.admin.updateUserById(alvo.id, { password: senha });
      if (uErr) return json({ error: uErr.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message ?? "Erro inesperado." }, 500);
  }
});
