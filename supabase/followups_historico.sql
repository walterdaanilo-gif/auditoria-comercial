-- Historico dos follow-ups atrasados por vendedor, um ponto por dia (grafico da TV, pedido da gestao 11/12/2026).
-- O worker so troca o retrato de AGORA (followups_atrasados, a cada 10 min); este gatilho guarda, a cada troca, o numero do
-- dia (dia de Brasilia): qtd = o ultimo calculo do dia (no fim do dia, o retrato do fechamento), maximo = o pior do dia.
create table if not exists public.followups_historico (
  vendedor_id uuid not null references public.profiles(id) on delete cascade,
  dia         date not null,
  org_id      uuid references public.organizacoes(id),
  qtd         integer not null default 0,
  maximo      integer not null default 0,
  calculado_em timestamptz not null default now(),
  primary key (vendedor_id, dia)
);
alter table public.followups_historico enable row level security;
drop policy if exists followups_historico_ler on public.followups_historico;
create policy followups_historico_ler on public.followups_historico for select to authenticated using (org_id = (select public.org_atual()));
revoke all on public.followups_historico from anon;

create or replace function public.followups_guardar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.followups_historico (vendedor_id, dia, org_id, qtd, maximo, calculado_em)
  values (new.vendedor_id, (new.calculado_em at time zone 'America/Sao_Paulo')::date, new.org_id, new.qtd, new.qtd, new.calculado_em)
  on conflict (vendedor_id, dia) do update
    set qtd = excluded.qtd, maximo = greatest(public.followups_historico.maximo, excluded.qtd), org_id = excluded.org_id, calculado_em = excluded.calculado_em
    where excluded.calculado_em >= public.followups_historico.calculado_em;
  return new;
end $$;
revoke all on function public.followups_guardar_historico() from public, anon, authenticated;

drop trigger if exists followups_atrasados_historico on public.followups_atrasados;
create trigger followups_atrasados_historico after insert or update on public.followups_atrasados
  for each row execute function public.followups_guardar_historico();

-- o ponto de hoje ja sai do retrato atual
insert into public.followups_historico (vendedor_id, dia, org_id, qtd, maximo, calculado_em)
select vendedor_id, (calculado_em at time zone 'America/Sao_Paulo')::date, org_id, qtd, qtd, calculado_em from public.followups_atrasados
on conflict (vendedor_id, dia) do nothing;

-- metas novas da TV (Configuracoes): maximo de follow-ups atrasados por pessoa e ligacoes atendidas por dia util do SDR 1
alter table public.audit_settings add column if not exists meta_followups_max integer;
alter table public.audit_settings add column if not exists meta_sdr_ligacoes integer;
-- valores escolhidos pela gestao em 11/12/2026: no maximo 10 atrasados por pessoa; 19 ligacoes atendidas por dia util
update public.audit_settings set meta_followups_max = 10 where meta_followups_max is null;
update public.audit_settings set meta_sdr_ligacoes = 19 where meta_sdr_ligacoes is null;
