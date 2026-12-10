import { z } from "zod";
import { ALL_COURSES } from "@/lib/courses";

// Phone validation regex supporting international and standard formats
const phoneRegex = /^(\+?[1-9]{1,4}[-.\s]?)?(\(?\d{3}\)?[-.\s]?)?[\d\s.-]{7,14}$/;

export const leadStatusEnum = z.enum([
  "New",
  "Contacted",
  "Interested",
  "Follow-up",
  "Converted",
  "Lost",
]);

export const leadCourseList = ALL_COURSES;

export const leadSourceList = [
  "Website",
  "Referral",
  "Social media",
  "Event",
  "Direct Walk-in",
  "Google Ads",
  "Email Campaign",
  "Other",
] as const;

export const leadCounselorList = [
  "Priya Nair",
  "Rahul Mehta",
  "Sneha Iyer",
  "Vikram Joshi",
  "Ananya Sen",
  "Unassigned",
] as const;

export const leadSchema = z.object({
  studentName: z
    .string()
    .min(2, { message: "Student name must be at least 2 characters" })
    .max(100, { message: "Student name must not exceed 100 characters" }),
  phoneNumber: z
    .string()
    .min(10, { message: "Phone number must be at least 10 digits" })
    .regex(phoneRegex, {
      message: "Please enter a valid phone number (e.g., +91 98765 43210)",
    }),
  email: z
    .string()
    .email({ message: "Please enter a valid email address" })
    .optional()
    .or(z.literal("")),
  interestedCourse: z.string().min(1, { message: "Please select an interested course" }),
  leadSource: z.string().min(1, { message: "Please select an enquiry source" }),
  status: leadStatusEnum,
  assignedCounselor: z.string().min(1, { message: "Please enter assigned staff name" }),
  followUpDate: z.string().min(1, { message: "Please select a follow-up date" }),
  notes: z.string().optional(),
});

export type LeadFormData = z.infer<typeof leadSchema>;

export interface LeadRecord extends LeadFormData {
  id: string;
  leadCode: string;
  createdAt: string;
  updatedAt: string;
}

export const BULK_IMPORT_MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const BULK_IMPORT_MAX_ROWS = 500;
export const BULK_IMPORT_ALLOWED_EXTENSIONS = [".xlsx", ".xls", ".csv"] as const;

export const LEAD_IMPORT_FIELDS = [
  { key: "student_name", label: "Student Name", required: true },
  { key: "phone_number", label: "Phone Number", required: true },
  { key: "interested_course", label: "Interested Course", required: true },
  { key: "lead_source", label: "Lead Source", required: true },
  { key: "status", label: "Status", required: true },
  { key: "assigned_counselor", label: "Assigned Counselor", required: true },
  { key: "follow_up_date", label: "Follow-up Date", required: true },
  { key: "email", label: "Email", required: false },
  { key: "notes", label: "Notes", required: false },
] as const;

export type LeadImportFieldKey = (typeof LEAD_IMPORT_FIELDS)[number]["key"];

/**
 * Normalizes a phone number for duplicate comparison:
 * strips spaces, punctuation, and extracts trailing 10 digits when length >= 10.
 */
export function normalizePhoneForDuplicate(phone: string): {
  digits: string;
  last10: string;
} {
  const digits = (phone || "").replace(/[^0-9]/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  return { digits, last10 };
}

/**
 * Normalizes an email address for duplicate comparison.
 */
export function normalizeEmailForDuplicate(email?: string | null): string {
  return (email || "").trim().toLowerCase();
}

/**
 * Normalizes spreadsheet date values (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, Date, or Excel serial)
 * into an ISO YYYY-MM-DD string, or returns "" if invalid.
 */
export function normalizeSpreadsheetDate(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";

  if (value instanceof Date && !isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  if (typeof value === "number" && Number.isFinite(value) && value > 20000 && value < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((value - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear();
      const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
      const d = String(dt.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }

  const str = String(value).trim();
  if (!str) return "";

  // YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10);
    const y = parseInt(dmyMatch[3], 10);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  return "";
}

export const bulkLeadImportJsonSchema = z.object({
  filename: z.string().min(1, "Filename is required").max(255),
  importBatchId: z.string().min(1).max(100).optional(),
  rows: z
    .array(z.record(z.any()))
    .min(1, "At least one lead row is required")
    .max(BULK_IMPORT_MAX_ROWS, `Maximum ${BULK_IMPORT_MAX_ROWS} rows allowed per import`),
});
