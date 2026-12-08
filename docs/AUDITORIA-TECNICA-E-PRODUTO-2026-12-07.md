# Auditoria técnica e de produto — 07/12/2026

Auditoria de leitura sobre o repositório `main` (HEAD `45ac1ec`), com foco em
erros, bugs, riscos e melhorias de estrutura/design. Nenhum arquivo de aplicação
foi alterado.

## Escopo e método

- 96.208 linhas em `src` (fora testes), 165 migrations, 23 Edge Functions, 121
  arquivos de teste.
- Verificações executadas neste ambiente: `tsc --noEmit` **aprovado** (com
  `strict`, `noUncheckedIndexedAccess` e `exactOptionalPropertyTypes`).
- `vitest run` e `eslint` **não puderam ser executados** neste sandbox: o Vite
  falha ao iniciar por restrição de `spawn` (EPERM) e o lint completo excedeu o
  tempo disponível. Portanto a contagem de testes citada nos documentos não foi
  reconferida aqui.
- Leitura dirigida de rotas, hooks, componentes de layout, cliente Supabase,
  headers de segurança, migrations sensíveis e documentação de GO/NO-GO.
- Alegações de estado de banco foram tratadas como **não verificáveis a partir do
  código**: o repositório não prova o que está aplicado no SMS2.

## O que já está sólido (não regredir)

1. Tipagem estrita e tipos gerados do banco; cliente Supabase único e tipado
   (`src/lib/db.ts`), sem o antigo alias não tipado.
2. Autorização no banco (RLS, chaves compostas, RPCs com validação de escopo) e
   middleware CSRF para server functions (`src/start.ts`).
3. Headers de segurança aplicados no servidor (`src/lib/security-headers.ts`),
   com CSP, HSTS condicional, `nosniff` e `Permissions-Policy`.
4. Tratamento de erro de SSR para o caso em que o h3 engole a exceção
   (`src/server.ts`).
5. Copy de erro em português, específica e consistente nas telas.
6. Design tokens semânticos em OKLCH, dark mode implementado, `EmptyState`,
   `Skeleton` e `Alert` usados em boa parte das telas.
7. Cuidado acima da média com descarte de respostas assíncronas em troca de
   Secretaria em `documentos.tsx` e `processos.tsx` (`requisicaoRef`).
8. CI abrangente: testes, build, `tsc`, `tsgo`, lint, `deno check`, `db reset`,
   pgTAP e roundtrip de backup criptografado em banco descartável.

---

## P0 — Bloqueadores (corrigir antes de expor a qualquer usuário real)

### 1. Home pública é servida pelo SSR sem conteúdo algum (só spinner)
- Evidência: `src/routes/index.tsx:38-44` retorna `<Loader2>` enquanto
  `loading || session`; `loading` nasce `true` em `src/hooks/use-auth.tsx:42` e
  só muda dentro de `useEffect` (`use-auth.tsx:44-50`). O SSR está ligado
  (`src/routeTree.gen.ts:539`, `ssr: true`) e nenhuma rota usa
  `loader`/`beforeLoad`.
- Impacto: Googlebot e previews sociais recebem uma página sem `<h1>` e sem
  texto; o LCP da landing page só começa depois de baixar JS e resolver sessão.
- Correção: renderizar `<SiteHome />` por padrão e tratar o redirecionamento de
  usuário autenticado depois da hidratação (ou resolver a sessão em
  `beforeLoad`/cookie no servidor).

### 2. CSP bloqueia chamadas que o próprio app faz no navegador
- Evidência: `src/lib/security-headers.ts:56` libera apenas `*.supabase.co`,
  `brasilapi.com.br` e `minhareceita.org`. Mas `src/lib/cep.ts:20` usa
  `viacep.com.br` (fallback de CEP) e `src/lib/cep.ts:57` usa
  `servicodados.ibge.gov.br` (lista de municípios), consumido por
  `src/components/supplier-address.tsx:24`.
- Impacto: em produção, o seletor de município do cadastro de fornecedor fica
  permanentemente em "Consulta indisponível" e o fallback de CEP nunca funciona.
  Só o BrasilAPI mascara parcialmente o problema.
