<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the user
> may lose their project history.
>
> Commits pushed to the connected branch sync back to Lovable and appear in the
> editor. Keep the branch in a working state.
<!-- LOVABLE:END -->

## Engineering rules

- GitHub `main` is the authoritative application source. Lovable is the connected editor/preview surface; avoid out-of-band changes that desynchronize the repository.
- Supabase SMS2 is the managed production database. Every schema change must be a new timestamped migration under `supabase/migrations`. Never rewrite an already-applied migration.
- Read-only reconciliation on 2026-11-16: SMS2 has 89 registered migrations through `20261113194249`; `main` has 91 migration files. The only pending migrations are `20261116120000_lock_generated_document_content_during_review.sql` and `20261116131036_cancel_generated_document_workflow.sql`. Neither has been applied to SMS2. Do not apply either during code preparation; review `docs/RECONCILIACAO-MIGRATIONS-SMS2.md` and the GO-LIVE restore/rollout gates first. The baseline `20261106194000` is an empty history marker; never reapply it.
- Tenant isolation is enforced in PostgreSQL through RLS, composite foreign keys and server-side permission helpers. Never rely on client-side filters, hidden controls or user-editable JWT metadata for authorization.
- Read-only checks on 2026-11-16 confirmed 40 public tables, all with RLS enabled; 29 use FORCE RLS. Internal staff tables have no direct grants for API roles and are accessed through narrowly-scoped RPCs; preserve this behavior.
- Privileged authorization helpers belong in the non-exposed `app_auth` schema, use `SECURITY DEFINER` only when necessary, set a fixed empty `search_path`, and validate current identity, role, permission and tenant scope. Do not grant `anon` access. Confirm in Supabase Project Settings → API → Exposed schemas that `app_auth` is not exposed.
- Public SECURITY DEFINER functions executable by `authenticated` are intentional RPC endpoints only when their bodies validate identity/role/permission and return only the caller's authorized scope. Do not blanket-revoke them based solely on the generic Advisor warning; review each function and preserve required application flows.
- `platform_admins`, `platform_staff`, `platform_support_agents` and municipal `tenant_memberships` are distinct identity classes. Never merge these roles or automatically grant Master access to internal staff.
- Audit events are written by database triggers or protected RPCs. Do not add direct client insert/update/delete permissions for `audit_events`. Record changed-field names, not document contents, secrets or signed URLs.
- Use generated database types from `src/integrations/supabase/types.ts`; `src/lib/db.ts` exports the typed Supabase client and deterministic pagination helper. Do not reintroduce the legacy untyped `dbFase3` alias or `any` query clients.
- Refine SQL-supported nullable workflow RPC arguments in the typed client in `src/lib/db.ts`, not generated files; PostgreSQL function argument nullability is not inferred by the generator.
- Prefer archive/status semantics over physical deletion. Preserve audit history and signed-document immutability.
- Tests against SMS2 that create fixtures must use transactions and end with ROLLBACK. Never leave fictitious users, tenants, suppliers, processes, contracts, documents or invitations in the shared project.
- During code-only preparation, do not send actual invitation e-mails, create employee accounts, populate operational records or apply pending migrations to SMS2. Use local/disposable CI for database regression tests. Production migrations, secrets, SMTP, DNS and external accounts are separate rollout gates.
- The official package lockfile is `bun.lock`. CI and development instructions must use Bun and frozen-lockfile installation.
- Let the TanStack router plugin regenerate `src/routeTree.gen.ts`; do not manually rewrite generated metadata.
- Never expose `service_role`, secret keys, passwords, JWTs, OAuth refresh tokens or other privileged credentials in browser code, `VITE_*` variables or committed files.
- External integration limits must remain explicit: Google Drive links may be recognized, but OAuth/upload/sync are not configured; PDF is now rendered client-side from the document model with `pdf-lib` (not browser printing), but it is not a full Word/LibreOffice conversion and unsupported DOCX features are warned or blocked; current signing is simple electronic signing, not ICP-Brasil qualified signing; scheduled e-mail/WhatsApp alerts and payment gateway/webhooks are not active.
- Keep the roadmap, GO/NO-GO checklist and integration runbook current. Build green does not equal browser E2E, e-mail delivery, backup restore or production readiness.
- The AI assistant preflights the current user's active municipal membership for UX only; primus-ai and its usage RPC retain final authorization because Master/support access is not a municipal membership.
- Keep `.env` tracked in git: it holds only the public backend URL/publishable key that published builds need; ignoring it blanks the published app. Never put private secrets in it. CI enforces this with `scripts/check_no_secrets.py`: tracked `.env*` files may declare only the public allowlist variables, and high-confidence secret patterns anywhere in tracked files fail validation. If the guard ever fires on a pushed commit, rotate the exposed secret first, then remove it.
