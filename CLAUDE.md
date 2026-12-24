# Leilão de Natal

Web app de uso único: leilão de Natal em família, hoje à noite. Os lances são na voz. O app só controla dinheiro fictício. Quem comanda é o Marquinhos, sem suporte técnico por perto.

Prioridade, nesta ordem: não dar erro na hora, dinheiro sempre certo, simples de usar, bonito.

## Como trabalhar aqui

- Falar com o Diogo em português, curto e direto, sem travessões.
- Textos do app em português simples. Quem usa tem de criança a avó.
- Commits pequenos direto na `main` (a Vercel publica dela) e push ao fim de cada etapa.
- Não acrescentar funcionalidade fora deste documento. Dúvida que muda regra de dinheiro: perguntar.
- O repositório é público: nunca commitar senha, `service_role`, e-mail ou sobrenome de alguém.
- Se um teste falhar, dizer. Nunca entregar como testado o que não foi.

## Supabase

- Projeto `leilao-natal`, ref `lsiycjsucylpujhcvnec`, região `sa-east-1`, plano grátis, organização "Pessoal" (conector com rótulo **Diogo - Pessoal**).
- **Nunca tocar em outro projeto** (`Casamento`, `site-pessoal-dev`, `database-forms`). Conferir o `project_id` antes de cada escrita.
- Todo SQL de estrutura fica em `supabase/migrations/` e é aplicado com `apply_migration`, com conteúdo idêntico.
- O banco foi entregue vazio e sem nenhum organizador. `scripts/teste-fluxo.mjs` e o teste de navegador apagam os dados: nunca rodar durante a festa.

## Stack

React + Vite + TypeScript, `@supabase/supabase-js`, `qrcode.react` (gerar QR), `qr-scanner` (ler QR, funciona no Safari). CSS puro com variáveis. Sem biblioteca de UI, de estado ou de rotas.

```
supabase/migrations/   SQL
src/lib/               supabase.ts, api.ts (RPC, timeout, retry), erros.ts, sessao.ts, useAoVivo.ts
src/participante/      Entrar, Carteira, Pagar, Recuperar
src/admin/             Login, Vender, Ranking, Historico, Ajustes
src/ui/                Botao, Campo, Etiqueta, Folha, Aviso
src/estilos.css        tokens e base
scripts/teste-fluxo.mjs
vercel.json            rewrite de tudo para /index.html
```

Rotas, lidas de `location.pathname`: `/`, `/pagar/:ref`, `/recuperar/:codigo`, `/admin`.

`VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` ficam em `.env.production` commitado. As duas são públicas por natureza (vão no bundle) e isso evita deploy quebrado por variável esquecida. A segurança está no banco, não nelas.

## Arquitetura

```
participante (anon + token do aparelho) ─┐
                                         ├─ RPC ─> funções Postgres ─> tabelas
marquinhos (Supabase Auth) ──────────────┘               │
        ▲                                                │
        └── Realtime Broadcast "mudou" (sem dados) <─────┘
```

1. **O front nunca lê nem escreve tabela.** Só chama RPC. RLS ligado em tudo, sem policy, e grants revogados.
2. **Realtime só avisa, não carrega dado.** Cada mutação manda um evento vazio `mudou` no canal público `leilao`. Quem recebe busca o próprio estado por RPC. Assim o ranking não vaza.
3. **Um lock global.** Toda função que muda algo começa travando a linha única de `config`. Tudo roda em fila, sem corrida e sem deadlock. Para uma família sobra desempenho.
4. **Tudo que muda dinheiro é idempotente.** Repetir a mesma chamada dá o mesmo resultado, então o front pode tentar de novo sem medo.

Não usar login anônimo do Supabase: tem limite por IP e a família toda estará no mesmo wifi.

## Regras de negócio

**Dinheiro**
- Valores em reais inteiros (`integer`), sem centavos. Venda tem valor mínimo de 1.
- `saldo` nunca negativo (`check` na tabela, além da função).
- Só existem estes movimentos: `inicial`, `compra`, `estorno`. Não há transferência entre participantes.
- Invariante: `saldo = soma dos movimentos` do participante. O teste confere isso.