- Correção: mover CEP/IBGE para uma Edge Function (melhor, evita expor o CEP
  digitado a terceiros) ou, no mínimo, alinhar `connect-src` ao inventário real
  de integrações e cobrir com teste em `security-headers.test.ts`.

### 3. GED baixa o conteúdo integral de todos os documentos e modelos
- Evidência: `src/routes/_authenticated/documentos.tsx:1236-1253` usa
  `carregarTodasAsPaginas` com `.select("*")` em `document_templates` e
  `generated_documents`. Essas tabelas carregam `content`,
  `content_snapshot`, `process_snapshot` e `variables_snapshot`
  (`src/integrations/supabase/types.ts:973,1221,1223`). O mesmo padrão aparece
  em `documentos.tsx:1978` (versões de modelo) e `:2165,2173`.
- Impacto: cada abertura da aba Documentos transfere o histórico documental
  inteiro da Secretaria (vários MB com o tempo), com memória proporcional.
- Correção: listar apenas as colunas usadas na tabela e buscar o texto sob
  demanda ao abrir o visualizador; limitar/paginar por aba e usar `count`
  separado.

### 4. Dados pessoais do titular expostos em páginas públicas e indexáveis
- Evidência: `src/routes/privacidade.tsx:32` e `:71` e `src/routes/termos.tsx:34`
  publicam **CPF, endereço residencial completo e e-mail pessoal** do
  responsável, em duas páginas abertas e liberadas por `public/robots.txt`
  (`Allow: /` para todos os agentes).
- Impacto: risco direto de LGPD/segurança (dado pessoal em página indexável,
  sem necessidade), além de prejudicar a percepção de maturidade institucional
  do produto.
- Correção: substituir por razão social/CNPJ da pessoa jurídica e um canal
  institucional (`privacidade@…`); se a pessoa física precisar constar, usar
  documento contratual, não a página pública.

### 5. Páginas de Privacidade e Termos estão sem estilo
- Evidência: `src/routes/privacidade.tsx:28` e `src/routes/termos.tsx:28` usam
  `prose prose-neutral dark:prose-invert …`, mas `@tailwindcss/typography` não
  existe em `package.json` nem em `bun.lock`.
- Impacto: as classes `prose*` são inertes; o texto legal renderiza como
  parágrafos corridos sem espaçamento, hierarquia ou lista — justamente as duas
  páginas que passam credibilidade jurídica.
- Correção: instalar `@tailwindcss/typography` e declará-lo em `styles.css`
  (`@plugin "@tailwindcss/typography"`), ou escrever um bloco de estilos próprio.

### 6. Página de erro catastrófico em inglês e fora do design system
- Evidência: `src/lib/error-page.ts:1-29` devolve `lang="en"`, título
  "This page didn't load" e botões em inglês, com CSS inline e apenas tema claro.
- Impacto: é a tela que o usuário vê quando o SSR falha; num produto pt-BR para
  órgãos públicos, parece outro sistema.
- Correção: traduzir, aplicar a identidade (tokens/`Public Sans`), suportar dark
  mode e remover o `onclick` inline (usar link para `/` e um botão com handler
  servido pelo próprio bundle, ou simplesmente dois links).

### 7. `/admin-master` sem sessão renderiza tela em branco
- Evidência: `src/routes/admin-master.tsx:739` faz `if (!session) return null;`.
- Impacto: quem abre a URL deslogado (ou sai pelo gate de MFA) fica numa página
  vazia, sem mensagem e sem caminho de volta.
- Correção: redirecionar para `/entrar?portal=master` com `replace` ou mostrar o
  card de acesso restrito com CTA de login.

---

## P1 — Bugs e riscos relevantes

### 8. Chave FiscalAPI da Secretaria permanece em `localStorage`
- Evidência: `src/lib/fiscalapi-client.ts:92-119` grava/lê a chave em
  `primus_fiscalapi_key__<tenantId>`; `:259-290` monta a chamada com header
  `X-API-Key` direto do browser. `src/components/settings/tenant-integrations-settings.tsx:180`
  ainda lê esse valor legado para pré-preencher o campo.
