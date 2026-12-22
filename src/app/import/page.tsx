"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import type {
  CsvFileKey,
  CsvImportError,
  ParsedImportBundle,
} from "@/lib/csv-import";
import { formatCompactRange } from "@/lib/time";
import { useAppState } from "@/components/providers/AppStateProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";

const MAX_CLIENT_FILE_BYTES = 512 * 1024;

interface FileSlotSpec {
  key: CsvFileKey;
  filename: string;
  label: string;
  description: string;
  required: boolean;
}

const FILE_SLOTS: FileSlotSpec[] = [
  {
    key: "faculty",
    filename: "faculty.csv",
    label: "Faculty",
    description: "id, name, aliases (pipe-separated), qualified_subjects, is_originally_scheduled",
    required: true,
  },
  {
    key: "rooms",
    filename: "rooms.csv",
    label: "Rooms & Labs",
    description: "id, name, kind (classroom|lab), aliases, is_originally_scheduled",
    required: true,
  },
  {
    key: "classes",
    filename: "classes.csv",
    label: "Student Classes",
    description: "id, name",
    required: true,
  },
  {
    key: "availability",
    filename: "availability.csv",
    label: "Availability Windows",
    description: "resource_type (faculty|room), resource_id, start_time, end_time",
    required: false,
  },
  {
    key: "lectures",
    filename: "lectures.csv",
    label: "Lectures",
    description: "id, class_name, subject, requires_lab, start_time, end_time, faculty_id, room_id",
    required: true,
  },
];

interface PreviewResponse {
  ok: boolean;
  valid: boolean;
  errors?: CsvImportError[];
  counts?: {
    faculty: number;
    rooms: number;
    classes: number;
    availability: number;
    lectures: number;
  };
  preview?: ParsedImportBundle | null;
  error?: string;
}

