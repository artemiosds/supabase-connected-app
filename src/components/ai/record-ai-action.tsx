import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTenant } from "@/hooks/use-tenant";
import { RECORD_AI_EVENT, RECORD_REVIEWS, type RecordReview } from "@/lib/ai-record-review";

export function RecordAiAction({
  feature,
  id,
  name,
}: {
  feature: RecordReview["feature"];
  id: string;
  name: string;
}) {
  const { selecionado, loading, supportAccess } = useTenant();
  if (!selecionado || loading || supportAccess?.session_id || !id) return null;
  const label = RECORD_REVIEWS[feature].label;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={`${label} com IA — ${name}`}
      aria-controls="primus-ai-panel"
      onClick={() => {
        const detail: RecordReview = { feature, id, tenantId: selecionado.id };
        window.dispatchEvent(new CustomEvent(RECORD_AI_EVENT, { detail }));
      }}
    >
      <Sparkles aria-hidden className="size-4" />
      {label}
    </Button>
  );
}
