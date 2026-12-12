"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import { MotionTabs } from "@/components/ui/motion-tabs";
import { Card, CardHeading, Chip } from "@/components/ui/primitives";
import {
  buildWalletVaultDerivationMessage,
  decryptMerchantKeyVault,
  deriveWalletVaultSecret,
  downloadTextFile,
  encryptMerchantKeyVault,
  formatWalletHint,
  getAllMerchantLinkKeys,
  type EncryptedKeyVaultEnvelope,
  type VaultKeyMode,
} from "@/lib/crypto/browser";
import {
  useEip6963Providers,
  type Eip1193Provider,
} from "@/lib/wallet/eip6963";

interface VaultStatusResponse {
  isDemo: boolean;
  hasVault: boolean;
  keyCount: number;
  updatedAt: string | null;
  vault: EncryptedKeyVaultEnvelope | null;
}

type VaultAction = "sync" | "restore-cloud" | "download" | "restore-file";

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

export function E2eeVaultCard({ embedded = false }: { embedded?: boolean }) {
  const { showToast } = useToast();
  const { open: openCccModal, wallet: cccWallet } = ccc.useCcc();
  const cccSigner = ccc.useSigner();
  const evmProviders = useEip6963Providers();

  const [keyMode, setKeyMode] = useState<VaultKeyMode>("wallet");
  const [localKeyCount, setLocalKeyCount] = useState(0);
  const [vaultStatus, setVaultStatus] = useState<VaultStatusResponse | null>(
    null
  );
  const [passphrase, setPassphrase] = useState("");
  const [pendingWalletAction, setPendingWalletAction] =
    useState<VaultAction | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busyAction, setBusyAction] = useState<VaultAction | null>(null);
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
        const data = (await res.json()) as VaultStatusResponse;
        setVaultStatus(data);
        if (data.vault?.keyMode === "passphrase") {
          setKeyMode("passphrase");
        } else if (data.vault?.keyMode === "wallet") {
          setKeyMode("wallet");
        }
      }
    } catch {
      // non-fatal offline load
    }
  }, []);

  useEffect(() => {
    refreshLocalCount();
    void loadVaultStatus();
  }, [refreshLocalCount, loadVaultStatus]);

  const deriveSecretFromEvmProvider = async (
    provider: Eip1193Provider
  ): Promise<{ secret: string; walletHint: string }> => {
    const accounts = (await provider.request({
      method: "eth_requestAccounts",
    })) as string[];
    const address = accounts?.[0];
    if (!address) {
      throw new Error("No wallet account selected.");
    }
    const message = buildWalletVaultDerivationMessage(address);
    let signature: string;
    try {
      signature = (await provider.request({
        method: "personal_sign",
        params: [message, address],
      })) as string;
    } catch {
      throw new Error("Wallet signature cancelled.");
    }
    const secret = await deriveWalletVaultSecret(signature);
    return { secret, walletHint: formatWalletHint(address) };
  };

  const deriveSecretFromCccSigner = async (): Promise<{
    secret: string;
    walletHint: string;
  }> => {
    if (!cccSigner) {
      openCccModal();
      throw new Error(
        "Connect a deterministic CKB or EVM wallet first, then try again."
      );
    }
    const address = await cccSigner.getRecommendedAddress();
    const message = buildWalletVaultDerivationMessage(address);
    let signed: ccc.Signature;
    try {
      signed = await cccSigner.signMessage(message);
    } catch {
      throw new Error("Wallet signature cancelled.");
    }
    if (signed.signType === "JoyId") {
      throw new Error(
        "JoyID Passkeys generate a unique WebAuthn signature each time and cannot derive a repeatable decryption key. Use an EVM / CKB wallet (MetaMask, Rabby, OKX, UTXO Global) or the Passphrase tab."
      );
    }
    const secret = await deriveWalletVaultSecret(signed.signature);
    return { secret, walletHint: formatWalletHint(address) };
  };

  const resolveVaultSecret = async (
    action: VaultAction,
    chosenEvmProvider?: Eip1193Provider,
    useCcc?: boolean
  ): Promise<{
    secret: string;
    keyMode: VaultKeyMode;
    walletHint?: string;
  } | null> => {
    if (keyMode === "passphrase") {
      if (passphrase.trim().length < 8) {
        const msg = "Enter a vault passphrase with at least 8 characters.";
        setError(msg);
        showToast({ status: "error", title: msg });
        return null;
      }
      return { secret: passphrase, keyMode: "passphrase" };
    }

    // Wallet Key mode
    if (useCcc) {
      const derived = await deriveSecretFromCccSigner();
      return {
        secret: derived.secret,
        keyMode: "wallet",
        walletHint: derived.walletHint,
      };
    }

    if (chosenEvmProvider) {
      const derived = await deriveSecretFromEvmProvider(chosenEvmProvider);
      return {
        secret: derived.secret,
        keyMode: "wallet",
        walletHint: derived.walletHint,
      };
    }

    // If user has multiple wallets available (or CCC + EVM), show the inline wallet chooser
    const hasCccNonJoyId = Boolean(cccSigner && cccWallet?.name !== "JoyID Passkey");
    if (evmProviders.length > 1 || (evmProviders.length >= 1 && hasCccNonJoyId)) {
      setPendingWalletAction(action);
      return null;
    }

    if (hasCccNonJoyId) {
      const derived = await deriveSecretFromCccSigner();
      return {
        secret: derived.secret,
        keyMode: "wallet",
        walletHint: derived.walletHint,
      };
    }

    const fallbackProvider: Eip1193Provider | undefined =
      evmProviders[0]?.provider ??
      (typeof window !== "undefined"
        ? (window as Window & { ethereum?: Eip1193Provider }).ethereum
        : undefined);

    if (fallbackProvider) {
      const derived = await deriveSecretFromEvmProvider(fallbackProvider);
      return {
        secret: derived.secret,
        keyMode: "wallet",
        walletHint: derived.walletHint,
      };
    }

    openCccModal();
    const msg =
      "Connect a deterministic EVM or CKB wallet (MetaMask, Rabby, OKX, UTXO Global) or switch to the Passphrase tab.";
    setError(msg);
    showToast({ status: "info", title: "Connect a wallet", description: msg });
    return null;
  };

  const executeVaultAction = async (
    action: VaultAction,
    options?: {
      chosenEvmProvider?: Eip1193Provider;
      useCcc?: boolean;
      file?: File;
    }
  ) => {
    setError(null);
    setPendingWalletAction(null);

    if (action === "download") {
      const localKeys = getAllMerchantLinkKeys();
      if (Object.keys(localKeys).length === 0) {
        const msg =
          "No zero-knowledge E2EE product keys are stored in this browser yet.";
        setError(msg);
        showToast({ status: "error", title: msg });
        return;
      }
    }

    if (action === "restore-cloud" && !vaultStatus?.vault) {
      const msg = "No encrypted cloud vault backup was found for this account.";
      setError(msg);
      showToast({ status: "error", title: msg });
      return;
    }

    const fileToImport = options?.file ?? pendingFile;
    if (action === "restore-file" && !fileToImport) {
      return;
    }

    setBusyAction(action);
    try {
      const resolved = await resolveVaultSecret(
        action,
        options?.chosenEvmProvider,
        options?.useCcc
      );
      if (!resolved) {
        // Either validation failed or wallet chooser was opened
        return;
      }

      if (action === "sync") {
        const localKeys = getAllMerchantLinkKeys();
        const envelope = await encryptMerchantKeyVault(
          resolved.secret,
          localKeys,
          {
            keyMode: resolved.keyMode,
            walletHint: resolved.walletHint,
          }
        );
        const res = await fetch("/api/settings/e2ee-vault", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(envelope),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to sync encrypted cloud vault.");
        }
        showToast({
          status: "success",
          title:
            envelope.keyCount === 0
              ? resolved.keyMode === "wallet"
                ? "Cloud vault initialized with wallet"
                : "Cloud vault initialized"
              : resolved.keyMode === "wallet"
                ? "Cloud vault synced with wallet"
                : "Cloud vault synced",
          description:
            envelope.keyCount === 0
              ? `Your zero-knowledge cloud vault is armed (${resolved.walletHint ?? "passphrase"}). Publish digital products and re-sync anytime.`
              : `Encrypted and synced ${envelope.keyCount} ${
                  envelope.keyCount === 1 ? "key" : "keys"
                } (${resolved.walletHint ?? "passphrase"}).`,
        });
        await loadVaultStatus();
      } else if (action === "restore-cloud" && vaultStatus?.vault) {
        const result = await decryptMerchantKeyVault(
          vaultStatus.vault,
          resolved.secret,
          true
        );
        refreshLocalCount();
        showToast({
          status: "success",
          title: "Cloud vault restored",
          description: `Restored ${result.restored} ${
            result.restored === 1 ? "key" : "keys"
          } into this browser.`,
        });
      } else if (action === "download") {
        const localKeys = getAllMerchantLinkKeys();
        const envelope = await encryptMerchantKeyVault(
          resolved.secret,
          localKeys,
          {
            keyMode: resolved.keyMode,
            walletHint: resolved.walletHint,
          }
        );
        downloadTextFile(
          `cartly-e2ee-vault-${new Date().toISOString().slice(0, 10)}.cartly-vault.json`,
          `${JSON.stringify(envelope, null, 2)}\n`,
          "application/json;charset=utf-8"
        );
        showToast({
          status: "success",
          title: "Encrypted vault downloaded",
          description: `Downloaded encrypted backup for ${envelope.keyCount} ${
            envelope.keyCount === 1 ? "key" : "keys"
          }.`,
        });
      } else if (action === "restore-file" && fileToImport) {
        const text = await fileToImport.text();
        const parsed = JSON.parse(text) as EncryptedKeyVaultEnvelope;
        const result = await decryptMerchantKeyVault(
          parsed,
          resolved.secret,
          true
        );
        refreshLocalCount();
        setPendingFile(null);
        showToast({
          status: "success",
          title: "Vault file imported",
          description: `Restored ${result.restored} ${
            result.restored === 1 ? "key" : "keys"
          } from ${fileToImport.name}.`,
        });
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Vault operation failed.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPendingFile(file);
    void executeVaultAction("restore-file", { file });
  };

  const isDemo = Boolean(vaultStatus?.isDemo);
  const vaultModeLabel =
    vaultStatus?.vault?.keyMode === "wallet"
      ? `Wallet-Locked${vaultStatus.vault.walletHint ? ` (${vaultStatus.vault.walletHint})` : ""}`
      : vaultStatus?.hasVault
        ? "Passphrase Cloud Vault"
        : "Local Only";

  const inner = (
    <div id="e2ee-key-vault">
      <CardHeading
        icon="digital"
        tint="teal"
        title="Zero-knowledge E2EE key vault"
        description="Sync your browser's #fragment digital product keys across any device using a deterministic wallet signature (zero passphrase) or an optional passphrase. Digital products already encrypt automatically on upload."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={vaultStatus?.hasVault ? "success" : "muted"}>
              {vaultModeLabel}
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
                : "Sign with your wallet below to sync keys across any browser."}
          </p>
        </div>
      </div>

      {localKeyCount === 0 && !error ? (
        <div className="mt-4 rounded-control border border-line bg-surface-2/50 px-4 py-2.5 text-[12.5px] leading-relaxed text-muted">
          No digital product keys in this browser yet. Digital products encrypt
          automatically on upload — no passphrase needed. Publish a digital
          product first, or restore an existing vault from another browser below.
        </div>
      ) : null}

      {error ? (
        <div className="mt-4 rounded-control bg-danger-bg px-4 py-2.5 text-[13px] font-medium text-danger">
          {error}
        </div>
      ) : null}

      <div className="mt-5 flex flex-col gap-4">
        <div className="max-w-xs">
          <MotionTabs
            tabs={[
              { id: "wallet" as const, label: "Wallet Key" },
              { id: "passphrase" as const, label: "Passphrase" },
            ]}
            value={keyMode}
            onChange={(next) => {
              setKeyMode(next);
              setPendingWalletAction(null);
              setError(null);
            }}
            ariaLabel="E2EE vault encryption method"
            variant="segment"
            fullWidth
          />
        </div>

        {keyMode === "wallet" ? (
          <p className="text-[12.5px] leading-relaxed text-muted">
            Sign a free message with your deterministic wallet (MetaMask, Rabby,
            OKX, Phantom, or UTXO Global) to derive your local AES-256-GCM vault
            key. The signature never leaves your browser — reconnect the same
            wallet on any device to restore every product key.
          </p>
        ) : (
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
        )}

        {pendingWalletAction ? (
          <div className="space-y-2 rounded-xl border border-accent/40 bg-surface-2/60 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-semibold uppercase tracking-wider text-fg">
                Choose wallet to derive vault key
              </span>
              <button
                type="button"
                onClick={() => setPendingWalletAction(null)}
                className="text-[11.5px] font-medium text-muted hover:text-fg"
              >
                Cancel
              </button>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {cccSigner && cccWallet?.name !== "JoyID Passkey" ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void executeVaultAction(pendingWalletAction, {
                      useCcc: true,
                    })
                  }
                  className="flex h-10 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-left text-[13px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2"
                >
                  <Icon name="wallet" className="size-4 shrink-0 text-accent-text" />
                  <span className="truncate">
                    {cccWallet?.name ?? "Connected CKB Wallet"}
                  </span>
                </button>
              ) : null}
              {evmProviders.map((item) => (
                <button
                  key={item.info.rdns || item.info.uuid}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void executeVaultAction(pendingWalletAction, {
                      chosenEvmProvider: item.provider,
                    })
                  }
                  className="flex h-10 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 text-left text-[13px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2"
                >
                  {item.info.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.info.icon}
                      alt=""
                      className="size-5 shrink-0 rounded-md object-contain"
                    />
                  ) : (
                    <Icon name="wallet" className="size-4 shrink-0 text-muted" />
                  )}
                  <span className="truncate">{item.info.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction !== null || isDemo}
            onClick={() => void executeVaultAction("sync")}
            className="inline-flex h-10 items-center gap-2 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {keyMode === "wallet" ? (
              <Icon name="wallet" className="size-3.5" />
            ) : null}
            {busyAction === "sync"
              ? "Encrypting & syncing…"
              : localKeyCount === 0 && !vaultStatus?.hasVault
                ? keyMode === "wallet"
                  ? "Initialize vault with wallet"
                  : "Initialize cloud vault"
                : keyMode === "wallet"
                  ? "Encrypt & sync with wallet"
                  : "Encrypt & sync cloud vault"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || !vaultStatus?.hasVault}
            onClick={() => void executeVaultAction("restore-cloud")}
            className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "restore-cloud"
              ? "Decrypting…"
              : keyMode === "wallet"
                ? "Restore with wallet"
                : "Restore from cloud vault"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null || localKeyCount === 0}
            onClick={() => void executeVaultAction("download")}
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
            onChange={handleFileSelected}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );

  if (embedded) return inner;
  return <Card className="p-5 sm:p-6">{inner}</Card>;
}