**Participante**
- Entra só com o nome (2 a 30 caracteres) e só se a entrada estiver aberta. Começa com `config.valor_inicial` (padrão 500).
- Nome único entre ativos, ignorando maiúsculas, acentos e espaços extras. "José" e " jose " são iguais.
- A identidade é um UUID gerado no aparelho e salvo no `localStorage` **antes** de chamar `entrar`. O banco guarda só o hash. Chamar `entrar` de novo com o mesmo token devolve a mesma conta.
- Vê só o próprio nome e saldo.

**Venda**
- Estados: `pendente` -> `paga` -> `desfeita`, ou `pendente` -> `cancelada`. Nenhuma outra transição.
- O `id` é gerado no front do admin e reaproveitado no retry. Se já existe, a função devolve a venda existente.
- Código de 4 números (1000 a 9999), único entre todas as vendas, nunca reaproveitado até zerar.
- Ao criar, recusar se o valor passar do saldo menos as vendas pendentes do comprador.
- Só o comprador paga. Outra pessoa recebe `VENDA_DE_OUTRA_PESSOA`, sem ver presente nem valor.
- Pagar de novo venda já paga pelo mesmo comprador é sucesso (`ja_paga: true`), sem nova cobrança.
- Debitar direto: o admin marca como paga na criação ou numa pendente. É o caminho da criança sem celular.
- Desfazer devolve o valor uma vez só.

**Admin**
- É admin quem tem o `user_id` em `admins`. Ter conta no Auth não basta. Toda função `admin_*` verifica isso primeiro.
- Valor inicial: só muda se não existir nenhuma linha em `vendas`. Vale para quem já entrou e para os próximos.
- Fechar a entrada bloqueia só gente nova. Recuperação e cadastro pelo admin continuam.
- Recuperar conta: gera código de 6 números, uso único, 10 minutos. Quem resgata troca o token: mesma conta, mesmo saldo, e o aparelho antigo perde o acesso.
- Criança sem celular: participante sem token. Pode ganhar celular depois pela recuperação.
- Remover: recusar se houver venda pendente ou paga (cancelar ou desfazer antes). É remoção lógica e libera o nome.
- Zerar tudo: apaga vendas, movimentos e participantes, reabre a entrada e mantém valor inicial e admins. Exige digitar ZERAR.

## Modelo de dados

```sql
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
  token_hash text unique,            -- null = sem celular ou removido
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
  valor integer not null,            -- compra é negativa
  criado_em timestamptz not null default now(),
  check ((tipo = 'inicial') = (venda_id is null))
);
-- segunda barreira contra cobrança ou estorno em dobro
create unique index movimentos_uma_vez on public.movimentos (venda_id, tipo) where venda_id is not null;
create unique index movimentos_um_inicial on public.movimentos (participante_id) where tipo = 'inicial';
```

## Funções

Todas `security definer set search_path = ''`, com nomes qualificados (`public.`, `auth.`, `realtime.`), retornando `jsonb`. Erro de regra: `raise exception 'CODIGO'` e o front traduz em `erros.ts`.

| Função | Quem | Retorno ou regra |
|---|---|---|
| `entrar(p_token uuid, p_nome text)` | anon | `{nome, saldo}` |
| `meu_estado(p_token uuid)` | anon | `{encontrado, nome, saldo, entrada_aberta}` |
| `ver_venda(p_token uuid, p_ref text)` | anon | `p_ref` é o uuid ou o código. `{id, presente, valor, status, saldo}` |
| `pagar(p_token uuid, p_venda uuid)` | anon | `{saldo, ja_paga}`. Paga sempre por id, nunca por código |
| `recuperar(p_token uuid, p_codigo text)` | anon | `{nome, saldo}` |
| `admin_estado()` | admin | `{config, participantes[], vendas[]}` |
| `admin_criar_venda(p_id, p_presente, p_comprador, p_valor, p_direto)` | admin | venda com código |
| `admin_debitar(p_venda)` | admin | pendente -> paga, `direto = true` |
| `admin_cancelar(p_venda)` | admin | pendente -> cancelada |
| `admin_desfazer(p_venda)` | admin | paga -> desfeita, com estorno |
| `admin_valor_inicial(p_valor)` | admin | ajusta saldos e movimentos `inicial` |
| `admin_entrada(p_aberta)` | admin | |
| `admin_cadastrar(p_id, p_nome)` | admin | sem token, idempotente por id |
| `admin_renomear(p_id, p_nome)` | admin | |
| `admin_remover(p_id)` | admin | zera `token_hash` |
| `admin_gerar_recuperacao(p_id)` | admin | `{codigo}`, mostrado uma vez |
| `admin_zerar(p_confirma text)` | admin | exige `'ZERAR'` |

