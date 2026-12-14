import * as XLSX from "xlsx";
import {
  BULK_IMPORT_ALLOWED_EXTENSIONS,
  BULK_IMPORT_MAX_FILE_SIZE_BYTES,
  BULK_IMPORT_MAX_ROWS,
  LEAD_IMPORT_FIELDS,
  LeadFormData,
  LeadImportFieldKey,
  LeadRecord,
  leadSchema,
  normalizeEmailForDuplicate,
  normalizePhoneForDuplicate,
  normalizeSpreadsheetDate,
} from "@/lib/validations/lead";

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Array<{ rowNumber: number; raw: Record<string, unknown> }>;
}

export type ColumnMapping = Partial<Record<LeadImportFieldKey, string>>;

export interface EvaluatedImportRow {
  rowNumber: number;
  mappedData: LeadFormData;
  status: "valid" | "duplicate" | "invalid";
  errors: string[];
  duplicateReason?: string;
}

const HEADER_ALIASES: Record<LeadImportFieldKey, string[]> = {
  student_name: ["student_name", "student name", "name", "full name", "lead name", "candidate name"],
  phone_number: ["phone_number", "phone number", "phone", "mobile", "mobile number", "contact", "contact number"],
  email: ["email", "email address", "e mail", "mail"],
  interested_course: ["interested_course", "interested course", "course", "program", "course name"],
  lead_source: ["lead_source", "lead source", "source", "enquiry source", "channel"],
  status: ["status", "lead status", "stage"],
  assigned_counselor: [
    "assigned_counselor",
    "assigned counselor",
    "assigned counsellor",
    "counsellor",
    "counselor",
    "assigned staff",
    "staff",
    "owner",
  ],
  follow_up_date: ["follow_up_date", "follow up date", "followup date", "next follow up date", "follow up"],
  notes: ["notes", "note", "remarks", "comment", "comments"],
};

export function validateImportFileMeta(filename: string, sizeBytes: number): string | null {
  const lower = (filename || "").toLowerCase().trim();
  const hasValidExt = BULK_IMPORT_ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasValidExt) {
    return `Unsupported file type. Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.`;
  }
  if (sizeBytes <= 0) {
    return "The uploaded file is empty.";
  }
  if (sizeBytes > BULK_IMPORT_MAX_FILE_SIZE_BYTES) {
    return `File size exceeds the ${Math.round(BULK_IMPORT_MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit.`;
  }
  return null;
}

/**
 * Safely parses an Excel (.xlsx/.xls) or CSV buffer without executing formulas or macros.
 */
export function parseSpreadsheetBuffer(buffer: ArrayBuffer | Uint8Array): ParsedSpreadsheet {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: "array",
      cellFormula: false,
      cellHTML: false,
      cellStyles: false,
      bookVBA: false,
    });
  } catch {
    throw new Error("Malformed or unreadable spreadsheet file.");
  }

  const firstSheetName = workbook.SheetNames?.[0];
  if (!firstSheetName) {
    throw new Error("The uploaded file contains no worksheets.");
  }

  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    throw new Error("Unable to read the first worksheet.");
  }

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
    blankrows: false,
  });

  if (!matrix || matrix.length === 0) {
    throw new Error("The uploaded file is empty.");
  }

  const rawHeaders = (matrix[0] || []).map((h) => String(h ?? "").trim());
  const headers = rawHeaders.filter((h) => h.length > 0);
  if (headers.length === 0) {
    throw new Error("No column headers found in the first row.");
  }

  const rows: Array<{ rowNumber: number; raw: Record<string, unknown> }> = [];
  for (let i = 1; i < matrix.length; i++) {
    const rowArr = matrix[i] || [];
    const record: Record<string, unknown> = {};
    let hasValue = false;

    for (let col = 0; col < rawHeaders.length; col++) {
      const header = rawHeaders[col];
      if (!header) continue;
      const cellVal = rowArr[col] ?? "";
      if (String(cellVal).trim() !== "") {
        hasValue = true;
      }
      record[header] = cellVal;
    }

    if (hasValue) {
      rows.push({ rowNumber: i + 1, raw: record });
    }
  }

  if (rows.length === 0) {
    throw new Error("No data rows found in the uploaded file.");
  }

  if (rows.length > BULK_IMPORT_MAX_ROWS) {
    throw new Error(`Row limit exceeded: maximum ${BULK_IMPORT_MAX_ROWS} rows allowed per import.`);
  }

  return { headers, rows };
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const normalizedHeaders = headers.map((h) => ({
    original: h,
    normalized: h.toLowerCase().replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim(),
  }));

  for (const field of LEAD_IMPORT_FIELDS) {
    const aliases = HEADER_ALIASES[field.key];
    const match = normalizedHeaders.find(
      (h) => h.original.toLowerCase() === field.key || aliases.includes(h.normalized)
    );
    if (match) {
      mapping[field.key] = match.original;
    }
  }
  return mapping;
}