- Impacto: credencial paga do tenant exposta a qualquer usuário do mesmo
  navegador e a qualquer XSS (agravado pelo item 11); convive com o cofre
  (`*_ciphertext` + Vault) que já existe no servidor.
- Correção: remover o caminho legado (`localStorage.removeItem` incondicional no
  bootstrap), usar apenas `consultarCertidoesViaServidor` e rotacionar as chaves
  que já passaram pelo navegador.

### 9. Token do portal do fornecedor é legível com permissão somente de leitura
- Evidência: política `p_supplier_portal_tokens_select` exige apenas
  `suppliers:view` (`supabase/migrations/20261124110000_supplier_portal.sql:57-59`),
  e a listagem traz a coluna `token` em claro
  (`src/lib/supplier-portal.ts:214-224`). Esse token autoriza escrita anônima em
  `supplier_documents` via `submit_supplier_portal_document`.
- Impacto: perfil de consulta pode se passar pelo fornecedor externo e enviar
  documentos ao checklist de homologação.
- Correção: exigir `suppliers:update` para ler o token (ou expor só o `id`/hash na
  UI) e revogar tokens ao reduzir permissão de um usuário, no banco.

### 10. CSP e `X-Frame-Options` são decididos por cabeçalho do cliente
- Evidência: `src/lib/security-headers.ts:15-16` confia primeiro em
  `x-forwarded-host`; `:46-48` e `:75-77` relaxam `frame-ancestors` e removem
  `X-Frame-Options: DENY` quando o host "parece" Lovable.
- Impacto: um `X-Forwarded-Host: algo.lovable.app` forjado (origem alcançável
  diretamente) transforma a produção em página enquadrável e amplia a allowlist.
- Correção: derivar o host de `request.url`/`Host` validado contra uma allowlist
  de produção no servidor e nunca relaxar proteção a partir de header do cliente.

### 11. `script-src 'unsafe-inline'` anula a defesa anti-XSS
- Evidência: `src/lib/security-headers.ts:52`.
- Impacto: qualquer injeção de `<script>` executa — exatamente o vetor que leria a
  chave do item 8.
- Correção: nonce por resposta no SSR (mantendo hash apenas para o bootstrap do
  TanStack Start) e remoção do `'unsafe-inline'`.

### 12. Sino de alertas carrega dados do tenant inteiro em **todas** as páginas
- Evidência: `src/components/sino-alertas.tsx:186-267`, montado no layout em
  `src/routes/_authenticated.tsx:245`. O efeito busca `contracts` com join de
  fornecedor, `supplier_documents`, acompanhamentos, cotações e ainda
  `contract_items`/`contract_item_movements` **sem filtro de data**
  (`sino-alertas.tsx:245,259`) — tabela que cresce para sempre.
- Impacto: ~6 consultas pesadas somadas ao carregamento de toda rota, inclusive
  quando o sino nunca é aberto.
- Correção: carregar sob demanda ao abrir o popover e substituir por uma RPC
  agregada com `limit`; filtrar movimentos por janela de contratos vigentes.

### 13. Bootstrap de tenant em 4 idas e voltas sequenciais; React Query ocioso
- Evidência: `src/hooks/use-tenant.tsx:112-180` executa em série
  `platform_admins` → RPC `accept_my_tenant_invitations` → `tenant_memberships` →
  RPC de suporte; `ConteudoPortal` bloqueia o `<Outlet/>` com spinner
  (`src/routes/_authenticated.tsx:445-451`). `src/router.tsx:6` cria
  `new QueryClient()` sem defaults e apenas 4 arquivos usam `useQuery`.
- Impacto: ~4 RTT em série em cada login/hard refresh; toda navegação refaz o
  download completo dos dados da página.
- Correção: uma RPC `get_my_bootstrap` (tenants + suporte + capacidades), cache
  com React Query (`staleTime` de minutos) e paralelização do que é independente.

