import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { db, carregarTodasAsPaginas } from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import { formatarData, formatarMoeda, numeroDecimal, type EtapaId } from "@/lib/contratacao";
import {
  CANAIS_PUBLICACAO,
  ROTULOS_EXCECAO,
  rotuloCanalPublicacao,
  rotuloResultado,
  temPublicacaoRegistrada,
  temResultadoRegistrado,
  type EvidenciaProcesso,
  type TipoExcecaoProcesso,
} from "@/lib/process-evidence";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { SupplierSelect, type SupplierOption } from "@/components/supplier-select";

export type ContratoVinculadoProcesso = {
  id: string;
  number: string;
  instrument_type: string;
  status: string;
  total_value: number;
  manager_name: string | null;
  inspector_name: string | null;
};

export type ExcecaoProcesso = {
  id: string;
  kind: TipoExcecaoProcesso;
  justification: string;
  created_at: string;
};

type Props = {
  tenantId: string;
  processId: string;
  modality: string;
  stage: EtapaId;
  status: string;
  evidencia: EvidenciaProcesso;
  /** Migration da Fase 4 ainda não aplicada: mostrar, sem fingir registro. */
  evidenciaIndisponivel: boolean;
  /** processes:transition — publicação e exceção. */
  canTransition: boolean;
  /** processes:authorize — registrar vencedor/valor (homologar). */
  canAuthorize: boolean;
  onChanged: () => void;
};

const MIGRATION_PENDENTE =
  "Registro de prova aguardando a migration da Fase 4 ser aplicada no banco. Nada é gravado até lá.";

