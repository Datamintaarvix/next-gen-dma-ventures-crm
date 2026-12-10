"use client";

import React, { useState, useRef, useMemo } from "react";
import {
  X,
  Upload,
  FileSpreadsheet,
  Download,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Loader2,
  SkipForward,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/lib/supabase/client";
import {
  LEAD_IMPORT_FIELDS,
  LeadRecord,
} from "@/lib/validations/lead";
import {
  autoDetectColumnMapping,
  ColumnMapping,
  evaluateImportRows,
  EvaluatedImportRow,
  ParsedSpreadsheet,
  parseSpreadsheetBuffer,
  validateImportFileMeta,
} from "@/lib/services/lead-import";

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImported: () => void;
}

type ImportStep = "upload" | "mapping" | "preview" | "result";

interface ImportApiResponse {
  success: boolean;
  error?: string;
  duplicateBatch?: boolean;
  summary?: {
    filename: string;
    importedBy: string;
    timestamp: string;
    totalRows: number;
    importedCount: number;
    duplicateCount: number;
    invalidCount: number;
    failedCount: number;
    followUpsCreated: number;
  };
  imported?: Array<{ rowNumber: number; leadCode: string; studentName: string; status: string }>;
  duplicates?: Array<{ rowNumber: number; studentName: string; phoneNumber: string; reason: string }>;
  invalid?: Array<{ rowNumber: number; studentName: string; errors: string[] }>;
  failed?: Array<{ rowNumber: number; studentName: string; reason: string }>;
}

