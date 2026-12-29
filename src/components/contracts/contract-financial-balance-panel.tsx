import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/db";
import { formatarData, formatarMoeda } from "@/lib/contratacao";
import { COMMITMENTS_UNAVAILABLE_MESSAGE, isMissingSchemaError } from "@/lib/schema-fallback";
import {
  calculateContractFinancialBalance,
  type FinancialAmendment,
} from "@/lib/contract-financial-balance";

export type ContractCommitment = {
  id: string;
  contract_id: string;
  number: string;
  amount: number;
  issued_on: string;
  status: string;
  notes: string | null;
  cancellation_reason: string | null;
};

export function ContractFinancialBalancePanel({
  tenantId,
  contract,
  amendments,
  commitments,
  loading,
  error,
  unavailable = false,
  onChanged,
  forceOpen = false,
  canManageCommitments = true,
}: {
  tenantId: string;
  contract: { id: string; number: string; total_value: number };
  amendments: FinancialAmendment[];
  commitments: ContractCommitment[];
  loading: boolean;
  error: boolean;
  unavailable?: boolean;
  onChanged: () => Promise<void>;
  forceOpen?: boolean;
  /** commitments:create — sem ela, só consulta do saldo/empenhos. */
  canManageCommitments?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  const [number, setNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [issuedOn, setIssuedOn] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const [saving, setSaving] = useState(false);
  const balance = calculateContractFinancialBalance({
    currentContractValue: contract.total_value,
    amendments,
    commitments,
  });

  async function register() {
    const value = Number(amount.replace(/\./g, "").replace(",", "."));
    if (!number.trim() || !Number.isFinite(value) || value <= 0 || !issuedOn) {
      toast.error("Informe número, valor positivo e data do empenho.");
      return;
    }
    setSaving(true);
    const { error: rpcError } = await db.rpc("register_contract_commitment", {
      p_tenant_id: tenantId,
      p_contract_id: contract.id,
      p_number: number.trim(),
      p_amount: value,
      p_issued_on: issuedOn,
    });
    setSaving(false);
    if (rpcError) {
      toast.error(
        isMissingSchemaError(rpcError, ["register_contract_commitment", "contract_commitments"])
          ? COMMITMENTS_UNAVAILABLE_MESSAGE
          : rpcError.message,
      );
      return;
    }
    setNumber("");
    setAmount("");
    toast.success("Empenho registrado e saldo atualizado.");
    await onChanged();
  }

  async function cancel(commitment: ContractCommitment) {
    const reason = window.prompt(`Motivo do cancelamento do empenho ${commitment.number}:`);
    if (!reason?.trim()) return;
    setSaving(true);
    const { error: rpcError } = await db.rpc("cancel_contract_commitment", {
      p_tenant_id: tenantId,
      p_commitment_id: commitment.id,
      p_reason: reason.trim(),
    });
    setSaving(false);
    if (rpcError) {
      toast.error(
        isMissingSchemaError(rpcError, ["cancel_contract_commitment", "contract_commitments"])
          ? COMMITMENTS_UNAVAILABLE_MESSAGE
          : rpcError.message,
      );
      return;
    }
    toast.success("Empenho cancelado; o histórico foi preservado.");
    await onChanged();
  }

  return (
    <section
      aria-label={`Saldo financeiro do contrato ${contract.number}`}
      className="rounded-xl border bg-muted/30 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {loading ? (
            "Saldo financeiro: carregando…"
          ) : unavailable ? (
            <span className="text-muted-foreground">
              Saldo financeiro: — indisponível aguardando migration
            </span>
          ) : error ? (
            <span className="text-destructive">Saldo financeiro: — erro ao carregar empenhos</span>
          ) : balance.availableValue === null ? (
            <>
              Valor contratado: {formatarMoeda(balance.contractedValue)} · Saldo disponível: — sem
              empenhos registrados
            </>
          ) : (
            <>
              Valor contratado: {formatarMoeda(balance.contractedValue)} · Empenhado:{" "}
              {formatarMoeda(balance.committedValue)} · Saldo disponível:{" "}
              {formatarMoeda(balance.availableValue)}
            </>
          )}
        </p>
      </div>
      {open && !loading && !error && !unavailable && (
        <div className="mt-3 space-y-3">
          {canManageCommitments ? (
            <p className="text-muted-foreground">
              Registre os empenhos já emitidos para formar a base do saldo. Empenho cancelado
              permanece no histórico e não reduz o saldo.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Seu perfil não tem permissão para registrar ou cancelar empenhos (commitments:create);
              a consulta do saldo permanece disponível.
            </p>
          )}
          {canManageCommitments && (
            <div className="grid gap-2 sm:grid-cols-[1fr_160px_160px_auto]">
              <div>
                <Label htmlFor={`empenho-numero-${contract.id}`}>Número do empenho</Label>
                <Input
                  id={`empenho-numero-${contract.id}`}
                  value={number}
                  onChange={(event) => setNumber(event.target.value)}
                />
              </div>
              <div>
                <Label htmlFor={`empenho-valor-${contract.id}`}>Valor</Label>
                <Input
                  id={`empenho-valor-${contract.id}`}
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0,00"
                />
              </div>
              <div>
                <Label htmlFor={`empenho-data-${contract.id}`}>Data</Label>
                <Input
                  id={`empenho-data-${contract.id}`}
                  type="date"
                  value={issuedOn}
                  onChange={(event) => setIssuedOn(event.target.value)}
                />
              </div>
              <Button className="self-end" disabled={saving} onClick={() => void register()}>
                Registrar empenho
              </Button>
            </div>
          )}
          {commitments.length === 0 ? (
            <p className="text-muted-foreground">Nenhum empenho registrado.</p>
          ) : (
            <ul className="divide-y rounded-lg border bg-background">
              {commitments.map((commitment) => (
                <li
                  key={commitment.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <span>
                    <strong>{commitment.number}</strong> · {formatarData(commitment.issued_on)} ·{" "}
                    {formatarMoeda(Number(commitment.amount))}
                    {commitment.cancellation_reason
                      ? ` · Motivo: ${commitment.cancellation_reason}`
                      : ""}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge variant={commitment.status === "active" ? "secondary" : "outline"}>
                      {commitment.status === "active" ? "Ativo" : "Cancelado"}
                    </Badge>
                    {commitment.status === "active" && canManageCommitments && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() => void cancel(commitment)}
                      >
                        Cancelar
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
