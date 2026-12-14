"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ALLOWED_PRODUCT_IMAGE_MIMES,
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
} from "@/lib/product-images";
import { PageHeader } from "@/components/dashboard/page-header";
import { Icon } from "@/components/ui/icons";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { MorphSelect } from "@/components/ui/morph-select";
import { Card, Chip, IconBox } from "@/components/ui/primitives";
import {
  appendLinkKeyToUrl,
  buildSingleProductKeyBackupText,
  downloadTextFile,
  encryptFileZeroKnowledgeInBrowser,
  saveMerchantLinkKey,
} from "@/lib/crypto/browser";

type ProductTypeChoice = "DIGITAL" | "PHYSICAL" | null;

interface CreatedProductResult {
  id: string;
  slug: string;
  type: "DIGITAL" | "PHYSICAL";
  title: string;
  priceDisplay: string;
  asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
  e2eeClientEncrypted?: boolean;
  fileName?: string | null;
  fileSha256?: string | null;
  stockCount?: number | null;
  showInventory?: boolean;
  paymentLink: string;
}

function previewSlug(title: string, suffix: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['\u2019]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  if (!base) return "your-product-name";
  const cleanSuffix = suffix
    .replace(/['\u2019]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleanSuffix ? `${base}-${cleanSuffix}` : base;
}

interface UploadProgressState {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  bytesPerSec: number;
  etaSeconds: number | null;
  processingServer: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUploadSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return "Measuring…";
  if (bytesPerSec < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
  }
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatEta(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds < 60) return `~${Math.max(1, Math.ceil(seconds))}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.ceil(seconds % 60);
  return `~${mins}m ${secs}s left`;
}

function uploadFormWithProgress(
  url: string,
  form: FormData,
  onProgress: (state: UploadProgressState) => void
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const startedAt = performance.now();
    let lastTime = startedAt;
    let lastLoaded = 0;
    let smoothedBps = 0;

    xhr.upload.addEventListener("progress", (evt) => {
      if (!evt.lengthComputable || evt.total <= 0) return;
      const now = performance.now();
      const dtSec = (now - lastTime) / 1000;
      const deltaBytes = evt.loaded - lastLoaded;

      if (dtSec >= 0.15 && deltaBytes >= 0) {
        const instantBps = deltaBytes / dtSec;
        smoothedBps =
          smoothedBps > 0 ? smoothedBps * 0.7 + instantBps * 0.3 : instantBps;
        lastTime = now;
        lastLoaded = evt.loaded;
      } else if (smoothedBps === 0) {
        const totalSec = Math.max(0.05, (now - startedAt) / 1000);
        smoothedBps = evt.loaded / totalSec;
      }

      const percent = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
      const remainingBytes = Math.max(0, evt.total - evt.loaded);
      const etaSeconds =
        smoothedBps > 0 && remainingBytes > 0
          ? remainingBytes / smoothedBps
          : null;

      onProgress({
        loadedBytes: evt.loaded,
        totalBytes: evt.total,
        percent,
        bytesPerSec: smoothedBps,
        etaSeconds,
        processingServer: evt.loaded >= evt.total,
      });
    });

    xhr.upload.addEventListener("load", () => {
      onProgress({
        loadedBytes: lastLoaded,
        totalBytes: lastLoaded,
        percent: 100,
        bytesPerSec: smoothedBps,
        etaSeconds: null,
        processingServer: true,
      });
    });

    xhr.addEventListener("load", () => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(xhr.responseText || "{}") as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        data: parsed,
      });
    });

    xhr.addEventListener("error", () => {
      reject(new Error("Network error while uploading product. Please retry."));
    });

    xhr.addEventListener("abort", () => {
      reject(new Error("Product upload was cancelled."));
    });

    xhr.open("POST", url);
    xhr.send(form);
  });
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
  const [asset, setAsset] = useState<"CKB" | "SUSD" | "CUSD" | "RUSD">("CKB");
  const [udtStatus, setUdtStatus] = useState<{
    susdReady: boolean;
    cusdReady: boolean;
    rusdConfigured: boolean;
    rusdReady: boolean;
  }>({ susdReady: false, cusdReady: false, rusdConfigured: false, rusdReady: false });

  useEffect(() => {
    let active = true;
    fetch("/api/fiber/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setUdtStatus({
          susdReady: Boolean(data.susdChannelReady),
          cusdReady: Boolean(data.cusdChannelReady),
          rusdConfigured: Boolean(data.rusdConfigured),
          rusdReady: Boolean(data.rusdChannelReady),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [stockCount, setStockCount] = useState("25");
  const [showInventory, setShowInventory] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [productImages, setProductImages] = useState<
    Array<{ id: string; file: File; previewUrl: string }>
  >([]);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      productImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, [productImages]);
  const [fileHashPreview, setFileHashPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedProductResult | null>(null);

  const hasUnsavedDraft =
    !created &&
    !submitting &&
    Boolean(
      productType ||
        title.trim() ||
        description.trim() ||
        slugSuffix.trim() ||
        file ||
        productImages.length > 0
    );

  useEffect(() => {
    if (!hasUnsavedDraft) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedDraft]);
  const [copied, setCopied] = useState(false);

  const computedSlug = useMemo(
    () => previewSlug(title, slugSuffix),
    [title, slugSuffix]
  );

  const handleProductImagesSelected = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const incoming = Array.from(files);
    const remaining = MAX_PRODUCT_IMAGES - productImages.length;
    if (remaining <= 0) {
      setError(`You can upload at most ${MAX_PRODUCT_IMAGES} images per product.`);
      return;
    }

    const accepted: Array<{ id: string; file: File; previewUrl: string }> = [];
    for (const imgFile of incoming) {
      if (accepted.length >= remaining) {
        setError(`Only up to ${MAX_PRODUCT_IMAGES} images are allowed per product.`);
        break;
      }
      const mime = imgFile.type.trim().toLowerCase();
      if (!ALLOWED_PRODUCT_IMAGE_MIMES[mime]) {
        setError(`Unsupported image format for "${imgFile.name}". Use JPG, PNG, WebP, or GIF.`);
        continue;
      }
      if (imgFile.size > MAX_PRODUCT_IMAGE_BYTES) {
        setError(`Image "${imgFile.name}" exceeds the 5 MB limit.`);
        continue;
      }
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: imgFile,
        previewUrl: URL.createObjectURL(imgFile),
      });
    }

    if (accepted.length > 0) {
      setProductImages((prev) => [...prev, ...accepted].slice(0, MAX_PRODUCT_IMAGES));
    }
  };

  const removeProductImage = (id: string) => {
    setProductImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const makeCoverImage = (id: string) => {
    setProductImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (!target) return prev;
      return [target, ...prev.filter((i) => i.id !== id)];
    });
  };

  const MAX_DIGITAL_FILE_BYTES = 25 * 1024 * 1024;

  const handleFileSelect = async (selected: File | null) => {
    setFileHashPreview(null);
    if (!selected) {
      setFile(null);
      return;
    }
    if (selected.size > MAX_DIGITAL_FILE_BYTES) {
      setFile(null);
      setError(
        `"${selected.name}" is ${formatBytes(selected.size)}, which exceeds the 25 MB digital file limit.`
      );
      return;
    }
    setError(null);
    setFile(selected);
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

    let parsedStock: number | null = null;
    if (productType === "PHYSICAL") {
      const n = Number(stockCount);
      if (!Number.isInteger(n) || n < 1) {
        setError("Enter a valid inventory count (at least 1).");
        return;
      }
      parsedStock = n;
    }

    setError(null);
    setSubmitting(true);
    setUploadProgress(null);

    try {
      let uploadRes: { ok: boolean; status: number; data: Record<string, unknown> };
      let linkKeyForCreated: string | null = null;

      if (productType === "DIGITAL") {
        if (!file) {
          throw new Error("Upload a digital file to encrypt and lock behind Fiber payment.");
        }

        // Zero-Knowledge E2EE: encrypt the file in the merchant's browser before upload.
        // Cartly only ever receives opaque AES-256-GCM ciphertext + 1 of 2 XOR key shares.
        setSubmitPhase("Encrypting locally in your browser…");
        const encrypted = await encryptFileZeroKnowledgeInBrowser(file);
        linkKeyForCreated = encrypted.linkKeyBase64Url;

        setSubmitPhase("Uploading encrypted ciphertext…");
        const blobCopy = new Uint8Array(encrypted.encryptedBlob.byteLength);
        blobCopy.set(encrypted.encryptedBlob);
        const encryptedFile = new File(
          [blobCopy.buffer],
          `${file.name}.enc`,
          { type: "application/octet-stream" }
        );

        const form = new FormData();
        form.append("type", "DIGITAL");
        form.append("title", title);
        form.append("description", description);
        form.append("priceDisplay", priceDisplay);
        form.append("asset", asset);
        if (slugSuffix.trim()) form.append("slugSuffix", slugSuffix.trim());
        form.append("e2eeClientEncrypted", "true");
        form.append("encryptedBlob", encryptedFile);
        form.append("serverShare", encrypted.serverShareBase64);
        form.append("fileName", file.name);
        form.append("fileSizeBytes", String(encrypted.fileSizeBytes));
        form.append("fileMimeType", file.type || "application/octet-stream");
        form.append("fileSha256", encrypted.fileSha256);
        for (const img of productImages) {
          form.append("images", img.file);
        }

        uploadRes = await uploadFormWithProgress("/api/products", form, (progress) => {
          setUploadProgress(progress);
          setSubmitPhase(
            progress.processingServer
              ? "Finalizing & saving product…"
              : `Uploading encrypted ciphertext… ${progress.percent}%`
          );
        });
      } else {
        setSubmitPhase(
          productImages.length > 0
            ? "Uploading product images…"
            : "Creating product link…"
        );
        const form = new FormData();
        form.append("type", "PHYSICAL");
        form.append("title", title);
        form.append("description", description);
        form.append("priceDisplay", priceDisplay);
        form.append("asset", asset);
        if (slugSuffix.trim()) form.append("slugSuffix", slugSuffix.trim());
        if (parsedStock !== null) form.append("stockCount", String(parsedStock));
        form.append("showInventory", String(showInventory));
        for (const img of productImages) {
          form.append("images", img.file);
        }
        uploadRes = await uploadFormWithProgress("/api/products", form, (progress) => {
          setUploadProgress(progress);
          setSubmitPhase(
            progress.processingServer
              ? "Finalizing & saving product…"
              : `Uploading product… ${progress.percent}%`
          );
        });
      }

      const data = uploadRes.data;
      if (!uploadRes.ok) {
        throw new Error(
          typeof data.error === "string" && data.error
            ? data.error
            : "Failed to create product"
        );
      }

      const product = data.product as CreatedProductResult;
      if (product.type === "DIGITAL" && linkKeyForCreated) {
        saveMerchantLinkKey(product.slug, linkKeyForCreated);
        product.paymentLink = appendLinkKeyToUrl(
          product.paymentLink,
          linkKeyForCreated
        );
        product.e2eeClientEncrypted = true;
      }

      setCreated(product);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create product");
    } finally {
      setSubmitting(false);
      setSubmitPhase(null);
      setUploadProgress(null);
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

  const downloadKeyBackup = () => {
    if (!created) return;
    const text = buildSingleProductKeyBackupText({
      title: created.title,
      slug: created.slug,
      paymentLink: created.paymentLink,
      fileName: created.fileName,
      fileSha256: created.fileSha256,
    });
    downloadTextFile(`${created.slug}-e2ee-key-backup.txt`, text);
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
            All products
          </Link>
        }
      />

      {created ? (
        <Card className="p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <IconBox name="check" tint="success" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-xl font-semibold text-fg">
                  {created.title} is live
                </h2>
                <Chip tone={created.type === "DIGITAL" ? "teal" : "muted"}>
                  {created.type}
                </Chip>
                {created.e2eeClientEncrypted ? (
                  <Chip tone="success">Zero-Knowledge E2EE</Chip>
                ) : null}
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
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyHostedLink}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
              >
                <Icon name="links" className="size-4" />
                {copied ? "Copied!" : "Copy payment link"}
              </button>
              {created.e2eeClientEncrypted ? (
                <button
                  type="button"
                  onClick={downloadKeyBackup}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-control border border-line bg-surface px-3.5 text-[13px] font-semibold text-fg transition-colors hover:border-accent hover:text-accent-text"
                >
                  Download key backup (.txt)
                </button>
              ) : null}
            </div>
          </div>

          {created.type === "DIGITAL" && created.fileSha256 ? (
            <div className="mt-4 space-y-1.5 rounded-[12px] bg-crypto-bg px-4 py-3 text-[12px] text-crypto-accent">
              <p>
                <span className="font-semibold">
                  {created.e2eeClientEncrypted
                    ? "Zero-Knowledge End-to-End Encrypted (AES-256-GCM):"
                    : "Encrypted with AES-256-GCM:"}
                </span>{" "}
                <code className="font-mono">{created.fileName}</code> (SHA-256:{" "}
                <code className="font-mono">{created.fileSha256}</code>)
              </p>
              {created.e2eeClientEncrypted ? (
                <div className="space-y-1 opacity-95">
                  <p>
                    Encrypted in your browser before upload—Cartly never saw
                    your file or full key. Always share the complete link above
                    including <code className="font-mono">#...</code> (the
                    fragment never reaches our servers, and unlocks only after
                    Fiber payment).
                  </p>
                  <p className="font-medium">
                    Key recovery notice: This <code className="font-mono">#...</code>{" "}
                    key is stored only in this browser&apos;s local vault.
                    Download the backup file above or save the full link in your
                    password manager—Cartly cannot recover it if you clear
                    browser data or switch devices.
                  </p>
                </div>
              ) : null}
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
                setStockCount("25");
                setShowInventory(true);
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
                  <Chip tone="teal">Zero-Knowledge E2EE</Chip>
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-fg">
                    Digital product
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    Encrypted in your browser before upload. Cartly never sees
                    your file or decryption key—only paid buyers unlock it
                    atomically via Fiber HTLC preimages.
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
                  <Chip tone="muted">Shipping + Atomic Stock</Chip>
                </div>
                <div>
                  <p className="text-[15px] font-semibold text-fg">
                    Physical product
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted">
                    Collects buyer shipping details at checkout, decrements
                    stock atomically on sub-second Fiber payment, and tracks
                    fulfillment in your sales dashboard.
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
                  <FloatingLabelInput
                    id="product-title"
                    label="Product name"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />

                  <FloatingLabelInput
                    id="product-slug-suffix"
                    label="Optional slug suffix (e.g. v2)"
                    value={slugSuffix}
                    onChange={(e) => setSlugSuffix(e.target.value)}
                  />
                </div>

                <div className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                  Hosted payment link preview:{" "}
                  <code className="font-mono font-semibold text-fg">
                    /pay/{computedSlug}
                    {productType === "DIGITAL" ? "#<22-char-key>" : ""}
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

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-fg">
                      Product images{" "}
                      <span className="font-normal text-muted">
                        (optional, up to {MAX_PRODUCT_IMAGES})
                      </span>
                    </span>
                    <span className="text-[12px] tabular-nums text-muted">
                      {productImages.length} / {MAX_PRODUCT_IMAGES}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                    {productImages.map((img, idx) => (
                      <div
                        key={img.id}
                        className="group relative aspect-square overflow-hidden rounded-[12px] border border-line bg-surface-2"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={img.previewUrl}
                          alt={`Product preview ${idx + 1}`}
                          className="size-full object-cover"
                        />
                        {idx === 0 ? (
                          <span className="absolute left-1.5 top-1.5 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold text-accent-ink shadow-xs">
                            Cover
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => makeCoverImage(img.id)}
                            className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100"
                          >
                            Set cover
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove image ${idx + 1}`}
                          onClick={() => removeProductImage(img.id)}
                          className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-black/75 text-white transition-colors hover:bg-danger"
                        >
                          <Icon name="close" className="size-3.5" />
                        </button>
                      </div>
                    ))}

                    {productImages.length < MAX_PRODUCT_IMAGES ? (
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-line bg-surface-2/40 p-2 text-center text-[11.5px] font-medium text-muted transition-colors hover:border-accent/60 hover:bg-surface-2 hover:text-fg"
                      >
                        <Icon name="plus" className="size-4" />
                        <span>Add image</span>
                      </button>
                    ) : null}
                  </div>

                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={(e) => {
                      handleProductImagesSelected(e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <p className="text-[11.5px] text-muted">
                    JPG, PNG, WebP, or GIF up to 5 MB each. Shown as a gallery on your hosted checkout page.
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FloatingLabelInput
                    id="product-price"
                    label="Price"
                    required
                    value={priceDisplay}
                    onChange={(e) => setPriceDisplay(e.target.value)}
                    className="font-mono"
                  />

                  <MorphSelect
                    id="product-asset"
                    label="Fiber settlement asset"
                    value={asset}
                    onChange={(v) =>
                      setAsset(v as "CKB" | "SUSD" | "CUSD" | "RUSD")
                    }
                    options={[
                      {
                        value: "CKB",
                        label: "CKB (Native on Fiber)",
                        description: "Live Pudge testnet channel ready",
                        badge: "Live",
                      },
                      {
                        value: "SUSD",
                        label: "SUSD (Sapa USD Stablecoin)",
                        description: udtStatus.susdReady
                          ? "Live Pudge SUSD xUDT channel ready"
                          : "Pudge community stablecoin (8 decimals) · 500 SUSD faucet",
                        badge: udtStatus.susdReady ? "Live" : "Pudge xUDT",
                      },
                      {
                        value: "CUSD",
                        label: "CUSD (CartlyUSD Stablecoin)",
                        description: udtStatus.cusdReady
                          ? "Live Pudge CUSD xUDT channel ready"
                          : "Cartly Pudge testnet stablecoin (8 decimals)",
                        badge: udtStatus.cusdReady ? "Live" : "Pudge xUDT",
                      },
                      {
                        value: "RUSD",
                        label: "RUSD (Legacy Stablecoin)",
                        description: udtStatus.rusdReady
                          ? "Live Pudge RUSD xUDT channel ready"
                          : "Legacy testnet stablecoin (6 decimals)",
                        badge: udtStatus.rusdReady
                          ? "Live"
                          : udtStatus.rusdConfigured
                            ? "Configured"
                            : "Legacy",
                      },
                    ]}
                  />
                </div>

                {asset === "SUSD" ? (
                  <p className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                    <strong className="font-semibold text-fg">
                      Sapa USD (SUSD) on Pudge Testnet:
                    </strong>{" "}
                    {udtStatus.susdReady
                      ? "Live SUSD Fiber channel active. Buyers can claim 500 testnet SUSD from "
                      : "SUSD xUDT script is built in. Claim 500 testnet SUSD & open an inbound 500 SUSD channel at "}
                    <a
                      href="https://susd.truthixify.dev/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-accent-text hover:underline"
                    >
                      susd.truthixify.dev
                    </a>
                    .
                  </p>
                ) : asset === "CUSD" ? (
                  <p className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                    <strong className="font-semibold text-fg">
                      CartlyUSD (CUSD) on Pudge Testnet:
                    </strong>{" "}
                    {udtStatus.cusdReady
                      ? "Live CUSD Fiber channel active. Buyers can claim 250 testnet CUSD at "
                      : "CUSD xUDT script is built in. Claim 250 testnet CUSD at "}
                    <a
                      href="/faucet"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-accent-text hover:underline"
                    >
                      Cartly CUSD Faucet
                    </a>
                    .
                  </p>
                ) : asset === "RUSD" && !udtStatus.rusdReady ? (
                  <p className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                    <strong className="font-semibold text-fg">
                      RUSD xUDT notice:
                    </strong>{" "}
                    Testnet RUSD faucet availability is limited; we recommend{" "}
                    <strong className="text-fg">SUSD</strong> or{" "}
                    <strong className="text-fg">CKB</strong> for live Pudge
                    testing, or connect your own Fiber node in{" "}
                    <Link href="/app/settings" className="font-semibold text-accent-text hover:underline">
                      Settings
                    </Link>
                    .
                  </p>
                ) : null}

                {productType === "PHYSICAL" ? (
                  <div className="grid gap-4 rounded-[14px] border border-line bg-surface-2/25 p-4 sm:grid-cols-2 sm:items-center">
                    <FloatingLabelInput
                      id="product-stock-count"
                      label="Available inventory (stock count)"
                      type="number"
                      min={1}
                      required
                      value={stockCount}
                      onChange={(e) => setStockCount(e.target.value)}
                      className="font-mono"
                    />
                    <div className="flex items-center justify-between gap-3 rounded-[10px] border border-line bg-surface px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-fg">
                          Show inventory to buyers
                        </p>
                        <p className="text-[11px] text-muted">
                          Display remaining count on checkout. Out-of-stock is
                          always shown.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={showInventory}
                        aria-label="Show inventory count to buyers"
                        onClick={() => setShowInventory((v) => !v)}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          showInventory ? "bg-accent" : "bg-line"
                        }`}
                      >
                        <span
                          className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                            showInventory ? "translate-x-6" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                ) : null}

                {productType === "DIGITAL" ? (
                  <div className="flex flex-col gap-2 rounded-[14px] border border-dashed border-line bg-surface-2/25 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-fg">
                        Digital deliverable file (any file type | max 25 MB)
                      </span>
                      <Chip tone="teal">Zero-Knowledge E2EE</Chip>
                    </div>
                    <p className="text-[12px] text-muted">
                      Encrypted locally in your browser with AES-256-GCM before
                      upload. Cartly never sees your file—we only hold
                      unreadable ciphertext.
                    </p>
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
                          ? ` | SHA-256: ${fileHashPreview.slice(0, 16)}…`
                          : ""}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="rounded-[10px] border border-line bg-surface-2/40 px-3.5 py-2.5 text-[12px] text-muted">
                    Shipping name, email, and address are automatically
                    collected at checkout before Fiber invoice creation.
                  </p>
                )}

                {submitting && uploadProgress ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-[12px] border border-line bg-surface-2/60 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-fg">
                        {uploadProgress.processingServer
                          ? "Upload complete — finalizing product on server…"
                          : productType === "DIGITAL"
                            ? productImages.length > 0
                              ? `Uploading encrypted file + ${productImages.length} ${productImages.length === 1 ? "image" : "images"}`
                              : "Uploading encrypted ciphertext"
                            : "Uploading product media"}
                      </span>
                      <span className="font-mono font-semibold text-accent-text">
                        {uploadProgress.percent}%
                      </span>
                    </div>
                    <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-line/70">
                      <div
                        className="h-full rounded-full bg-accent transition-[width] duration-150 ease-out"
                        style={{ width: `${uploadProgress.percent}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                      <span>
                        {uploadProgress.totalBytes > 0
                          ? `${formatBytes(uploadProgress.loadedBytes)} / ${formatBytes(uploadProgress.totalBytes)}`
                          : "Preparing upload…"}
                      </span>
                      <span>
                        {uploadProgress.processingServer
                          ? "Saving metadata…"
                          : [
                              formatUploadSpeed(uploadProgress.bytesPerSec),
                              formatEta(uploadProgress.etaSeconds),
                            ]
                              .filter(Boolean)
                              .join(" | ")}
                      </span>
                    </div>
                  </div>
                ) : null}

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
                      ? submitPhase ?? "Creating product link…"
                      : productType === "DIGITAL"
                        ? "Encrypt locally & create payment link"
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
