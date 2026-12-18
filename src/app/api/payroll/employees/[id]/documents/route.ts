import { payrollRoute, json, employeeWithRight } from "@/lib/payroll/api";
import { PayrollRuleError } from "@/lib/payroll/access";
import { PAYROLL_ALLOWED, PAYROLL_MAX_BYTES, payrollStorage } from "@/lib/payroll/storage";
import { createAuditLog } from "@/lib/audit";

const TYPES = new Set(["CONTRAT", "AVENANT", "IDENTITE", "DIPLOME", "CNPS", "BANQUE", "AUTRE"]);

/** Ajoute une pièce jointe au dossier salarié (PDF, image ou Word, 10 Mo au plus). */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  await employeeWithRight(ctx.db, ctx, id, "edit");
  const form = await req.formData();
  const file = form.get("file");
  const type = String(form.get("type") ?? "AUTRE");
  if (!(file instanceof File)) throw new PayrollRuleError("Fichier requis.");
  if (file.size > PAYROLL_MAX_BYTES) throw new PayrollRuleError("Fichier trop volumineux (10 Mo au plus).");
  const ext = PAYROLL_ALLOWED[file.type];
  if (!ext) throw new PayrollRuleError("Formats acceptés : PDF, JPEG, PNG, Word.");
  if (!TYPES.has(type)) throw new PayrollRuleError("Type de pièce inconnu.");

  const path = `${ctx.org.id}/${id}/${Date.now()}.${ext}`;
  const storage = await payrollStorage();
  const { error } = await storage.upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) {
    console.error("[payroll document upload]", error);
    throw new PayrollRuleError("Échec de l'envoi du fichier.");
  }
  const doc = await ctx.db.payrollDocument.create({
    data: {
      organizationId: ctx.org.id,
      employeeId: id,
      type,
      name: file.name.slice(0, 200) || `document.${ext}`,
      path,
      mimeType: file.type,
      size: file.size,
      uploadedById: ctx.session.id,
    },
  });
  await createAuditLog(ctx.scope, { actorId: ctx.session.id, action: "CREATE", entity: "PayrollDocument", entityId: doc.id, after: { type, name: doc.name } });
  return json({ data: doc }, 201);
});
