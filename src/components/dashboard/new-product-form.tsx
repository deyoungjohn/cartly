"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Icon } from "@/components/ui/icons";
import { Card, Chip, IconBox } from "@/components/ui/primitives";

type ProductTypeChoice = "DIGITAL" | "PHYSICAL" | null;

interface CreatedProductResult {
  id: string;
  slug: string;
  type: "DIGITAL" | "PHYSICAL";
  title: string;
  priceDisplay: string;
  asset: "RUSD" | "CKB";
  fileName?: string | null;
  fileSha256?: string | null;
  stockCount?: number | null;
  paymentLink: string;
}

function previewSlug(title: string, suffix: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  if (!base) return "your-product-name";
  const cleanSuffix = suffix
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleanSuffix ? `${base}-${cleanSuffix}` : base;
}

async function computeFileSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function NewProductForm() {
  const [productType, setProductType] = useState<ProductTypeChoice>(null);
  const [title, setTitle] = useState("");
  const [slugSuffix, setSlugSuffix] = useState("");
  const [description, setDescription] = useState("");
  const [priceDisplay, setPriceDisplay] = useState("2.00");
  const [asset, setAsset] = useState<"RUSD" | "CKB">("RUSD");
  const [stockCount, setStockCount] = useState("25");
  const [file, setFile] = useState<File | null>(null);
  const [fileHashPreview, setFileHashPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedProductResult | null>(null);
  const [copied, setCopied] = useState(false);

  const computedSlug = useMemo(
    () => previewSlug(title, slugSuffix),
    [title, slugSuffix]
  );

  const handleFileSelect = async (selected: File | null) => {
    setFile(selected);
    setFileHashPreview(null);
    if (!selected) return;
    try {
      const hex = await computeFileSha256Hex(selected);
      setFileHashPreview(hex);
    } catch {
      setFileHashPreview(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productType) {
      setError("Choose Digital or Physical product first.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      let res: Response;
      if (productType === "DIGITAL") {
        if (!file) {
          throw new Error("Upload a digital file to encrypt and lock behind Fiber payment.");
        }
        const form = new FormData();
        form.append("type", "DIGITAL");
        form.append("title", title);
        form.append("description", description);
        form.append("priceDisplay", priceDisplay);
        form.append("asset", asset);
        if (slugSuffix.trim()) form.append("slugSuffix", slugSuffix.trim());
        form.append("file", file);
        res = await fetch("/api/products", { method: "POST", body: form });
      } else {
        res = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "PHYSICAL",
            title,
            description,
            priceDisplay,
            asset,
            slugSuffix: slugSuffix.trim() || undefined,
            stockCount: Number(stockCount),
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create product");
      }

      setCreated(data.product as CreatedProductResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create product");
    } finally {
      setSubmitting(false);
    }
  };

  const copyHostedLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.paymentLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <>
      <PageHeader
        title="New product"
        description="Choose Digital or Physical first. Your choice determines the underlying Fiber payment and fulfillment rail."
        action={
          <Link
            href="/app/products"
            className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line bg-surface px-3.5 text-[13px] font-medium text-fg transition-colors hover:bg-surface-2"
          >
            <Icon name="arrowLeft" className="size-3.5" />
            All products
          </Link>
        }
      />

      {created ? (
        <Card className="p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <IconBox name="check" tint="success" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-xl font-semibold text-fg">
                  {created.title} is live
                </h2>
                <Chip tone={created.type === "DIGITAL" ? "teal" : "muted"}>
                  {created.type}
                </Chip>
              </div>
              <p className="mt-1 text-[13px] text-muted">
                Share this hosted payment link directly on WhatsApp, Instagram,
                or X.
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 rounded-[14px] border border-line bg-surface-2/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <code className="break-all font-mono text-[13px] font-medium text-fg">
              {created.paymentLink}
            </code>
            <button
              type="button"
              onClick={copyHostedLink}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              <Icon name="links" className="size-4" />
              {copied ? "Copied!" : "Copy payment link"}
            </button>
          </div>

          {created.type === "DIGITAL" && created.fileSha256 ? (
            <div className="mt-4 rounded-[12px] bg-crypto-bg px-4 py-3 text-[12px] text-crypto-accent">
              <span className="font-semibold">Encrypted with AES-256-GCM:</span>{" "}
              <code className="font-mono">{created.fileName}</code> (SHA-256:{" "}
              <code className="font-mono">{created.fileSha256}</code>)
            </div>
          ) : null}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setCreated(null);
                setProductType(null);
                setTitle("");
                setSlugSuffix("");
                setDescription("");
                setFile(null);
                setFileHashPreview(null);
              }}
              className="inline-flex h-9 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2"
            >
              Create another product
            </button>
            <Link
              href="/app/products"
              className="inline-flex h-9 items-center rounded-control bg-surface-2 px-4 text-[13px] font-semibold text-fg hover:bg-line"
            >
              Back to products
            </Link>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Step 1: Mandatory DIGITAL vs PHYSICAL Gate */}
          <Card className="p-5 sm:p-6">
            <div className="mb-4">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-accent-text">
                Step 1 · Required
              </span>
              <h2 className="mt-1 font-heading text-lg font-semibold text-fg">
                What are you selling?
              </h2>
              <p className="text-[13px] text-muted">
                This choice configures the underlying Fiber settlement and
                fulfillment rail.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setProductType("DIGITAL");
                  setError(null);
                }}
                className={`flex flex-col items-start gap-3 rounded-[16px] border p-5 text-left transition-all ${
                  productType === "DIGITAL"
                    ? "border-accent bg-accent-container ring-2 ring-accent/25"
                    : "border-line bg-surface hover:border-muted"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <IconBox name="digital" tint="teal" />
                  <Chip tone="teal">Preimage-to-Decrypt</Chip>
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-fg">
                    Digital product
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    Upload a file once. Cartly encrypts it with AES-256-GCM;
                    Fiber HTLC settlement atomically reveals the decryption key
                    in the buyer&apos;s browser.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setProductType("PHYSICAL");
                  setError(null);
                }}
                className={`flex flex-col items-start gap-3 rounded-[16px] border p-5 text-left transition-all ${
                  productType === "PHYSICAL"
                    ? "border-accent bg-accent-container ring-2 ring-accent/25"
                    : "border-line bg-surface hover:border-muted"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <IconBox name="shipping" tint="accent" />
                  <Chip tone="muted">Checkout + Webhooks</Chip>
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-fg">
                    Physical product
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    Collects buyer shipping details at checkout, decrements
                    stock atomically on sub-second Fiber payment, and fires
                    signed <code className="font-mono">order.paid</code>{" "}
                    webhooks.
                  </p>
                </div>
              </button>
            </div>
          </Card>

          {/* Step 2: Type-specific Product Form */}
          {productType ? (
            <Card className="p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between gap-3">
                <div>
                  <span className="text-[12px] font-semibold uppercase tracking-wider text-accent-text">
                    Step 2 · {productType === "DIGITAL" ? "Digital" : "Physical"}{" "}
                    Details
                  </span>
                  <h2 className="mt-1 font-heading text-lg font-semibold text-fg">
                    Configure product & hosted link
                  </h2>
                </div>
                <Chip tone={productType === "DIGITAL" ? "teal" : "muted"}>
                  {productType}
                </Chip>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-fg">
                      Product name
                    </span>
                    <input
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        productType === "DIGITAL"
                          ? "SEA Fintech UI Kit"
                          : "Heavyweight Studio Tee"
                      }
                      className="h-10 rounded-control border border-line bg-bg/60 px-3 text-[14px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-fg">
                      Optional slug suffix{" "}
                      <span className="text-muted">(slug always includes name)</span>
                    </span>
                    <input
                      value={slugSuffix}
                      onChange={(e) => setSlugSuffix(e.target.value)}
                      placeholder="e.g. v2 or 2026"
                      className="h-10 rounded-control border border-line bg-bg/60 px-3 text-[14px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                    />
                  </label>
                </div>

                <div className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                  Hosted payment link preview:{" "}
                  <code className="font-mono font-semibold text-fg">
                    /pay/{computedSlug}
                  </code>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-fg">
                    Description
                  </span>
                  <textarea
                    required
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="What the buyer receives and why it's valuable."
                    className="resize-none rounded-control border border-line bg-bg/60 p-3 text-[14px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                  />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-fg">Price</span>
                    <input
                      required
                      value={priceDisplay}
                      onChange={(e) => setPriceDisplay(e.target.value)}
                      placeholder="2.00"
                      className="h-10 rounded-control border border-line bg-bg/60 px-3 font-mono text-[14px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-fg">
                      Fiber settlement asset
                    </span>
                    <select
                      value={asset}
                      onChange={(e) => setAsset(e.target.value as "RUSD" | "CKB")}
                      className="h-10 rounded-control border border-line bg-bg/60 px-3 text-[14px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                    >
                      <option value="RUSD">RUSD (Stablecoin on Fiber)</option>
                      <option value="CKB">CKB (Native on Fiber)</option>
                    </select>
                  </label>
                </div>

                {productType === "DIGITAL" ? (
                  <div className="flex flex-col gap-2 rounded-[14px] border border-dashed border-line bg-surface-2/25 p-4">
                    <span className="text-[13px] font-semibold text-fg">
                      Digital deliverable file (max 25 MB)
                    </span>
                    <input
                      type="file"
                      required
                      onChange={(e) =>
                        void handleFileSelect(e.target.files?.[0] ?? null)
                      }
                      className="text-[13px] text-muted file:mr-3 file:rounded-control file:border-0 file:bg-accent file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-accent-ink hover:file:bg-accent-hover"
                    />
                    {file ? (
                      <p className="font-mono text-[12px] text-crypto-accent">
                        {file.name} ({Math.max(1, Math.round(file.size / 1024))}{" "}
                        KB)
                        {fileHashPreview
                          ? ` · SHA-256: ${fileHashPreview.slice(0, 16)}…`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-[13px] font-medium text-fg">
                        Initial inventory (stock count)
                      </span>
                      <input
                        type="number"
                        min={1}
                        required
                        value={stockCount}
                        onChange={(e) => setStockCount(e.target.value)}
                        className="h-10 rounded-control border border-line bg-bg/60 px-3 font-mono text-[14px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                      />
                    </label>
                    <div className="flex items-end">
                      <p className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                        Shipping name, email, and address are automatically
                        collected at checkout before Fiber invoice creation.
                      </p>
                    </div>
                  </div>
                )}

                {error ? (
                  <p className="text-[13px] font-medium text-danger">{error}</p>
                ) : null}

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
                  >
                    {submitting
                      ? productType === "DIGITAL"
                        ? "Encrypting & creating link…"
                        : "Creating product link…"
                      : "Create product & payment link"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}
