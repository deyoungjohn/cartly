"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

function abbreviateHash(value: string, head = 10, tail = 8): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function CopyableHash({
  value,
  tone = "default",
}: {
  value: string;
  tone?: "default" | "teal";
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard API unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={`Click to copy full hash: ${value}`}
      className={cn(
        "inline-flex items-center gap-2 rounded-lg border border-line/80 bg-surface-2/60 px-2.5 py-1 font-mono text-[12px] transition-colors hover:border-accent/50 hover:bg-surface-2",
        tone === "teal" ? "text-crypto-accent" : "text-fg"
      )}
    >
      <span>{abbreviateHash(value)}</span>
      <span className="inline-flex items-center gap-1 text-[11px] font-sans font-medium text-muted">
        {copied ? (
          <>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-3.5 text-success"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span className="text-success">Copied</span>
          </>
        ) : (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-3.5"
            aria-hidden="true"
          >
            <rect width="14" height="14" x="8" y="8" rx="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
        )}
      </span>
    </button>
  );
}
