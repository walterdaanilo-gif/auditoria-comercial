-- Campos do negocio (field_values do CRM Q5) dos cartoes que passaram por etapa de REUNIAO REALIZADA, para a TV saber o dia da
-- reuniao pela "Data do diagnostico" (Bruno, 15/12/2026). A crm_vendas so le o negocio quando o cartao vira venda; reuniao sem
-- venda (ex.: Vendas 2 em Diagnostico realizado, negocio aberto sem valor) ficava sem a data. Tabela separada para nao mexer na
-- contagem de vendas e inscricoes. Preenchida pela Edge Function crm-vendas (varredura de 3 min). Aplicado em 15/12/2026.
create table if not exists public.crm_negocio_campos (
  chat_id text primary key,              -- conversa do CRM (crm_conversas.id)
  org_id uuid not null references public.organizacoes(id),
  deal_id text,                          -- negocio atual da conversa quando foi lido
  campos jsonb not null default '{}',    -- field_values do negocio (ex.: data-do-diagnostico, data-do-diagnostico-reagendado)
  lido_em timestamptz not null default now()
);
create index if not exists ix_crm_negocio_campos_org on public.crm_negocio_campos (org_id);
alter table public.crm_negocio_campos enable row level security;
drop policy if exists crm_negocio_campos_ler on public.crm_negocio_campos;
create policy crm_negocio_campos_ler on public.crm_negocio_campos for select to authenticated using (org_id = (select public.org_atual()));
