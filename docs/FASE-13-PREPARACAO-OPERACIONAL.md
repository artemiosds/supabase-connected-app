# Fase 13 — Preparação operacional e homologação final

Escopo: estruturar verificação do ambiente publicado, segurança, integrações e evidências de release. Recuperação real do backup é uma atividade manual do responsável. Não criar registros fictícios no SMS2 nem modificar credenciais.

## Entrega inicial

- `scripts/phase13-release-smoke.mjs`: verifica página pública, login e negação da API de armazenamento a visitantes sem autenticação. Registra apenas origem, horário, status e resultado, sem conteúdo de respostas, credenciais ou URLs assinadas.
- `scripts/phase13-release-smoke.test.mjs`: regressões de sucesso, falha e rejeição de URL inadequada.
- Workflow **Phase 13 release smoke**: valida testes em alterações da main; execução manual verifica o endereço publicado `https://primusgestao.pages.dev`. Não realiza login, upload, envio de e-mail, pagamento ou alteração de registros.

## Critérios de avanço

| Gate | Verificação | Estado |
| --- | --- | --- |
| Código | CI integral no commit publicado, inclusive E2E | A confirmar |
| Publicação | Smoke público e confirmação do SHA implantado | A confirmar |
| Banco | Reconciliação das migrations com SMS2; aplicar somente em rollout autorizado | A confirmar |
| Edge Functions | Conferir versões, JWT e publicação dos handlers corrigidos | A confirmar |
| Integrações | Verificar R2, SMTP, IA e demais serviços com credenciais autorizadas | A confirmar |
| Operação | Smoke autenticado com duas Secretarias e perfis distintos, sem dados fictícios em produção | A confirmar |
| Continuidade | Backup e recuperação documentados; recuperação real manual | Procedimento manual |
| Aceite | Conferência institucional e comercial pelo responsável | A confirmar |

A aprovação dos testes sintéticos não substitui a homologação autenticada nem comprova publicação. Esta fase não autoriza GO comercial automaticamente.
