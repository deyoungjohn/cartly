"use client";

import { useEffect, useMemo, useState } from "react";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { MorphSelect, type MorphSelectOption } from "@/components/ui/morph-select";
import { Card, CardHeading } from "@/components/ui/primitives";
import {
  csvToTable,
  sha256OfBase64,
  type StatementEnvelope,
} from "@/lib/statements/client";

type StatementFormat = "pdf" | "csv";

const FORMAT_OPTIONS: ReadonlyArray<MorphSelectOption<StatementFormat>> = [
  {
    value: "pdf",
    label: "PDF Statement",
    description: "Deterministic A4 accounting PDF with data fingerprint",
    badge: "A4",
  },
  {
    value: "csv",
    label: "CSV Spreadsheet",
    description: "RFC-4180 export with exact minor units & payment hashes",
    badge: "CSV",
  },
];

function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function daysAgoUtc(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return toUtcDateString(d);
}

function firstOfMonthUtc(): string {
  const d = new Date();
  d.setUTCDate(1);
  return toUtcDateString(d);
}

function shortHash(hash: string): string {
  if (hash.length <= 18) return hash;
  return `${hash.slice(0, 10)}…${hash.slice(-8)}`;
}

export function StatementsCard() {
  const [from, setFrom] = useState<string>(() => daysAgoUtc(30));
  const [to, setTo] = useState<string>(() => toUtcDateString(new Date()));
  const [format, setFormat] = useState<StatementFormat>("pdf");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<StatementEnvelope | null>(null);
  const [hashMatch, setHashMatch] = useState<boolean | null>(null);

  const bytes = useMemo(() => {
    if (!statement) return null;
    return Uint8Array.from(atob(statement.content_base64), (c) =>
      c.charCodeAt(0),
    );
  }, [statement]);

  const blobUrl = useMemo(() => {
    if (!bytes || !statement) return null;
    return URL.createObjectURL(
      new Blob([bytes], { type: statement.content_type }),
    );
  }, [bytes, statement]);

  useEffect(() => {
    if (!blobUrl) return;
    return () => URL.revokeObjectURL(blobUrl);
  }, [blobUrl]);

  useEffect(() => {
    if (!statement) {
      setHashMatch(null);
      return;
    }
    let cancelled = false;
    setHashMatch(null);
    void sha256OfBase64(statement.content_base64).then((computed) => {
      if (!cancelled) {
        setHashMatch(computed.toLowerCase() === statement.sha256.toLowerCase());
      }
    });
    return () => {
      cancelled = true;
    };
  }, [statement]);

  const csvTable = useMemo(() => {
    if (!bytes || !statement || statement.format !== "csv") return null;
    return csvToTable(new TextDecoder().decode(bytes));
  }, [bytes, statement]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from, to, format });
      const res = await fetch(`/api/statements?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Could not generate statement.");
      }
      setStatement(data as StatementEnvelope);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate statement.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="flex flex-col gap-5 p-5 sm:p-6">
      <CardHeading
        icon="payments"
        tint="accent"
        title="Statements"
        description="Generate SHA-256 verified CSV spreadsheets or A4 PDF accounting statements for any UTC date range."
        aside={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setFrom(daysAgoUtc(7));
                setTo(toUtcDateString(new Date()));
              }}
              className="rounded-lg border border-line bg-surface-2/70 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-fg"
            >
              7 days
            </button>
            <button
              type="button"
              onClick={() => {
                setFrom(daysAgoUtc(30));
                setTo(toUtcDateString(new Date()));
              }}
              className="rounded-lg border border-line bg-surface-2/70 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-fg"
            >
              30 days
            </button>
            <button
              type="button"
              onClick={() => {
                setFrom(firstOfMonthUtc());
                setTo(toUtcDateString(new Date()));
              }}
              className="rounded-lg border border-line bg-surface-2/70 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-fg"
            >
              This month
            </button>
          </div>
        }
      />

      <form
        onSubmit={handleGenerate}
        className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_auto]"
      >
        <FloatingLabelInput
          id="statement-from-date"
          type="date"
          label="From (UTC)"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          required
        />
        <FloatingLabelInput
          id="statement-to-date"
          type="date"
          label="To (UTC)"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          required
        />
        <MorphSelect
          id="statement-format"
          label="Format"
          value={format}
          onChange={setFormat}
          options={FORMAT_OPTIONS}
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-11 items-center justify-center rounded-control bg-accent px-5 text-[13px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Generating…" : "Generate statement"}
        </button>
      </form>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-[13px] text-danger"
        >
          {error}
        </div>
      ) : null}

      {statement && blobUrl ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface-2/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span className="font-semibold text-fg">
                {statement.filename}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  hashMatch === true
                    ? "bg-success-bg text-success"
                    : hashMatch === false
                      ? "bg-danger-bg text-danger"
                      : "bg-surface-2 text-muted"
                }`}
              >
                {hashMatch === true
                  ? "SHA-256 Verified"
                  : hashMatch === false
                    ? "SHA-256 Mismatch"
                    : "Verifying…"}
              </span>
              <span
                title={statement.sha256}
                className="font-mono text-[11px] text-muted"
              >
                {shortHash(statement.sha256)}
              </span>
            </div>

            <a
              href={blobUrl}
              download={statement.filename}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-[12px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover"
            >
              Download {statement.format.toUpperCase()}
            </a>
          </div>

          {statement.format === "pdf" ? (
            <iframe
              title="Statement preview"
              src={blobUrl}
              className="h-[68vh] min-h-[420px] w-full rounded-[10px] border border-line bg-white"
            />
          ) : csvTable ? (
            <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
              {csvTable.rows.length === 0 ? (
                <p className="p-4 text-[13px] text-muted">
                  No settled sales in this UTC date range. The CSV header is
                  ready to download.
                </p>
              ) : (
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-line bg-surface-2/60 text-[11px] font-semibold uppercase tracking-wide text-muted">
                      {csvTable.header.map((col) => (
                        <th key={col} className="whitespace-nowrap px-3 py-2">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {csvTable.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-surface-2/30">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="max-w-[220px] truncate whitespace-nowrap px-3 py-2 font-mono text-[11px] text-fg"
                            title={cell}
                          >
                            {cell || "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
