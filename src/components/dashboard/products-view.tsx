"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { MorphSelect } from "@/components/ui/morph-select";
import {
  MAX_PRODUCT_IMAGE_BYTES,
  MAX_PRODUCT_IMAGES,
} from "@/lib/product-images";
import { PageHeader } from "@/components/dashboard/page-header";
import { Icon } from "@/components/ui/icons";
import { Card, Chip } from "@/components/ui/primitives";
import {
  appendLinkKeyToUrl,
  buildSingleProductKeyBackupText,
  downloadTextFile,
  exportMerchantKeyBackupJson,
  getAllMerchantLinkKeys,
  getMerchantLinkKey,
  importMerchantKeyBackupJson,
} from "@/lib/crypto/browser";

const DEMO_DIGITAL_SLUG = "sea-fintech-ui-kit";
const DEMO_DIGITAL_LINK_KEY = "Y2FydGx5LWRlbW8temswMQ";

export interface ProductListItem {
  id: string;
  slug: string;
  type: "DIGITAL" | "PHYSICAL";
  title: string;
  description: string;
  priceDisplay: string;
  asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
  active: boolean;
  e2eeClientEncrypted?: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileSha256: string | null;
  stockCount: number | null;
  showInventory?: boolean;
  images?: string[];
  orderCount: number;
  paymentLink: string;
  createdAt: string;
}