const SAMPLE_CSV_CONTENT = [
  "student_name,phone_number,email,interested_course,lead_source,status,assigned_counselor,follow_up_date,notes",
  'Aarav Sharma,+91 98765 43210,aarav.sharma@example.com,Artificial Intelligence,Website,New,Priyanka P,2026-12-15,Interested in weekend AI batch',
  'Diya Nair,9845012345,diya.nair@example.com,Data Analytics & Science,Referral,Follow-up,Vignesh P,2026-12-12,Requested syllabus and fee structure',
].join("\n");

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BulkImportModal({ isOpen, onClose, onImported }: BulkImportModalProps) {
  const [step, setStep] = useState<ImportStep>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [parsedSheet, setParsedSheet] = useState<ParsedSpreadsheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [evaluatedRows, setEvaluatedRows] = useState<EvaluatedImportRow[]>([]);
  const [previewFilter, setPreviewFilter] = useState<"all" | "valid" | "duplicate" | "invalid">("all");
  const [isDragging, setIsDragging] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportApiResponse | null>(null);
  const [importBatchId, setImportBatchId] = useState<string>("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  const resetModal = () => {
    setStep("upload");
    setFile(null);
    setParsedSheet(null);
    setMapping({});
    setEvaluatedRows([]);
    setPreviewFilter("all");
    setIsDragging(false);
    setIsEvaluating(false);
    setIsImporting(false);
    setErrorMsg(null);
    setImportResult(null);
    setImportBatchId("");
  };

  const handleClose = () => {
    if (isImporting) return;
    resetModal();
    onClose();
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_CONTENT], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lead_import_template.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const processSelectedFile = async (selectedFile: File) => {
    setErrorMsg(null);
    const metaErr = validateImportFileMeta(selectedFile.name, selectedFile.size);
    if (metaErr) {
      setErrorMsg(metaErr);
      return;
    }

    try {
      const buffer = await selectedFile.arrayBuffer();
      const parsed = parseSpreadsheetBuffer(buffer);
      const detected = autoDetectColumnMapping(parsed.headers);

      setFile(selectedFile);
      setParsedSheet(parsed);
      setMapping(detected);
      setImportBatchId(`IMP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to read the uploaded file.");
      setFile(null);
      setParsedSheet(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) processSelectedFile(selected);
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) processSelectedFile(dropped);
  };

  const allRequiredMapped = useMemo(() => {
    return LEAD_IMPORT_FIELDS.filter((f) => f.required).every(
      (f) => Boolean(mapping[f.key] && mapping[f.key]!.trim() !== "")
    );
  }, [mapping]);

  const handleProceedToPreview = async () => {
    if (!parsedSheet) return;
    if (!allRequiredMapped) {
      setErrorMsg("Please map all required CRM fields before previewing.");
      return;
    }

    setErrorMsg(null);
    setIsEvaluating(true);
    try {
      const res = await fetch("/api/leads");
      const json = await res.json();
      const existingLeads: LeadRecord[] = res.ok && json.success ? json.data : [];
      const evaluated = evaluateImportRows(parsedSheet.rows, existingLeads, mapping);
      setEvaluatedRows(evaluated);
      setPreviewFilter("all");
      setStep("preview");
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to validate rows against existing leads.");
    } finally {
      setIsEvaluating(false);
    }
  };

  const counts = useMemo(() => {
    const valid = evaluatedRows.filter((r) => r.status === "valid").length;
    const duplicate = evaluatedRows.filter((r) => r.status === "duplicate").length;
    const invalid = evaluatedRows.filter((r) => r.status === "invalid").length;
    return { total: evaluatedRows.length, valid, duplicate, invalid };
  }, [evaluatedRows]);

  const filteredPreviewRows = useMemo(() => {
    if (previewFilter === "all") return evaluatedRows;
    return evaluatedRows.filter((r) => r.status === previewFilter);
  }, [evaluatedRows, previewFilter]);

  const handleConfirmImport = async () => {
    if (!file) return;
    setErrorMsg(null);
    setIsImporting(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;

      const formData = new FormData();
      formData.append("file", file);
      formData.append("mapping", JSON.stringify(mapping));
      formData.append("importBatchId", importBatchId);

      const headers: Record<string, string> = {};
      if (token) {
        headers["Authorization"] = `Bearer ${token}`;
      }

      const res = await fetch("/api/leads/import", {
        method: "POST",
        headers,
        body: formData,
      });

      const result: ImportApiResponse = await res.json();
      if (!res.ok || !result.success) {
        throw new Error(result.error || "Bulk import failed.");
      }

      setImportResult(result);
      setStep("result");
      onImported();
    } catch (err: any) {
      setErrorMsg(err?.message || "An unexpected error occurred during import.");
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-[#E2ECEB] shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E2ECEB] flex items-center justify-between bg-[#FAFCFB]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#E6F5F4] text-[#078783] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#11232B]">Bulk Import Leads</h2>
              <p className="text-xs text-[#5A7178]">
                Upload Excel (.xlsx, .xls) or CSV files, map columns, and skip duplicates automatically
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isImporting}
            className="text-[#5A7178] hover:text-[#11232B] p-1 rounded-lg hover:bg-[#F3F8F7] transition-colors disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 bg-white border-b border-[#E2ECEB] flex items-center gap-2 text-xs">
          {[
            { id: "upload", label: "1. Upload File" },
            { id: "mapping", label: "2. Map Columns" },
            { id: "preview", label: "3. Preview & Validate" },
            { id: "result", label: "4. Summary" },
          ].map((item, idx) => {
            const active = step === item.id;
            return (
              <React.Fragment key={item.id}>
                <div
                  className={`px-3 py-1 rounded-full font-semibold transition-colors ${
                    active
                      ? "bg-[#078783] text-white"
                      : "bg-[#F3F8F7] text-[#5A7178]"
                  }`}
                >
                  {item.label}
                </div>
                {idx < 3 && <span className="text-[#CBD5E1]">/</span>}
              </React.Fragment>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* STEP A: UPLOAD */}
          {step === "upload" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <p className="text-xs text-[#5A7178]">
                  Supported formats: <strong className="text-[#11232B]">.xlsx, .xls, .csv</strong> (max 5 MB, 500 rows)
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadTemplate}
                  className="text-xs gap-1.5 border-[#E2ECEB] text-[#078783] hover:bg-[#F3F8F7]"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Sample CSV Template
                </Button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all ${
                  isDragging
                    ? "border-[#078783] bg-[#E6F5F4]/40"
                    : "border-[#CBD5E1] bg-[#FAFCFB] hover:border-[#078783]/60 hover:bg-[#F3F8F7]/60"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <div className="w-12 h-12 rounded-2xl bg-[#E6F5F4] text-[#078783] flex items-center justify-center mx-auto mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-[#11232B]">
                  Drag and drop your spreadsheet here, or click to browse
                </p>
                <p className="text-xs text-[#5A7178] mt-1">
                  First row must contain column headers. Blank rows are ignored automatically.
                </p>
              </div>

              {file && parsedSheet && (
                <div className="p-4 rounded-xl bg-[#F3F8F7] border border-[#E2ECEB] flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-[#078783]" />
                    <div>
                      <p className="text-xs font-bold text-[#11232B]">{file.name}</p>
                      <p className="text-[11px] text-[#5A7178]">
                        {formatBytes(file.size)} &bull; {parsedSheet.rows.length} data row(s) &bull;{" "}
                        {parsedSheet.headers.length} column(s)
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-[#E6F5F4] text-[#078783] border-none text-[11px]">
                    Ready for mapping
                  </Badge>
                </div>
              )}
            </div>
          )}

          {/* STEP B: COLUMN MAPPING */}
          {step === "mapping" && parsedSheet && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-[#F3F8F7] border border-[#E2ECEB] text-xs text-[#3E555C]">
                Match your spreadsheet columns to the CRM lead fields below. Required fields must be mapped before previewing.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {LEAD_IMPORT_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="p-3 rounded-xl border border-[#E2ECEB] bg-white flex flex-col gap-1.5"
                  >
                    <label className="text-xs font-semibold text-[#11232B] flex items-center justify-between">
                      <span>
                        {field.label}{" "}
                        {field.required ? (
                          <span className="text-red-500">*</span>
                        ) : (
                          <span className="text-[#8A9EA5] font-normal">(Optional)</span>
                        )}
                      </span>
                      <code className="text-[10px] text-[#5A7178] bg-[#F3F8F7] px-1.5 py-0.5 rounded">
                        {field.key}
                      </code>
                    </label>
                    <select
                      value={mapping[field.key] || ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value || undefined,
                        }))
                      }
                      className="w-full px-3 py-2 bg-[#F3F8F7] border border-[#E2ECEB] rounded-lg text-xs text-[#11232B] focus:outline-none focus:ring-1 focus:ring-[#078783]"
                    >
                      <option value="">-- Not Mapped --</option>
                      {parsedSheet.headers.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP C: PREVIEW & VALIDATION */}
          {step === "preview" && (
            <div className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewFilter("all")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    previewFilter === "all"
                      ? "border-[#11232B] bg-[#F3F8F7]"
                      : "border-[#E2ECEB] bg-white"
                  }`}
                >
                  <p className="text-[11px] text-[#5A7178] font-medium">Total Rows</p>
                  <p className="text-lg font-bold text-[#11232B]">{counts.total}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFilter("valid")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    previewFilter === "valid"
                      ? "border-[#078783] bg-[#E6F5F4]/60"
                      : "border-[#E2ECEB] bg-white"
                  }`}
                >
                  <p className="text-[11px] text-[#078783] font-medium">Valid (Will Import)</p>
                  <p className="text-lg font-bold text-[#078783]">{counts.valid}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFilter("duplicate")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    previewFilter === "duplicate"
                      ? "border-amber-500 bg-amber-50"
                      : "border-[#E2ECEB] bg-white"
                  }`}
                >
                  <p className="text-[11px] text-amber-700 font-medium">Duplicates (Skipped)</p>
                  <p className="text-lg font-bold text-amber-700">{counts.duplicate}</p>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewFilter("invalid")}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    previewFilter === "invalid"
                      ? "border-red-500 bg-red-50"
                      : "border-[#E2ECEB] bg-white"
                  }`}
                >
                  <p className="text-[11px] text-red-700 font-medium">Validation Errors</p>
                  <p className="text-lg font-bold text-red-700">{counts.invalid}</p>
                </button>
              </div>

              {/* Preview Table */}
              <div className="border border-[#E2ECEB] rounded-xl overflow-x-auto max-h-[360px]">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-[#FAFCFB] border-b border-[#E2ECEB] text-[#5A7178] sticky top-0">
                    <tr>
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Student Name</th>
                      <th className="py-2.5 px-3">Phone</th>
                      <th className="py-2.5 px-3">Email</th>
                      <th className="py-2.5 px-3">Course</th>
                      <th className="py-2.5 px-3">Source</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Counsellor</th>
                      <th className="py-2.5 px-3">Follow-up</th>
                      <th className="py-2.5 px-3">Validation Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2ECEB]">
                    {filteredPreviewRows.map((row) => (
                      <tr key={row.rowNumber} className="hover:bg-[#FAFCFB]">
                        <td className="py-2 px-3 font-mono text-[#5A7178]">{row.rowNumber}</td>
                        <td className="py-2 px-3 font-medium text-[#11232B]">
                          {row.mappedData.studentName || "—"}
                        </td>
                        <td className="py-2 px-3">{row.mappedData.phoneNumber || "—"}</td>
                        <td className="py-2 px-3 text-[#5A7178]">{row.mappedData.email || "—"}</td>
                        <td className="py-2 px-3">{row.mappedData.interestedCourse || "—"}</td>
                        <td className="py-2 px-3">{row.mappedData.leadSource || "—"}</td>
                        <td className="py-2 px-3">{row.mappedData.status || "—"}</td>
                        <td className="py-2 px-3">{row.mappedData.assignedCounselor || "—"}</td>
                        <td className="py-2 px-3 font-mono">{row.mappedData.followUpDate || "—"}</td>
                        <td className="py-2 px-3 min-w-[200px]">
                          {row.status === "valid" && (
                            <span className="inline-flex items-center gap-1 text-[#078783] font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                            </span>
                          )}
                          {row.status === "duplicate" && (
                            <span className="inline-flex items-start gap-1 text-amber-700 font-medium">
                              <SkipForward className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>Duplicate: {row.duplicateReason}</span>
                            </span>
                          )}
                          {row.status === "invalid" && (
                            <div className="text-red-600 space-y-0.5">
                              <span className="inline-flex items-center gap-1 font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" /> Invalid
                              </span>
                              <ul className="list-disc pl-4 text-[10px]">
                                {row.errors.map((err, i) => (
                                  <li key={i}>{err}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* STEP D: RESULT */}
          {step === "result" && importResult?.summary && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#E6F5F4]/60 border border-[#078783]/20 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#078783] shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-[#11232B]">Bulk Lead Import Completed</h3>
                  <p className="text-xs text-[#3E555C]">
                    File: <strong>{importResult.summary.filename}</strong> &bull; Follow-up tasks created:{" "}
                    <strong>{importResult.summary.followUpsCreated}</strong>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-[#E2ECEB] bg-white">
                  <p className="text-[11px] text-[#078783] font-medium">Imported</p>
                  <p className="text-xl font-bold text-[#078783]">
                    {importResult.summary.importedCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-[#E2ECEB] bg-white">
                  <p className="text-[11px] text-amber-700 font-medium">Skipped Duplicates</p>
                  <p className="text-xl font-bold text-amber-700">
                    {importResult.summary.duplicateCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-[#E2ECEB] bg-white">
                  <p className="text-[11px] text-red-700 font-medium">Invalid Rows</p>
                  <p className="text-xl font-bold text-red-700">
                    {importResult.summary.invalidCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl border border-[#E2ECEB] bg-white">
                  <p className="text-[11px] text-[#5A7178] font-medium">Failed Inserts</p>
                  <p className="text-xl font-bold text-[#11232B]">
                    {importResult.summary.failedCount}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E2ECEB] bg-[#FAFCFB] flex items-center justify-between">
          <div>
            {step === "mapping" && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setErrorMsg(null);
                  setStep("upload");
                }}
                className="text-xs gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </Button>
            )}
            {step === "preview" && (
              <Button
                type="button"
                variant="outline"
                disabled={isImporting}
                onClick={() => {
                  setErrorMsg(null);
                  setStep("mapping");
                }}
                className="text-xs gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Mapping
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step !== "result" && (
              <Button
                type="button"
                variant="outline"
                disabled={isImporting}
                onClick={handleClose}
                className="text-xs"
              >
                Cancel
              </Button>
            )}

            {step === "upload" && (
              <Button
                type="button"
                disabled={!file || !parsedSheet}
                onClick={() => {
                  setErrorMsg(null);
                  setStep("mapping");
                }}
                className="bg-[#078783] hover:bg-[#066F6C] text-white text-xs gap-1.5"
              >
                Next: Map Columns <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}

            {step === "mapping" && (
              <Button
                type="button"
                disabled={!allRequiredMapped || isEvaluating}
                onClick={handleProceedToPreview}
                className="bg-[#078783] hover:bg-[#066F6C] text-white text-xs gap-1.5"
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Validating...
                  </>
                ) : (
                  <>
                    Next: Preview Rows <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </Button>
            )}

            {step === "preview" && (
              <Button
                type="button"
                disabled={counts.valid === 0 || isImporting}
                onClick={handleConfirmImport}
                className="bg-[#078783] hover:bg-[#066F6C] text-white text-xs gap-1.5"
              >
                {isImporting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Importing...
                  </>
                ) : (
                  <>Import {counts.valid} Valid Lead(s)</>
                )}
              </Button>
            )}

            {step === "result" && (
              <Button
                type="button"
                onClick={handleClose}
                className="bg-[#078783] hover:bg-[#066F6C] text-white text-xs"
              >
                Done
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