Repetir `admin_debitar`, `admin_cancelar`, `admin_desfazer` ou `admin_remover` quando já está no estado final é sucesso. Outra transição inválida: `VENDA_NAO_PENDENTE` ou `VENDA_NAO_PAGA`.

Internas, sem grant: `_travar()`, `_avisar()`, `_exigir_admin()`, `_normalizar(text)`, `_hash(text)`, `_cobrar(venda, direto)`. `pagar`, `admin_debitar` e a venda direta usam o mesmo `_cobrar`.

Códigos de erro: `NOME_INVALIDO`, `NOME_EM_USO`, `ENTRADA_FECHADA`, `PARTICIPANTE_NAO_ENCONTRADO`, `VENDA_NAO_ENCONTRADA`, `VENDA_DE_OUTRA_PESSOA`, `VENDA_CANCELADA`, `VENDA_DESFEITA`, `VENDA_NAO_PENDENTE`, `VENDA_NAO_PAGA`, `PRESENTE_INVALIDO`, `VALOR_INVALIDO`, `SALDO_INSUFICIENTE`, `JA_HOUVE_VENDA`, `TEM_VENDAS`, `CODIGO_INVALIDO`, `CONFIRMACAO_INVALIDA`, `NAO_AUTORIZADO`.

Referência do pagamento:

```sql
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

  perform public._cobrar(v.id, false);   -- confere saldo, debita, grava movimento, marca paga, avisa
  select * into p from public.participantes where id = p.id;
  return jsonb_build_object('saldo', p.saldo, 'ja_paga', false);
end $$;
```

Cuidados de implementação:
- `_travar()`: `perform 1 from public.config where id for update`.
- `_avisar()`: `realtime.send('{}'::jsonb, 'mudou', 'leilao', false)` dentro de `begin ... exception when others then null; end`. Falha de aviso nunca derruba pagamento.
- `_normalizar`: `lower` + `translate` dos acentos + colapsar espaços. `_hash`: `encode(sha256(convert_to($1,'UTF8')),'hex')`. Dispensa extensão.
- O Supabase bloqueia `delete`/`update` sem `where` vindos da API. Em `admin_zerar` e `admin_valor_inicial`, usar `where true`.
- Ordem ao zerar: movimentos, vendas, participantes.
- Capturar `unique_violation` do nome e devolver `NOME_EM_USO`.
- Permissões, no fim da migration: `revoke all` nas tabelas para `anon` e `authenticated`; `revoke execute` em todas as funções para `public, anon, authenticated`; depois grant explícito. Funções de participante para `anon, authenticated`; `admin_*` só para `authenticated`.
- Rodar `get_advisors`. Avisos de "RLS sem policy" e de função `security definer` exposta são esperados neste desenho. Qualquer outro, resolver.

## Front: resistência a falhas

- `api.ts`: timeout de 8 s, até 3 tentativas com espera curta, só para erro de rede ou 5xx. Erro de regra não repete.
- Botão que muda algo trava no primeiro toque e mostra progresso.
- Se as tentativas do pagamento acabarem, não dizer que falhou. Mostrar "Sem internet. Vamos conferir se o pagamento passou" e consultar `ver_venda` ao reconectar.
- `useAoVivo`: busca ao abrir, no evento `mudou`, no `SUBSCRIBED`, em `visibilitychange`, `online` e `pageshow`, e por consulta periódica (participante 10 s, admin 5 s, só com a tela visível). No participante, atraso aleatório de até 300 ms.
- Descartar resposta mais antiga que a última aplicada.
- **Erro de rede nunca apaga a sessão.** Só voltar para a entrada quando `meu_estado` responder `encontrado: false`.
- Manter o último saldo na tela quando offline, com aviso discreto "Reconectando".
- Error boundary global com botão "Recarregar".
- `localStorage` bloqueado (aba privada): avisar antes de deixar entrar.