### 14. Checagem de administrador global repetida a cada navegação
- Evidência: `src/routes/_authenticated.tsx:322-357` — o efeito tem `pathname`
  nas dependências e refaz `platform_admins` + `get_my_platform_staff_access` a
  cada clique no menu; a mesma checagem já existe em `use-tenant.tsx:112-117` e
  `use-platform-admin.tsx:148-166`.
- Impacto: 2 requisições extras por navegação, em todos os perfis.
- Correção: remover `pathname` das dependências, separar o redirect e expor
  `isPlatformAdmin/isPlatformStaff` do provider que já carrega isso.

### 15. Processos: `select("*")` e recomputo O(n×m) a cada tecla
- Evidência: `src/routes/_authenticated/processos.tsx:305-323` carrega todos os
  processos e todos os itens com `select("*")`; `progresso()` filtra itens a cada
  chamada (`:358-363`) e é chamado por card (`:677,679`) e por linha de CSV;
  o `useState` de busca (`:277`) dispara tudo de novo a cada caractere.
- Impacto: com alguns milhares de itens, digitar na busca engasga a tela.
- Correção: pré-agregar progresso em `Map` com `useMemo`, filtrar/paginar no
  servidor por etapa e virtualizar o kanban.

### 16. Troca de Secretaria pode aplicar dados da organização anterior
- Evidência: `src/routes/_authenticated/configuracoes.tsx:255-333`
  (`carregarSecretaria`) não tem token de requisição nem checagem de tenant
  atual, ao contrário do padrão já usado em `documentos.tsx:1146-1147` e
  `processos.tsx:285-326`. `use-tenant.tsx:98-191` também aplica `setState` de
  resposta antiga após logout/troca.
- Impacto: dados de outra Secretaria aparecem na tela nova; risco de decisão
  errada e de vazamento visual entre tenants.
- Correção: replicar `requisicaoRef`/`tenantRef` nesses pontos e descartar
  respostas cujo tenant não seja o atual.

### 17. Chunks pesados no caminho inicial
- Evidência: `src/routes/admin-master.tsx:33-43` importa estaticamente todas as
  abas; `src/routes/_authenticated/relatorios.tsx:20-33` importa `recharts`
  direto. No build local: `BarChart-DmGTDpZ-.js` 374 KB,
  `admin-master-UipBfOU1.js` 217 KB, `processos-*` 205 KB, `fornecedores-*` 224 KB.
- Impacto: qualquer acesso ao Master baixa gráficos mesmo sem abrir a aba;
  qualquer acesso a Processos baixa 14 diálogos.
- Correção: `lazy`/`lazyRouteComponent` por aba e por diálogo, e import dinâmico
  de `recharts` só dentro do componente de gráfico.

### 18. `supabase-js` no caminho crítico da landing page
- Evidência: `src/routes/index.tsx:5` importa `useAuth` →
  `src/integrations/supabase/client.ts`; o bundle `client-BKx6TRsj.js` tem 218 KB
  e é dependência do entry de `/`.
- Impacto: +218 KB de JS antes de qualquer conteúdo visível para um visitante que
  talvez nunca faça login.
- Correção: tirar o `AuthProvider` do caminho da home (checar sessão por cookie/
  `/api/me`) ou separar a área autenticada em `/app`.

### 19. Ações destrutivas confirmadas por `window.confirm`
- Evidência: `documentos.tsx:1994` (restaurar versão), `:3020`, `:3167`;
  `fornecedores.tsx:723,731` (corrigir CNPJ de fornecedor já vinculado).
- Impacto: diálogo nativo do navegador, sem foco gerenciado, sem contexto do
  impacto e sem a identidade do produto; em mobile parece aviso do navegador.
- Correção: migrar para `AlertDialog` com descrição do efeito e ação destrutiva
  explícita.

### 20. Vocabulário de rollout exposto ao servidor público
- Evidência: `<Badge variant="secondary">Fase 2.1</Badge>` em
  `src/routes/_authenticated/fornecedores.tsx:1001`; alerta citando "Fase 1" e
  "implantação controlada no banco" em
  `src/routes/_authenticated/organizacoes.tsx:413`.
