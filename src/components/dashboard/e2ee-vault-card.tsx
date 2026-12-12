"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Card, CardHeading, Chip } from "@/components/ui/primitives";
import {
  decryptMerchantKeyVault,
  downloadTextFile,
  encryptMerchantKeyVault,
  getAllMerchantLinkKeys,
  type EncryptedKeyVaultEnvelope,
} from "@/lib/crypto/browser";

interface VaultStatusResponse {
  isDemo: boolean;
  hasVault: boolean;
  keyCount: number;
  updatedAt: string | null;
  vault: EncryptedKeyVaultEnvelope | null;
}

function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return `${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(d)} UTC`;
}

export function E2eeVaultCard() {
  const { showToast } = useToast();
  const [localKeyCount, setLocalKeyCount] = useState(0);
  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(
    null
  );
  const [passphrase, setPassphrase] = useState("");
  const [busyAction, setBusyAction] = useState<
    "sync" | "restore-cloud" | "download" | "restore-file" | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshLocalCount = useCallback(() => {
    setLocalKeyCount(Object.keys(getAllMerchantLinkKeys()).length);
  }, []);

  const loadVaultStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/e2ee-vault", {
        cache: "no-store",
      });
      if (res.ok) {
        setVaultStatus((await res.json()) as VaultStatusResponse);
      }
    } catch {
      // non-fatal offline load
    }
  }, []);

  useEffect(() => {
    refreshLocalCount();
    void loadVaultStatus();
  }, [refreshLocalCount, loadVaultStatus]);

  const handleEncryptAndSync = async () => {
    setError(null);
    setNotice(null);
    const localKeys = getAllMerchantLinkKeys();
    const count = Object.keys(localKeys).length;
    if (count === 0) {
      setError(
        "No zero-knowledge E2EE product keys are stored in this browser yet."
      );
      return;
    }
    if (passphrase.trim().length < 8) {
      setError("Enter a vault passphrase with at least 8 characters.");
      return;
    }

    setBusyAction("sync");
    try {
      const envelope = await encryptMerchantKeyVault(passphrase, localKeys);
      const res = await fetch("/api/settings/e2ee-vault", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(envelope),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to sync encrypted cloud vault.");
      }
      const okMsg = `Encrypted and synced ${envelope.keyCount} ${
        envelope.keyCount === 1 ? "key" : "keys"
      } to your zero-knowledge cloud vault.`;
      setNotice(null);
      showToast({ status: "success", title: "Cloud vault synced", description: okMsg });
      await loadVaultStatus();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to encrypt and sync cloud vault.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromCloud = async () => {
    setError(null);
    setNotice(null);
    if (!vaultStatus?.vault) {
      setError("No encrypted cloud vault backup was found for this account.");
      return;
    }
    if (passphrase.trim().length < 8) {
      setError("Enter your vault passphrase (at least 8 characters) to restore.");
      return;
    }

    setBusyAction("restore-cloud");
    try {
      const result = await decryptMerchantKeyVault(
        vaultStatus.vault,
        passphrase,
        true
      );
      refreshLocalCount();
      const okMsg = `Restored ${result.restored} ${
        result.restored === 1 ? "key" : "keys"
      } into this browser.`;
      setNotice(null);
      showToast({ status: "success", title: "Cloud vault restored", description: okMsg });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to decrypt cloud vault backup.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadEncryptedFile = async () => {
    setError(null);
    setNotice(null);
    const localKeys = getAllMerchantLinkKeys();
    if (Object.keys(localKeys).length === 0) {
      setError(
        "No zero-knowledge E2EE product keys are stored in this browser yet."
      );
      return;
    }
    if (passphrase.trim().length < 8) {
      setError("Enter a vault passphrase (at least 8 characters) before exporting.");
      return;
    }

    setBusyAction("download");
    try {
      const envelope = await encryptMerchantKeyVault(passphrase, localKeys);
      downloadTextFile(
        `cartly-e2ee-vault-${new Date().toISOString().slice(0, 10)}.cartly-vault.json`,
        `${JSON.stringify(envelope, null, 2)}\n`,
        "application/json;charset=utf-8"
      );
      const okMsg = `Downloaded encrypted backup file for ${envelope.keyCount} ${
        envelope.keyCount === 1 ? "key" : "keys"
      }.`;
      setNotice(null);
      showToast({ status: "success", title: "Encrypted vault downloaded", description: okMsg });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to export encrypted vault file.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFromFile = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setNotice(null);

    if (passphrase.trim().length < 8) {
      setError(
        "Enter your vault passphrase (at least 8 characters) before importing a vault file."
      );
      return;
    }

    setBusyAction("restore-file");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedKeyVaultEnvelope;
      const result = await decryptMerchantKeyVault(parsed, passphrase, true);
      refreshLocalCount();
      const okMsg = `Restored ${result.restored} ${
        result.restored === 1 ? "key" : "keys"
      } from ${file.name}.`;
      setNotice(null);
      showToast({ status: "success", title: "Vault file imported", description: okMsg });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to decrypt the selected vault file.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const isDemo = Boolean(vaultStatus?.isDemo);

  return (
    <Card id="e2ee-key-vault" className="p-5 sm:p-6">
      <CardHeading
        icon="digital"
        tint="teal"
        title="Zero-knowledge E2EE key vault"
        description="Optional cross-device backup for your browser's #fragment digital product keys (PBKDF2-SHA256 + AES-256-GCM). Digital products are already encrypted automatically on upload without a passphrase."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={vaultStatus?.hasVault ? "success" : "muted"}>
              {vaultStatus?.hasVault ? "Cloud Vault Synced" : "Local Only"}
            </Chip>
          </div>
        }
      />

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-[14px] border border-line bg-surface-2/35 p-4">
          <p className="text-[12px] font-medium text-muted">
            Keys stored in this browser
          </p>
          <p className="mt-1 font-heading text-lg font-semibold tabular-nums text-fg">
            {localKeyCount} {localKeyCount === 1 ? "product key" : "product keys"}
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            Used to append #fragment decryption keys to your digital product links.
          </p>
        </div>

        <div className="rounded-[14px] border border-line bg-surface-2/35 p-4">
          <p className="text-[12px] font-medium text-muted">
            Encrypted cloud vault
          </p>
          <p className="mt-1 font-heading text-lg font-semibold tabular-nums text-fg">
            {vaultStatus?.hasVault
              ? `${vaultStatus.keyCount} ${
                  vaultStatus.keyCount === 1 ? "key" : "keys"
                } backed up`
              : "Not synced yet"}
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            {vaultStatus?.hasVault
              ? `Last synced ${formatUtcTimestamp(vaultStatus.updatedAt)} | 210,000 PBKDF2 rounds`
              : isDemo
                ? "Sign in with a merchant account to sync ciphertext to the cloud."
                : "Create a passphrase below to back up your keys across devices."}
          </p>
        </div>
      </div>

      {localKeyCount === 0 && !error ? (
        <div className="mt-4 rounded-control border border-line bg-surface-2/50 px-4 py-2.5 text-[12.5px] leading-relaxed text-muted">
          No digital product keys in this browser yet. Publish a digital product first — it is automatically encrypted zero-knowledge on upload with no passphrase needed. Return here anytime to back up your keys across devices.
        </div>
      ) : null}
      {error ? (
        <div className="mt-4 rounded-control bg-danger-bg px-4 py-2.5 text-[13px] font-medium text-danger">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="mt-4 rounded-control bg-success-bg px-4 py-2.5 text-[13px] font-medium text-success">
          {notice}
        </div>
      ) : null}

      <div className="mt-5 flex flex-col gap-4">
        <FloatingLabelInput
          id="settings-e2ee-vault-passphrase"
          label="Vault passphrase (min 8 characters, never sent to server)"
          type="password"
          autoComplete="new-password"
          value={passphrase}
          onChange={(e) => {
            setPassphrase(e.target.value);
            if (error) setError(null);
          }}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction !== null || isDemo || localKeyCount === 0}
            onClick={() => void handleEncryptAndSync()}
            className="inline-flex h-10 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "sync"
              ? "Encrypting & syncing…"
              : "Encrypt & sync cloud vault"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || !vaultStatus?.hasVault}
            onClick={() => void handleRestoreFromCloud()}
            className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "restore-cloud"
              ? "Decrypting…"
              : "Restore from cloud vault"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || localKeyCount === 0}
            onClick={() => void handleDownloadEncryptedFile()}
            className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "download"
              ? "Preparing file…"
              : "Download encrypted vault file"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "restore-file"
              ? "Restoring file…"
              : "Import vault file"}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.cartly-vault.json,application/json"
            onChange={(e) => void handleRestoreFromFile(e)}
            className="hidden"
          />
        </div>
      </div>
    </Card>
  );
}