export function ProductsView() {
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [vaultNotice, setVaultNotice] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);
  const [vaultVersion, setVaultVersion] = useState(0);
  const [brokenThumbUrls, setBrokenThumbUrls] = useState<ReadonlySet<string>>(() => new Set());
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const editImageInputRef = useRef<HTMLInputElement | null>(null);
  const editBackdropMouseDownRef = useRef(false);

  const [editingProduct, setEditingProduct] = useState<ProductListItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editAsset, setEditAsset] = useState<"CKB" | "SUSD" | "CUSD" | "RUSD">("CKB");
  const [editKeepImages, setEditKeepImages] = useState<string[]>([]);
  const [editNewImages, setEditNewImages] = useState<Array<{ file: File; previewUrl: string }>>([]);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const openEditModal = (item: ProductListItem) => {
    setEditingProduct(item);
    setEditTitle(item.title);
    setEditDescription(item.description);
    setEditPrice(item.priceDisplay);
    setEditAsset(item.asset);
    setEditKeepImages(item.images ?? []);
    setEditNewImages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setEditError(null);
  };

  const closeEditModal = () => {
    if (editSaving) return;
    setEditNewImages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
    setEditingProduct(null);
    setEditError(null);
  };

  const handleEditAddImages = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const totalCurrent = editKeepImages.length + editNewImages.length;
    const remaining = MAX_PRODUCT_IMAGES - totalCurrent;
    if (remaining <= 0) {
      setEditError(`You can keep at most ${MAX_PRODUCT_IMAGES} images per product.`);
      return;
    }
    const accepted: Array<{ file: File; previewUrl: string }> = [];
    for (const file of Array.from(files).slice(0, remaining)) {
      if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
        setEditError(`"${file.name}" is not a supported image (use JPG, PNG, WebP, or GIF).`);
        return;
      }
      if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
        setEditError(`"${file.name}" exceeds the 5 MB per-image limit.`);
        return;
      }
      accepted.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    setEditError(null);
    setEditNewImages((prev) => [...prev, ...accepted]);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const trimmedTitle = editTitle.trim();
    const trimmedDesc = editDescription.trim();
    const trimmedPrice = editPrice.trim();
    if (trimmedTitle.length < 2) {
      setEditError("Product title must be at least 2 characters.");
      return;
    }
    if (trimmedDesc.length < 2) {
      setEditError("Product description must be at least 2 characters.");
      return;
    }
    if (!/^\d+(\.\d{1,8})?$/.test(trimmedPrice) || Number(trimmedPrice) <= 0) {
      setEditError("Enter a valid positive price.");
      return;
    }

    setEditSaving(true);
    setEditError(null);
    try {
      const form = new FormData();
      form.append("title", trimmedTitle);
      form.append("description", trimmedDesc);
      form.append("priceDisplay", trimmedPrice);
      form.append("asset", editAsset);
      form.append("keepImageUrls", JSON.stringify(editKeepImages));
      for (const img of editNewImages) {
        form.append("images", img.file);
      }

      const res = await fetch(`/api/products/${editingProduct.id}`, {
        method: "PATCH",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update product.");
      }

      const updatedImages: string[] = Array.isArray(data.product?.images)
        ? data.product.images
        : editKeepImages;

      setProducts((prev) =>
        prev.map((p) =>
          p.id === editingProduct.id
            ? {
                ...p,
                title: data.product?.title ?? trimmedTitle,
                description: data.product?.description ?? trimmedDesc,
                priceDisplay: data.product?.priceDisplay ?? trimmedPrice,
                asset: (data.product?.asset ?? editAsset) as ProductListItem["asset"],
                images: updatedImages,
              }
            : p
        )
      );
      setBrokenThumbUrls((prev) => {
        const next = new Set(prev);
        updatedImages.forEach((u) => next.delete(u));
        return next;
      });
      setVaultNotice({
        tone: "success",
        text: `Updated "${trimmedTitle}".`,
      });
      setEditNewImages((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });
      setEditingProduct(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update product."
      );
    } finally {
      setEditSaving(false);
    }
  };

  // Smooth expandable row state (Openrail double-rAF + CSS grid-template-rows formula)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [everOpened, setEverOpened] = useState<ReadonlySet<string>>(
    () => new Set()
  );

  const toggleRow = (id: string) => {
    if (!everOpened.has(id)) {
      setEverOpened((prev) => new Set(prev).add(id));
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setOpen((prev) => new Set(prev).add(id));
        });
      });
      return;
    }

    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const loadProducts = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/products");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load products");
      setProducts(data.products ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Database unavailable — start PostgreSQL to load products."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProducts();
  }, []);

  const resolveLinkKey = (item: ProductListItem): string | null => {
    if (!item.e2eeClientEncrypted) return null;
    void vaultVersion;
    const localKey = getMerchantLinkKey(item.slug);
    if (localKey) return localKey;
    if (item.slug === DEMO_DIGITAL_SLUG) return DEMO_DIGITAL_LINK_KEY;
    return null;
  };

  const copyLink = async (item: ProductListItem) => {
    try {
      const key = resolveLinkKey(item);
      if (item.e2eeClientEncrypted && !key) {
        setVaultNotice({
          tone: "danger",
          text: `Decryption key for "${item.title}" is not in this browser. Import your E2EE key backup JSON first.`,
        });
        return;
      }
      const fullLink = item.e2eeClientEncrypted
        ? appendLinkKeyToUrl(item.paymentLink, key)
        : item.paymentLink;
      await navigator.clipboard.writeText(fullLink);
      setCopiedId(item.id);
      setTimeout(
        () => setCopiedId((prev) => (prev === item.id ? null : prev)),
        2000
      );
    } catch {
      // ignore clipboard restrictions
    }
  };

  const backupProductKey = (item: ProductListItem) => {
    const key = resolveLinkKey(item);
    if (!key) return;
    const fullLink = appendLinkKeyToUrl(item.paymentLink, key);
    const text = buildSingleProductKeyBackupText({
      title: item.title,
      slug: item.slug,
      paymentLink: fullLink,
      fileName: item.fileName,
      fileSha256: item.fileSha256,
    });
    downloadTextFile(`${item.slug}-e2ee-key-backup.txt`, text);
  };

  const handleExportVault = () => {
    const keys = { ...getAllMerchantLinkKeys() };
    if (
      products.some(
        (p) => p.slug === DEMO_DIGITAL_SLUG && p.e2eeClientEncrypted
      ) &&
      !keys[DEMO_DIGITAL_SLUG]
    ) {
      keys[DEMO_DIGITAL_SLUG] = DEMO_DIGITAL_LINK_KEY;
    }
    const count = Object.keys(keys).length;
    if (count === 0) {
      setVaultNotice({
        tone: "danger",
        text: "No local E2EE product keys found in this browser to export.",
      });
      return;
    }
    const json = exportMerchantKeyBackupJson(keys);
    downloadTextFile(
      "cartly-e2ee-keys-backup.json",
      json,
      "application/json;charset=utf-8"
    );
    setVaultNotice({
      tone: "success",
      text: `Exported ${count} E2EE product ${count === 1 ? "key" : "keys"} to cartly-e2ee-keys-backup.json.`,
    });
  };

  const handleImportVault = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const raw = await file.text();
      const result = importMerchantKeyBackupJson(raw);
      setVaultVersion((v) => v + 1);
      setVaultNotice({
        tone: "success",
        text: `Imported ${result.imported} E2EE product ${result.imported === 1 ? "key" : "keys"} into this browser vault.`,
      });
    } catch (err) {
      setVaultNotice({
        tone: "danger",
        text:
          err instanceof Error
            ? err.message
            : "Could not import E2EE key backup.",
      });
    }
  };

  const toggleActive = async (item: ProductListItem) => {
    const res = await fetch(`/api/products/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !item.active }),
    });
    if (res.ok) {
      setProducts((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, active: !p.active } : p))
      );
    }
  };

  const adjustStock = async (item: ProductListItem, delta: number) => {
    if (item.type !== "PHYSICAL") return;
    const current = item.stockCount ?? 0;
    const next = Math.max(0, current + delta);
    if (next === item.stockCount) return;
    setUpdatingId(item.id);
    try {
      const res = await fetch(`/api/products/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stockCount: next }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, stockCount: next } : p))
        );
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const toggleShowInventory = async (item: ProductListItem) => {
    if (item.type !== "PHYSICAL") return;
    const next = !(item.showInventory ?? true);
    setUpdatingId(item.id);
    try {
      const res = await fetch(`/api/products/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showInventory: next }),
      });
      if (res.ok) {
        setProducts((prev) =>
          prev.map((p) =>
            p.id === item.id ? { ...p, showInventory: next } : p
          )
        );
      }
    } finally {
      setUpdatingId(null);
    }
  };

  const totalColumns = 5;

  return (
    <>
      <PageHeader
        title="Products & payment links"
        description="Every product gets an instant hosted /pay/[slug] link. Click any row to copy links or manage physical inventory."
        action={
          <Link
            href="/app/products/new"
            className="inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-3.5 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Icon name="plus" className="size-4" />
            New product
          </Link>
        }
      />

      <Card className="p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-fg">All products</h2>
            <p className="text-[13px] text-muted">
              {products.length} {products.length === 1 ? "product" : "products"}
            </p>
          </div>

          {products.some((p) => p.e2eeClientEncrypted) ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleImportVault(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleExportVault}
                className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-text"
              >
                Export E2EE keys
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-text"
              >
                Import E2EE keys
              </button>
            </div>
          ) : null}
        </div>

        {vaultNotice ? (
          <div
            role="status"
            className={`mb-4 flex items-center justify-between gap-3 rounded-control px-3.5 py-2.5 text-[12.5px] font-medium ${
              vaultNotice.tone === "success"
                ? "bg-success-bg text-success"
                : "border border-danger/25 bg-danger-bg text-danger"
            }`}
          >
            <span>{vaultNotice.text}</span>
            <button
              type="button"
              onClick={() => setVaultNotice(null)}
              className="shrink-0 text-[11px] underline hover:no-underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="flex min-h-[180px] items-center justify-center text-[13px] text-muted">
            Loading products…
          </div>
        ) : error ? (
          <div className="rounded-[14px] border border-dashed border-line bg-surface-2/25 p-8 text-center">
            <p className="text-[14px] font-semibold text-fg">
              Could not load products
            </p>
            <p className="mt-1 text-[13px] text-muted">{error}</p>
          </div>
        ) : products.length === 0 ? (
          <div className="flex min-h-[200px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 px-6 py-12 text-center">
            <p className="text-[14px] font-semibold text-fg">No products yet</p>
            <p className="mt-1 max-w-md text-[13px] text-muted">
              Create your first Digital or Physical product to generate an
              instant Fiber payment link.
            </p>
            <Link
              href="/app/products/new"
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
            >
              <Icon name="plus" className="size-4" />
              Create product
            </Link>
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="border-b border-line text-[12px] text-muted">
                <tr>
                  <th scope="col" className="py-2.5 pr-3 font-medium">
                    Product
                  </th>
                  <th
                    scope="col"
                    className="hidden py-2.5 pr-3 font-medium sm:table-cell"
                  >
                    Type
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-medium">
                    Price
                  </th>
                  <th
                    scope="col"
                    className="py-2.5 pr-2 text-right font-medium"
                  >
                    Status
                  </th>
                  <th
                    scope="col"
                    className="w-12 px-2 py-2.5"
                    aria-label="Details"
                  />
                </tr>
              </thead>
              <tbody>
                {products.map((item) => {
                  const isOpen = open.has(item.id);
                  const isPhysical = item.type === "PHYSICAL";
                  const isOutOfStock =
                    isPhysical &&
                    item.stockCount !== null &&
                    item.stockCount <= 0;
                  const isLowStock =
                    isPhysical &&
                    item.stockCount !== null &&
                    item.stockCount > 0 &&
                    item.stockCount <= 3;
                  const showingStock = item.showInventory ?? true;

                  return (
                    <Fragment key={item.id}>
                      <tr
                        onClick={(e) => {
                          if (
                            !(e.target as HTMLElement).closest(
                              "a,button,input,select,textarea,[role=button]"
                            )
                          ) {
                            toggleRow(item.id);
                          }
                        }}
                        className={`cursor-pointer transition-colors hover:bg-surface-2/35 ${
                          isOpen ? "" : "border-b border-line last:border-b-0"
                        }`}
                      >
                        <td className="max-w-[190px] py-3.5 pr-3 sm:max-w-[300px]">
                          <div className="flex items-center gap-3">
                            {item.images && item.images.length > 0 ? (
                              <div className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-[10px] border border-line bg-surface-2">
                                {!brokenThumbUrls.has(item.images[0]) ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={item.images[0]}
                                    alt={item.title}
                                    onError={() =>
                                      setBrokenThumbUrls((prev) => {
                                        const next = new Set(prev);
                                        next.add(item.images![0]);
                                        return next;
                                      })
                                    }
                                    className="size-full object-cover"
                                  />
                                ) : (
                                  <Icon name="asset" className="size-4 text-muted" />
                                )}
                                {item.images.length > 1 ? (
                                  <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                                    +{item.images.length - 1}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-fg">
                                {item.title}
                              </p>
                              <div className="mt-0.5 flex items-center gap-2">
                            <p className="truncate font-mono text-[12px] text-muted">
                              /pay/{item.slug}
                            </p>
                            {isOutOfStock ? (
                              <span className="shrink-0 text-[11px] font-semibold text-danger">
                                · Out of stock
                              </span>
                            ) : isLowStock ? (
                              <span className="shrink-0 text-[11px] font-semibold text-warn">
                                · {item.stockCount} left
                              </span>
                            ) : null}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden py-3.5 pr-3 sm:table-cell">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip
                              tone={item.type === "DIGITAL" ? "teal" : "muted"}
                            >
                              {item.type}
                            </Chip>
                            {item.e2eeClientEncrypted ? (
                              <Chip tone="success">E2EE</Chip>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3.5 pr-3 font-semibold tabular-nums text-fg">
                          {item.priceDisplay} {item.asset}
                        </td>
                        <td className="py-3.5 pr-2 text-right">
                          <div className="inline-flex items-center gap-2">
                            <span
                              className={`hidden text-[12px] font-medium sm:inline ${
                                item.active ? "text-success" : "text-muted"
                              }`}
                            >
                              {item.active ? "Active" : "Paused"}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={item.active}
                              aria-label={
                                item.active
                                  ? `Pause ${item.title}`
                                  : `Activate ${item.title}`
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleActive(item);
                              }}
                              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                                item.active ? "bg-accent" : "bg-line"
                              }`}
                            >
                              <span
                                className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                                  item.active
                                    ? "translate-x-6"
                                    : "translate-x-1"
                                }`}
                              />
                            </button>
                          </div>
                        </td>
                        <td className="w-12 px-2 py-3.5 text-right">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={
                              isOpen ? "Hide details" : "Show details"
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRow(item.id);
                            }}
                            className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                              className={`size-4 transition-transform duration-300 ease-[var(--ease)] ${
                                isOpen ? "rotate-180" : ""
                              }`}
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </button>
                        </td>
                      </tr>

                      {(isOpen || everOpened.has(item.id)) && (
                        <tr
                          className={
                            isOpen
                              ? "border-b border-line last:border-b-0"
                              : undefined
                          }
                        >
                          <td colSpan={totalColumns} className="p-0">
                            <div
                              data-open={isOpen}
                              className="grid [grid-template-rows:0fr] opacity-0 transition-[grid-template-rows,opacity] duration-300 ease-[var(--ease)] data-[open=true]:[grid-template-rows:1fr] data-[open=true]:opacity-100 motion-reduce:transition-none"
                            >
                              <div className="min-h-0 overflow-hidden">
                                <div className="bg-surface-2/25 px-4 py-4 sm:px-6">
                                  <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
                                    {/* Hosted Payment Link */}
                                    <div className="flex flex-col gap-1.5">
                                      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                                        Hosted payment link
                                      </span>
                                      {(() => {
                                        const resolvedKey = resolveLinkKey(item);
                                        const missingKey =
                                          Boolean(item.e2eeClientEncrypted) &&
                                          !resolvedKey;
                                        return (
                                          <div className="flex flex-col gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                              <code className="break-all font-mono text-[12px] text-fg">
                                                /pay/{item.slug}
                                                {resolvedKey
                                                  ? `#${resolvedKey}`
                                                  : item.e2eeClientEncrypted
                                                    ? "#<missing-key>"
                                                    : ""}
                                              </code>
                                              <button
                                                type="button"
                                                disabled={missingKey}
                                                onClick={() =>
                                                  void copyLink(item)
                                                }
                                                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-text disabled:cursor-not-allowed disabled:opacity-50"
                                              >
                                                <Icon
                                                  name="links"
                                                  className="size-3.5"
                                                />
                                                {copiedId === item.id
                                                  ? "Copied!"
                                                  : "Copy link"}
                                              </button>
                                              {item.e2eeClientEncrypted &&
                                              resolvedKey ? (
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    backupProductKey(item)
                                                  }
                                                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-accent hover:text-fg"
                                                >
                                                  Backup key
                                                </button>
                                              ) : null}
                                            </div>
                                            {missingKey ? (
                                              <p className="text-[11.5px] font-medium text-warn">
                                                Decryption key not found on this
                                                browser. Use{" "}
                                                <strong>
                                                  Import E2EE keys
                                                </strong>{" "}
                                                above to restore the full{" "}
                                                <code className="font-mono">
                                                  #...
                                                </code>{" "}
                                                link.
                                              </p>
                                            ) : null}
                                          </div>
                                        );
                                      })()}
                                    </div>

                                    {/* Inventory (PHYSICAL) or Unlimited Digital Delivery (DIGITAL) */}
                                    {isPhysical ? (
                                      <div className="flex flex-col gap-2">
                                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                                          Physical inventory
                                        </span>
                                        <div className="flex flex-wrap items-center gap-3">
                                          <div className="inline-flex items-center gap-1 rounded-control border border-line bg-surface p-0.5">
                                            <button
                                              type="button"
                                              disabled={
                                                updatingId === item.id ||
                                                (item.stockCount ?? 0) <= 0
                                              }
                                              aria-label={`Decrease inventory for ${item.title}`}
                                              onClick={() =>
                                                void adjustStock(item, -1)
                                              }
                                              className="grid size-6 place-items-center rounded text-[13px] font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40"
                                            >
                                              −
                                            </button>
                                            <span
                                              className={`min-w-[4.75rem] px-1.5 text-center text-[12px] font-semibold tabular-nums ${
                                                isOutOfStock
                                                  ? "text-danger"
                                                  : isLowStock
                                                    ? "text-warn"
                                                    : "text-fg"
                                              }`}
                                            >
                                              {isOutOfStock
                                                ? "Out of stock"
                                                : `${item.stockCount ?? 0} left`}
                                            </span>
                                            <button
                                              type="button"
                                              disabled={updatingId === item.id}
                                              aria-label={`Increase inventory for ${item.title}`}
                                              onClick={() =>
                                                void adjustStock(item, 1)
                                              }
                                              className="grid size-6 place-items-center rounded text-[13px] font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40"
                                            >
                                              +
                                            </button>
                                          </div>

                                          <div className="inline-flex items-center gap-2">
                                            <span className="text-[12px] text-muted">
                                              Show count on checkout
                                            </span>
                                            <button
                                              type="button"
                                              role="switch"
                                              disabled={updatingId === item.id}
                                              aria-checked={showingStock}
                                              aria-label={`Show inventory count on checkout for ${item.title}`}
                                              onClick={() =>
                                                void toggleShowInventory(item)
                                              }
                                              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50 ${
                                                showingStock
                                                  ? "bg-accent"
                                                  : "bg-line"
                                              }`}
                                            >
                                              <span
                                                className={`inline-block size-3.5 transform rounded-full bg-white shadow transition-transform ${
                                                  showingStock
                                                    ? "translate-x-[18px]"
                                                    : "translate-x-1"
                                                }`}
                                              />
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex flex-col gap-1.5">
                                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                                          Digital delivery
                                        </span>
                                        <p className="text-[13px] font-medium text-fg">
                                          Unlimited copies
                                          {item.e2eeClientEncrypted
                                            ? " · Zero-Knowledge E2EE"
                                            : ""}
                                        </p>
                                        {item.fileName ? (
                                          <p className="truncate font-mono text-[11px] text-muted">
                                            {item.fileName}
                                            {item.fileSha256
                                              ? ` · SHA-256 ${item.fileSha256.slice(0, 12)}…`
                                              : ""}
                                          </p>
                                        ) : null}
                                      </div>
                                    )}

                                    {/* Mobile Type Chips + Total Sales */}
                                    <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted sm:col-span-2">
                                      <div className="flex items-center gap-1.5 sm:hidden">
                                        <Chip
                                          tone={
                                            item.type === "DIGITAL"
                                              ? "teal"
                                              : "muted"
                                          }
                                        >
                                          {item.type}
                                        </Chip>
                                        {item.e2eeClientEncrypted ? (
                                          <Chip tone="success">E2EE</Chip>
                                        ) : null}
                                      </div>
                                      <span>
                                        Completed sales:{" "}
                                        <strong className="font-semibold tabular-nums text-fg">
                                          {item.orderCount}
                                        </strong>
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(item)}
                                        className="ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[12px] font-semibold text-fg transition-colors hover:bg-surface-2"
                                      >
                                        <Icon name="settings" className="size-3.5 text-muted" />
                                        Edit details
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editingProduct && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="edit-product-modal-title"
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
              onMouseDown={(e) => {
                editBackdropMouseDownRef.current = e.target === e.currentTarget;
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget && editBackdropMouseDownRef.current) {
                  closeEditModal();
                }
                editBackdropMouseDownRef.current = false;
              }}
            >
              <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-card border border-line bg-surface p-5 shadow-2xl sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3
                      id="edit-product-modal-title"
                      className="font-heading text-lg font-semibold text-fg"
                    >
                      Edit product details
                    </h3>
                    <p className="mt-0.5 font-mono text-[12px] text-muted">
                      /pay/{editingProduct.slug}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close edit product modal"
                    onClick={closeEditModal}
                    className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-muted transition-colors hover:bg-surface-2 hover:text-fg"
                  >
                    <Icon name="close" className="size-4" />
                  </button>
                </div>

                <form
                  onSubmit={handleSaveEdit}
                  className="mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1"
                >
                  {editError ? (
                    <div className="rounded-control border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-[12.5px] text-danger">
                      {editError}
                    </div>
                  ) : null}

                  <FloatingLabelInput
                    id="edit-product-title"
                    label="Product title"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                  />

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="edit-product-description"
                      className="text-[12px] font-medium text-muted"
                    >
                      Description
                    </label>
                    <textarea
                      id="edit-product-description"
                      rows={3}
                      required
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full rounded-control border border-line bg-surface px-3.5 py-2.5 text-[13.5px] text-fg outline-none transition-colors focus:border-accent"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FloatingLabelInput
                      id="edit-product-price"
                      label="Price"
                      required
                      inputMode="decimal"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                    />
                    <MorphSelect
                      label="Settlement asset"
                      value={editAsset}
                      onChange={(val) =>
                        setEditAsset(val as "CKB" | "SUSD" | "CUSD" | "RUSD")
                      }
                      options={[
                        { value: "CKB", label: "CKB (Nervos Fiber)" },
                        { value: "SUSD", label: "SUSD (Stablecoin)" },
                        { value: "CUSD", label: "CUSD (CartlyUSD)" },
                        { value: "RUSD", label: "RUSD (Legacy)" },
                      ]}
                    />
                  </div>

                  {/* Product Gallery Images */}
                  <div className="flex flex-col gap-2 rounded-[14px] border border-line bg-surface-2 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-fg">
                        Product images ({editKeepImages.length + editNewImages.length} / {MAX_PRODUCT_IMAGES})
                      </span>
                      {editKeepImages.length + editNewImages.length < MAX_PRODUCT_IMAGES ? (
                        <button
                          type="button"
                          onClick={() => editImageInputRef.current?.click()}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-control border border-line bg-surface px-2.5 text-[11.5px] font-semibold text-fg hover:bg-surface-2"
                        >
                          <Icon name="plus" className="size-3" />
                          Add images
                        </button>
                      ) : null}
                      <input
                        ref={editImageInputRef}
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          handleEditAddImages(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </div>

                    {editKeepImages.length === 0 && editNewImages.length === 0 ? (
                      <p className="text-[12px] text-muted">
                        No images attached. Upload up to {MAX_PRODUCT_IMAGES} images (JPG, PNG, WebP, or GIF, max 5 MB each).
                      </p>
                    ) : (
                      <div className="grid grid-cols-5 gap-2">
                        {editKeepImages.map((url, idx) => (
                          <div
                            key={url}
                            className="relative aspect-square overflow-hidden rounded-[10px] border border-line bg-surface"
                          >
                            {!brokenThumbUrls.has(url) ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={url}
                                alt={`Image ${idx + 1}`}
                                onError={() =>
                                  setBrokenThumbUrls((prev) => new Set(prev).add(url))
                                }
                                className="size-full object-cover"
                              />
                            ) : (
                              <div className="grid size-full place-items-center text-muted">
                                <Icon name="asset" className="size-4" />
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label="Remove existing image"
                              onClick={() =>
                                setEditKeepImages((prev) =>
                                  prev.filter((u) => u !== url)
                                )
                              }
                              className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/75 text-white hover:bg-black"
                            >
                              <Icon name="close" className="size-3" />
                            </button>
                          </div>
                        ))}
                        {editNewImages.map((img, idx) => (
                          <div
                            key={img.previewUrl}
                            className="relative aspect-square overflow-hidden rounded-[10px] border border-accent bg-surface"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.previewUrl}
                              alt={`New image ${idx + 1}`}
                              className="size-full object-cover"
                            />
                            <button
                              type="button"
                              aria-label="Remove new image"
                              onClick={() => {
                                URL.revokeObjectURL(img.previewUrl);
                                setEditNewImages((prev) =>
                                  prev.filter((item) => item.previewUrl !== img.previewUrl)
                                );
                              }}
                              className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/75 text-white hover:bg-black"
                            >
                              <Icon name="close" className="size-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-1 flex items-center justify-end gap-2.5 border-t border-line pt-4">
                    <button
                      type="button"
                      disabled={editSaving}
                      onClick={closeEditModal}
                      className="inline-flex h-10 cursor-pointer items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={editSaving}
                      className="inline-flex h-10 cursor-pointer items-center rounded-control bg-accent px-5 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                    >
                      {editSaving ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
