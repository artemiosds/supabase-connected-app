# Fase 12 — Homologação operacional (15/12/2026)

## Evidências e decisão

Base auditada: `7d5d1ca523ac388b8be37a129734d0de0bc60096`.

- [Validação da aplicação](https://github.com/artemiosds/supabase-connected-app/actions/runs/49572203916): 739 testes executados passaram, um arquivo falhou na transformação TSX. A correção foi registrada em `217ea28`. A nova execução deve ser verificada.
- [E2E](https://github.com/artemiosds/supabase-connected-app/actions/runs/49572203876): falha na restauração do Word histórico. O ensaio deve verificar versão, metadados, arquivo e SHA-256. O ambiente não configura R2 real; não declarar a integração homologada.
- Segurança: o ensaio restritivo descartável reduziu 19 falhas para 5. Permanecem divergência no inventário de RPCs (43 esperadas, 83 após candidato), quatro APIs públicas baseadas em token e verificações de perfis municipais.
- As verificações antigas de perfis eram dependentes de registros existentes; o novo ensaio provisiona uma organização sintética via RPC e faz rollback, sem inserir diretamente permissões de papéis.
- Nenhuma alteração no banco SMS2, migration ou credencial de produção nesta etapa.

## Gates de encerramento

| Gate | Evidência necessária | Situação |
| --- | --- | --- |
| Aplicação | Build, TypeScript, Vitest, Bun, lint e Deno verdes no mesmo SHA | Pendente |
| Segurança | Revisão individual das RPCs adicionais, token inválido/expirado/revogado e isolamento; sem ampliar grants | Pendente |
| Banco | Baseline de migrations e pgTAP verdes; ensaio de candidato não substitui baseline | Pendente |
| Recuperação operacional (manual) | Procedimento documentado; restore em destino separado pelo custodiante, fora da entrega de código | Execução manual |
| Documentos | E2E de versão, arquivo original, hash, DOCX/PDF e assinatura | Pendente |
| Cloudflare | Commit implantado, smoke autenticado e configuração de ambiente confirmados | Pendente |
| Integrações | R2, SMTP, IA e integrações habilitadas testadas com credenciais autorizadas | Pendente |
| Usabilidade | Testes em desktop, tablet, celular, teclado e leitor de tela | Pendente |
| Aceite | Secretaria piloto e responsáveis registram evidências e aprovação | Pendente |

**Decisão:** não declarar GO público até fechar os gates. A evolução de código pode continuar sem relaxar RLS, alterar migrations históricas ou usar dados reais em testes. O checklist histórico permanece em GO-LIVE-CHECKLIST.md.

## Delimitação da entrega técnica — 15/12/2026

Por definição do responsável, a recuperação do backup será manual. A entrega técnica da Fase 12 abrange a estrutura do aplicativo, migrations, integrações, segurança, testes e documentação de backup/restore; não inclui a execução de uma restauração real. Não confundir o restore operacional do banco com a restauração de versões Word dentro do aplicativo: essa funcionalidade continua sujeita aos testes E2E.

A restauração real permanece um procedimento de operação, com a identidade privada age sob custódia externa. A conclusão técnica não autoriza declarar comprovada uma recuperação que não foi executada, nem equivale automaticamente a aceite da Secretaria ou GO comercial. Não relaxar RLS nem utilizar dados reais em testes.


## Consolidação de engenharia e transição para a Fase 13

- PR #74 integrado à main (`0891e1779ad70c9e0c9b3d7d4895c04e846d6cc9`): aplicação, Bun, banco descartável, formatação e monitoramento de segurança aprovados no head `4b2fc5a`. A versão contém migrations aditivas/restritivas, inventário de RPCs e ajustes de IA.
- PR #75 integrado à main (`b4c2cb51f642882355fb0a81258ca6a02d5086c3`): estrutura de backup criptografado R2; testes do exportador aprovados antes dos ajustes de formatação.
- E2E anterior falhou no download da imagem externa. O workflow foi alterado para usar fixture local de armazenamento, com preflight de leitura, escrita, exclusão, integridade e negação de URL sem assinatura ou adulterada. A nova execução deve ser comprovada; isso não constitui homologação do Cloudflare R2 real.
- A recuperação real será manual, fora da entrega de código. As migrations ainda não foram aplicadas ao SMS2 e não houve deploy direto de Edge Functions.

**Situação:** melhorias integradas na fonte oficial; homologação técnica integrada ainda requer resultado verde da revisão atual. A Fase 13 de preparação operacional pode avançar em paralelo sem declarar a versão pronta para operação comercial.
