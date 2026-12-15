import { useEffect, useMemo, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { contextualRecordId, getModuleGuide, preferredAiFeature } from "@/lib/module-guide";
import { Download, FileText, Loader2, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AssistantComposer } from "@/components/ai/assistant-composer";
import { PublicIntelligenceDialog } from "@/components/shared/public-intelligence-dialog";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { AI_FEATURES, type AiFeatureKey } from "@/lib/ai-capabilities";
import { loadAiForActiveMembership } from "@/lib/ai-tenant-access";
import { db } from "@/lib/db";
import { MODELOS_REDACAO_OFICIAL } from "@/lib/redacao-oficial";

type Message = { role: "user" | "assistant"; content: string };
type Choice = { id: string; label: string; secondary?: string };
type Capabilities = { enabled: boolean; features: AiFeatureKey[]; reason?: string | null };
const NEEDS_RECORD = new Set<AiFeatureKey>([
  "documents",
  "price_research",
  "supplier_documents",
  "delivery_receiving",
]);

const SUMMARY_RECORD = "__tenant_summary__";
const ATALHOS_PROMPT: Record<AiFeatureKey, Array<{ label: string; prompt: string }>> = {
  assistant: [
    {
      label: "Fluxo Lei 14.133",
      prompt:
        "Resuma o fluxo completo da contratação na Lei nº 14.133/2021 e os documentos obrigatórios de cada etapa.",
    },
    ...MODELOS_REDACAO_OFICIAL.slice(0, 4).map((m) => ({
      label: m.titulo,
      prompt: m.prompt,
    })),
  ],
  documents: [
    {
      label: "Gerar DFD",
      prompt:
        "Elabore o Documento de Formalização da Demanda (DFD) completo com base nos dados deste processo, conforme Lei nº 14.133/2021.",
    },
    {
      label: "Gerar ETP",
      prompt:
        "Elabore o Estudo Técnico Preliminar (ETP) completo com justificativa, levantamento de mercado, estimativa e riscos para este processo.",
    },
    {
      label: "Gerar TR",
      prompt:
        "Elabore a minuta completa do Termo de Referência (TR) com objeto, especificações, obrigações, fiscalização e critérios de pagamento.",
    },
    {
      label: "Dispensa (Art. 75)",
      prompt:
        "Redija a justificativa e razão da escolha/preço para contratação direta por dispensa de licitação (Art. 75 da Lei nº 14.133/2021).",
    },
    {
      label: "Mapa de Riscos",
      prompt:
        "Monte a Matriz / Mapa de Riscos da contratação com riscos de planejamento, seleção e gestão contratual e medidas mitigadoras.",
    },
    ...MODELOS_REDACAO_OFICIAL.slice(0, 3).map((m) => ({
      label: m.titulo,
      prompt: m.prompt,
    })),
  ],
  price_research: [
    {
      label: "Analisar cesta",
      prompt:
        "Analise as cotações e referências deste processo, aponte possíveis distorções e sugira justificativa conforme IN SEGES/ME nº 65/2021.",
    },
    {
      label: "Nota técnica de preços",
      prompt:
        "Redija uma nota técnica resumindo a metodologia da pesquisa de preços e a adequação ao valor estimado.",
    },
  ],
  supplier_documents: [
    {
      label: "Checar Art. 68",
      prompt:
        "Verifique a regularidade fiscal e trabalhista (Art. 68 da Lei nº 14.133/2021) deste fornecedor e liste o que precisa ser regularizado.",
    },
    {
      label: "Cobrar certidão",
      prompt:
        "Redija uma notificação formal solicitando ao fornecedor a atualização imediata das certidões vencidas ou pendentes.",
    },
  ],
  contract_monitoring: [
    {
      label: "Prorrogação (Art. 107)",
      prompt:
        "Elabore uma minuta de manifestação técnica para prorrogação de vigência contratual (Art. 107 da Lei nº 14.133/2021).",
    },
    {
      label: "Notificar vencimento",
      prompt:
        "Redija um ofício ao fornecedor consultando sobre o interesse na renovação do contrato e manutenção das condições vantajosas.",
    },
  ],
  delivery_receiving: [
    {
      label: "Notificar atraso",
      prompt:
        "Redija uma notificação formal ao fornecedor por atraso/inconformidade na entrega da Ordem de Fornecimento, com prazo para regularização.",
    },
    {
      label: "Relatório do fiscal",
      prompt:
        "Elabore um relatório sucinto de fiscalização contratual (Art. 117) registrando o acompanhamento das entregas.",
    },
  ],
  tasks: [
    {
      label: "Prioridades de hoje",
      prompt:
        "Liste e priorize as pendências mais urgentes da Secretaria para atuação imediata hoje.",
    },
  ],
  email_alerts: [
    {
      label: "E-mail ao fornecedor",
      prompt:
        "Redija um e-mail institucional claro e formal comunicando pendência documental ou prazo contratual ao fornecedor.",
    },
    {
      label: "E-mail ao fiscal",
      prompt:
        "Redija um e-mail de alerta ao fiscal do contrato sobre vencimento próximo e providências necessárias.",
    },
  ],
};

async function readFunctionError(
  error: { message: string; context?: unknown } | null,
): Promise<string> {
  if (!error) return "Não foi possível concluir a solicitação.";
  const context = error.context;
  if (context && typeof context === "object" && "json" in context) {
    try {
      const payload = await (context as { json: () => Promise<{ error?: string }> }).json();
      if (typeof payload.error === "string") return payload.error;
    } catch {
      /* Retorna mensagem neutra abaixo. */
    }
  }
  return "Não foi possível concluir a solicitação. Confira o acesso à Secretaria e tente novamente.";
}

export function PrimusAiAssistant() {
  const { session } = useAuth();
  const { selecionado, loading: tenantLoading, supportAccess } = useTenant();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  const openingPath = useRef(pathname);
  const openingSearch = useRef("");
  const openingScope = useRef("");
  const activeScope = `${session?.user.id ?? ""}|${selecionado?.id ?? ""}`;
  const [capabilityScope, setCapabilityScope] = useState("");
  const [open, setOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState("");
  const [loadingCapabilities, setLoadingCapabilities] = useState(false);
  const [capabilityRevision, setCapabilityRevision] = useState(0);
  const [feature, setFeature] = useState<AiFeatureKey | "">("");
  const [choices, setChoices] = useState<Choice[]>([]);
  const [loadingChoices, setLoadingChoices] = useState(false);
  const [recordId, setRecordId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    if (!sending) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sending]);
  const requestGeneration = useRef(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const contextKey = `${session?.user.id ?? ""}|${selecionado?.id ?? ""}|${feature}|${recordId}|${open}`;
  const currentContextKey = useRef(contextKey);
  currentContextKey.current = contextKey;

  const availableFeatures = useMemo(
    () => AI_FEATURES.filter((item) => capabilities?.features.includes(item.key)),
    [capabilities],
  );
  const currentFeature = availableFeatures.find((item) => item.key === feature);
  const isUnavailableDuringSupport = Boolean(supportAccess?.session_id);

  useEffect(() => {
    if (
      !open ||
      !selecionado?.id ||
      !session?.access_token ||
      tenantLoading ||
      isUnavailableDuringSupport
    )
      return;
    let cancelled = false;
    setLoadingCapabilities(true);
    setCapabilityError("");
    setCapabilities(null);
    setCapabilityScope("");
    setPrompt("");
    setSending(false);
    requestGeneration.current += 1;
    setFeature("");
    setRecordId("");
    setChoices([]);
    setMessages([]);
    void loadAiForActiveMembership({
      tenantId: selecionado.id,
      userId: session.user.id,
      checkMembership: () =>
        db
          .from("tenant_memberships")
          .select("tenant_id,user_id,status")
          .eq("tenant_id", selecionado.id)
          .eq("user_id", session.user.id)
          .eq("status", "active")
          .maybeSingle(),
      isCurrent: () => !cancelled,
      invoke: () =>
        db.functions.invoke<Capabilities>("primus-ai", {
          body: { action: "capabilities", tenant_id: selecionado.id },
          headers: { Authorization: `Bearer ${session.access_token}` },
        }),
    })
      .then(async (access) => {
        if (cancelled) return;
        if (!access.allowed) {
          setCapabilityError(access.reason);
          return;
        }
        const { data, error } = access.result;
        if (error) {
          const message = await readFunctionError(error);
          if (!cancelled) setCapabilityError(message);
          return;
        }
        const safeFeatures = Array.isArray(data?.features)
          ? data.features.filter((key): key is AiFeatureKey =>
              AI_FEATURES.some((item) => item.key === key),
            )
          : [];
        setCapabilities({ enabled: data?.enabled === true, features: safeFeatures });
        setCapabilityScope(activeScope);
        setFeature(preferredAiFeature(openingPath.current, safeFeatures));
        if (!safeFeatures.length)
          setCapabilityError(
            typeof data?.reason === "string" && data.reason.trim()
              ? data.reason
              : "A IA ainda não está habilitada para esta Secretaria. Solicite ao Administrador Master a liberação dos recursos.",
          );
      })
      .catch(() => {
        if (!cancelled)
          setCapabilityError("Não foi possível verificar as permissões da IA nesta Secretaria.");
      })
      .finally(() => {
        if (!cancelled) setLoadingCapabilities(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    selecionado?.id,
    session?.access_token,
    session?.user.id,
    capabilityRevision,
    tenantLoading,
    isUnavailableDuringSupport,
    activeScope,
  ]);

  useEffect(() => {
    if (
      !open ||
      !selecionado?.id ||
      !feature ||
      capabilityScope !== activeScope ||
      (!NEEDS_RECORD.has(feature) && feature !== "contract_monitoring")
    ) {
      setChoices([]);
      setRecordId("");
      setLoadingChoices(false);
      return;
    }
    let cancelled = false;
    setLoadingChoices(true);
    setRecordId("");
    const loadChoices = async () => {
      if (feature === "documents" || feature === "price_research") {
        const { data, error } = await db
          .from("procurement_processes")
          .select("id,number,title")
          .eq("tenant_id", selecionado.id)
          .order("updated_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        return (data ?? []).map((row) => ({ id: row.id, label: `${row.number} — ${row.title}` }));
      }
      if (feature === "supplier_documents") {
        const { data, error } = await db
          .from("suppliers")
          .select("id,legal_name,trade_name,cnpj")
          .eq("tenant_id", selecionado.id)
          .order("legal_name")
          .limit(100);
        if (error) throw error;
        return (data ?? []).map((row) => ({
          id: row.id,
          label: row.trade_name || row.legal_name,
          secondary: row.cnpj ?? undefined,
        }));
      }
      const { data, error } = await db
        .from("contracts")
        .select("id,number,object,status")
        .eq("tenant_id", selecionado.id)
        .order("end_date", { ascending: true })
        .limit(100);
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        label: `${row.number} — ${row.object}`,
        secondary: row.status,
      }));
    };
    void loadChoices()
      .then((next) => {
        if (cancelled) return;
        setChoices(next);
        if (openingScope.current === activeScope) {
          setRecordId(
            contextualRecordId(
              openingPath.current,
              openingSearch.current,
              feature,
              next.map((choice) => choice.id),
            ),
          );
        }
      })
      .catch(() => {
        if (!cancelled)
          toast.error("Não foi possível carregar os registros disponíveis para esta Secretaria.");
      })
      .finally(() => {
        if (!cancelled) setLoadingChoices(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selecionado?.id, feature, capabilityScope, activeScope]);

  async function sendMessage(rawText: string) {
    const text = rawText.trim();
    if (
      !text ||
      !feature ||
      !selecionado?.id ||
      sending ||
      !capabilities?.enabled ||
      capabilityScope !== activeScope ||
      loadingChoices ||
      loadingCapabilities ||
      tenantLoading ||
      isUnavailableDuringSupport ||
      !session?.access_token
    )
      return;
    if (
      (NEEDS_RECORD.has(feature) && !recordId) ||
      (recordId && !choices.some((choice) => choice.id === recordId))
    ) {
      toast.error("Selecione o registro que deseja analisar.");
      return;
    }
    const recentHistory = messages.slice(-8);
    while (
      recentHistory.reduce((total, message) => total + message.content.length, text.length) >
        24_000 &&
      recentHistory.length
    ) {
      recentHistory.shift();
    }
    const nextMessages = [...recentHistory, { role: "user" as const, content: text }];
    setMessages(nextMessages);
    setPrompt("");
    setSending(true);
    const requestContextKey = currentContextKey.current;
    const requestId = ++requestGeneration.current;
    try {
      const { data, error } = await db.functions.invoke<{ text?: string }>("primus-ai", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: {
          action: "assist",
          tenant_id: selecionado.id,
          feature,
          record_id: recordId || undefined,
          messages: nextMessages,
        },
      });
      if (
        requestId !== requestGeneration.current ||
        requestContextKey !== currentContextKey.current
      )
        return;
      if (error) throw new Error(await readFunctionError(error));
      if (!data?.text) throw new Error("A IA não retornou uma resposta válida.");
      const responseText = data.text;
      setMessages((current) => [...current, { role: "assistant", content: responseText }]);
    } catch (cause) {
      if (
        requestId !== requestGeneration.current ||
        requestContextKey !== currentContextKey.current
      )
        return;
      toast.error(cause instanceof Error ? cause.message : "Não foi possível gerar a resposta.");
    } finally {
      if (requestId === requestGeneration.current) setSending(false);
    }
  }

  async function downloadDocumentDraft(content: string, format: "docx" | "pdf") {
    if (!selecionado || capabilityScope !== activeScope) return;
    const exportContext = currentContextKey.current;
    try {
      const [
        { assertPdfCompatible, buildDocxFromText, docxToModel, generateDocx, renderPdf },
        { carregarTimbradoSecretaria },
      ] = await Promise.all([import("@/lib/docx-engine"), import("@/lib/document-branding")]);
      const branding = await carregarTimbradoSecretaria(selecionado.id, selecionado.nome);
      if (!branding.footerText.trim())
        branding.footerText = "Rascunho gerado com apoio de IA — revisar antes de utilizar";
      const template = await buildDocxFromText(
        content,
        "RASCUNHO PARA REVISÃO — DOCUMENTO PREPARATÓRIO",
      );
      const generated = await generateDocx({ template, values: {}, items: [], branding });
      let bytes: Uint8Array = generated.bytes;
      let mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      if (format === "pdf") {
        assertPdfCompatible(generated.warnings);
        bytes = await renderPdf(await docxToModel(generated.bytes), {
          branding,
          title: "Rascunho para revisão",
        });
        mime = "application/pdf";
      }
      if (exportContext !== currentContextKey.current) return;
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `Rascunho-IA-${feature || "documento"}.${format}`;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      toast.success(`Rascunho timbrado baixado em ${format.toUpperCase()}. Revise antes de usar.`);
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Não foi possível gerar o arquivo do rascunho.",
      );
    }
  }

  function changeFeature(value: AiFeatureKey) {
    requestGeneration.current += 1;
    setSending(false);
    setFeature(value);
    setRecordId("");
    setChoices([]);
    setMessages([]);
    setPrompt("");
  }

  function changeRecord(value: string) {
    requestGeneration.current += 1;
    setSending(false);
    setRecordId(value);
    setMessages([]);
    setPrompt("");
  }

  useEffect(() => {
    if (!open) return;
    const reduce =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "end",
    });
  }, [open, messages, sending]);

  if (tenantLoading || !selecionado || !session || isUnavailableDuringSupport) return null;

  function toggleAssistant() {
    if (open) {
      requestGeneration.current += 1;
      setSending(false);
      setOpen(false);
      return;
    }
    openingPath.current = pathname;
    openingSearch.current = searchStr;
    openingScope.current = activeScope;
    setOpen(true);
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="h-9 px-2 sm:px-3"
        aria-label="Abrir Assistente IA"
        aria-expanded={open}
        aria-controls="primus-ai-panel"
        onClick={toggleAssistant}
      >
        <Sparkles className="h-4 w-4 sm:mr-2" />
        <span className="hidden sm:inline">Assistente IA</span>
      </Button>
      {open && (
        <aside
          id="primus-ai-panel"
          role="complementary"
          aria-label="Assistente Primus IA"
          className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-background shadow-2xl sm:w-[460px] md:w-[480px]"
        >
          <header className="flex items-start justify-between gap-3 border-b p-4">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="size-4 text-primary" aria-hidden="true" />
                Assistente Primus
              </h2>
              <p className="mt-1 truncate text-xs text-muted-foreground">
                Secretaria: {selecionado.nome} · orientação e rascunhos para conferência.
              </p>
              {getModuleGuide(openingPath.current) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  Aberto em: {getModuleGuide(openingPath.current)?.title}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <PublicIntelligenceDialog triggerLabel="TCU & Diários" variant="ghost" size="sm" />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                disabled={loadingCapabilities || sending}
                onClick={() => setCapabilityRevision((current) => current + 1)}
                aria-label="Atualizar permissões"
                title="Atualizar permissões"
              >
                <RefreshCw className="size-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                onClick={() => {
                  requestGeneration.current += 1;
                  setSending(false);
                  setOpen(false);
                }}
                aria-label="Fechar assistente"
                title="Fechar assistente"
              >
                <X className="size-4" />
              </Button>
            </div>
          </header>
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Capacidade</Label>
              <Select
                value={feature}
                onValueChange={(value) => changeFeature(value as AiFeatureKey)}
                disabled={loadingCapabilities || availableFeatures.length === 0}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={
                      loadingCapabilities ? "Verificando acesso…" : "Selecione a capacidade"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {availableFeatures.map((item) => (
                    <SelectItem value={item.key} key={item.key}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {feature && (NEEDS_RECORD.has(feature) || feature === "contract_monitoring") && (
              <div className="space-y-2">
                <Label>Registro</Label>
                <Select
                  value={recordId || (feature === "contract_monitoring" ? SUMMARY_RECORD : "")}
                  onValueChange={(value) => changeRecord(value === SUMMARY_RECORD ? "" : value)}
                  disabled={loadingChoices || choices.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={
                        loadingChoices
                          ? "Carregando registros…"
                          : choices.length
                            ? "Selecione"
                            : "Nenhum registro disponível"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {feature === "contract_monitoring" && (
                      <SelectItem value={SUMMARY_RECORD}>Resumo geral da Secretaria</SelectItem>
                    )}
                    {choices.map((choice) => (
                      <SelectItem value={choice.id} key={choice.id}>
                        {choice.label}
                        {choice.secondary ? ` (${choice.secondary})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {currentFeature && (
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {currentFeature.description}
              </p>
            )}
            {feature &&
              NEEDS_RECORD.has(feature) &&
              !loadingChoices &&
              choices.length === 0 &&
              !capabilityError && (
                <p className="text-xs text-amber-700 sm:col-span-2">
                  Esta capacidade precisa de um registro cadastrado e acessível nesta Secretaria.
                  Cadastre o processo, fornecedor ou contrato correspondente, ou selecione outro
                  recurso.
                </p>
              )}
          </div>
          {loadingCapabilities || (capabilityScope !== activeScope && !capabilityError) ? (
            <div className="flex min-h-64 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : capabilityError ? (
            <div className="m-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              {capabilityError}
            </div>
          ) : (
            <>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                <div className="space-y-4">
                  {messages.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 p-4 text-sm text-muted-foreground">
                      <p className="flex items-center gap-2 font-medium text-foreground">
                        <Sparkles className="size-4 text-primary" aria-hidden="true" />
                        Como posso ajudar?
                      </p>
                      <p className="mt-1 leading-relaxed">
                        Peça próximos passos, um rascunho de documento, leitura de preços ou um
                        resumo de pendências. As respostas usam apenas os dados autorizados da
                        Secretaria e o registro selecionado.
                      </p>
                    </div>
                  )}
                  {messages.map((message, index) => (
                    <div
                      key={`${index}-${message.role}`}
                      className={`max-w-[92%] rounded-2xl p-3 text-sm shadow-2xs ${message.role === "user" ? "ml-auto rounded-br-md bg-primary text-primary-foreground" : "mr-auto rounded-bl-md border border-border/60 bg-muted/40"}`}
                    >
                      <p className="mb-1 text-xs font-medium opacity-70">
                        {message.role === "user" ? "Você" : "Assistente Primus — rascunho"}
                      </p>
                      <div className="whitespace-pre-wrap">{message.content}</div>
                      {message.role === "assistant" && message.content.trim().length > 60 && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void downloadDocumentDraft(message.content, "docx")}
                          >
                            <FileText className="mr-2 h-4 w-4" />
                            Baixar DOCX timbrado
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void downloadDocumentDraft(message.content, "pdf")}
                          >
                            <Download className="mr-2 h-4 w-4" />
                            Baixar PDF
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Preparando resposta com os dados da Secretaria…{" "}
                      {elapsedSeconds > 0 ? `(${elapsedSeconds}s)` : ""}
                    </div>
                  )}
                </div>
                <div ref={messagesEndRef} />
              </div>
              <div className="space-y-2 border-t px-4 py-2.5 text-xs text-muted-foreground">
                {feature && ATALHOS_PROMPT[feature]?.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-foreground">Atalhos rápidos:</span>
                    {ATALHOS_PROMPT[feature].map((atalho) => (
                      <Button
                        key={atalho.label}
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-6 shrink-0 px-2 text-[11px]"
                        disabled={sending}
                        onClick={() => setPrompt(atalho.prompt)}
                      >
                        {atalho.label}
                      </Button>
                    ))}
                  </div>
                )}
                <p>
                  A solicitação e o contexto selecionado são processados pelo provedor configurado.
                  Revise o resultado e confirme normas, valores e dados antes de usar.
                </p>
              </div>
              <div className="flex flex-col gap-2 border-t p-4 sm:flex-row sm:items-end sm:justify-between">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={!messages.length || sending}
                  onClick={() => setMessages([])}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Limpar conversa
                </Button>
                <div className="w-full sm:max-w-xl">
                  <AssistantComposer
                    value={prompt}
                    onChange={setPrompt}
                    onSend={(text) => void sendMessage(text)}
                    busy={sending}
                    disabled={!feature || capabilityScope !== activeScope || loadingChoices}
                    blocked={feature !== "" && NEEDS_RECORD.has(feature) && !recordId}
                    blockedTitle="Selecione o registro que deseja analisar."
                    placeholder="Descreva o que precisa ou clique em um atalho acima…"
                    maxLength={3000}
                    ariaLabel="Mensagem para o assistente"
                  />
                </div>
              </div>
            </>
          )}
        </aside>
      )}
    </>
  );
}
