-- Leilão de Natal: tabelas, funções e permissões.
-- O front nunca acessa tabela: só chama as funções abaixo.

create table public.config (
  id boolean primary key default true check (id),
  valor_inicial integer not null default 500 check (valor_inicial between 1 and 1000000),
  entrada_aberta boolean not null default true
);
insert into public.config default values;

create table public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.participantes (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(nome) between 2 and 30),
  nome_norm text not null,
  token_hash text unique,
  saldo integer not null check (saldo >= 0),
  recup_hash text,
  recup_expira timestamptz,
  removido_em timestamptz,
  criado_em timestamptz not null default now()
);
create unique index participantes_nome_unico
  on public.participantes (nome_norm) where removido_em is null;

create table public.vendas (
  id uuid primary key,
  codigo text not null unique check (codigo ~ '^[1-9][0-9]{3}$'),
  presente text not null check (char_length(presente) between 1 and 60),
  comprador_id uuid not null references public.participantes(id),
  valor integer not null check (valor > 0),
  status text not null default 'pendente'
    check (status in ('pendente','paga','cancelada','desfeita')),
  direto boolean not null default false,
  criada_em timestamptz not null default now(),
  paga_em timestamptz,
  encerrada_em timestamptz
);
create index vendas_comprador on public.vendas (comprador_id);

create table public.movimentos (
  id bigint generated always as identity primary key,
  participante_id uuid not null references public.participantes(id),
  venda_id uuid references public.vendas(id),
  tipo text not null check (tipo in ('inicial','compra','estorno')),
  valor integer not null,
  criado_em timestamptz not null default now(),
  check ((tipo = 'inicial') = (venda_id is null))
);
-- segunda barreira contra cobrança ou estorno em dobro
create unique index movimentos_uma_vez on public.movimentos (venda_id, tipo) where venda_id is not null;
create unique index movimentos_um_inicial on public.movimentos (participante_id) where tipo = 'inicial';
create index movimentos_participante on public.movimentos (participante_id);

alter table public.config enable row level security;
alter table public.admins enable row level security;
alter table public.participantes enable row level security;
alter table public.vendas enable row level security;
alter table public.movimentos enable row level security;

-- ===== internas =====

create function public._travar() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.config where id for update;
end $$;

create function public._avisar() returns void
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send('{}'::jsonb, 'mudou', 'leilao', false);
  exception when others then null;
  end;
end $$;

create function public._exigir_admin() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.admins where user_id = auth.uid()) then
    raise exception 'NAO_AUTORIZADO';
  end if;
end $$;

create function public._limpar(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(coalesce(p_texto, ''), '\s+', ' ', 'g'));
$$;

create function public._normalizar(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select translate(
    lower(public._limpar(p_texto)),
    'áàâãäåéèêëíìîïóòôõöúùûüçñýÿÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝ',
    'aaaaaaeeeeiiiiooooouuuucnyyaaaaaaeeeeiiiiooooouuuucny');
$$;

create function public._hash(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_texto, 'UTF8')), 'hex');
$$;

create function public._novo_participante(p_id uuid, p_nome text, p_token_hash text) returns public.participantes
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public._limpar(p_nome); v_valor integer; p public.participantes;
begin
  if char_length(v_nome) < 2 or char_length(v_nome) > 30 then raise exception 'NOME_INVALIDO'; end if;
  if exists (select 1 from public.participantes
              where nome_norm = public._normalizar(v_nome) and removido_em is null) then
    raise exception 'NOME_EM_USO';
  end if;
  select valor_inicial into v_valor from public.config where id;
  insert into public.participantes (id, nome, nome_norm, token_hash, saldo)
  values (p_id, v_nome, public._normalizar(v_nome), p_token_hash, v_valor)
  returning * into p;
  insert into public.movimentos (participante_id, tipo, valor) values (p.id, 'inicial', v_valor);
  return p;
end $$;

