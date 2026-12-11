-- Taxa de inscricao do SDR 1 na TV (pedido da gestao 11/12/2026): substitui o quadro "Conversas trocadas" do cartao do SDR.
-- taxa = inscricoes no workshop / PESSOAS DIFERENTES atendidas no periodo.
-- Pessoa atendida = contato com quem o vendedor trocou mensagens (ele mandou e o contato mandou) num mesmo dia, como as
-- conversas trocadas do resumo_sdr2, mas cada contato conta UMA vez no periodo (falar com o mesmo lead todo dia nao soma).
-- Conversas importadas nao entram. Contato = os ultimos 8 digitos do numero (o mesmo lead em dois WhatsApps do vendedor conta 1).
create or replace function public.pessoas_atendidas_sdr(p_from date, p_to date)
returns table (vendedor_id uuid, pessoas bigint)
language sql stable security invoker set search_path = public as $$
  with msgs as (
    select m.vendedor_id, c.contato,
      sum((m.remetente = 'vendedor')::int) as env,
      sum((m.remetente = 'cliente')::int) as rec
    from public.conversas c join public.mensagens m on m.conversa_id = c.id
    where c.data between p_from and p_to and c.canal <> 'importada'
    group by c.data, m.conversa_id, m.vendedor_id, c.contato
  )
  select vendedor_id, count(distinct coalesce(nullif(right(regexp_replace(contato, '\D', '', 'g'), 8), ''), contato))
  from msgs where env > 0 and rec > 0
  group by vendedor_id
$$;
revoke all on function public.pessoas_atendidas_sdr(date, date) from public, anon;
grant execute on function public.pessoas_atendidas_sdr(date, date) to authenticated, service_role;

-- meta da taxa de inscricao (Configuracoes), em % inteiro (integer: numeric volta como texto e a tela de Configuracoes recusava)
-- vazio = a TV mostra so a taxa, sem meta. Weevo: 25% (11/12/2026), acima da media do Daniel desde a regra do CRM (~20%)
alter table public.audit_settings add column if not exists meta_sdr_taxa_inscricao integer;
alter table public.audit_settings alter column meta_sdr_taxa_inscricao type integer using round(meta_sdr_taxa_inscricao)::integer;
