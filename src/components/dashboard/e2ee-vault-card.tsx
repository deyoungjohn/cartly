"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useToast } from "@/components/providers/toast-provider";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import { Card, CardHeading, Chip } from "@/components/ui/primitives";
import {
  backfillProductKeyCommitments,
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
  isWalletRegistered?: boolean;
  registeredWalletAddress?: string | null;
  hasVault: boolean;
  keyCount: number;
  updatedAt: string | null;
  vault: EncryptedKeyVaultEnvelope | null;
}

type VaultAction = "sync" | "restore-cloud" | "download" | "restore-file";

const WALLET_SIGN_TIMEOUT_MS = 45_000;

function normalizeAddr(addr: string): string {
  const trimmed = addr.trim();
  return /^0x[0-9a-fA-F]+$/.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

function utf8ToHex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let hex = "0x";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function withWalletTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error(
          `${label} timed out. Open your wallet extension to approve or cancel, then try again.`
        )
      );
    }, WALLET_SIGN_TIMEOUT_MS);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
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
  const attemptIdRef = useRef(0);
  const backdropMouseDownRef = useRef(false);

  const isWalletRegistered = Boolean(
    vaultStatus?.isWalletRegistered && vaultStatus?.registeredWalletAddress
  );
  const registeredWalletAddress = vaultStatus?.registeredWalletAddress ?? null;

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
        if (data.isWalletRegistered && data.registeredWalletAddress) {
          setKeyMode("wallet");
        } else if (data.vault?.keyMode === "passphrase") {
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

  const cancelPendingOperation = () => {
    attemptIdRef.current += 1;
    setBusyAction(null);
    setPendingWalletAction(null);
    setError("Wallet request cancelled.");
  };

  const assertMatchesRegistrationWallet = (address: string) => {
    if (!isWalletRegistered || !registeredWalletAddress) return;
    if (normalizeAddr(address) !== normalizeAddr(registeredWalletAddress)) {
      throw new Error(
        `Wrong wallet selected (${formatWalletHint(address)}). This store was registered with ${formatWalletHint(registeredWalletAddress)} — switch to your registration wallet and try again.`
      );
    }
  };

  const deriveSecretFromEvmProvider = async (
    provider: Eip1193Provider
  ): Promise<{ secret: string; walletHint: string; signerAddress: string }> => {
    const accounts = (await withWalletTimeout(
      provider.request({ method: "eth_requestAccounts" }),
      "Wallet connection"
    )) as string[];
    const address = accounts?.[0];
    if (!address) {
      throw new Error("No wallet account selected.");
    }
    assertMatchesRegistrationWallet(address);

    const message = buildWalletVaultDerivationMessage(address);
    const hexMessage = utf8ToHex(message);
    let signature: string;
    try {
      signature = (await withWalletTimeout(
        provider.request({
          method: "personal_sign",
          params: [hexMessage, address],
        }),
        "Wallet signature"
      )) as string;
    } catch (err) {
      if (err instanceof Error && err.message.includes("timed out")) {
        throw err;
      }
      throw new Error("Wallet signature cancelled.");
    }
    const secret = await deriveWalletVaultSecret(signature);
    return {
      secret,
      walletHint: formatWalletHint(address),
      signerAddress: address,
    };
  };

  const deriveSecretFromCccSigner = async (): Promise<{
    secret: string;
    walletHint: string;
    signerAddress: string;
  }> => {
    if (!cccSigner) {
      openCccModal();
      throw new Error(
        "Connect a deterministic CKB or EVM wallet first, then try again."
      );
    }
    const address = await withWalletTimeout(
      cccSigner.getRecommendedAddress(),
      "Wallet address lookup"
    );
    assertMatchesRegistrationWallet(address);

    const message = buildWalletVaultDerivationMessage(address);
    let signed: ccc.Signature;
    try {
      signed = await withWalletTimeout(
        cccSigner.signMessage(message),
        "Wallet signature"
      );
    } catch (err) {
      if (err instanceof Error && err.message.includes("timed out")) {
        throw err;
      }
      throw new Error("Wallet signature cancelled.");
    }
    if (signed.signType === "JoyId") {
      throw new Error(
        "JoyID Passkeys generate a unique WebAuthn signature each time and cannot derive a repeatable decryption key. Use an EVM / CKB wallet (MetaMask, Rabby, OKX, UTXO Global) or the Passphrase tab."
      );
    }
    const secret = await deriveWalletVaultSecret(signed.signature);
    return {
      secret,
      walletHint: formatWalletHint(address),
      signerAddress: address,
    };
  };

  const hasCccNonJoyId = Boolean(
    cccSigner && !cccWallet?.name?.toLowerCase().includes("joyid")
  );

  const resolveVaultSecret = async (
    action: VaultAction,
    chosenEvmProvider?: Eip1193Provider,
    useCcc?: boolean
  ): Promise<{
    secret: string;
    keyMode: VaultKeyMode;
    walletHint?: string;
    signerAddress?: string;
  } | null> => {
    const effectiveMode: VaultKeyMode = isWalletRegistered ? "wallet" : keyMode;

    if (effectiveMode === "passphrase") {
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
        signerAddress: derived.signerAddress,
      };
    }

    if (chosenEvmProvider) {
      const derived = await deriveSecretFromEvmProvider(chosenEvmProvider);
      return {
        secret: derived.secret,
        keyMode: "wallet",
        walletHint: derived.walletHint,
        signerAddress: derived.signerAddress,
      };
    }

    // Open the centered Wallet Chooser modal when multiple wallets are available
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
        signerAddress: derived.signerAddress,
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
        signerAddress: derived.signerAddress,
      };
    }

    openCccModal();
    const msg =
      "Connect a deterministic EVM or CKB wallet (MetaMask, Rabby, OKX, UTXO Global) or switch to Passphrase mode.";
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

    if (
      action === "sync" &&
      Object.keys(getAllMerchantLinkKeys()).length === 0 &&
      (vaultStatus?.keyCount ?? 0) > 0
    ) {
      const msg = `This browser has 0 local keys, while your cloud vault has ${vaultStatus?.keyCount} backed-up ${vaultStatus?.keyCount === 1 ? "key" : "keys"}. Click "${keyMode === "wallet" ? "Restore with wallet" : "Restore from cloud vault"}" first so you don't overwrite your backup.`;
      setError(msg);
      showToast({ status: "info", title: "Restore your vault first", description: msg });
      return;
    }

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

    const attemptId = ++attemptIdRef.current;
    setBusyAction(action);
    try {
      const resolved = await resolveVaultSecret(
        action,
        options?.chosenEvmProvider,
        options?.useCcc
      );
      if (attemptId !== attemptIdRef.current) return;
      if (!resolved) {
        return;
      }

      if (action === "sync") {
        const localKeys = getAllMerchantLinkKeys();
        let mergedKeys: Record<string, string> = { ...localKeys };

        // Non-destructive sync: if a non-empty cloud vault already exists and decrypts
        // with this same secret, merge cloud keys + local keys so syncing from a second
        // browser never drops keys created on another device.
        if (vaultStatus?.vault && (vaultStatus.vault.keyCount ?? 0) > 0) {
          try {
            const existing = await decryptMerchantKeyVault(
              vaultStatus.vault,
              resolved.secret,
              true
            );
            mergedKeys = { ...existing.keys, ...localKeys };
            refreshLocalCount();
            void backfillProductKeyCommitments(mergedKeys);
          } catch {
            // Different passphrase/wallet rotation: only proceed if this browser has local keys.
            if (Object.keys(localKeys).length === 0) {
              throw new Error(
                "Could not decrypt your existing cloud vault with this wallet/passphrase. Refusing to overwrite it with 0 local keys."
              );
            }
          }
        }

        const envelope = await encryptMerchantKeyVault(
          resolved.secret,
          mergedKeys,
          {
            keyMode: resolved.keyMode,
            walletHint: resolved.walletHint,
          }
        );
        if (attemptId !== attemptIdRef.current) return;
        const res = await fetch("/api/settings/e2ee-vault", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...envelope,
            ...(resolved.signerAddress
              ? { signerAddress: resolved.signerAddress }
              : {}),
          }),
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
        if (attemptId !== attemptIdRef.current) return;
        refreshLocalCount();
        void backfillProductKeyCommitments(result.keys);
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
        if (attemptId !== attemptIdRef.current) return;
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
        if (attemptId !== attemptIdRef.current) return;
        refreshLocalCount();
        void backfillProductKeyCommitments(result.keys);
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
      if (attemptId !== attemptIdRef.current) return;
      const msg =
        err instanceof Error ? err.message : "Vault operation failed.";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      if (attemptId === attemptIdRef.current) {
        setBusyAction(null);
      }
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
                : "Initialize with your wallet below to sync keys across any browser."}
          </p>
        </div>
      </div>

      {isWalletRegistered && registeredWalletAddress ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-control border border-accent/35 bg-accent-container/45 px-4 py-2.5 text-[12.5px] text-fg">
          <span>
            This store was registered with wallet{" "}
            <strong className="font-mono font-semibold">
              {formatWalletHint(registeredWalletAddress)}
            </strong>
            . Vault initialization and sync are locked to that same wallet.
          </span>
        </div>
      ) : null}

      {localKeyCount === 0 && !vaultStatus?.hasVault && !error ? (
        <div className="mt-4 rounded-control border border-line bg-surface-2/50 px-4 py-2.5 text-[12.5px] leading-relaxed text-muted">
          No digital product keys in this browser yet. Digital products encrypt
          automatically on upload — no passphrase needed. You can initialize
          your wallet-locked cloud vault now or restore an existing backup
          below.
        </div>
      ) : null}

      {error ? (
        <div className="mt-4 rounded-control bg-danger-bg px-4 py-2.5 text-[13px] font-medium text-danger">
          {error}
        </div>
      ) : null}

      <div className="mt-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-semibold uppercase tracking-wider text-muted">
            Vault unlock method
          </span>
          <div
            role="radiogroup"
            aria-label="E2EE vault encryption method"
            className="inline-flex w-full max-w-xs items-center rounded-xl border border-line bg-surface-2/80 p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={keyMode === "wallet"}
              onClick={() => {
                setKeyMode("wallet");
                setPendingWalletAction(null);
                setError(null);
              }}
              className={`flex-1 cursor-pointer rounded-[9px] px-3.5 py-2 text-[13px] font-semibold transition-all duration-200 ${
                keyMode === "wallet"
                  ? "border border-line bg-surface text-fg shadow-xs"
                  : "border border-transparent text-muted hover:text-fg"
              }`}
            >
              Wallet Key
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={keyMode === "passphrase"}
              disabled={isWalletRegistered}
              title={
                isWalletRegistered
                  ? "Wallet-registered stores use their registration wallet for vault encryption."
                  : undefined
              }
              onClick={() => {
                if (isWalletRegistered) return;
                setKeyMode("passphrase");
                setPendingWalletAction(null);
                setError(null);
              }}
              className={`flex-1 rounded-[9px] px-3.5 py-2 text-[13px] font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
                keyMode === "passphrase"
                  ? "border border-line bg-surface text-fg shadow-xs"
                  : "cursor-pointer border border-transparent text-muted hover:text-fg"
              }`}
            >
              Passphrase
            </button>
          </div>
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

        <div className="flex flex-wrap items-center gap-2.5">
          {localKeyCount === 0 && (vaultStatus?.keyCount ?? 0) > 0 ? (
            <>
              <button
                type="button"
                disabled={busyAction !== null || !vaultStatus?.hasVault}
                onClick={() => void executeVaultAction("restore-cloud")}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {keyMode === "wallet" ? (
                  <Icon name="wallet" className="size-3.5" />
                ) : null}
                {busyAction === "restore-cloud"
                  ? "Decrypting…"
                  : keyMode === "wallet"
                    ? "Restore with wallet"
                    : "Restore from cloud vault"}
              </button>

              <button
                type="button"
                disabled
                title="Restore your backed-up keys into this browser first before syncing."
                className="inline-flex h-10 cursor-not-allowed items-center gap-2 rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-muted opacity-50"
              >
                {keyMode === "wallet"
                  ? "Encrypt & sync with wallet"
                  : "Encrypt & sync cloud vault"}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAction !== null || isDemo}
                onClick={() => void executeVaultAction("sync")}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {keyMode === "wallet" ? (
                  <Icon name="wallet" className="size-3.5" />
                ) : null}
                {busyAction === "sync"
                  ? "Waiting for wallet…"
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
                title={
                  !vaultStatus?.hasVault
                    ? "Initialize or sync a cloud vault first before restoring."
                    : undefined
                }
                onClick={() => void executeVaultAction("restore-cloud")}
                className="inline-flex h-10 cursor-pointer items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busyAction === "restore-cloud"
                  ? "Decrypting…"
                  : keyMode === "wallet"
                    ? "Restore with wallet"
                    : "Restore from cloud vault"}
              </button>
            </>
          )}

          {busyAction !== null ? (
            <button
              type="button"
              onClick={cancelPendingOperation}
              className="inline-flex h-10 cursor-pointer items-center rounded-control border border-danger/40 bg-danger-bg px-3.5 text-[13px] font-semibold text-danger hover:opacity-90"
            >
              Cancel request
            </button>
          ) : null}

          <button
            type="button"
            disabled={busyAction !== null || localKeyCount === 0}
            title={
              localKeyCount === 0
                ? "Publish a digital product first to download a local key backup."
                : undefined
            }
            onClick={() => void executeVaultAction("download")}
            className="inline-flex h-10 cursor-pointer items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyAction === "download"
              ? "Preparing file…"
              : "Download encrypted vault file"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-10 cursor-pointer items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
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

      {/* Modal Wallet Picker (portaled to document.body to escape FolderTabs transform/overflow clipping) */}
      {pendingWalletAction && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="vault-wallet-modal-title"
              className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
              onMouseDown={(e) => {
                backdropMouseDownRef.current = e.target === e.currentTarget;
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget && backdropMouseDownRef.current) {
                  setPendingWalletAction(null);
                }
                backdropMouseDownRef.current = false;
              }}
            >
              <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-card border border-line bg-surface p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="vault-wallet-modal-title"
                  className="font-heading text-lg font-semibold text-fg"
                >
                  Choose wallet to derive vault key
                </h3>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                  {isWalletRegistered && registeredWalletAddress
                    ? `Sign with your registration wallet (${formatWalletHint(registeredWalletAddress)}).`
                    : "Pick a deterministic wallet to sign a free off-chain message."}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close wallet picker"
                onClick={() => setPendingWalletAction(null)}
                className="grid size-8 shrink-0 place-items-center rounded-lg border border-line text-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <Icon name="close" className="size-4" />
              </button>
            </div>

            <div className="mt-4 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
              {hasCccNonJoyId ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() =>
                    void executeVaultAction(pendingWalletAction, {
                      useCcc: true,
                    })
                  }
                  className="flex h-11 w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface-2/40 px-3.5 text-left text-[13.5px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2"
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
                  className="flex h-11 w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface-2/40 px-3.5 text-left text-[13.5px] font-medium text-fg transition-colors hover:border-accent/60 hover:bg-surface-2"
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

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  setPendingWalletAction(null);
                  openCccModal();
                }}
                className="flex h-11 w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line bg-surface px-3.5 text-left text-[13px] font-medium text-muted transition-colors hover:border-accent/60 hover:text-fg"
              >
                <Icon name="wallet" className="size-4 shrink-0" />
                <span className="truncate">Connect another CKB / EVM wallet</span>
              </button>
            </div>
          </div>
        </div>,
            document.body
          )
        : null}
    </div>
  );

  if (embedded) return inner;
  return <Card className="p-5 sm:p-6">{inner}</Card>;
}