export function ProcessEvidencePanel(props: Props) {
  const queryClient = useQueryClient();
  const [salvando, setSalvando] = useState<string | null>(null);
  const [canal, setCanal] = useState(props.evidencia.publication_channel ?? "pncp");
  const [referencia, setReferencia] = useState(props.evidencia.publication_reference ?? "");
  const [dataPublicacao, setDataPublicacao] = useState(props.evidencia.publication_date ?? "");
  const [fornecedorId, setFornecedorId] = useState(props.evidencia.result_supplier_id ?? "");
  const [fornecedorNome, setFornecedorNome] = useState(props.evidencia.result_supplier_name ?? "");
  const [valorResultado, setValorResultado] = useState(
    props.evidencia.result_value === null ? "" : String(props.evidencia.result_value),
  );
  const [dataResultado, setDataResultado] = useState(props.evidencia.result_date ?? "");
  const [notasResultado, setNotasResultado] = useState(props.evidencia.result_notes ?? "");
  const [tipoExcecao, setTipoExcecao] = useState<TipoExcecaoProcesso>("publicacao");
  const [justificativa, setJustificativa] = useState("");

  const contratos = useQuery({
    queryKey: ["processo-contratos-vinculados", props.tenantId, props.processId],
    queryFn: async (): Promise<ContratoVinculadoProcesso[]> => {
      const { data, error } = await db
        .from("contracts")
        .select("id,number,instrument_type,status,total_value,manager_name,inspector_name")
        .eq("tenant_id", props.tenantId)
        .eq("process_id", props.processId)
        .neq("status", "arquivado")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as ContratoVinculadoProcesso[];
    },
  });

  const excecoes = useQuery({
    queryKey: ["processo-excecoes", props.tenantId, props.processId],
    queryFn: async (): Promise<ExcecaoProcesso[]> => {
      const { data, error } = await db
        .from("process_stage_exceptions" as never)
        .select("id,kind,justification,created_at")
        .eq("tenant_id", props.tenantId)
        .eq("process_id", props.processId)
        .order("created_at", { ascending: false });
      if (error) {
        if (isMissingSchemaError(error, ["process_stage_exceptions"])) return [];
        throw error;
      }
      return (data ?? []) as unknown as ExcecaoProcesso[];
    },
  });

  const fornecedores = useQuery({
    queryKey: ["processo-fornecedores-resultado", props.tenantId],
    queryFn: async (): Promise<SupplierOption[]> =>
      carregarTodasAsPaginas<SupplierOption>((inicio, fim) =>
        db
          .from("suppliers")
          .select("id,legal_name,trade_name,cnpj,city")
          .eq("tenant_id", props.tenantId)
          .order("legal_name")
          .order("id")
          .range(inicio, fim),
      ),
  });

  async function rpc(nome: string, args: Record<string, unknown>, sucesso: string) {
    if (props.evidenciaIndisponivel) {
      toast.warning(MIGRATION_PENDENTE);
      return false;
    }
    setSalvando(nome);
    try {
      const { error } = await db.rpc(nome as never, args as never);
      if (error) {
        if (isMissingSchemaError(error, [nome])) toast.warning(MIGRATION_PENDENTE);
        else toast.error(error.message);
        return false;
      }
      toast.success(sucesso);
      await queryClient.invalidateQueries({
        queryKey: ["processo-excecoes", props.tenantId, props.processId],
      });
      props.onChanged();
      return true;
    } finally {
      setSalvando(null);
    }
  }

  const rotulo = rotuloResultado(props.modality);
  const listaContratos = contratos.data ?? [];
  const listaExcecoes = excecoes.data ?? [];

  return (
    <section id="processo-prova" aria-label="Prova mínima do processo" className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Publicação, resultado e contrato</h3>
        <p className="text-sm text-muted-foreground">
          Prova mínima para avançar: onde foi publicado, quem venceu/foi escolhido e o contrato
          ligado. Exceção só com justificativa registrada.
        </p>
        {props.evidenciaIndisponivel && (
          <p className="mt-1 text-sm text-amber-700 dark:text-amber-300" role="status">
            {MIGRATION_PENDENTE}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">
            Publicação{" "}
            {temPublicacaoRegistrada(props.evidencia) ? (
              <Badge variant="secondary">registrada</Badge>
            ) : (
              <Badge variant="outline">não registrada</Badge>
            )}
          </p>
          {temPublicacaoRegistrada(props.evidencia) && (
            <p className="text-sm text-muted-foreground">
              {rotuloCanalPublicacao(props.evidencia.publication_channel)}
              {props.evidencia.publication_reference &&
                ` · ${props.evidencia.publication_reference}`}{" "}
              · {formatarData(props.evidencia.publication_date)}
            </p>
          )}
          <div className="space-y-1">
            <Label htmlFor="prova-canal">Canal</Label>
            <select
              id="prova-canal"
              className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
              value={canal}
              onChange={(e) => setCanal(e.target.value)}
              disabled={!props.canTransition}
            >
              {CANAIS_PUBLICACAO.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="prova-referencia">Número / identificação</Label>
            <Input
              id="prova-referencia"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              placeholder="Ex.: número de controle PNCP ou edição do diário"
              disabled={!props.canTransition}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="prova-data-publicacao">Data da publicação</Label>
            <Input
              id="prova-data-publicacao"
              type="date"
              value={dataPublicacao}
              onChange={(e) => setDataPublicacao(e.target.value)}
              disabled={!props.canTransition}
            />
          </div>
          <Button
            type="button"
            size="sm"
            disabled={!props.canTransition || !dataPublicacao || salvando !== null}
            onClick={() =>
              void rpc(
                "record_process_publication",
                {
                  p_tenant_id: props.tenantId,
                  p_process_id: props.processId,
                  p_channel: canal,
                  p_reference: referencia.trim() || null,
                  p_published_on: dataPublicacao,
                },
                "Publicação registrada.",
              )
            }
          >
            Registrar publicação
          </Button>
        </div>

        <div className="space-y-2 rounded-md border p-3">
          <p className="text-sm font-medium">
            Resultado{" "}
            {temResultadoRegistrado(props.evidencia) ? (
              <Badge variant="secondary">registrado</Badge>
            ) : (
              <Badge variant="outline">não registrado</Badge>
            )}
          </p>
          {temResultadoRegistrado(props.evidencia) && (
            <p className="text-sm text-muted-foreground">
              {props.evidencia.result_supplier_name ?? "Fornecedor vinculado"} ·{" "}
              {formatarMoeda(props.evidencia.result_value)}
              {props.evidencia.result_date && ` · ${formatarData(props.evidencia.result_date)}`}
            </p>
          )}
          <div className="space-y-1">
            <Label>{rotulo.fornecedor}</Label>
            {fornecedores.isLoading ? (
              <p className="text-sm text-muted-foreground">Carregando fornecedores…</p>
            ) : fornecedores.isError ? (
              <p className="text-sm text-destructive">Não foi possível carregar fornecedores.</p>
            ) : (
              <SupplierSelect
                suppliers={fornecedores.data ?? []}
                value={fornecedorId}
                disabled={!props.canAuthorize}
                emptyOption={{ value: "", label: "Selecionar fornecedor cadastrado" }}
                onValueChange={(id) => {
                  setFornecedorId(id);
                  const f = (fornecedores.data ?? []).find((s) => s.id === id);
                  if (f) setFornecedorNome(f.trade_name?.trim() || f.legal_name);
                }}
              />
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="prova-fornecedor-nome">Nome (se não cadastrado)</Label>
            <Input
              id="prova-fornecedor-nome"
              value={fornecedorNome}
              onChange={(e) => setFornecedorNome(e.target.value)}
              disabled={!props.canAuthorize}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="prova-valor">{rotulo.valor} (R$)</Label>
              <Input
                id="prova-valor"
                inputMode="decimal"
                value={valorResultado}
                onChange={(e) => setValorResultado(e.target.value)}
                disabled={!props.canAuthorize}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="prova-data-resultado">Data</Label>
              <Input
                id="prova-data-resultado"
                type="date"
                value={dataResultado}
                onChange={(e) => setDataResultado(e.target.value)}
                disabled={!props.canAuthorize}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="prova-notas">Observação (ex.: outros vencedores por item)</Label>
            <Textarea
              id="prova-notas"
              rows={2}
              value={notasResultado}
              onChange={(e) => setNotasResultado(e.target.value)}
              placeholder="Vencedor principal acima; registre aqui demais vencedores/itens, se houver."
              disabled={!props.canAuthorize}
            />
          </div>
          <Button
            type="button"
            size="sm"
            disabled={
              !props.canAuthorize ||
              salvando !== null ||
              (!fornecedorId && !fornecedorNome.trim()) ||
              !valorResultado.trim()
            }
            onClick={() => {
              const valor = numeroDecimal(valorResultado);
              if (!Number.isFinite(valor) || valor < 0) {
                toast.error("Informe um valor válido e não negativo.");
                return;
              }
              void rpc(
                "record_process_result",
                {
                  p_tenant_id: props.tenantId,
                  p_process_id: props.processId,
                  p_supplier_id: fornecedorId || null,
                  p_supplier_name: fornecedorNome.trim() || null,
                  p_value: valor,
                  p_result_on: dataResultado || null,
                  p_notes: notasResultado.trim() || null,
                },
                "Resultado registrado.",
              );
            }}
          >
            Registrar resultado
          </Button>
        </div>
      </div>

      <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">Contrato / ata vinculado</p>
        {contratos.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando contratos vinculados…</p>
        ) : contratos.isError ? (
          <p className="text-sm text-destructive">
            Não foi possível carregar o contrato vinculado agora.
          </p>
        ) : listaContratos.length === 0 ? (
          <>
            <p className="text-sm text-muted-foreground">
              Nenhum contrato/ata vinculado ainda
              {props.stage === "fiscalizacao"
                ? " — pendência: fiscalização sem contrato ligado."
                : "."}
            </p>
            <Button type="button" size="sm" asChild>
              <Link to="/contratos" search={{ novo: 1, processo: props.processId }}>
                Criar contrato/ata a partir do processo
              </Link>
            </Button>
          </>
        ) : (
          <ul className="space-y-2">
            {listaContratos.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <b>{c.number}</b> · {c.instrument_type} · {formatarMoeda(c.total_value)} ·{" "}
                  {c.status}
                  <span className="block text-muted-foreground">
                    Gestor: {c.manager_name ?? "não definido"} · Fiscal:{" "}
                    {c.inspector_name ?? "não definido"}
                  </span>
                </span>
                <Button type="button" size="sm" variant="outline" asChild>
                  <Link
                    to="/contratos"
                    search={{
                      contrato: c.id,
                      ...(props.stage === "fiscalizacao" ? { aba: "fiscalizacao" as const } : {}),
                    }}
                  >
                    Abrir contrato
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2 rounded-md border p-3">
        <p className="text-sm font-medium">Exceções justificadas</p>
        {excecoes.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando exceções…</p>
        ) : excecoes.isError ? (
          <p className="text-sm text-destructive">Não foi possível carregar as exceções agora.</p>
        ) : listaExcecoes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma exceção registrada.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {listaExcecoes.map((e) => (
              <li key={e.id}>
                <b>{ROTULOS_EXCECAO[e.kind] ?? e.kind}</b> ·{" "}
                {new Date(e.created_at).toLocaleString("pt-BR")} — {e.justification}
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="prova-excecao-tipo">Tipo de exceção</Label>
            <select
              id="prova-excecao-tipo"
              className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm"
              value={tipoExcecao}
              onChange={(e) => setTipoExcecao(e.target.value as TipoExcecaoProcesso)}
              disabled={!props.canTransition}
            >
              {(Object.keys(ROTULOS_EXCECAO) as TipoExcecaoProcesso[]).map((tipo) => (
                <option key={tipo} value={tipo}>
                  {ROTULOS_EXCECAO[tipo]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="prova-excecao-justificativa">Justificativa (obrigatória)</Label>
          <Textarea
            id="prova-excecao-justificativa"
            rows={2}
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            placeholder="Explique por que avançar sem este registro é o caminho correto neste caso."
            disabled={!props.canTransition}
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!props.canTransition || !justificativa.trim() || salvando !== null}
          onClick={async () => {
            const ok = await rpc(
              "register_process_stage_exception",
              {
                p_tenant_id: props.tenantId,
                p_process_id: props.processId,
                p_kind: tipoExcecao,
                p_justification: justificativa.trim(),
              },
              "Exceção registrada no histórico do processo.",
            );
            if (ok) setJustificativa("");
          }}
        >
          Registrar exceção justificada
        </Button>
      </div>
    </section>
  );
}