**QR e câmera**
- O QR leva `${origin}/pagar/<uuid da venda>`. Preto no branco, margem de 4 módulos, no mínimo 260 px, com o código de 4 números grande embaixo.
- O leitor interno só aceita URL da própria origem com `/pagar/`. Qualquer outro QR: "Esse QR não é do leilão".
- Pedir a câmera só depois de um toque. Negada, ausente ou com erro: ir para o campo de código. O campo também fica sempre visível abaixo da câmera.
- Desligar a câmera ao sair da tela.
- Abrir `/pagar/...` nunca paga sozinho. Sempre mostra presente, valor e saldo depois, e pede confirmação.
- **Caso comum:** a pessoa entrou num navegador e a câmera do celular abriu outro. Sem sessão em `/pagar/...`, não oferecer cadastro novo como ação principal. Mostrar: "Abra o leilão no navegador em que você entrou e digite o código", com o código visível.
- O código da venda só aparece nessa tela se vier na URL: usar `/pagar/<uuid>?c=1234`.

**WhatsApp**
- Detectar navegador embutido por user agent (`WhatsApp`, `FBAN`, `FBAV`, `Instagram`, `; wv)`) e mostrar aviso em tela cheia antes da entrada, com "Copiar link" e como abrir no Safari ou Chrome.
- A detecção falha às vezes, então a tela de entrada sempre traz a linha: "Use o Safari ou o Chrome, não o navegador do WhatsApp".

## Telas

**Participante** (uma coisa por tela)
1. Entrar: nome e botão "Entrar no leilão".
2. Carteira: saldo enorme na etiqueta, botão "Pagar" fixo embaixo.
3. Pagar: câmera e campo de código -> conferência (presente, valor, saldo depois) -> "Pagar R$ 120" -> sucesso.
4. Recuperar: "Já entrei antes" na tela inicial, pede o código do Marquinhos.

**Admin** (quatro abas embaixo)
1. Vender: comprador com busca e valor. O presente é surpresa, então não se digita: o front envia `Presente N`. Ações "Gerar QR" e "Debitar direto". Depois, tela do QR que muda sozinha para "Pago". Lista de pendentes para reabrir o QR ou cancelar.
2. Ranking: pessoas por saldo. Tocar abre folha com renomear, recuperar acesso e remover. Botão para cadastrar quem está sem celular.
3. Histórico: todas as vendas com estado e hora. Desfazer nas pagas.
4. Ajustes: link e QR de convite, entrada aberta ou fechada, valor inicial, zerar tudo, sair.

Cancelar, desfazer, debitar direto e remover pedem confirmação dizendo nome e valor.

## Visual

Direção: noite de Natal calma, com acabamento de app da Apple. O Natal vem da cor, da etiqueta de presente e de um único momento de neve. Muito espaço, tipografia grande, pouca coisa na tela.

**Elemento marcante:** a etiqueta de presente. Cartão branco com um furo no topo e um cordão dourado fino em SVG. O saldo aparece nela, e a conferência, o QR e o recibo repetem a mesma forma.

```css
:root {
  --noite: #0B2A20;      /* fundo do participante */
  --pinheiro: #14523D;   /* ação principal no claro */
  --neve: #F4F7F5;       /* fundo do admin */
  --papel: #FFFFFF;
  --tinta: #12211B;
  --tinta-2: #5A6B63;
  --linha: #DDE5E0;
  --fita: #B3202C;       /* fita, e texto de ação destrutiva */
  --ouro: #D9B25F;       /* só cordão e detalhes, nunca texto no claro */
  --raio-cartao: 24px;
  --raio-controle: 14px;
  --sombra: 0 12px 32px rgb(5 25 18 / .18);
  --fonte: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
```

