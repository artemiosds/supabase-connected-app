import { formatarCnpj, validarCnpj } from "@/lib/cnpj";

let pending: { key: string; tenant: string; value: string; expires: number } | undefined;

// Passa o CNPJ entre telas sem gravá-lo na URL ou no armazenamento do navegador.
export function prepareSupplier(tenant: string, value: string) {
  if (!tenant || !validarCnpj(value)) return undefined;
  const key = crypto.randomUUID();
  pending = { key, tenant, value: formatarCnpj(value), expires: Date.now() + 30_000 };
  setTimeout(() => {
    if (pending?.key === key) pending = undefined;
  }, 30_000);
  return key;
}

export function supplierPrefill(tenant: string, key: string | undefined) {
  if (!pending || !key || pending.key !== key || pending.tenant !== tenant) return "";
  return Date.now() < pending.expires ? pending.value : "";
}