create function public._venda_json(p_venda uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', v.id, 'codigo', v.codigo, 'presente', v.presente,
    'comprador_id', v.comprador_id, 'comprador', p.nome, 'valor', v.valor,
    'status', v.status, 'direto', v.direto, 'criada_em', v.criada_em,
    'paga_em', v.paga_em, 'encerrada_em', v.encerrada_em)
  from public.vendas v join public.participantes p on p.id = v.comprador_id
  where v.id = p_venda;
$$;

create function public._cobrar(p_venda uuid, p_direto boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.vendas; p public.participantes;
begin
  select * into v from public.vendas where id = p_venda;
  select * into p from public.participantes where id = v.comprador_id;
  if p.saldo < v.valor then raise exception 'SALDO_INSUFICIENTE'; end if;
  update public.participantes set saldo = saldo - v.valor where id = p.id;
  insert into public.movimentos (participante_id, venda_id, tipo, valor)
  values (p.id, v.id, 'compra', -v.valor);
  update public.vendas set status = 'paga', direto = p_direto, paga_em = now() where id = v.id;
  perform public._avisar();
end $$;

-- ===== participante =====

create function public.entrar(p_token uuid, p_nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.participantes; v_aberta boolean;
begin
  if p_token is null then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  perform public._travar();
  select * into p from public.participantes
   where token_hash = public._hash(p_token::text) and removido_em is null;
  if not found then
    select entrada_aberta into v_aberta from public.config where id;
    if not v_aberta then raise exception 'ENTRADA_FECHADA'; end if;
    p := public._novo_participante(gen_random_uuid(), p_nome, public._hash(p_token::text));
    perform public._avisar();
  end if;
  return jsonb_build_object('nome', p.nome, 'saldo', p.saldo);
end $$;

create function public.meu_estado(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.participantes; v_aberta boolean;
begin
  select entrada_aberta into v_aberta from public.config where id;
  select * into p from public.participantes
   where token_hash = public._hash(p_token::text) and removido_em is null;
  if not found then
    return jsonb_build_object('encontrado', false, 'entrada_aberta', v_aberta);
  end if;
  return jsonb_build_object('encontrado', true, 'nome', p.nome, 'saldo', p.saldo, 'entrada_aberta', v_aberta);
end $$;

create function public.ver_venda(p_token uuid, p_ref text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.vendas; p public.participantes;
begin
  select * into p from public.participantes
   where token_hash = public._hash(p_token::text) and removido_em is null;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  if p_ref ~ '^[0-9]{4}$' then
    select * into v from public.vendas where codigo = p_ref;
  elsif p_ref ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v from public.vendas where id = p_ref::uuid;
  end if;
  if v.id is null then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if v.comprador_id <> p.id then raise exception 'VENDA_DE_OUTRA_PESSOA'; end if;
  return jsonb_build_object('id', v.id, 'presente', v.presente, 'valor', v.valor,
                            'status', v.status, 'saldo', p.saldo);
end $$;

create function public.pagar(p_token uuid, p_venda uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.vendas; p public.participantes;
begin
  perform public._travar();
  select * into p from public.participantes
   where token_hash = public._hash(p_token::text) and removido_em is null;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  select * into v from public.vendas where id = p_venda;
  if not found then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if v.comprador_id <> p.id then raise exception 'VENDA_DE_OUTRA_PESSOA'; end if;
  if v.status = 'paga' then
    return jsonb_build_object('saldo', p.saldo, 'ja_paga', true);
  end if;
  if v.status = 'cancelada' then raise exception 'VENDA_CANCELADA'; end if;
  if v.status = 'desfeita' then raise exception 'VENDA_DESFEITA'; end if;
  perform public._cobrar(v.id, false);
  select * into p from public.participantes where id = p.id;
  return jsonb_build_object('saldo', p.saldo, 'ja_paga', false);
end $$;

create function public.recuperar(p_token uuid, p_codigo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.participantes;
begin
  if p_token is null then raise exception 'CODIGO_INVALIDO'; end if;
  perform public._travar();
  -- repetição depois de uma resposta perdida: a conta já é deste aparelho
  select * into p from public.participantes
   where token_hash = public._hash(p_token::text) and removido_em is null;
  if not found then
    select * into p from public.participantes
     where recup_hash = public._hash(btrim(p_codigo)) and recup_expira > now() and removido_em is null;
    if not found then raise exception 'CODIGO_INVALIDO'; end if;
    update public.participantes
       set token_hash = public._hash(p_token::text), recup_hash = null, recup_expira = null
     where id = p.id;
    perform public._avisar();
  end if;
  return jsonb_build_object('nome', p.nome, 'saldo', p.saldo);
end $$;

-- ===== admin =====

create function public.admin_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  return jsonb_build_object(
    'config', (select jsonb_build_object('valor_inicial', valor_inicial, 'entrada_aberta', entrada_aberta)
                 from public.config where id),
    'participantes', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'saldo', saldo,
                       'sem_celular', token_hash is null) order by saldo desc, nome)
        from public.participantes where removido_em is null), '[]'::jsonb),
    'vendas', coalesce((
      select jsonb_agg(public._venda_json(id) order by criada_em desc) from public.vendas), '[]'::jsonb));
end $$;

create function public.admin_criar_venda(
  p_id uuid, p_presente text, p_comprador uuid, p_valor integer, p_direto boolean
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_presente text := public._limpar(p_presente); p public.participantes;
        v_reservado bigint; v_codigo text;
begin
  perform public._exigir_admin();
  perform public._travar();
  if exists (select 1 from public.vendas where id = p_id) then
    return public._venda_json(p_id);
  end if;
  if char_length(v_presente) < 1 or char_length(v_presente) > 60 then raise exception 'PRESENTE_INVALIDO'; end if;
  if p_valor is null or p_valor < 1 then raise exception 'VALOR_INVALIDO'; end if;
  select * into p from public.participantes where id = p_comprador and removido_em is null;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  select coalesce(sum(valor), 0) into v_reservado from public.vendas
   where comprador_id = p.id and status = 'pendente';
  if p_valor > p.saldo - v_reservado then raise exception 'SALDO_INSUFICIENTE'; end if;
  loop
    v_codigo := (1000 + floor(random() * 9000))::integer::text;
    exit when not exists (select 1 from public.vendas where codigo = v_codigo);
  end loop;
  insert into public.vendas (id, codigo, presente, comprador_id, valor)
  values (p_id, v_codigo, v_presente, p.id, p_valor);
  if coalesce(p_direto, false) then
    perform public._cobrar(p_id, true);
  else
    perform public._avisar();
  end if;
  return public._venda_json(p_id);
end $$;

create function public.admin_debitar(p_venda uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.vendas;
begin
  perform public._exigir_admin();
  perform public._travar();
  select * into v from public.vendas where id = p_venda;
  if not found then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if v.status = 'pendente' then
    perform public._cobrar(v.id, true);
  elsif v.status <> 'paga' then
    raise exception 'VENDA_NAO_PENDENTE';
  end if;
  return public._venda_json(v.id);
end $$;

create function public.admin_cancelar(p_venda uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.vendas;
begin
  perform public._exigir_admin();
  perform public._travar();
  select * into v from public.vendas where id = p_venda;
  if not found then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if v.status = 'pendente' then
    update public.vendas set status = 'cancelada', encerrada_em = now() where id = v.id;
    perform public._avisar();
  elsif v.status <> 'cancelada' then
    raise exception 'VENDA_NAO_PENDENTE';
  end if;
  return public._venda_json(v.id);
end $$;

create function public.admin_desfazer(p_venda uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.vendas;
begin
  perform public._exigir_admin();
  perform public._travar();
  select * into v from public.vendas where id = p_venda;
  if not found then raise exception 'VENDA_NAO_ENCONTRADA'; end if;
  if v.status = 'paga' then
    update public.participantes set saldo = saldo + v.valor where id = v.comprador_id;
    insert into public.movimentos (participante_id, venda_id, tipo, valor)
    values (v.comprador_id, v.id, 'estorno', v.valor);
    update public.vendas set status = 'desfeita', encerrada_em = now() where id = v.id;
    perform public._avisar();
  elsif v.status <> 'desfeita' then
    raise exception 'VENDA_NAO_PAGA';
  end if;
  return public._venda_json(v.id);
end $$;

create function public.admin_valor_inicial(p_valor integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  perform public._travar();
  if p_valor is null or p_valor < 1 or p_valor > 1000000 then raise exception 'VALOR_INVALIDO'; end if;
  if exists (select 1 from public.vendas) then raise exception 'JA_HOUVE_VENDA'; end if;
  update public.config set valor_inicial = p_valor where id;
  update public.movimentos m set valor = p_valor
    from public.participantes p
   where m.participante_id = p.id and p.removido_em is null and m.tipo = 'inicial';
  update public.participantes set saldo = p_valor where removido_em is null;
  perform public._avisar();
end $$;

create function public.admin_entrada(p_aberta boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  perform public._travar();
  update public.config set entrada_aberta = p_aberta where id;
  perform public._avisar();
end $$;

create function public.admin_cadastrar(p_id uuid, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  perform public._travar();
  if exists (select 1 from public.participantes where id = p_id) then return; end if;
  perform public._novo_participante(p_id, p_nome, null);
  perform public._avisar();
end $$;

create function public.admin_renomear(p_id uuid, p_nome text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_nome text := public._limpar(p_nome);
begin
  perform public._exigir_admin();
  perform public._travar();
  if char_length(v_nome) < 2 or char_length(v_nome) > 30 then raise exception 'NOME_INVALIDO'; end if;
  if exists (select 1 from public.participantes
              where nome_norm = public._normalizar(v_nome) and removido_em is null and id <> p_id) then
    raise exception 'NOME_EM_USO';
  end if;
  update public.participantes set nome = v_nome, nome_norm = public._normalizar(v_nome)
   where id = p_id and removido_em is null;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  perform public._avisar();
end $$;

create function public.admin_remover(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.participantes;
begin
  perform public._exigir_admin();
  perform public._travar();
  select * into p from public.participantes where id = p_id;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  if p.removido_em is not null then return; end if;
  if exists (select 1 from public.vendas where comprador_id = p_id and status in ('pendente','paga')) then
    raise exception 'TEM_VENDAS';
  end if;
  update public.participantes
     set removido_em = now(), token_hash = null, recup_hash = null, recup_expira = null
   where id = p_id;
  perform public._avisar();
end $$;

create function public.admin_gerar_recuperacao(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_codigo text;
begin
  perform public._exigir_admin();
  perform public._travar();
  loop
    v_codigo := (100000 + floor(random() * 900000))::integer::text;
    exit when not exists (select 1 from public.participantes where recup_hash = public._hash(v_codigo));
  end loop;
  update public.participantes
     set recup_hash = public._hash(v_codigo), recup_expira = now() + interval '10 minutes'
   where id = p_id and removido_em is null;
  if not found then raise exception 'PARTICIPANTE_NAO_ENCONTRADO'; end if;
  return jsonb_build_object('codigo', v_codigo);
end $$;

create function public.admin_zerar(p_confirma text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  perform public._travar();
  if p_confirma is distinct from 'ZERAR' then raise exception 'CONFIRMACAO_INVALIDA'; end if;
  delete from public.movimentos where true;
  delete from public.vendas where true;
  delete from public.participantes where true;
  update public.config set entrada_aberta = true where id;
  perform public._avisar();
end $$;

-- ===== permissões =====

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.entrar(uuid, text), public.meu_estado(uuid), public.ver_venda(uuid, text),
  public.pagar(uuid, uuid), public.recuperar(uuid, text)
  to anon, authenticated;

grant execute on function
  public.admin_estado(), public.admin_criar_venda(uuid, text, uuid, integer, boolean),
  public.admin_debitar(uuid), public.admin_cancelar(uuid), public.admin_desfazer(uuid),
  public.admin_valor_inicial(integer), public.admin_entrada(boolean), public.admin_cadastrar(uuid, text),
  public.admin_renomear(uuid, text), public.admin_remover(uuid), public.admin_gerar_recuperacao(uuid),
  public.admin_zerar(text)
  to authenticated;
