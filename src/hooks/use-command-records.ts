import { useEffect, useState } from "react";
import { db } from "@/lib/db";
import { formatarCnpj, normalizarCnpj } from "@/lib/cnpj";
import type { Tables } from "@/integrations/supabase/types";

type Processo = Pick<
  Tables<"procurement_processes">,
  "id" | "number" | "title" | "status" | "updated_at"
>;
type Contrato = Pick<Tables<"contracts">, "id" | "number" | "object" | "status" | "updated_at">;
type Fornecedor = Pick<
  Tables<"suppliers">,
  "id" | "legal_name" | "trade_name" | "cnpj" | "status" | "updated_at"
>;

interface Registros {
  processos: Processo[];
  contratos: Contrato[];
  fornecedores: Fornecedor[];
}

interface Resultado {
  chave: string;
  registros: Registros;
  erro: boolean;
}

const vazio: Registros = { processos: [], contratos: [], fornecedores: [] };

// Aspas protegem a sintaxe dos filtros OR do PostgREST; os curingas digitados são escapados.
function padrao(termo: string): string {
  return JSON.stringify("%" + termo.replace(/[\\%_*]/g, "\\$&") + "%");
}

export function useCommandRecords({
  aberto,
  tenantId,
  busca,
  processos,
  contratos,
  fornecedores,
}: {
  aberto: boolean;
  tenantId: string | undefined;
  busca: string;
  processos: boolean;
  contratos: boolean;
  fornecedores: boolean;
}) {
  const termo = busca.trim().slice(0, 160);
  const consulta = termo.length > 1 ? termo : "";
  const chave =
    aberto && tenantId && (processos || contratos || fornecedores)
      ? JSON.stringify([tenantId, consulta, processos, contratos, fornecedores])
      : null;
  const [resultado, setResultado] = useState<Resultado | null>(null);

  useEffect(() => {
    if (!chave || !tenantId) return;
    const controller = new AbortController();
    const signal = controller.signal;

    async function carregar(id: string, chaveAtual: string) {
      try {
        const filtro = padrao(consulta);
        const cnpj = normalizarCnpj(consulta);
        const filtrosFornecedor = [
          "legal_name.ilike." + filtro,
          "trade_name.ilike." + filtro,
          "cnpj.ilike." + filtro,
        ];
        if (/^[A-Z0-9]{2,14}$/.test(cnpj)) {
          filtrosFornecedor.push("cnpj.ilike." + padrao(cnpj));
          filtrosFornecedor.push("cnpj.ilike." + padrao(formatarCnpj(cnpj)));
        }

        const consultaProcessos = processos
          ? db
              .from("procurement_processes")
              .select("id,number,title,status,updated_at")
              .eq("tenant_id", id)
              .order("updated_at", { ascending: false })
              .order("id")
              .limit(5)
          : null;
        const consultaContratos = contratos
          ? db
              .from("contracts")
              .select("id,number,object,status,updated_at")
              .eq("tenant_id", id)
              .order("updated_at", { ascending: false })
              .order("id")
              .limit(5)
          : null;
        const consultaFornecedores = fornecedores
          ? db
              .from("suppliers")
              .select("id,legal_name,trade_name,cnpj,status,updated_at")
              .eq("tenant_id", id)
              .order("updated_at", { ascending: false })
              .order("id")
              .limit(5)
          : null;

        if (consulta) {
          consultaProcessos?.or("number.ilike." + filtro + ",title.ilike." + filtro);
          consultaContratos?.or("number.ilike." + filtro + ",object.ilike." + filtro);
          consultaFornecedores?.or(filtrosFornecedor.join(","));
        }

        const [p, c, f] = await Promise.all([
          consultaProcessos?.abortSignal(signal),
          consultaContratos?.abortSignal(signal),
          consultaFornecedores?.abortSignal(signal),
        ]);
        if (signal.aborted) return;
        setResultado({
          chave: chaveAtual,
          registros: {
            processos: p?.error ? [] : (p?.data ?? []),
            contratos: c?.error ? [] : (c?.data ?? []),
            fornecedores: f?.error ? [] : (f?.data ?? []),
          },
          erro: Boolean(p?.error || c?.error || f?.error),
        });
      } catch {
        if (!signal.aborted) setResultado({ chave: chaveAtual, registros: vazio, erro: true });
      }
    }

    const timer = window.setTimeout(
      () => {
        setResultado(null);
        void carregar(tenantId, chave);
      },
      consulta ? 250 : 0,
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [chave, tenantId, consulta, processos, contratos, fornecedores]);

  const atual = chave !== null && resultado?.chave === chave ? resultado : null;
  return {
    registros: atual?.registros ?? vazio,
    carregando: chave !== null && atual === null,
    erro: atual?.erro ?? false,
  };
}
