import { Download, Search } from "lucide-react";
import { AdminMasterSecurityMonitor } from "@/components/admin-master-security-monitor";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type AuditEventRow = {
  id: string;
  created_at: string;
  action: string;
  entity: string;
  tenant_id: string | null;
  entity_id: string | null;
  actor_id: string | null;
};

interface AdminMasterAuditProps {
  auditoriaFiltrada: readonly AuditEventRow[];
  auditoriaBusca: string;
  setAuditoriaBusca: (value: string) => void;
  auditoriaAcaoFiltro: string;
  setAuditoriaAcaoFiltro: (value: string) => void;
  auditoriaEntidadeFiltro: string;
  setAuditoriaEntidadeFiltro: (value: string) => void;
  acoesAuditoria: readonly string[];
  entidadesAuditoria: readonly string[];
  tenantNameById: Map<string, string>;
  exportarAuditoriaXlsx: () => void;
}

export function AdminMasterAudit({
  auditoriaFiltrada,
  auditoriaBusca,
  setAuditoriaBusca,
  auditoriaAcaoFiltro,
  setAuditoriaAcaoFiltro,
  auditoriaEntidadeFiltro,
  setAuditoriaEntidadeFiltro,
  acoesAuditoria,
  entidadesAuditoria,
  tenantNameById,
  exportarAuditoriaXlsx,
}: AdminMasterAuditProps) {
  return (
    <>
      <AdminMasterSecurityMonitor />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Auditoria global</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Eventos recentes registrados pela plataforma ({auditoriaFiltrada.length} exibidos).
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void exportarAuditoriaXlsx()}
          disabled={auditoriaFiltrada.length === 0}
        >
          <Download className="mr-2 h-4 w-4" aria-hidden />
          Exportar XLSX
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={auditoriaBusca}
            onChange={(e) => setAuditoriaBusca(e.target.value)}
            placeholder="Filtrar por ação, entidade, ID ou ator..."
            className="pl-9"
          />
        </div>
        <Select value={auditoriaAcaoFiltro} onValueChange={setAuditoriaAcaoFiltro}>
          <SelectTrigger className="w-full sm:w-[220px]">
            <SelectValue placeholder="Ação" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as ações</SelectItem>
            {acoesAuditoria.map((a) => (
              <SelectItem key={a} value={a}>
                {a}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={auditoriaEntidadeFiltro} onValueChange={setAuditoriaEntidadeFiltro}>
          <SelectTrigger className="w-full sm:w-[200px]">
            <SelectValue placeholder="Entidade" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as entidades</SelectItem>
            {entidadesAuditoria.map((ent) => (
              <SelectItem key={ent} value={ent}>
                {ent}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Evento</TableHead>
                <TableHead>Entidade</TableHead>
                <TableHead>Secretaria</TableHead>
                <TableHead>Identificador</TableHead>
                <TableHead>Ator</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {auditoriaFiltrada.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                    Nenhum evento encontrado para os filtros aplicados.
                  </TableCell>
                </TableRow>
              ) : (
                auditoriaFiltrada.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="whitespace-nowrap">
                      {(() => {
                        const d = new Date(event.created_at);
                        return Number.isNaN(d.getTime())
                          ? "—"
                          : new Intl.DateTimeFormat("pt-BR", {
                              dateStyle: "short",
                              timeStyle: "short",
                            }).format(d);
                      })()}
                    </TableCell>
                    <TableCell>
                      <Badge variant={event.action === "ACCESS_DENIED" ? "destructive" : "outline"}>
                        {event.action}
                      </Badge>
                    </TableCell>
                    <TableCell>{event.entity}</TableCell>
                    <TableCell className="max-w-[180px] truncate text-xs text-muted-foreground">
                      {event.tenant_id
                        ? (tenantNameById.get(event.tenant_id) ?? event.tenant_id)
                        : "Global"}
                    </TableCell>
                    <TableCell className="max-w-[180px] truncate">
                      {event.entity_id ?? "—"}
                    </TableCell>
                    <TableCell className="max-w-[160px] truncate">
                      {event.actor_id ?? "Sistema"}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </>
  );
}
