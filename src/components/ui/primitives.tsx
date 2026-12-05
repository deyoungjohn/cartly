"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/ui/icons";

export function CartlyLogo({ className = "size-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill="#f04e13" />
      <path
        d="M11 11.5h10.5l-1.6 6.2a2 2 0 0 1-1.94 1.5H12.8a2 2 0 0 1-1.95-1.56L9.5 11.5H7.5"
        stroke="#ffffff"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="13" cy="23" r="1.6" fill="#ffffff" />
      <circle cx="19.5" cy="23" r="1.6" fill="#ffffff" />
    </svg>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-card border border-line bg-surface shadow-card ${className}`}
    >
      {children}
    </div>
  );
}

export type IconTint = "accent" | "teal" | "success" | "warn";

const TINT_CLASSES: Record<IconTint, string> = {
  accent: "bg-accent-container text-accent-text",
  teal: "bg-crypto-bg text-crypto-accent",
  success: "bg-success-bg text-success",
  warn: "bg-warn-bg text-warn",
};

export function IconBox({
  name,
  tint = "teal",
}: {
  name: IconName;
  tint?: IconTint;
}) {
  return (
    <span
      className={`grid size-9 shrink-0 place-items-center rounded-[11px] ${TINT_CLASSES[tint]}`}
    >
      <Icon name={name} className="size-[18px]" />
    </span>
  );
}

export function CardHeading({
  icon,
  tint = "teal",
  title,
  description,
  aside,
}: {
  icon: IconName;
  tint?: IconTint;
  title: string;
  description?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <IconBox name={icon} tint={tint} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold leading-snug text-fg">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-[13px] leading-snug text-muted">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {aside ? <div className="shrink-0">{aside}</div> : null}
    </div>
  );
}

export type ChipTone = "muted" | "success" | "warn" | "danger" | "teal";

const CHIP_TONES: Record<ChipTone, string> = {
  muted: "bg-surface-2 text-muted",
  success: "bg-success-bg text-success",
  warn: "bg-warn-bg text-warn",
  danger: "bg-danger-bg text-danger",
  teal: "bg-crypto-bg text-crypto-accent",
};

export function Chip({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: ChipTone;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-medium ${CHIP_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export type Period = "7d" | "30d" | "12m";

export const PERIOD_LABELS: Record<Period, string> = {
  "7d": "7 days",
  "30d": "30 days",
  "12m": "12 months",
};

export function PeriodTabs({
  value,
  onChange,
  label,
}: {
  value: Period;
  onChange: (next: Period) => void;
  label: string;
}) {
  const options: Period[] = ["7d", "30d", "12m"];
  return (
    <div
      role="tablist"
      aria-label={label}
      className="inline-flex items-center rounded-[10px] bg-surface-2 p-1"
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt)}
            className={`rounded-[7px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
              active
                ? "bg-surface text-fg shadow-sm"
                : "text-muted hover:text-fg"
            }`}
          >
            {PERIOD_LABELS[opt]}
          </button>
        );
      })}
    </div>
  );
}

export function ThemeToggle({ collapsed = false }: { collapsed?: boolean }) {
  const [dark, setDark] = useState(true);

  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    setDark(attr !== "light");
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    const theme = next ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem("cartly-theme", theme);
    } catch {
      // ignore storage errors
    }
  };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        className="mx-auto grid size-10 place-items-center rounded-control text-muted transition-colors hover:bg-surface-2 hover:text-fg"
      >
        <Icon name={dark ? "moon" : "sun"} className="size-4" />
      </button>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={toggle}
      className="flex w-full items-center justify-between rounded-control px-3 py-2 text-[14px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
    >
      <span className="flex items-center gap-2.5">
        <Icon name={dark ? "moon" : "sun"} className="size-4" />
        <span>Dark mode</span>
      </span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          dark ? "bg-accent" : "bg-line"
        }`}
      >
        <span
          className={`inline-block size-3.5 rounded-full bg-white shadow transition-transform ${
            dark ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
    </button>
  );
}
