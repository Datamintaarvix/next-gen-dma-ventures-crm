import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireModulePermission } from "@/lib/auth/server-auth";
import { createLeadsBulk, getLeads } from "@/lib/storage/leads-store";
import { syncLeadFollowUp } from "@/lib/services/follow-up-sync";
import { logAuditAction } from "@/lib/storage/settings-store";
import {
  BULK_IMPORT_MAX_ROWS,
  bulkLeadImportJsonSchema,
} from "@/lib/validations/lead";
import {
  autoDetectColumnMapping,
  ColumnMapping,
  evaluateImportRows,
  parseSpreadsheetBuffer,
  validateImportFileMeta,
} from "@/lib/services/lead-import";

export const dynamic = "force-dynamic";

// Short-lived in-memory idempotency cache to prevent accidental double-submissions
const recentBatches = new Map<string, { timestamp: number; payload: any }>();
const BATCH_TTL_MS = 5 * 60 * 1000;

function cleanupRecentBatches() {
  const now = Date.now();
  Array.from(recentBatches.entries()).forEach(([key, entry]) => {
    if (now - entry.timestamp > BATCH_TTL_MS) {
      recentBatches.delete(key);
    }
  });
}

export async function POST(req: NextRequest) {
  try {
    // 1. Enforce Authentication & Leads Create RBAC Permission
    const permResult = await requireModulePermission(req, "leads", "create");
    if (permResult instanceof NextResponse) {
      return permResult;
    }
    const { auth } = permResult;

    const contentType = req.headers.get("content-type") || "";
    let filename = "import.csv";
    let importBatchId: string | undefined;
    let parsedRows: Array<{ rowNumber: number; raw: Record<string, unknown> }> = [];
    let mapping: ColumnMapping | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      const mappingRaw = formData.get("mapping");
      const batchIdRaw = formData.get("importBatchId");

      if (typeof batchIdRaw === "string" && batchIdRaw.trim()) {
        importBatchId = batchIdRaw.trim();
      }

      if (!(file instanceof File)) {
        return NextResponse.json(
          { success: false, error: "Please upload a valid Excel or CSV file." },
          { status: 400 }
        );
      }

      filename = file.name || "import.xlsx";
      const fileError = validateImportFileMeta(filename, file.size);
      if (fileError) {
        return NextResponse.json({ success: false, error: fileError }, { status: 400 });
      }

      if (typeof mappingRaw === "string" && mappingRaw.trim()) {
        try {
          mapping = JSON.parse(mappingRaw);
        } catch {
          return NextResponse.json(
            { success: false, error: "Invalid column mapping configuration." },
            { status: 400 }
          );
        }
      }

      const arrayBuffer = await file.arrayBuffer();
      let parsedSheet;
      try {
        parsedSheet = parseSpreadsheetBuffer(arrayBuffer);
      } catch (parseErr: any) {
        return NextResponse.json(
          { success: false, error: parseErr?.message || "Failed to parse spreadsheet file." },
          { status: 400 }
        );
      }

      parsedRows = parsedSheet.rows;
      if (!mapping) {
        mapping = autoDetectColumnMapping(parsedSheet.headers);
      }
    } else {
      // JSON payload support (validates via Zod)
      let body: any;
      try {
        body = await req.json();
      } catch {
        return NextResponse.json(
          { success: false, error: "Invalid JSON request body." },
          { status: 400 }
        );
      }

      const validation = bulkLeadImportJsonSchema.safeParse(body);
      if (!validation.success) {
        const issue = validation.error.issues[0]?.message || "Invalid import payload.";
        return NextResponse.json({ success: false, error: issue }, { status: 400 });
      }

      filename = validation.data.filename;
      importBatchId = validation.data.importBatchId;

      if (validation.data.rows.length > BULK_IMPORT_MAX_ROWS) {
        return NextResponse.json(
          {
            success: false,
            error: `Maximum ${BULK_IMPORT_MAX_ROWS} rows allowed per import.`,
          },
          { status: 400 }
        );
      }

      parsedRows = validation.data.rows.map((raw, idx) => ({
        rowNumber: idx + 2,
        raw,
      }));
    }

    // 2. Idempotency check
    cleanupRecentBatches();
    if (importBatchId && recentBatches.has(importBatchId)) {
      const cached = recentBatches.get(importBatchId)!;
      return NextResponse.json({
        ...cached.payload,
        duplicateBatch: true,
      });
    }

    // 3. Evaluate rows server-side (validation + duplicate check against live Supabase leads)
    const existingLeads = await getLeads();
    const evaluated = evaluateImportRows(parsedRows, existingLeads, mapping);

    const validRows = evaluated.filter((r) => r.status === "valid");
    const duplicateRows = evaluated.filter((r) => r.status === "duplicate");
    const invalidRows = evaluated.filter((r) => r.status === "invalid");

    // 4. Bulk insert valid non-duplicate rows with batch-safe LD-XXXX generation
    const insertResult = await createLeadsBulk(
      validRows.map((r) => ({
        rowNumber: r.rowNumber,
        data: r.mappedData,
      }))
    );

    // 5. Trigger Follow-up sync ONLY for imported leads with status === "Follow-up"
    const followUpLeads = insertResult.inserted
      .map((item) => item.lead)
      .filter((lead) => lead.status === "Follow-up");

    let followUpsCreated = 0;
    if (followUpLeads.length > 0) {
      const syncResults = await Promise.allSettled(
        followUpLeads.map((lead) => syncLeadFollowUp(lead))
      );
      followUpsCreated = syncResults.filter(
        (res) => res.status === "fulfilled" && res.value !== null
      ).length;
    }

    // 6. Record summary in Audit Logs (no PII stored)
    const staffName = auth.staff?.fullName || auth.user?.email || "Staff";
    const staffEmail = auth.staff?.email || auth.user?.email || "unknown@nextgendma.com";
    const importTimestamp = new Date().toISOString();

    try {
      await logAuditAction({
        user: staffName,
        userEmail: staffEmail,
        action: "BULK_LEAD_IMPORT",
        category: "Data & Backup",
        details: `Bulk lead import from "${filename}" at ${importTimestamp}: Total=${parsedRows.length}, Imported=${insertResult.inserted.length}, DuplicatesSkipped=${duplicateRows.length}, Invalid=${invalidRows.length}, Failed=${insertResult.failed.length}, FollowUpsCreated=${followUpsCreated}.`,
        ipAddress: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "127.0.0.1",
      });
    } catch (auditErr) {
      console.error("Bulk lead import audit log error:", auditErr);
    }

    const responsePayload = {
      success: true,
      summary: {
        filename,
        importedBy: staffName,
        timestamp: importTimestamp,
        totalRows: parsedRows.length,
        importedCount: insertResult.inserted.length,
        duplicateCount: duplicateRows.length,
        invalidCount: invalidRows.length,
        failedCount: insertResult.failed.length,
        followUpsCreated,
      },
      imported: insertResult.inserted.map((item) => ({
        rowNumber: item.rowNumber,
        leadCode: item.lead.leadCode,
        studentName: item.lead.studentName,
        status: item.lead.status,
      })),
      duplicates: duplicateRows.map((r) => ({
        rowNumber: r.rowNumber,
        studentName: r.mappedData.studentName,
        phoneNumber: r.mappedData.phoneNumber,
        email: r.mappedData.email || "",
        reason: r.duplicateReason || "Duplicate lead",
      })),
      invalid: invalidRows.map((r) => ({
        rowNumber: r.rowNumber,
        studentName: r.mappedData.studentName || "(Empty)",
        errors: r.errors,
      })),
      failed: insertResult.failed,
    };

    if (importBatchId) {
      recentBatches.set(importBatchId, {
        timestamp: Date.now(),
        payload: responsePayload,
      });
    }

    if (insertResult.inserted.length > 0) {
      revalidatePath("/");
    }

    return NextResponse.json(responsePayload, { status: 200 });
  } catch (error: any) {
    console.error("API POST /api/leads/import error:", error?.message || error);
    return NextResponse.json(
      { success: false, error: "Failed to process bulk lead import." },
      { status: 500 }
    );
  }
}
