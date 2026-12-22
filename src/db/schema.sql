-- Din Din: esquema do banco. Valores em centavos (inteiros). Idempotente.

create table if not exists accounts (
  id serial primary key,
  name text not null,
  holder text not null default 'PF',          -- PF | PJ
  kind text not null default 'corrente',      -- corrente | reserva | beneficio | investimento | credito
  opening_cents integer not null default 0,   -- saldo antes da primeira transação registrada
  created_at timestamptz not null default now()
);

create table if not exists categories (
  id serial primary key,
  name text not null unique,
  kind text not null default 'out',           -- out | in | transfer
  budget_cents integer,                        -- orçamento mensal (só saídas)
  sort integer not null default 100
);

create table if not exists tags (
  id serial primary key,
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists transactions (
  id serial primary key,
  account_id integer not null references accounts(id) on delete cascade,
  date date not null,
  description text not null,
  amount_cents integer not null,               -- positivo entra, negativo sai
  category_id integer references categories(id) on delete set null,
  tag_id integer references tags(id) on delete set null,
  status text not null default 'review',       -- review | ok
  source text not null default 'manual',       -- manual | ofx | csv | pluggy | whatsapp
  external_id text,                            -- FITID do OFX, id do banco: evita duplicar
  note text,
  created_at timestamptz not null default now()
);
create unique index if not exists transactions_ext on transactions(account_id, external_id) where external_id is not null;
create index if not exists transactions_date on transactions(date);

-- Regras aprendidas: quando a descrição contém o padrão, aplica a categoria.
create table if not exists rules (
  id serial primary key,
  pattern text not null unique,
  category_id integer not null references categories(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Contas recorrentes (a pagar) e recebimentos recorrentes (a receber).
create table if not exists recurring (
  id serial primary key,
  name text not null,
  direction text not null default 'pay',       -- pay | receive
  amount_cents integer not null,
  day integer not null check (day between 1 and 31),
  category_id integer references categories(id) on delete set null,
  is_subscription boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Cada vencimento ou recebimento previsto num mês (vindo de recorrente ou avulso).
create table if not exists dues (
  id serial primary key,
  recurring_id integer references recurring(id) on delete cascade,
  name text not null,
  direction text not null default 'pay',
  amount_cents integer not null,
  due_date date not null,
  category_id integer references categories(id) on delete set null,
  kind text,                                   -- ex.: Freela pontual, Contrato PJ
  done_at date,                                -- pago ou recebido
  transaction_id integer references transactions(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table dues add column if not exists skipped boolean not null default false; -- "pular este mês"
create unique index if not exists dues_recurring_month on dues(recurring_id, due_date) where recurring_id is not null;

create table if not exists debts (
  id serial primary key,
  name text not null,
  note text,
  balance_cents integer not null,              -- quanto ainda deve
  original_cents integer,                      -- valor original, para o progresso
  installments_total integer,
  installments_paid integer,
  installment_cents integer,
  status text not null default 'ativa',        -- ativa | negociando | quitada
  created_at timestamptz not null default now()
);

create table if not exists goals (
  id serial primary key,
  name text not null,
  note text,
  target_cents integer not null,
  saved_cents integer not null default 0,
  monthly_cents integer,
  tag_id integer references tags(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Pluggy (Open Finance via Meu Pluggy). Cada banco autorizado é um "item".
create table if not exists pluggy_items (
  id serial primary key,
  item_id text not null unique,
  label text,
  status text,
  consent_expires_at timestamptz,
  last_sync_at timestamptz,
  last_error text,
  history_from date,                            -- até onde buscar na primeira vez
  created_at timestamptz not null default now()
);
-- Contas que a Pluggy enxerga; account_id liga a uma conta do app (null = ainda não ligada).
create table if not exists pluggy_accounts (
  id text primary key,                          -- id da conta na Pluggy
  item_id text not null references pluggy_items(item_id) on delete cascade,
  name text,
  type text,                                    -- BANK | CREDIT
  subtype text,
  number text,
  owner text,
  tax_number text,
  balance_cents integer,
  account_id integer references accounts(id) on delete set null,
  ignored boolean not null default false,
  synced_at timestamptz,                        -- última busca de transações desta conta
  updated_at timestamptz not null default now()
);

-- No Supabase, a API pública (PostgREST) enxerga o schema public.
-- RLS ligado e sem políticas = ninguém lê nada por ela. O app entra como dono e não é afetado.
alter table accounts enable row level security;
-- Categoria provisória: palpite (do banco, do nome ou da IA) que vale nos relatórios até você confirmar.
alter table transactions add column if not exists guess_source text;   -- banco | nome | ia | null
alter table transactions add column if not exists bank_category text;  -- categoria que a Pluggy informa
alter table transactions add column if not exists merchant text;       -- nome da loja que a Pluggy informa

-- Palpites por estabelecimento, para não pesquisar a mesma empresa duas vezes.
create table if not exists merchant_guesses (
  key text primary key,
  category_id integer references categories(id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);
alter table merchant_guesses enable row level security;

alter table categories enable row level security;
alter table tags enable row level security;
alter table transactions enable row level security;
alter table rules enable row level security;
alter table recurring enable row level security;
alter table dues enable row level security;
alter table debts enable row level security;
alter table goals enable row level security;
alter table pluggy_items enable row level security;
alter table pluggy_accounts enable row level security;

-- Dados iniciais (só entram com o banco vazio).
insert into categories(name, kind, budget_cents, sort)
select * from (values
  ('Moradia','out',null::int,0),('Mercado','out',null,1),('Delivery','out',null,2),('Lazer','out',null,3),
  ('Transporte','out',null,4),('Saúde','out',null,5),('Compras','out',null,6),('Assinaturas','out',null,7),
  ('Impostos e PJ','out',null,8),('Dívidas','out',null,9),('Educação','out',null,10),('Outros gastos','out',null,11),
  ('Contrato PJ','in',null,12),('Freela pontual','in',null,13),('Freela recorrente','in',null,14),('Outras entradas','in',null,15),
  ('Transferência própria','transfer',null,16)
) v(name, kind, budget_cents, sort)
where not exists (select 1 from categories);

-- Categorias que entraram depois (bancos já criados).
-- key guarda o nome original: você pode renomear a categoria e os palpites continuam achando.
alter table categories add column if not exists key text;
update categories set key = name where key is null;
insert into categories(name, key, kind, sort) select 'Comer fora', 'Comer fora', 'out', 3 where not exists (select 1 from categories where key = 'Comer fora' or name = 'Comer fora');
-- title: nome que você dá ao lançamento; description segue sendo o texto original do banco.
alter table transactions add column if not exists title text;

-- Quando a Pluggy buscou no banco pela última vez.
alter table pluggy_items add column if not exists bank_updated_at timestamptz;

-- Dívidas: tipo, juros ao mês (em %, pode ficar vazio) e desde quando está atrasada.
alter table debts add column if not exists kind text;                  -- cartao | emprestimo | condominio | outro
alter table debts add column if not exists rate_pct numeric(8,4);
alter table debts add column if not exists late_since date;

-- Preferências do app (limite da IA, plano combinado com o consultor...).
create table if not exists settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table settings enable row level security;

-- Consultor com IA. content guarda o JSON exato da conversa como texto:
-- a API confere se o histórico volta igual, e jsonb mudaria a ordem das chaves.
create table if not exists advisor_conversations (
  id serial primary key,
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists advisor_messages (
  id serial primary key,
  conversation_id integer not null references advisor_conversations(id) on delete cascade,
  role text not null,                          -- user | assistant
  content text not null,
  cards text,                                  -- tabelas de cenários desta mensagem, por id da ferramenta
  created_at timestamptz not null default now()
);
create index if not exists advisor_messages_conv on advisor_messages(conversation_id, id);
-- O consultor nunca grava direto: ele propõe, e só entra depois do seu toque em Confirmar.
create table if not exists advisor_proposals (
  id serial primary key,
  conversation_id integer not null references advisor_conversations(id) on delete cascade,
  kind text not null,                          -- conta | divida | plano
  payload text not null,
  status text not null default 'pendente',     -- pendente | ok | recusada
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
-- Custo de cada chamada à IA, em milionésimos de dólar.
create table if not exists advisor_usage (
  id serial primary key,
  kind text not null,                          -- consultor | categorias
  cost_micros integer not null,
  tokens_in integer not null,
  tokens_out integer not null,
  created_at timestamptz not null default now()
);
alter table advisor_conversations enable row level security;
alter table advisor_messages enable row level security;
alter table advisor_proposals enable row level security;
alter table advisor_usage enable row level security;

-- Transações que você já disse que NÃO são desta conta (para não perguntar de novo).
alter table dues add column if not exists not_tx integer[] not null default '{}';

-- Investimentos que a Pluggy enxerga (caixinhas do Nubank vêm como CDB). Atualizados a cada busca.
-- Não entram como transações: são o dinheiro que não está no saldo da conta.
create table if not exists pluggy_investments (
  id text primary key,                          -- id do investimento na Pluggy
  item_id text not null references pluggy_items(item_id) on delete cascade,
  name text not null,
  type text,                                    -- FIXED_INCOME | MUTUAL_FUND | EQUITY | ETF | SECURITY | COE | OTHER
  subtype text,                                 -- CDB, LCI, TREASURY, STOCK...
  issuer text,
  balance_cents integer not null default 0,      -- líquido (já sem IR e IOF)
  amount_cents integer,                          -- bruto
  original_cents integer,                        -- quanto foi aplicado
  withdrawable_cents integer,                    -- quanto dá para resgatar agora
  taxes_cents integer,                           -- IR + IOF informados pelo banco
  rate numeric,                                 -- ex.: 100 (% do CDI)
  rate_type text,                               -- CDI | SELIC | IPCA...
  fixed_annual_rate numeric,
  due_date date,
  status text,                                  -- ACTIVE | PENDING | TOTAL_WITHDRAWAL
  updated_at timestamptz not null default now()
);
alter table pluggy_investments enable row level security;