export default function ImportPage() {
  const { auth, refreshState } = useAppState();
  const [files, setFiles] = useState<Partial<Record<CsvFileKey, string>>>({});
  const [fileMeta, setFileMeta] = useState<
    Partial<Record<CsvFileKey, { name: string; size: number }>>
  >({});
  const [errors, setErrors] = useState<CsvImportError[]>([]);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedImportBundle | null>(null);
  const [counts, setCounts] = useState<PreviewResponse["counts"] | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleFileChange = async (
    key: CsvFileKey,
    fileList: FileList | null
  ) => {
    setSuccessMsg(null);
    setPreview(null);
    setCounts(null);
    setErrors([]);
    setGeneralError(null);

    const file = fileList?.[0];
    if (!file) return;

    if (file.size > MAX_CLIENT_FILE_BYTES) {
      setGeneralError(
        `${file.name} exceeds the 512 KB limit (${Math.round(file.size / 1024)} KB).`
      );
      return;
    }

    const text = await file.text();
    setFiles((prev) => ({ ...prev, [key]: text }));
    setFileMeta((prev) => ({
      ...prev,
      [key]: { name: file.name, size: file.size },
    }));
  };

  const hasRequiredFiles = Boolean(
    files.faculty !== undefined &&
      files.rooms !== undefined &&
      files.classes !== undefined &&
      files.lectures !== undefined
  );

  const handlePreview = async () => {
    setLoadingPreview(true);
    setErrors([]);
    setGeneralError(null);
    setPreview(null);
    setCounts(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/timetable/import/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          faculty: files.faculty ?? "",
          rooms: files.rooms ?? "",
          classes: files.classes ?? "",
          availability: files.availability ?? "",
          lectures: files.lectures ?? "",
        }),
      });
      const json = (await res.json()) as PreviewResponse;
      if (json.counts) setCounts(json.counts);
      if (json.errors && json.errors.length > 0) {
        setErrors(json.errors);
      }
      if (!res.ok || !json.valid) {
        if (!json.errors || json.errors.length === 0) {
          setGeneralError(json.error ?? "CSV validation failed.");
        }
        return;
      }
      setPreview(json.preview ?? null);
    } catch {
      setGeneralError("Failed to contact server for CSV validation.");
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleConfirmImport = async () => {
    setApplying(true);
    setGeneralError(null);
    setErrors([]);
    try {
      const res = await fetch("/api/timetable/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          faculty: files.faculty ?? "",
          rooms: files.rooms ?? "",
          classes: files.classes ?? "",
          availability: files.availability ?? "",
          lectures: files.lectures ?? "",
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        newConfigVersion?: number;
        error?: string;
        errors?: CsvImportError[];
        counts?: PreviewResponse["counts"];
      };
      if (json.errors && json.errors.length > 0) {
        setErrors(json.errors);
      }
      if (!res.ok || !json.ok) {
        setGeneralError(
          json.error ?? "Import failed. No database changes were made."
        );
        setConfirmOpen(false);
        return;
      }

      await refreshState();
      setConfirmOpen(false);
      setPreview(null);
      setSuccessMsg(
        `Timetable replaced atomically (new version v${json.newConfigVersion}). Old proposals are invalidated. Imported ${json.counts?.faculty ?? 0} faculty, ${json.counts?.rooms ?? 0} rooms, ${json.counts?.classes ?? 0} classes, ${json.counts?.availability ?? 0} availability windows, and ${json.counts?.lectures ?? 0} lectures.`
      );
    } catch {
      setGeneralError("Network error while importing timetable.");
      setConfirmOpen(false);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="CSV Timetable Import"
        description="Upload validated CSV files to atomically replace faculty, rooms, classes, availability windows, and lectures."
      />

      {!auth.isCoordinator && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <span>
            {auth.authenticated
              ? "Signed in as a viewer (read-only). Only verified coordinator emails can import timetable CSVs."
              : "Sign in as a verified coordinator to validate and import timetable CSV files."}
          </span>
          <Link
            href="/login"
            className="font-semibold text-amber-950 underline hover:no-underline"
          >
            {auth.authenticated ? "Manage account" : "Sign In"}
          </Link>
        </div>
      )}

      {/* Sample CSV Downloads */}
      <section className="rounded-xl border border-[#e6e3dd] bg-white p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">
            Download Sample CSV Files
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Start with the exact baseline dataset (limits: 512 KB and 500 rows per file). Times accept{" "}
          <code className="rounded bg-[#f4f2ee] px-1 font-mono text-[11px]">10:00</code>,{" "}
          <code className="rounded bg-[#f4f2ee] px-1 font-mono text-[11px]">1:00 PM</code>, or minutes since midnight (<code className="rounded bg-[#f4f2ee] px-1 font-mono text-[11px]">600</code>).
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {FILE_SLOTS.map((slot) => (
            <a
              key={slot.key}
              href={`/samples/${slot.filename}`}
              download={slot.filename}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d4d0c8] bg-[#faf9f6] px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-stone-100 hover:text-slate-900"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {slot.filename}
            </a>
          ))}
        </div>
      </section>

      {/* Upload Form */}
      <section className="space-y-4 rounded-xl border border-[#e6e3dd] bg-white p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Upload CSV Files
        </h2>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {FILE_SLOTS.map((slot) => {
            const meta = fileMeta[slot.key];
            return (
              <div
                key={slot.key}
                className="rounded-lg border border-[#e6e3dd] bg-[#faf9f6] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <label
                      htmlFor={`csv-${slot.key}`}
                      className="text-xs font-semibold text-slate-900"
                    >
                      {slot.label}{" "}
                      <span className="font-mono text-[11px] font-normal text-slate-500">
                        ({slot.filename})
                      </span>
                    </label>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {slot.description}
                    </p>
                  </div>
                  <StatusBadge
                    variant={slot.required ? "neutral" : "valid"}
                    label={slot.required ? "Required" : "Optional"}
                    showIcon={false}
                  />
                </div>
                <input
                  id={`csv-${slot.key}`}
                  type="file"
                  accept=".csv,text/csv"
                  disabled={!auth.isCoordinator || loadingPreview || applying}
                  onChange={(e) => void handleFileChange(slot.key, e.target.files)}
                  className="mt-2.5 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-[#d4d0c8] file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-stone-50 disabled:opacity-50"
                />
                {meta && (
                  <p className="mt-1.5 text-[11px] text-emerald-700">
                    Loaded: {meta.name} ({(meta.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={!auth.isCoordinator || !hasRequiredFiles || loadingPreview || applying}
            onClick={() => void handlePreview()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            {loadingPreview ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Validating…
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" aria-hidden="true" />
                Validate &amp; Preview
              </>
            )}
          </button>
        </div>
      </section>

      {/* Success Banner */}
      {successMsg && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
            <span>{successMsg}</span>
          </div>
          <Link
            href="/timetable"
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 hover:underline"
          >
            View Timetable
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* General Error */}
      {generalError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
          <span>{generalError}</span>
        </div>
      )}

      {/* Detailed Row/Column Errors Table */}
      {errors.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-rose-200 bg-white">
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
            Validation Failed — {errors.length} Error(s) Found (No Data Changed)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5">File</th>
                  <th className="px-4 py-2.5">Row</th>
                  <th className="px-4 py-2.5">Column</th>
                  <th className="px-4 py-2.5">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e3dd]">
                {errors.map((err, idx) => (
                  <tr key={idx} className="bg-white">
                    <td className="px-4 py-2.5 font-mono text-slate-800">
                      {err.file}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-700">
                      {err.row || "—"}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-rose-700">
                      {err.column}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{err.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Validated Preview Panel */}
      {preview && counts && (
        <section className="space-y-4 rounded-xl border border-emerald-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e6e3dd] pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  Import Preview Ready
                </h2>
                <StatusBadge variant="valid" label="0 conflicts · valid" />
              </div>
              <p className="mt-1 text-xs text-slate-600 tabular-nums">
                {counts.faculty} faculty · {counts.rooms} rooms ·{" "}
                {counts.classes} classes · {counts.availability} availability
                window(s) · {counts.lectures} lectures · Window:{" "}
                {formatCompactRange(
                  preview.config.dayStart,
                  preview.config.dayEnd
                )}
              </p>
            </div>

            <button
              type="button"
              disabled={applying}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b192c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13253e] disabled:opacity-50 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 text-blue-400" aria-hidden="true" />
              Replace Timetable
            </button>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#e6e3dd]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e6e3dd] bg-[#f4f2ee]/70 font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Class</th>
                  <th className="px-3 py-2">Subject</th>
                  <th className="px-3 py-2">Faculty</th>
                  <th className="px-3 py-2">Room</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e3dd]">
                {preview.lectures.slice(0, 25).map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 tabular-nums font-medium text-slate-900">
                      {formatCompactRange(l.startTime, l.endTime)}
                    </td>
                    <td className="px-3 py-2 text-slate-700">{l.className}</td>
                    <td className="px-3 py-2 text-slate-900">
                      {l.subject}
                      {l.requiresLab ? " (Lab)" : ""}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {preview.faculty.find((f) => f.id === l.facultyId)?.name ??
                        l.facultyId}
                    </td>
                    <td className="px-3 py-2 text-slate-700">
                      {preview.rooms.find((r) => r.id === l.roomId)?.name ??
                        l.roomId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.lectures.length > 25 && (
              <p className="border-t border-[#e6e3dd] bg-[#faf9f6] px-3 py-2 text-[11px] text-slate-500">
                Showing first 25 of {preview.lectures.length} lectures.
              </p>
            )}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Replace current timetable?"
        description="This will atomically replace all faculty, rooms, classes, availability windows, and lectures with your uploaded CSV files, clear active disruptions and notices, and bump the schedule version (invalidating any open proposals)."
        confirmLabel={applying ? "Importing…" : "Confirm & Replace"}
        destructive
        onConfirm={() => void handleConfirmImport()}
        onCancel={() => {
          if (!applying) setConfirmOpen(false);
        }}
      />
    </div>
  );
}
