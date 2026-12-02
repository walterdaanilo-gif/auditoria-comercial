-- 02/12/2026: guarda QUEM moveu o cartao de etapa no CRM (o aviso do CRM traz data.actor: type + userId | flowId | apiKeyId).
-- Antes so a forma do aviso era guardada (crm_eventos.chaves), sem o valor: nao dava para saber quem fez cada inscricao.
--   crm_eventos.ator_tipo / ator_id  = o actor do aviso (gravado pela funcao crm-vendas)
--   crm_etapas.movido_por_tipo / movido_por_crm_id = o actor da mudanca (aviso do CRM; o gatilho da sincronizacao copia do aviso)
--   movido_por_tipo: 'pessoa' (userId), 'automacao' (flowId, fluxo do CRM), 'integracao' (apiKeyId, ex.: site, scripts)
-- Nome da pessoa: profiles.crm_user_id (vendedores) ou crm_usuarios (gestao e outros usuarios do CRM).
alter table public.crm_eventos add column if not exists ator_tipo text, add column if not exists ator_id text;
alter table public.crm_etapas add column if not exists movido_por_tipo text, add column if not exists movido_por_crm_id text;

create table if not exists public.crm_usuarios (
  org_id uuid not null references public.organizacoes(id),
  crm_user_id text not null,
  nome text not null,
  primary key (org_id, crm_user_id)
);
alter table public.crm_usuarios enable row level security;
drop policy if exists crm_usuarios_ler on public.crm_usuarios;
create policy crm_usuarios_ler on public.crm_usuarios for select to authenticated using (org_id = (select public.org_atual()));
revoke all on public.crm_usuarios from anon;
-- Weevo: usuarios do CRM fora do time comercial (o time vem de profiles.crm_user_id)
insert into public.crm_usuarios (org_id, crm_user_id, nome) values
  ('7a61482a-63b4-4a58-a804-f407205f6f23', '961cc3ad-046f-4fab-8a16-0d09c0959b75', 'Marcio Barbosa'),
  ('7a61482a-63b4-4a58-a804-f407205f6f23', 'fab07090-296d-4896-bd8f-7ef1d4a2082d', 'Nickson'),
  ('7a61482a-63b4-4a58-a804-f407205f6f23', '47a2d031-b8c5-4a59-962c-7d5cd0699040', 'Lucas Ti'),
  ('7a61482a-63b4-4a58-a804-f407205f6f23', 'b3ed1fd1-3cda-46f1-a700-65435a94116d', 'Mossoró')
on conflict (org_id, crm_user_id) do nothing;

-- o gatilho da sincronizacao: hora (crm_etapa_quando) e quem (o mesmo aviso)
create or replace function public.tg_crm_etapa() returns trigger language plpgsql security definer set search_path = public as $$
declare v_em timestamptz; v_tipo text; v_ator text;
begin
  if new.status is not null and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    begin
      v_em := public.crm_etapa_quando(new.id, new.status, tg_op = 'INSERT', new.criada_crm_em);
      select e.ator_tipo, e.ator_id into v_tipo, v_ator from public.crm_eventos e
        where e.chat_id = new.id::text and e.chaves @> array['data.patch.status=' || new.status] and e.recebido_em = v_em limit 1;
      insert into public.crm_etapas (org_id, conversa_id, vendedor_id, etapa, anterior, em, movido_por_tipo, movido_por_crm_id)
      values (new.org_id, new.id, new.vendedor_id, new.status, case when tg_op = 'UPDATE' then old.status end, v_em, v_tipo, v_ator);
    exception when others then null;
    end;
  end if;
  return null;
end $$;