- Impacto: quebra a confiança de quem usa o sistema em produção; linguagem de
  backlog vazando para a interface.
- Correção: remover o badge e reescrever o alerta em linguagem operacional.

### 21. Landmarks e navegação por teclado
- Evidência: `<main>` aninhado — layout em `src/routes/_authenticated.tsx:284` e
  outra `<main>` em `painel.tsx:368` e `fluxos.tsx:499`; não existe skip link em
  nenhum lugar; `aria-label` aplicado a `<div>` sem role em `painel.tsx:409,621`
  e `documentos.tsx:3271-3274`.
- Impacto: HTML inválido, dois landmarks `main` para leitor de tela e falha
  WCAG 2.4.1 (nível A) para teclado.
- Correção: trocar as `<main>` internas por `<div>`/`<section>`, adicionar
  "Pular para o conteúdo" no `__root` e usar `role="region"`/`status` onde o
  `aria-label` importa.

### 22. Metade do produto ignora os tokens semânticos de cor
- Evidência: 270 ocorrências de paleta crua (`emerald/amber/rose/sky/indigo/…`)
  em `src`; exemplos: `site-home.tsx:319` (`bg-emerald-500/10 text-emerald-700`,
  sem variante `dark:`), `fornecedores.tsx:1388-1390`. Em contraste,
  `my-tasks.tsx:463` e `painel.tsx:597` usam `success`/`warning`.
- Impacto: badge ilegível no dark mode, dois "verdes de sucesso" diferentes na
  mesma tela e manutenção duplicada.
- Correção: padronizar em `text-success`/`text-warning`/`text-destructive` e
  proibir a paleta crua por lint (`no-restricted-syntax` em `className`).

### 23. Contraste abaixo de AA em texto de 11px sobre o fundo primário
- Evidência: `painel.tsx:431` e `:448` usam `text-primary-foreground/65` sobre
  `bg-primary`; com os tokens de `src/styles.css:78-79` o resultado é ~3,84:1
  (AA exige 4,5:1 para texto normal).
- Impacto: número de apoio do "Radar de prazos" ilegível para baixa visão e em
  projetores comuns de sala de reunião.
- Correção: usar `/85` ou criar um token `--primary-muted-foreground` já
  validado.

### 24. Tipografia abaixo do mínimo legível
- Evidência: 99 ocorrências de `text-[9px]`/`text-[10px]`; só em
  `site-home.tsx` há 9 usos (ex.: `:200,207,227,296,309`), inclusive em bloco de
  duas linhas (`:228`).
- Impacto: mockup e badges ilegíveis, e o layout quebra no zoom do navegador.
- Correção: piso de `text-xs` (12px) e reduzir a densidade do mockup.

### 25. Inconsistência entre as telas de autenticação e convite morto
- Evidência: `/entrar` usa `PortalAuthShell` split-screen
  (`src/routes/entrar.tsx:87`) enquanto `/cadastro`, `/recuperar-senha` e
  `/redefinir-senha` usam `AuthShell` centralizado (`auth-shell.tsx:20`). Em
  `entrar.tsx:69-71`, `convitePendente` é calculado e nunca usado; o link de
  convite real vai para `/redefinir-senha` (`supabase/functions/invite-tenant-user/index.ts:167`).
  O formulário de cadastro (`cadastro.tsx:83-131`) não tem aceite de Termos/
  Privacidade.
- Impacto: o usuário "troca de produto" ao clicar em Criar conta; quem chega por
  convite não recebe orientação; risco de conformidade no cadastro.
- Correção: um único `AuthLayout`, `Alert` de convite no login e checkbox
  obrigatório com links para `/termos` e `/privacidade`.

### 26. Tabelas largas sem referência fixa no mobile
- Evidência: `src/routes/_authenticated/processos.tsx:4710-4711`
  (`overflow-x-auto` + `min-w-[1180px]`).
- Impacto: ao rolar para as colunas de valor, o usuário perde de vista qual
  item/linha está lendo.
- Correção: primeira coluna `sticky left-0` ou conversão em lista de cartões
  abaixo de `md`.

