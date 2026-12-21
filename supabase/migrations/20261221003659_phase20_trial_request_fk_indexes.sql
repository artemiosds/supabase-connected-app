-- Phase 20: cover the remaining two foreign keys on trial requests.
-- Additive indexes only; no row, policy or permission changes.
CREATE INDEX IF NOT EXISTS idx_platform_trial_requests_plan_id
  ON public.platform_trial_requests (plan_id);

CREATE INDEX IF NOT EXISTS idx_platform_trial_requests_reviewed_by
  ON public.platform_trial_requests (reviewed_by);