function toTrimmedString(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

/**
 * Normalizes imported lead status aliases before enum validation.
 */
export function normalizeImportedLeadStatus(rawStatus: unknown): string {
  const trimmed = toTrimmedString(rawStatus);
  if (trimmed.toLowerCase() === "on process") {
    return "Follow-up";
  }
  return trimmed;
}

export function buildLeadInputFromRow(
  rawRow: Record<string, unknown>,
  mapping?: ColumnMapping
): Record<string, unknown> {
  const getVal = (fieldKey: LeadImportFieldKey): unknown => {
    if (mapping && mapping[fieldKey]) {
      return rawRow[mapping[fieldKey] as string];
    }
    if (fieldKey in rawRow) return rawRow[fieldKey];
    // Support camelCase keys for direct JSON payloads
    const camelMap: Record<LeadImportFieldKey, string> = {
      student_name: "studentName",
      phone_number: "phoneNumber",
      interested_course: "interestedCourse",
      lead_source: "leadSource",
      status: "status",
      assigned_counselor: "assignedCounselor",
      follow_up_date: "followUpDate",
      email: "email",
      notes: "notes",
    };
    return rawRow[camelMap[fieldKey]];
  };

  const rawPhone = getVal("phone_number");
  const phoneStr =
    typeof rawPhone === "number" ? Math.trunc(rawPhone).toString() : toTrimmedString(rawPhone);

  return {
    studentName: toTrimmedString(getVal("student_name")),
    phoneNumber: phoneStr,
    email: normalizeEmailForDuplicate(toTrimmedString(getVal("email"))),
    interestedCourse: toTrimmedString(getVal("interested_course")),
    leadSource: toTrimmedString(getVal("lead_source")),
    status: normalizeImportedLeadStatus(getVal("status")),
    assignedCounselor: toTrimmedString(getVal("assigned_counselor")),
    followUpDate: normalizeSpreadsheetDate(getVal("follow_up_date")),
    notes: toTrimmedString(getVal("notes")),
  };
}

export function evaluateImportRows(
  rows: Array<{ rowNumber: number; raw: Record<string, unknown> }>,
  existingLeads: LeadRecord[],
  mapping?: ColumnMapping
): EvaluatedImportRow[] {
  const existingPhoneMap = new Map<string, string>();
  const existingEmailMap = new Map<string, string>();

  for (const lead of existingLeads) {
    const { digits, last10 } = normalizePhoneForDuplicate(lead.phoneNumber);
    if (digits) existingPhoneMap.set(digits, lead.leadCode);
    if (last10 && last10.length >= 10) existingPhoneMap.set(last10, lead.leadCode);

    const email = normalizeEmailForDuplicate(lead.email);
    if (email) existingEmailMap.set(email, lead.leadCode);
  }

  const batchPhoneMap = new Map<string, number>();
  const batchEmailMap = new Map<string, number>();

  return rows.map(({ rowNumber, raw }) => {
    const candidate = buildLeadInputFromRow(raw, mapping);
    const parsed = leadSchema.safeParse(candidate);

    if (!parsed.success) {
      const errors = parsed.error.issues.map((issue) => {
        const field = issue.path[0] ? String(issue.path[0]) : "row";
        return `${field}: ${issue.message}`;
      });
      return {
        rowNumber,
        mappedData: candidate as LeadFormData,
        status: "invalid",
        errors,
      };
    }

    const validData: LeadFormData = {
      ...parsed.data,
      email: parsed.data.email ? normalizeEmailForDuplicate(parsed.data.email) : "",
    };

    const { digits, last10 } = normalizePhoneForDuplicate(validData.phoneNumber);
    const email = normalizeEmailForDuplicate(validData.email);

    // 1. Check against existing database leads
    const matchedCodeByPhone =
      (last10.length >= 10 ? existingPhoneMap.get(last10) : undefined) ||
      (digits ? existingPhoneMap.get(digits) : undefined);

    if (matchedCodeByPhone) {
      return {
        rowNumber,
        mappedData: validData,
        status: "duplicate",
        errors: [],
        duplicateReason: `Phone matches existing lead ${matchedCodeByPhone}`,
      };
    }

    if (email && existingEmailMap.has(email)) {
      return {
        rowNumber,
        mappedData: validData,
        status: "duplicate",
        errors: [],
        duplicateReason: `Email matches existing lead ${existingEmailMap.get(email)}`,
      };
    }

    // 2. Check against earlier rows in the same batch
    const batchRowByPhone =
      (last10.length >= 10 ? batchPhoneMap.get(last10) : undefined) ||
      (digits ? batchPhoneMap.get(digits) : undefined);

    if (batchRowByPhone !== undefined) {
      return {
        rowNumber,
        mappedData: validData,
        status: "duplicate",
        errors: [],
        duplicateReason: `Duplicate phone within file (matches row ${batchRowByPhone})`,
      };
    }

    if (email && batchEmailMap.has(email)) {
      return {
        rowNumber,
        mappedData: validData,
        status: "duplicate",
        errors: [],
        duplicateReason: `Duplicate email within file (matches row ${batchEmailMap.get(email)})`,
      };
    }

    if (digits) batchPhoneMap.set(digits, rowNumber);
    if (last10 && last10.length >= 10) batchPhoneMap.set(last10, rowNumber);
    if (email) batchEmailMap.set(email, rowNumber);

    return {
      rowNumber,
      mappedData: validData,
      status: "valid",
      errors: [],
    };
  });
}