### 27. SEO técnico incompleto e rotas sensíveis indexáveis
- Evidência: nenhuma ocorrência de `og:image`/`canonical`/`sitemap` em `src`
  (`__root.tsx:80-111` anuncia `summary_large_image` sem imagem);
  `public/sitemap.xml` não existe; `public/robots.txt` libera `*` para `/` e não
  há `noindex` em `/portal-fornecedor?token=…` (`portal-fornecedor.tsx:54-61`) nem
  em `/redefinir-senha?convite=1`; favicon só `.ico`, sem `apple-touch-icon`.
- Impacto: preview social sem imagem, páginas com token potencialmente
  rastreadas e app sem ícone decente ao ser salvo na tela inicial.
- Correção: `og-image` 1200×630, `sitemap.xml` das rotas públicas, `noindex` nas
  rotas com token/convite e `Disallow` no `robots.txt` para `/admin-master`,
  `/painel`, `/portal-fornecedor`.

### 28. Portal do fornecedor: validação nativa nunca dispara
- Evidência: `src/routes/portal-fornecedor.tsx:444-541` — inputs com `required`,
  `minLength`, `maxLength` e `type="url"` dentro de `<div>`, com CTA
  `onClick`; não há `<form>`.
- Impacto: Enter não envia, o navegador não valida e o erro só aparece como
  `toast` depois do clique.
- Correção: envolver em `<form onSubmit>` com `<Button type="submit">` e erros
  junto aos campos.

### 29. "Fé pública" atribuída a um link externo enviado pelo fornecedor
- Evidência: `src/routes/portal-fornecedor.tsx:241` — "Documento recebido com fé
  pública!", mas o comprovante é apenas uma URL validada
  (`validarLinkDocumentoPortal`), com assinatura eletrônica simples.
- Impacto: expressão com efeito jurídico em contratação pública cria expectativa
  indevida (o próprio `AGENTS.md` declara que não há assinatura ICP-Brasil).
- Correção: "Documento registrado e enviado para conferência".

### 30. Cadastro de fornecedor em um único scroll de ~620 linhas
- Evidência: `src/routes/_authenticated/fornecedores.tsx:1340-1978` — ~20 campos
  em um diálogo `max-h-[90vh] overflow-y-auto`, sem etapas nem `<fieldset>`.
- Impacto: em mobile são ~3 telas sem indicação de progresso; abandono e erro de
  preenchimento.
- Correção: 3 etapas (Identificação → Contato/Endereço → Observações) ou seções
  colapsáveis com resumo de pendências.

---

## P2 — Qualidade, manutenção e governança

### 31. Documentação contraditória sobre o estado real do banco
- `AGENTS.md` e `PROJECT_CONTEXT.md` afirmam 89 migrations no SMS2, 91 arquivos
  no `main` e "as únicas pendentes" `20261116120000` e `20261116131036`. Esses
  dois arquivos **não existem mais** no repositório e hoje há **165** migrations
  (`supabase/migrations`), a última de 03/12/2026.
- `roadmap.md:12` declara que `contratos.tsx` não integra saldo de itens — mas
  integra (`contratos.tsx:1086` importa `ContractItemsBalance`).
- `docs/GO-LIVE-CHECKLIST.md:7-8` fala em 87 arquivos/495 testes e 163
  migrations; o repositório tem 121 arquivos de teste e 165 migrations.
- `roadmap.md:3-15` mistura um bloco de citação sobre um título, quebrando a
  renderização do Markdown.
- Impacto: qualquer decisão de rollout baseada nesses documentos parte de premissa
  falsa. É o achado de governança mais grave fora do código.
- Correção: uma única fonte de verdade (gerada por script a partir de
  `supabase/migrations` + CI), com data e commit; marcar o resto como histórico.

### 32. `.env` versionado e fora do `.gitignore`
- Evidência: `git ls-files .env` retorna o arquivo; `.gitignore` não contém
  `.env`. Hoje só há chaves públicas (`SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY`, IDs), então não há segredo vazado — mas o risco é
  estrutural.
- Correção: adicionar `.env`/`.env.*` ao `.gitignore`, manter `.env.example` e
  remover o arquivo do índice.

