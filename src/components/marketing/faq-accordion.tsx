"use client";

import { useState } from "react";

export interface FaqItem {
  question: string;
  answer: string;
}

export interface FaqAccordionProps {
  id?: string;
  heading?: string;
  subheading?: string;
  items?: FaqItem[];
  defaultOpenIndex?: number | null;
  allowMultiple?: boolean;
}

const DEFAULT_FAQS: FaqItem[] = [
  {
    question: "Can Cartly see or read my digital product files?",
    answer:
      "No—we never see your content; we only hold encrypted ciphertext. Before upload, your browser encrypts the file locally with AES-256-GCM and splits the File Encryption Key into two halves: one half stays in your payment link's # fragment (which browsers never transmit to servers), and the other half is locked behind each buyer's unique Fiber HTLC payment preimage. Even with full server access, Cartly cannot decrypt a single byte.",
  },
  {
    question: "How does Cartly work on Nervos Fiber Network?",
    answer:
      "Cartly turns any digital or physical product into an instant hosted checkout link (/pay/[slug]) settled off-chain on Nervos Fiber Network in RUSD or CKB—giving you sub-second finality and fractions-of-a-cent fees with zero platform custody.",
  },
  {
    question: "How does Zero-Knowledge Pay-to-Decrypt work for buyers?",
    answer:
      "Having the payment link (#...) alone cannot decrypt the file until payment settles. The moment the buyer's Fiber payment completes, the HTLC payment preimage unwraps the second key share in the buyer's browser, combines it with your link key in memory, decrypts the AES-256-GCM file locally, and verifies its SHA-256 digest.",
  },
  {
    question: "What happens when a merchant creates a Physical product?",
    answer:
      "Merchants explicitly select Physical before creating the item. Cartly collects buyer shipping details at checkout, decrements stock atomically on sub-second Fiber settlement, and shows the order in the real-time sales dashboard with a one-click Mark Shipped workflow.",
  },
  {
    question: "What if a buyer closes their browser or retries during checkout?",
    answer:
      "Cartly persists active checkout sessions in both local browser state and PostgreSQL, reconciling automatically on reload. Payment endpoints enforce unique Idempotency-Key locks so retries never create duplicate invoices or double charges.",
  },
];

function PlusIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function FaqAccordion({
  id = "faq",
  heading = "Got Questions? We've Got Answers",
  subheading = "Everything you need to know about selling with Cartly on Nervos Fiber Network.",
  items = DEFAULT_FAQS,
  defaultOpenIndex = null,
  allowMultiple = false,
}: FaqAccordionProps) {
  const [openIndices, setOpenIndices] = useState<number[]>(
    defaultOpenIndex !== null ? [defaultOpenIndex] : []
  );

  function toggle(idx: number) {
    setOpenIndices((prev) => {
      const isOpen = prev.includes(idx);
      if (allowMultiple) {
        return isOpen ? prev.filter((i) => i !== idx) : [...prev, idx];
      }
      return isOpen ? [] : [idx];
    });
  }

  return (
    <section
      id={id}
      className="w-full bg-bg px-5 py-16 text-fg sm:px-8 sm:py-24"
    >
      <div className="mx-auto max-w-3xl">
        <div className="text-center">
          <h2 className="font-heading text-3xl font-semibold tracking-[-0.025em] text-fg sm:text-4xl">
            {heading}
          </h2>
          {subheading && (
            <p className="mt-3 text-sm text-muted sm:text-[15px]">{subheading}</p>
          )}
        </div>

        <div className="mt-12 space-y-3">
          {items.map((item, idx) => {
            const isOpen = openIndices.includes(idx);
            const panelId = `faq-panel-${idx}`;
            const buttonId = `faq-trigger-${idx}`;

            return (
              <div
                key={item.question}
                className={`rounded-xl border transition-colors duration-300 ${
                  isOpen
                    ? "border-accent/40 bg-accent-container/40"
                    : "border-line bg-surface hover:border-line hover:bg-surface-2/60"
                }`}
              >
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggle(idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl px-5 py-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent sm:px-6"
                  >
                    <span className="flex items-baseline gap-3.5">
                      <span className="font-mono text-xs tabular-nums text-muted">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="text-sm font-medium tracking-[-0.01em] text-fg sm:text-base">
                        {item.question}
                      </span>
                    </span>

                    <span
                      aria-hidden="true"
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-all duration-300 ${
                        isOpen
                          ? "rotate-45 border-accent/40 bg-accent-container text-accent-text"
                          : "rotate-0 border-line bg-transparent text-muted"
                      }`}
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                    </span>
                  </button>
                </h3>

                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={buttonId}
                  className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-5 pb-5 pl-[3.25rem] text-sm leading-relaxed text-muted sm:px-6 sm:pl-[3.5rem]">
                      {item.answer}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
