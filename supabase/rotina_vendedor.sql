-- Aba "Rotina vendedor" (SDR): estado compartilhado da tela. Rodar uma vez no SQL Editor do Supabase.
-- O conteudo fixo (pessoas, POPs, rotinas, regras) fica no repositorio (web/src/lib/rotina/conteudo.json); aqui so o que muda.
-- pessoa_id e pop_id sao os ids do conteudo.json (ex.: 'wyllyanne', 'EVE001'), nao ids de profiles.
-- Acesso (sempre na empresa aberta, org_id = org_atual()): todos os logados leem as tres tabelas e marcam as caixas
-- (rotina_tarefas_feitas); workshops e responsaveis so gestor e administrador alteram (eh_gestor()), o SDR so consulta.
-- Para desfazer: drop table public.rotina_tarefas_feitas, public.rotina_responsaveis, public.rotina_workshops;

-- Dias de workshop (compartilhado). Um workshop por dia por empresa.
create table if not exists public.rotina_workshops (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.org_padrao() references public.organizacoes(id),
  data date not null,
  hora_inicio time not null default '16:00',
  criado_por uuid references public.profiles(id) default auth.uid(),
  criado_em timestamptz not null default now(),
  unique (org_id, data)
);

-- Responsavel escolhido na tela para um passo de POP (compartilhado). Sobrescreve o "owner" do conteudo.json.
create table if not exists public.rotina_responsaveis (
  org_id uuid not null default public.org_padrao() references public.organizacoes(id),
  pop_id text not null,
  passo_id int not null,
  pessoa_id text not null,
  alterado_por uuid references public.profiles(id) default auth.uid(),
  alterado_em timestamptz not null default now(),
  primary key (org_id, pop_id, passo_id)
);

-- Caixas marcadas: por dia e por pessoa. chave = 'r<n>' (bloco da rotina) ou '<POP>:<passo>:<data do workshop>'.
create table if not exists public.rotina_tarefas_feitas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null default public.org_padrao() references public.organizacoes(id),
  data date not null,
  pessoa_id text not null,
  chave text not null,
  feito_em timestamptz not null default now(),
  feito_por uuid not null default auth.uid() references public.profiles(id),
  unique (org_id, data, pessoa_id, chave)
);
create index if not exists rotina_tarefas_feitas_data on public.rotina_tarefas_feitas (org_id, data);

alter table public.rotina_workshops enable row level security;
alter table public.rotina_responsaveis enable row level security;
alter table public.rotina_tarefas_feitas enable row level security;

do $$ declare t text; begin
  foreach t in array array['rotina_workshops','rotina_responsaveis','rotina_tarefas_feitas'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (org_id = public.org_atual())', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (org_id = public.org_atual())', t || '_delete', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (org_id = public.org_atual()) with check (org_id = public.org_atual())', t || '_update', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Configuracoes (workshops e responsaveis): gravar, trocar e apagar so gestor e administrador
do $$ declare t text; begin
  foreach t in array array['rotina_workshops','rotina_responsaveis'] loop
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.eh_gestor() and org_id = public.org_atual())', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.eh_gestor() and org_id = public.org_atual()) with check (public.eh_gestor() and org_id = public.org_atual())', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.eh_gestor() and org_id = public.org_atual())', t || '_delete', t);
  end loop;
end $$;
-- quem marca a caixa fica registrado como a pessoa logada, sem poder gravar em nome de outro usuario
drop policy if exists rotina_tarefas_feitas_insert on public.rotina_tarefas_feitas;
create policy rotina_tarefas_feitas_insert on public.rotina_tarefas_feitas for insert to authenticated
  with check (org_id = public.org_atual() and feito_por = auth.uid());

-- Conferencia: as tres tabelas existem com RLS ligada
select relname, relrowsecurity from pg_class where relname in ('rotina_workshops','rotina_responsaveis','rotina_tarefas_feitas');