### 33. Monólitos de 2.000–5.200 linhas
- `processos.tsx` 5.244, `documentos.tsx` 5.232, `fornecedores.tsx` 2.176,
  `contratos.tsx` 2.082, `usuarios.tsx` 1.895, `admin-master.tsx` 1.659.
- Impacto: impossível memoizar, testar ou revisar com segurança; todo diálogo do
  módulo entra no chunk da rota.
- Correção: extrair por domínio (`ProcessosKanban`, `ProcessoDetalhe`,
  `ProcessoPrecos`, `DocumentosLista`, `ModelosTab`) e usar `useReducer` +
  contexto por seção.

### 34. Código morto permitido pela configuração
- `tsconfig.json:23` (`noUnusedLocals: false`) e `eslint.config.js:44`
  (`@typescript-eslint/no-unused-vars: "off"`) deixam sobras passarem: o
  `convitePendente` do item 25, `src/components/ui/chart.tsx` (ninguém usa) e a
  dependência `date-fns` (0 usos em `src` fora de testes).
- Correção: ligar as duas regras (com `argsIgnorePattern: "^_"`), remover
  `chart.tsx` e `date-fns`, e podar os outros primitives sem uso
  (`embla-carousel-react`, `input-otp`, `react-resizable-panels` só aparecem nos
  próprios wrappers).

### 35. Ausência de script `typecheck`
- `package.json:6-15` tem `test`, `build`, `lint`, mas não `typecheck`; o CI chama
  `bunx tsc --noEmit` (`validate.yml:56`).
- Correção: `"typecheck": "tsc --noEmit"` e uso no README/CI.

### 36. Cobertura de teste sem foco em rota pública e acessibilidade
- Existem 121 arquivos de teste e E2E de isolamento multi-tenant, mas nenhum
  teste cobre a renderização SSR da home, o estado de erro do `/admin-master`
  sem sessão ou contraste/landmarks.
- Correção: teste de render de `/` sem sessão, teste de guarda das rotas
  protegidas e `vitest-axe`/`jest-axe` nos componentes de layout.

---

## Plano sugerido (impacto × esforço)

**Onda 1 — horas (destrava produção e credibilidade)**
1. Itens 2, 4, 5, 6, 7 (CSP/IBGE, CPF público, tipografia legal, error page pt-BR,
   guarda do `/admin-master`).
2. Itens 19 e 20 (`window.confirm` → `AlertDialog`; remover "Fase 2.1").
3. Item 22/23 (tokens de cor + opacidade no radar) e `og:image`/`noindex`.

**Onda 2 — 1 a 2 semanas (performance e fluxo)**
4. Itens 1, 3, 12, 13, 15, 17, 18 (SSR da home, `select("*")` do GED, sino lazy,
   bootstrap único + React Query, agregação do kanban, lazy de abas/diálogos,
   tirar supabase-js da home).
5. Itens 21, 25, 26, 28, 30 (skip link/landmarks, `AuthLayout` único, tabelas
   responsivas, `<form>` no portal, cadastro em etapas).

**Onda 3 — estrutural (antes de escalar clientes)**
6. Itens 8, 9, 10, 11 (segredos, token do portal, CSP/XFO, nonce).
7. Itens 31–36 (fonte única de documentação, `.env`, quebra dos monólitos, lint de
   código morto e de paleta, `typecheck`, testes de acessibilidade).

## Critérios de aceite sugeridos

- `/` entrega `<h1>` e texto no HTML inicial (verificar com `curl` no build de
  produção, não só no browser).
- Nenhuma requisição bloqueada por CSP no console em: cadastro de fornecedor
  (CEP + município), certidões e relatórios.
- Abrir a aba Documentos com 5.000 documentos não transfere mais que ~1 MB.
- Nenhum `localStorage` com credencial de integração; nenhum `select("*")` em
  tabela com coluna de conteúdo.
- `axe` sem violação crítica em `/`, `/entrar`, `/painel`, `/fornecedores`.
- Um único documento de estado de migrations, gerado a partir do repositório.
