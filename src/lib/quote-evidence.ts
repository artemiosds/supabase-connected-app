import { db } from "@/lib/db";
import { deleteFileFromR2, uploadFileToR2 } from "@/lib/r2-storage-client";

const extensions: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "image/jpeg": "jpg",
  "image/png": "png",
};

export function validQuoteEvidence(file: File) {
  return Object.hasOwn(extensions, file.type) && file.size > 0 && file.size <= 20 * 1024 * 1024;
}

export async function attachQuoteEvidence(
  tenantId: string,
  userId: string,
  itemId: string,
  quoteId: string,
  file: File,
  directSupplier: boolean,
) {
  if (!validQuoteEvidence(file)) {
    throw new Error("Envie um PDF, DOC, DOCX, XLS, XLSX, JPG ou PNG não vazio de até 20 MB.");
  }
  const name = crypto.randomUUID() + "." + extensions[file.type];
  const storagePath = `${tenantId}/procurement-quotes/${itemId}/${quoteId}/${name}`;
  // A aprovação de propostas diretas confere tamanho e MIME em storage.objects.
  if (directSupplier) {
    const { error } = await db.storage.from("gfs-private-documents").upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) throw new Error("Falha no envio da proposta. Tente anexar o arquivo novamente.");
  } else {
    await uploadFileToR2({
      file,
      fileName: file.name,
      category: "procurement-quotes",
      tenantId,
      objectPath: storagePath,
    });
  }

  const linked = await db
    .from("procurement_price_quotes")
    .update({
      evidence_storage_path: storagePath,
      evidence_file_name: file.name,
      evidence_mime_type: file.type,
      evidence_file_size: file.size,
      updated_by: userId,
    })
    .eq("tenant_id", tenantId)
    .eq("procurement_item_id", itemId)
    .eq("id", quoteId)
    .eq("is_active", true)
    .is("evidence_storage_path", null)
    .select("id")
    .maybeSingle();
  if (linked.data?.id === quoteId) return;

  // Uma resposta perdida pode chegar depois do commit. Preserve o arquivo em caso de dúvida.
  const current = await db
    .from("procurement_price_quotes")
    .select("evidence_storage_path")
    .eq("tenant_id", tenantId)
    .eq("procurement_item_id", itemId)
    .eq("id", quoteId)
    .maybeSingle();
  if (current.data?.evidence_storage_path === storagePath) return;
  const conflict = Boolean(current.data?.evidence_storage_path);
  if (conflict || !linked.error || (linked.status >= 400 && linked.status < 500)) {
    await deleteFileFromR2({
      tenantId,
      storagePath,
      storageProvider: directSupplier ? "supabase_storage" : "r2",
    }).catch(() => undefined);
  }
  throw new Error(
    conflict
      ? "Esta cotação já recebeu outro comprovante. Confira o arquivo vinculado."
      : "Não foi possível confirmar o vínculo. Confira a cotação antes de tentar novamente.",
  );
}