- Participante: fundo `--noite`, etiqueta branca, botão branco com texto `--noite`. Admin: fundo `--neve`, cartões brancos em lista agrupada estilo iOS, botão `--pinheiro`.
- Fonte do sistema: vira San Francisco no iPhone e não depende de download. Saldo 64px/700, título 28/700, corpo 17/400, apoio 15/400. Números com `tabular-nums`.
- Espaços em múltiplos de 4, margem lateral de 20. Toque mínimo de 48px. Campos com 17px, porque menos de 16 faz o iPhone dar zoom.
- Usar `100dvh` e `env(safe-area-inset-*)`. Largura máxima de 480px, centralizado no desktop.
- Movimento: 200 a 300 ms, `cubic-bezier(.2,.8,.2,1)`. O saldo conta até o novo valor. Neve caindo só no sucesso do pagamento, por 2 s, em CSS. Respeitar `prefers-reduced-motion`.
- Foco visível, contraste AA, `aria-live` no saldo e nos avisos.
- Moeda: `R$ 1.250`, sem centavos.
- Ícones em traço fino, SVG inline.

Proibido: emoji, Papai Noel, rena, pisca-pisca, gorro, fonte cursiva, vermelho e verde lado a lado em blocos grandes, degradê roxo, vidro fosco, brilho neon, neve permanente, cartão dentro de cartão, texto em maiúsculas espaçadas.

Tom: "Pago. O Panetone é seu." em vez de "Transação concluída com sucesso". Erro diz o que fazer: "Já tem uma Maria no leilão. Tente Maria Clara".

## Ordem de execução

1. Projeto criado.
2. Liberar a rede da sessão num pedido só: gerenciadores de pacote (npm) e `<ref>.supabase.co`. Até ser aprovado, `npm install` e os testes contra o banco não rodam. Consultar `get_environment` antes.
3. Migration, permissões, `get_advisors`.
4. `scripts/teste-fluxo.mjs` passando, antes de fazer tela.
5. Front do participante, depois admin.
6. Teste de ponta a ponta no navegador e capturas para revisar o visual.
7. Limpar os dados de teste, push e entrega.

## Testes obrigatórios

Usuário admin de teste: criado por SQL com senha aleatória que fica fora do repositório, apagado no fim.

**Banco, com 15 participantes em paralelo**
- 15 `entrar` simultâneos; dois com o mesmo nome (um passa); o mesmo token 5 vezes (uma conta).
- 10 vendas pagas ao mesmo tempo, cada `pagar` disparado 5 vezes: uma cobrança por venda.
- Pagar e cancelar a mesma venda ao mesmo tempo: só um vence, saldo coerente.
- Pagar e debitar direto ao mesmo tempo: uma cobrança.
- Desfazer 5 vezes: um estorno.
- Outra pessoa tenta pagar; saldo insuficiente; código errado.
- Valor inicial antes e depois da primeira venda; entrada fechada; remover com venda; recuperar (token antigo deixa de valer, código não serve duas vezes).
- `anon`, e usuário logado que não é admin: sem acesso a nenhuma tabela nem a `admin_*`.
- No fim: `saldo = soma dos movimentos` para todos e nenhum negativo.

**Navegador (Playwright, 390x844), admin e 3 participantes em contextos separados**
- Fluxo completo com saldo e ranking atualizando sozinhos.
- Clique duplo em pagar; recarregar e continuar logado; ficar offline e voltar.
- Realtime bloqueado: a consulta periódica atualiza.
- Câmera negada cai no código. QR gerado é decodificável e aponta para a URL certa.
- Aviso do WhatsApp com user agent simulado.
- `npm run build` sem erro e console limpo.

Aqui só há Chromium. A câmera no Safari do iPhone **não** dá para testar neste ambiente: dizer isso na entrega e pedir o ensaio com um iPhone e um Android reais.

## Entrega

Mensagem final curta, com: o que foi testado e o que não foi, link do repositório e estes três roteiros:
1. Publicar na Vercel (importar o repositório, preset Vite, deploy, testar o link).
2. Criar o login do Marquinhos: Supabase > Authentication > Users > Add user, com confirmação automática, e depois no SQL Editor: `insert into public.admins select id from auth.users where email = 'EMAIL';`
3. Cinco passos para o Marquinhos usar na hora, em linguagem de WhatsApp.
