-- 02/12/2026: a entrada na etapa conta no DIA EM QUE O CARTAO FOI MOVIDO no CRM, nao quando o sistema viu a mudanca.
-- Antes o gatilho gravava now(): cartao que o sistema so passou a ler depois (numero sem dono, responsavel trocado para
-- alguem do time) ou que a sincronizacao (volta de ~45 min) pegou atrasado entrava no dia errado. Ex.: Francisco Celimario,
-- inscrito em 28/11 17:39 (Comercial inbound), contou como inscrito em 01/12 12:10; 15 cartoes antigos do funil Workshop
-- passaram para o Daniel em 01/12 15:21 e contaram como inscricoes desse dia.
-- Hora da mudanca, nesta ordem:
--   1) o aviso do CRM (crm_eventos, guarda "data.patch.status=<etapa>" desde 26/11/2026): o ultimo aviso dessa etapa para
--      o cartao, depois da etapa anterior gravada;
--   2) cartao visto pela primeira vez ja na etapa, sem aviso: etapa Ganho -> o dia do ganho do negocio (crm_vendas);
--      qualquer outra -> a criacao do cartao no CRM;
--   3) nada disso: agora.
create index if not exists ix_crm_eventos_chat on public.crm_eventos (chat_id, recebido_em desc);

create or replace function public.crm_etapa_quando(p_conversa uuid, p_etapa text, p_primeira boolean, p_criada timestamptz)
returns timestamptz language sql stable security definer set search_path = public as $$
  select coalesce(
    (select max(e.recebido_em) from public.crm_eventos e
      where e.chat_id = p_conversa::text and e.chaves @> array['data.patch.status=' || p_etapa] and e.recebido_em <= now()
        and e.recebido_em > coalesce((select max(x.em) from public.crm_etapas x where x.conversa_id = p_conversa), '-infinity')),
    case when p_primeira and p_etapa like '%ganho' then
      (select max(v.ganho_em) from public.crm_vendas v where v.chat_id = p_conversa::text and v.status = 'won' and v.ganho_em <= now()) end,
    case when p_primeira and p_criada < now() then p_criada end,
    now())
$$;

create or replace function public.tg_crm_etapa() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is not null and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    begin
      insert into public.crm_etapas (org_id, conversa_id, vendedor_id, etapa, anterior, em)
      values (new.org_id, new.id, new.vendedor_id, new.status, case when tg_op = 'UPDATE' then old.status end,
              public.crm_etapa_quando(new.id, new.status, tg_op = 'INSERT', new.criada_crm_em));
    exception when others then null;
    end;
  end if;
  return null;
end $$;
