-- 02/12/2026 (pedido da gestao): entrada numa etapa que sai em ate 60 segundos NAO conta, em nenhum KPI.
-- Ex.: a automacao do CRM devolve o cartao de "Inscrito no workshop" para "Interessado no workshop" no mesmo segundo
-- quando o Valor total esta vazio (Laiane e Edir, 01/12). Como todos os KPIs leem crm_etapas, a entrada que volta e
-- apagada aqui mesmo:
--   - a etapa anterior (a que durou <= 60 s) sai do historico;
--   - se o cartao voltou para a etapa de antes (A -> B -> A), a nova entrada em A tambem sai (ele nunca saiu de A);
--   - senao a nova entrada fica, com "anterior" = a etapa de antes da que saiu.
-- Etapas de entrada de lead (Lead novo, Lead trafego, Formulario abandonado) nao saem: o lead chegou de fato, mesmo que
-- a SDR o mova em segundos (e o KPI "Leads novos" vem de crm_entradas).
create or replace function public.tg_crm_etapa_volta() returns trigger language plpgsql security definer set search_path = public as $$
declare p record; pp record;
begin
  begin
    select id, etapa, em into p from public.crm_etapas
      where conversa_id = new.conversa_id and id <> new.id and em <= new.em order by em desc, id desc limit 1;
    if p.id is null or p.etapa = new.etapa or new.em - p.em > interval '60 seconds' or p.etapa ~ '(lead_novo|trafego|formulario)' then
      return null;
    end if;
    select id, etapa into pp from public.crm_etapas
      where conversa_id = new.conversa_id and id not in (new.id, p.id) and em <= p.em order by em desc, id desc limit 1;
    delete from public.crm_etapas where id = p.id;
    if pp.etapa is not null and pp.etapa = new.etapa then
      delete from public.crm_etapas where id = new.id;
    else
      update public.crm_etapas set anterior = pp.etapa where id = new.id;
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.tg_crm_etapa_volta() from public, anon, authenticated;
drop trigger if exists tg_crm_etapa_volta on public.crm_etapas;
create trigger tg_crm_etapa_volta after insert on public.crm_etapas for each row execute function public.tg_crm_etapa_volta();
