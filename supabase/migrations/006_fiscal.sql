-- =====================================================================
-- 006 - Modulo fiscal: NF-e (modelo 55) e NFC-e (modelo 65)
--
-- Rodar uma vez no Supabase > SQL Editor. E idempotente e nao mexe em
-- nenhum dado que ja existe (vendas, produtos e clientes ficam iguais).
-- Enquanto nao rodar, o PDV continua funcionando so com cupom nao fiscal.
-- =====================================================================

-- Configuracao (uma linha so, id = 1)
create table if not exists fiscal_config (
  id                  int primary key default 1 check (id = 1),
  ativo               boolean not null default false,
  ambiente            smallint not null default 2,          -- 1 producao, 2 homologacao
  documento_padrao    text not null default 'pergunta',     -- nao_fiscal | nfce | pergunta
  crt                 smallint not null default 1,          -- 1 Simples, 2 Simples excesso, 3 Normal, 4 MEI
  regime_normal_tipo  text default 'presumido',             -- presumido | real
  -- emitente
  cnpj text, ie text, im text, cnae text,
  razao_social text, nome_fantasia text,
  logradouro text, numero text, complemento text, bairro text,
  cod_municipio text, municipio text, uf text, cep text, telefone text, email text,
  -- NFC-e: CSC (cifrado)
  csc_id_producao text, csc_producao_enc text,
  csc_id_homologacao text, csc_homologacao_enc text,
  -- numeracao (ultimo numero usado em cada ambiente)
  nfce_serie int not null default 1,
  nfce_ultimo_producao int not null default 0,
  nfce_ultimo_homologacao int not null default 0,
  nfe_serie int not null default 1,
  nfe_ultimo_producao int not null default 0,
  nfe_ultimo_homologacao int not null default 0,
  -- certificado A1 (cifrado)
  cert_pfx_enc text, cert_senha_enc text,
  cert_titular text, cert_documento text, cert_validade timestamptz,
  -- responsavel tecnico (quem fez o sistema)
  resp_cnpj text, resp_contato text, resp_email text, resp_fone text,
  resp_id_csrt text, resp_csrt_enc text,
  -- padroes tributarios
  cfop_padrao text default '5102',
  csosn_padrao text default '102',
  cst_icms_padrao text default '00',
  aliq_icms_padrao numeric,
  cst_pis_padrao text, aliq_pis_padrao numeric,
  cst_cofins_padrao text, aliq_cofins_padrao numeric,
  aliq_credito_sn numeric default 0,
  aliq_ibpt_padrao numeric default 0,
  pis_exclui_icms boolean default true,
  -- pagamentos
  tpag_cartao text default '03',                           -- 03 credito, 04 debito
  tpag_pix text default '17',                              -- 17 PIX dinamico, 20 PIX estatico
  -- contingencia e textos
  contingencia_automatica boolean default true,
  info_complementar text,
  updated_at timestamptz default now()
);
insert into fiscal_config (id) values (1) on conflict (id) do nothing;

-- Tributacao padrao por categoria de produto
create table if not exists fiscal_categorias (
  categoria text primary key,
  ncm text, cest text, cbenef text,
  cfop_interno text, cfop_interestadual text, origem smallint,
  csosn text, cst_icms text, aliq_icms numeric, reducao_bc numeric,
  cst_pis text, aliq_pis numeric, cst_cofins text, aliq_cofins numeric,
  aliq_ibpt numeric,
  updated_at timestamptz default now()
);

-- Tributacao de cada produto (o que estiver vazio herda da categoria)
create table if not exists fiscal_produtos (
  product_id bigint primary key references products(id) on delete cascade,
  ncm text, cest text, cbenef text, gtin text,
  cfop_interno text, cfop_interestadual text, origem smallint,
  csosn text, cst_icms text, aliq_icms numeric, reducao_bc numeric,
  cst_pis text, aliq_pis numeric, cst_cofins text, aliq_cofins numeric,
  aliq_ibpt numeric,
  updated_at timestamptz default now()
);

-- Notas emitidas
create table if not exists fiscal_documentos (
  id bigserial primary key,
  sale_id bigint,
  modelo smallint not null,                 -- 55 ou 65
  serie int not null,
  numero int not null,
  ambiente smallint not null,
  tp_emis smallint not null default 1,      -- 1 normal, 6/7 SVC, 9 offline NFC-e
  chave text,
  status text not null default 'processando',
    -- processando | autorizada | rejeitada | denegada | contingencia | cancelada | erro
  cstat int, motivo text,
  protocolo text, recibo text,
  dh_emissao timestamptz, dh_autorizacao timestamptz,
  valor numeric(12,2),
  dest_doc text, dest_nome text,
  xml text,                                  -- nfeProc quando autorizada
  dados jsonb,                               -- pedido de emissao (para reenviar igual)
  cancel_protocolo text, cancel_justificativa text, dh_cancelamento timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (modelo, serie, numero, ambiente)
);
create index if not exists fiscal_documentos_sale on fiscal_documentos(sale_id);
create index if not exists fiscal_documentos_data on fiscal_documentos(created_at);
create unique index if not exists fiscal_documentos_chave on fiscal_documentos(chave) where chave is not null;

-- Eventos: cancelamento e carta de correcao
create table if not exists fiscal_eventos (
  id bigserial primary key,
  documento_id bigint references fiscal_documentos(id) on delete cascade,
  tipo text not null,                        -- cancelamento | cce
  tp_evento text, sequencia int default 1,
  texto text,
  cstat int, motivo text, protocolo text,
  xml text,
  created_at timestamptz default now()
);

-- Inutilizacao de numeros
create table if not exists fiscal_inutilizacoes (
  id bigserial primary key,
  modelo smallint not null, serie int not null,
  numero_inicial int not null, numero_final int not null,
  ambiente smallint not null,
  justificativa text,
  cstat int, motivo text, protocolo text,
  xml text,
  created_at timestamptz default now()
);

-- Reserva o proximo numero de forma atomica (duas vendas ao mesmo tempo
-- nunca recebem o mesmo numero).
create or replace function fiscal_proximo_numero(p_modelo int, p_ambiente int)
returns table(serie int, numero int)
language plpgsql as $$
declare v_serie int; v_num int;
begin
  if p_modelo = 65 then
    if p_ambiente = 1 then
      update fiscal_config set nfce_ultimo_producao = nfce_ultimo_producao + 1 where id = 1
        returning fiscal_config.nfce_serie, nfce_ultimo_producao into v_serie, v_num;
    else
      update fiscal_config set nfce_ultimo_homologacao = nfce_ultimo_homologacao + 1 where id = 1
        returning fiscal_config.nfce_serie, nfce_ultimo_homologacao into v_serie, v_num;
    end if;
  else
    if p_ambiente = 1 then
      update fiscal_config set nfe_ultimo_producao = nfe_ultimo_producao + 1 where id = 1
        returning fiscal_config.nfe_serie, nfe_ultimo_producao into v_serie, v_num;
    else
      update fiscal_config set nfe_ultimo_homologacao = nfe_ultimo_homologacao + 1 where id = 1
        returning fiscal_config.nfe_serie, nfe_ultimo_homologacao into v_serie, v_num;
    end if;
  end if;
  serie := v_serie; numero := v_num;
  return next;
end $$;

-- Mesmo padrao das outras tabelas do sistema (acesso pela API).
alter table fiscal_config disable row level security;
alter table fiscal_categorias disable row level security;
alter table fiscal_produtos disable row level security;
alter table fiscal_documentos disable row level security;
alter table fiscal_eventos disable row level security;
alter table fiscal_inutilizacoes disable row level security;
