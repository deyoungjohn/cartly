"use client";

import Link from "next/link";
import { useState } from "react";
import { ExternalNav } from "@/components/marketing/external-nav";
import { Card, Chip, IconBox } from "@/components/ui/primitives";

export interface DemoProductCard {
  slug: string;
  type: "DIGITAL";
  title: string;
  description: string;
  priceDisplay: string;
  asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
  fileName?: string | null;
  fileSha256?: string | null;
  e2eeClientEncrypted?: boolean;
  demoLinkKey?: string | null;
  seeded: boolean;
}

export function DemoStoreView({
  initialProducts,
}: {
  initialProducts: DemoProductCard[];
}) {
  const [products, setProducts] = useState<DemoProductCard[]>(initialProducts);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const needsSeed = products.some((p) => !p.seeded);

  const handleSeed = async () => {
    setSeeding(true);
    setSeedError(null);
    try {
      const res = await fetch("/api/demo/seed", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Seed failed");
      setProducts((prev) => prev.map((p) => ({ ...p, seeded: true })));
    } catch (err) {
      setSeedError(
        err instanceof Error ? err.message : "Failed to seed database"
      );
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="min-h-dvh bg-bg text-fg">
      {/* Top Demo Banner */}
      <div className="border-b border-line bg-accent-container px-4 py-2.5 text-center text-[13px] text-accent-text">
        <span>
          Live Demo Store powered by <strong>Cartly</strong> on Nervos Fiber
          Network — try buying either encrypted digital download, then watch it
          settle live in the{" "}
        </span>
        <Link
          href="/app/overview"
          className="font-semibold underline underline-offset-2"
        >
          Merchant Dashboard
        </Link>
      </div>

      {/* Floating Liquid Glass Navbar (external pages only) */}
      <ExternalNav />

      <main className="mx-auto max-w-5xl px-6 pt-4 pb-20">
        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Chip tone="teal">Nervos Fiber Testnet | CKB &amp; CUSD</Chip>
            <h1 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
              Zero-knowledge digital delivery, settled over Fiber
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] text-muted">
              Every demo product is encrypted client-side with AES-256-GCM.
              Paying the Fiber invoice reveals the HTLC preimage, which combines
              with the URL{" "}
              <code className="font-mono text-[13px]">#fragment</code> key to
              decrypt the file right inside your browser.
            </p>
          </div>

          {needsSeed ? (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeed}
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
            >
              {seeding ? "Seeding database…" : "Seed demo products in DB"}
            </button>
          ) : null}
        </div>

        {seedError ? (
          <div className="mb-6 rounded-[12px] bg-danger-bg px-4 py-3 text-[13px] text-danger">
            {seedError}
          </div>
        ) : null}

        <div className="grid gap-6 md:grid-cols-2">
          {products.map((item) => {
            const checkoutHref =
              item.e2eeClientEncrypted && item.demoLinkKey
                ? `/pay/${item.slug}#${item.demoLinkKey}`
                : `/pay/${item.slug}`;

            return (
              <Card
                key={item.slug}
                className="flex flex-col justify-between gap-6 p-6 sm:p-7"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <IconBox name="digital" tint="teal" />
                    <Chip tone="teal">
                      {item.e2eeClientEncrypted
                        ? "Zero-Knowledge E2EE"
                        : "Preimage Decrypt"}
                    </Chip>
                  </div>

                  <h2 className="mt-5 font-heading text-xl font-semibold text-fg">
                    {item.title}
                  </h2>
                  <p className="mt-2 text-[14px] leading-relaxed text-muted">
                    {item.description}
                  </p>

                  <div className="mt-5 rounded-[12px] border border-line bg-surface-2/40 p-3.5 text-[12px] text-muted">
                    <div className="space-y-1">
                      <p className="font-semibold text-crypto-accent">
                        Zero-Knowledge 2-of-2 Split (AES-256-GCM)
                      </p>
                      <p className="truncate font-mono">
                        File: {item.fileName ?? "digital-asset.json"}
                      </p>
                      {item.e2eeClientEncrypted && item.demoLinkKey ? (
                        <p className="truncate font-mono text-fg/85">
                          URL Key Fragment: #{item.demoLinkKey}
                        </p>
                      ) : null}
                      {item.fileSha256 ? (
                        <p className="truncate font-mono">
                          SHA-256: {item.fileSha256.slice(0, 20)}…
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Price
                    </p>
                    <p className="font-heading text-2xl font-bold tabular-nums text-fg">
                      {item.priceDisplay}{" "}
                      <span className="text-[15px] font-semibold text-muted">
                        {item.asset}
                      </span>
                    </p>
                  </div>

                  <Link
                    href={checkoutHref}
                    className="inline-flex h-11 items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition hover:bg-accent-hover"
                  >
                    Buy with Fiber
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      </main>
    </div>
  );
}
