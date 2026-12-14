"use client";

import { ccc } from "@ckb-ccc/connector-react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckoutStatusTrack } from "@/components/checkout/status-track";
import { DotMatrixLoader } from "@/components/ui/dot-matrix-loader";
import { Icon } from "@/components/ui/icons";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { CartlyLogo, Chip } from "@/components/ui/primitives";
import { applyThemeWithRectangleTransition } from "@/lib/theme-transition";
import {
  buildCheckoutTrack,
  checkoutStorageKey,
  fromServerHeartbeatStage,
  reconcileCheckoutStage,
  shouldRestorePersistedSession,
  toServerHeartbeatStage,
  type CheckoutStage,
  type PersistedCheckoutSession,
} from "@/lib/checkout/state";
import {
  parseLinkKeyFromHash,
  unlockDigitalDelivery,
} from "@/lib/crypto/browser";

export interface CheckoutProductData {
  id: string;
  slug: string;
  type: "DIGITAL" | "PHYSICAL";
  title: string;
  description: string;
  images?: string[];
  priceDisplay: string;
  asset: "CKB" | "SUSD" | "CUSD" | "RUSD";
  e2eeClientEncrypted?: boolean;
  fileName: string | null;
  fileSizeBytes: number | null;
  fileSha256: string | null;
  stockCount: number | null;
  showInventory?: boolean;
  merchantName: string;
  isDemoProduct?: boolean;
  active?: boolean;
}

interface DigitalUnlockPayload {
  preimage: string;
  wrappedFek: string;
  blobUrl: string;
  fileName: string;
  fileMimeType: string;
  fileSha256: string;
}

function makeClientKey(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function HostedCheckout({
  product,
  embedded = false,
}: {
  product: CheckoutProductData;
  embedded?: boolean;
}) {
  const storageKey = checkoutStorageKey(product.slug);

  const [stage, setStage] = useState<CheckoutStage>("shipping");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [session, setSession] = useState<PersistedCheckoutSession | null>(null);
  const [restoredFromCrash, setRestoredFromCrash] = useState(false);
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverEmail, setRecoverEmail] = useState("");
  const [recoverBusy, setRecoverBusy] = useState(false);
  const [recoverMessage, setRecoverMessage] = useState<string | null>(null);
  const [recoveredPaidReceipt, setRecoveredPaidReceipt] = useState<{
    orderId: string;
    receiptUrl: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const productImages = product.images ?? [];
  const { open: openCccModal, wallet: cccWallet } = ccc.useCcc();
  const cccSigner = ccc.useSigner();
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [cccBuyerAddress, setCccBuyerAddress] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!cccSigner) {
      setCccBuyerAddress(null);
      return;
    }
    void cccSigner
      .getRecommendedAddress()
      .then((addr) => {
        if (active) setCccBuyerAddress(addr);
      })
      .catch(() => {
        if (active) setCccBuyerAddress(null);
      });
    return () => {
      active = false;
    };
  }, [cccSigner]);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [e2eeLinkKey, setE2eeLinkKey] = useState<string | null>(null);
  const [hashChecked, setHashChecked] = useState(false);

  const e2eeLinkKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const cur = document.documentElement.getAttribute("data-theme");
    if (cur === "light" || cur === "dark") setTheme(cur);
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    applyThemeWithRectangleTransition(next, setTheme);
  };
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Shipping form state for PHYSICAL products
  const [buyerName, setBuyerName] = useState("");
  const [buyerEmail, setBuyerEmail] = useState("");
  const [line1, setLine1] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState("Indonesia");

  // Digital unlock state
  const [decryptedUrl, setDecryptedUrl] = useState<string | null>(null);
  const [decryptedFileName, setDecryptedFileName] = useState<string | null>(
    product.fileName
  );
  const [verifiedSha256, setVerifiedSha256] = useState<string | null>(null);
  const [unlockStep, setUnlockStep] = useState<
    "idle" | "revealing" | "decrypting" | "verified"
  >("idle");

  const initAttempted = useRef(false);
  const unlockStarted = useRef(false);

  const persistSession = useCallback(
    (next: PersistedCheckoutSession | null) => {
      setSession(next);
      try {
        if (next) {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } else {
          localStorage.removeItem(storageKey);
        }
      } catch {
        // ignore storage quota errors
      }
    },
    [storageKey]
  );

  const sendCheckoutHeartbeat = useCallback(
    (
      activeSession: Pick<PersistedCheckoutSession, "orderId" | "orderIdempotencyKey" | "downloadToken">,
      nextStage: CheckoutStage
    ) => {
      const serverStage = toServerHeartbeatStage(nextStage);
      if (!serverStage) return;
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (activeSession.downloadToken) {
        headers["x-download-token"] = activeSession.downloadToken;
      }
      void fetch(`/api/orders/${activeSession.orderId}/heartbeat`, {
        method: "POST",
        headers,
        keepalive: true,
        body: JSON.stringify({
          stage: serverStage,
          idempotencyKey: activeSession.orderIdempotencyKey,
        }),
      }).catch(() => {
        // best-effort heartbeat; next 1s tick retries automatically
      });
    },
    []
  );

  // Trigger browser AES-256-GCM unlock once DIGITAL payment settles
  const runDigitalUnlock = useCallback(
    async (
      unlock: DigitalUnlockPayload,
      sessionLinkKey?: string | null,
      downloadTokenOverride?: string | null
    ) => {
      if (unlockStarted.current) return;
      unlockStarted.current = true;
      setUnlockStep("revealing");

      try {
        const activeLinkKey =
          sessionLinkKey ??
          e2eeLinkKeyRef.current ??
          (typeof window !== "undefined"
            ? parseLinkKeyFromHash(window.location.hash)
            : null);

        if (product.e2eeClientEncrypted && !activeLinkKey) {
          throw new Error(
            "Missing zero-knowledge decryption key fragment (#...) in the payment link. Re-open the merchant's full link to decrypt your file."
          );
        }

        await new Promise((r) => setTimeout(r, 250));
        setUnlockStep("decrypting");

        const blobHeaders: Record<string, string> = {};
        const effectiveDownloadToken =
          downloadTokenOverride ?? session?.downloadToken;
        if (effectiveDownloadToken) {
          blobHeaders["x-download-token"] = effectiveDownloadToken;
        }
        const blobRes = await fetch(unlock.blobUrl, { headers: blobHeaders });
        if (!blobRes.ok) {
          throw new Error("Could not fetch encrypted deliverable");
        }
        const encryptedBytes = new Uint8Array(await blobRes.arrayBuffer());
        const { plaintext, sha256 } = await unlockDigitalDelivery({
          encryptedBlob: encryptedBytes,
          wrappedFek: unlock.wrappedFek,
          preimageHex: unlock.preimage,
          expectedSha256: unlock.fileSha256,
          linkKeyBase64Url: product.e2eeClientEncrypted
            ? activeLinkKey
            : undefined,
        });

        const copy = new Uint8Array(plaintext.byteLength);
        copy.set(plaintext);
        const blob = new Blob([copy.buffer], {
          type: unlock.fileMimeType || "application/octet-stream",
        });
        const url = URL.createObjectURL(blob);
        setDecryptedUrl(url);
        setDecryptedFileName(unlock.fileName);
        setVerifiedSha256(sha256);
        setUnlockStep("verified");
        setStage("paid");
      } catch (err) {
        unlockStarted.current = false;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to decrypt digital deliverable"
        );
        setStage("paid");
      }
    },
    [product.e2eeClientEncrypted]
  );

  // Create a new Fiber order with an Idempotency-Key
  const createOrder = useCallback(
    async (buyerPayload: {
      buyerName: string;
      buyerEmail: string;
      shippingAddress?: {
        line1: string;
        city: string;
        postalCode: string;
        country: string;
      };
    }) => {
      setBusy(true);
      setError(null);
      try {
        const orderIdempotencyKey = makeClientKey("ordkey");
        const paymentIdempotencyKey = makeClientKey("paykey");

        const res = await fetch(`/api/checkout/${product.slug}/orders`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": orderIdempotencyKey,
          },
          body: JSON.stringify(buyerPayload),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to create Fiber invoice");
        }

        const nextSession: PersistedCheckoutSession = {
          orderId: data.orderId,
          productSlug: product.slug,
          orderIdempotencyKey,
          paymentIdempotencyKey,
          invoiceString: data.invoiceString,
          paymentHash: data.paymentHash,
          expiresAt: data.expiresAt,
          stage: "awaiting_payment",
          e2eeLinkKey: e2eeLinkKeyRef.current ?? undefined,
          downloadToken: data.downloadToken ?? undefined,
          updatedAt: new Date().toISOString(),
        };
        persistSession(nextSession);
        setStage("awaiting_payment");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to initialize checkout"
        );
      } finally {
        setBusy(false);
      }
    },
    [persistSession, product.slug]
  );

  // Poll authoritative server state and reconcile with local browser state
  const pollOrderStatus = useCallback(
    async (activeSession: PersistedCheckoutSession) => {
      try {
        const statusHeaders: Record<string, string> = {};
        if (activeSession.downloadToken) {
          statusHeaders["x-download-token"] = activeSession.downloadToken;
        }
        const res = await fetch(`/api/orders/${activeSession.orderId}/status`, {
          cache: "no-store",
          headers: statusHeaders,
        });
        if (!res.ok) return;
        const data = await res.json();

        const reconciled = reconcileCheckoutStage(activeSession.stage, {
          status: data.status,
          paymentDetected: data.paymentDetected,
          expiresAt: data.expiresAt,
        });

        if (reconciled === "paid") {
          const updated: PersistedCheckoutSession = {
            ...activeSession,
            stage: "paid",
            explorerUrl:
              typeof data.explorerUrl === "string"
                ? data.explorerUrl
                : activeSession.explorerUrl,
            updatedAt: new Date().toISOString(),
          };
          setSession(updated);
          sendCheckoutHeartbeat(activeSession, "paid");
          try {
            localStorage.removeItem(storageKey);
          } catch {
            // ignore storage errors
          }

          if (embedded && typeof window !== "undefined") {
            window.parent.postMessage(
              {
                type: "cartly:paid",
                orderId: activeSession.orderId,
                paymentHash: activeSession.paymentHash,
                receiptUrl: data.receiptUrl,
              },
              "*"
            );
          }

          if (
            product.type === "DIGITAL" &&
            data.digitalUnlock &&
            !unlockStarted.current &&
            !decryptedUrl
          ) {
            setStage("unlocking");
            void runDigitalUnlock(
              data.digitalUnlock as DigitalUnlockPayload,
              activeSession.e2eeLinkKey,
              activeSession.downloadToken
            );
          } else if (!unlockStarted.current || decryptedUrl) {
            setStage("paid");
          }
          return;
        }

        if (reconciled !== activeSession.stage) {
          const updated: PersistedCheckoutSession = {
            ...activeSession,
            stage: reconciled,
            updatedAt: new Date().toISOString(),
          };
          persistSession(updated);
          setStage(reconciled);
        }
      } catch {
        // transient network error; retry on next poll tick
      }
    },
    [decryptedUrl, embedded, persistSession, product.type, runDigitalUnlock, sendCheckoutHeartbeat, storageKey]
  );

  // Restore saved browser checkout session + extract #k= E2EE key fragment on mount
  useEffect(() => {
    if (initAttempted.current) return;
    initAttempted.current = true;

    const hashKey =
      typeof window !== "undefined"
        ? parseLinkKeyFromHash(window.location.hash)
        : null;
    if (hashKey) {
      e2eeLinkKeyRef.current = hashKey;
      setE2eeLinkKey(hashKey);
    }

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as PersistedCheckoutSession;
        if (
          saved?.orderId &&
          saved.productSlug === product.slug &&
          shouldRestorePersistedSession(saved)
        ) {
          const effectiveKey = hashKey ?? saved.e2eeLinkKey ?? null;
          if (effectiveKey) {
            e2eeLinkKeyRef.current = effectiveKey;
            setE2eeLinkKey(effectiveKey);
            saved.e2eeLinkKey = effectiveKey;
          }
          setHashChecked(true);
          setSession(saved);
          setStage(saved.stage);
          setRestoredFromCrash(true);
          void pollOrderStatus(saved);
          return;
        }
        // Completed, expired, or failed sessions should never replay on a fresh visit
        localStorage.removeItem(storageKey);
      }
    } catch {
      // ignore malformed local storage
    }

    setHashChecked(true);
  }, [createOrder, pollOrderStatus, product.slug, product.type, storageKey]);

  // Periodic server status reconciliation while checkout is active
  useEffect(() => {
    if (
      !session ||
      stage === "shipping" ||
      stage === "unlocking" ||
      stage === "paid" ||
      stage === "expired" ||
      stage === "failed"
    ) {
      return;
    }

    const interval = setInterval(() => {
      void pollOrderStatus(session);
    }, 1500);
    return () => clearInterval(interval);
  }, [pollOrderStatus, session, stage]);

  // Live 1-second countdown timer
  useEffect(() => {
    if (
      !session ||
      stage === "unlocking" ||
      stage === "paid" ||
      stage === "expired" ||
      stage === "failed"
    ) {
      return;
    }
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [session, stage]);

  // Server-side crash-recovery heartbeat: sync active checkout state every 1s
  useEffect(() => {
    if (
      !session ||
      stage === "shipping" ||
      stage === "paid" ||
      stage === "expired" ||
      stage === "failed"
    ) {
      return;
    }

    sendCheckoutHeartbeat(session, stage);
    const heartbeat = setInterval(() => {
      sendCheckoutHeartbeat(session, stage);
    }, 1000);

    return () => clearInterval(heartbeat);
  }, [sendCheckoutHeartbeat, session, stage]);

  // Idempotent 1-click Demo Wallet payment
  const handleDemoWalletPay = async () => {
    if (!session || busy) return;
    setBusy(true);
    setError(null);

    // Smooth immediate transition to "sent"
    const sentSession: PersistedCheckoutSession = {
      ...session,
      stage: "sent",
      updatedAt: new Date().toISOString(),
    };
    persistSession(sentSession);
    setStage("sent");

    try {
      const res = await fetch("/api/demo-wallet/pay", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": session.paymentIdempotencyKey,
        },
        body: JSON.stringify({ orderId: session.orderId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Fiber payment dispatch failed");
      }

      // Smooth transition: sent -> detected
      const detectedSession: PersistedCheckoutSession = {
        ...sentSession,
        stage: "detected",
        updatedAt: new Date().toISOString(),
      };
      persistSession(detectedSession);
      setStage("detected");

      await new Promise((r) => setTimeout(r, 450));
      await pollOrderStatus(detectedSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Payment failed");
      setStage("awaiting_payment");
      persistSession({ ...session, stage: "awaiting_payment" });
    } finally {
      setBusy(false);
    }
  };

  // Connect JoyID Passkey / CKB wallet via Nervos CCC & sign Fiber authorization
  const handleCccWalletPay = async () => {
    if (!session || busy) return;
    if (!cccSigner) {
      openCccModal();
      return;
    }
    setBusy(true);
    setError(null);

    try {
      const payerAddress = await cccSigner.getRecommendedAddress();
      if (!payerAddress) {
        throw new Error("Could not read CKB address from connected wallet.");
      }
      setConnectedWallet(payerAddress);

      const authMessage = [
        "Cartly Fiber Payment Authorization",
        `Merchant: ${product.merchantName}`,
        `Product: ${product.title}`,
        `Amount: ${product.priceDisplay} ${product.asset}`,
        `Payer: ${payerAddress}`,
        `Order ID: ${session.orderId}`,
        `Payment Hash: ${session.paymentHash}`,
        `Invoice: ${session.invoiceString}`,
      ].join("\n");

      let signed: ccc.Signature;
      try {
        signed = await cccSigner.signMessage(authMessage);
      } catch {
        throw new Error("Payment authorization cancelled in wallet.");
      }

      const sentSession: PersistedCheckoutSession = {
        ...session,
        stage: "sent",
        updatedAt: new Date().toISOString(),
      };
      persistSession(sentSession);
      setStage("sent");

      const res = await fetch(`/api/checkout/${product.slug}/wallet-pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": session.paymentIdempotencyKey,
        },
        body: JSON.stringify({
          orderId: session.orderId,
          payerAddress,
          cccSignature: {
            signature: signed.signature,
            identity: signed.identity,
            signType: signed.signType,
          },
          message: authMessage,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to settle Fiber payment");
      }

      const nextStage: CheckoutStage =
        data.stage === "paid"
          ? "paid"
          : data.stage === "detected"
            ? "detected"
            : "sent";

      const updated: PersistedCheckoutSession = {
        ...sentSession,
        stage: nextStage,
        updatedAt: new Date().toISOString(),
      };
      persistSession(updated);
      setStage(nextStage);

      await new Promise((r) => setTimeout(r, 450));
      await pollOrderStatus(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet payment failed");
      setStage("awaiting_payment");
      persistSession({ ...session, stage: "awaiting_payment" });
    } finally {
      setBusy(false);
    }
  };

  // Connect supported EVM wallet (MetaMask, OKX, Rabby, Coinbase) & sign EIP-191 Fiber authorization
  const handleEvmWalletPay = async () => {
    if (!session || busy) return;
    setBusy(true);
    setError(null);

    try {
      const eth = (
        window as unknown as {
          ethereum?: {
            request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
          };
        }
      ).ethereum;

      if (!eth) {
        throw new Error(
          "No EVM browser wallet detected. Install MetaMask, OKX Wallet, Rabby, or Coinbase Wallet — or scan the Fiber QR code."
        );
      }

      const accounts = (await eth.request({
        method: "eth_requestAccounts",
      })) as string[];
      const payerAddress = accounts?.[0];
      if (!payerAddress) {
        throw new Error("No wallet account selected.");
      }
      setConnectedWallet(payerAddress);

      const authMessage = [
        "Cartly Fiber Payment Authorization",
        `Merchant: ${product.merchantName}`,
        `Product: ${product.title}`,
        `Amount: ${product.priceDisplay} ${product.asset}`,
        `Order ID: ${session.orderId}`,
        `Payment Hash: ${session.paymentHash}`,
        `Invoice: ${session.invoiceString}`,
      ].join("\n");

      let signature: string;
      try {
        signature = (await eth.request({
          method: "personal_sign",
          params: [authMessage, payerAddress],
        })) as string;
      } catch {
        throw new Error("Payment authorization cancelled in wallet.");
      }

      const sentSession: PersistedCheckoutSession = {
        ...session,
        stage: "sent",
        updatedAt: new Date().toISOString(),
      };
      persistSession(sentSession);
      setStage("sent");

      const res = await fetch(`/api/checkout/${product.slug}/wallet-pay`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": session.paymentIdempotencyKey,
        },
        body: JSON.stringify({
          orderId: session.orderId,
          payerAddress,
          signature,
          message: authMessage,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to settle Fiber payment");
      }

      const nextStage: CheckoutStage =
        data.stage === "paid"
          ? "paid"
          : data.stage === "detected"
            ? "detected"
            : "sent";

      const updated: PersistedCheckoutSession = {
        ...sentSession,
        stage: nextStage,
        updatedAt: new Date().toISOString(),
      };
      persistSession(updated);
      setStage(nextStage);
      setTimeout(() => void pollOrderStatus(updated), 450);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to complete wallet payment"
      );
      setStage("awaiting_payment");
    } finally {
      setBusy(false);
    }
  };

  const validateBuyerForm = (): Record<string, string> => {
    const errs: Record<string, string> = {};
    if (buyerName.trim().length < 2) {
      errs.buyerName = "Enter your full name (at least 2 characters).";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(buyerEmail.trim())) {
      errs.buyerEmail = "Enter a valid email address for your payment receipt.";
    }
    if (product.type === "PHYSICAL") {
      if (line1.trim().length < 5) {
        errs.line1 = "Enter a complete street address (at least 5 characters).";
      }
      if (city.trim().length < 2) {
        errs.city = "Enter your city.";
      }
      if (!/^[A-Za-z0-9\s-]{3,16}$/.test(postalCode.trim())) {
        errs.postalCode = "Enter a valid postal / ZIP code (3–16 characters).";
      }
      if (country.trim().length < 2) {
        errs.country = "Enter your country.";
      }
    }
    return errs;
  };

  const handleShippingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateBuyerForm();
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      return;
    }
    if (product.type === "PHYSICAL") {
      await createOrder({
        buyerName: buyerName.trim(),
        buyerEmail: buyerEmail.trim(),
        shippingAddress: {
          line1: line1.trim(),
          city: city.trim(),
          postalCode: postalCode.trim(),
          country: country.trim(),
        },
      });
    } else {
      await createOrder({
        buyerName: buyerName.trim(),
        buyerEmail: buyerEmail.trim(),
      });
    }
  };

  const handleResetCheckout = () => {
    unlockStarted.current = false;
    setDecryptedUrl(null);
    setVerifiedSha256(null);
    setUnlockStep("idle");
    setRestoredFromCrash(false);
    setFieldErrors({});
    persistSession(null);
    setStage("shipping");
  };

  const handleRecoverCheckout = async () => {
    const trimmed = recoverEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      setRecoverMessage("Enter the valid email address you used at checkout.");
      return;
    }
    setRecoverBusy(true);
    setRecoverMessage(null);
    setRecoveredPaidReceipt(null);
    setError(null);

    try {
      const res = await fetch(`/api/checkout/${product.slug}/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Could not look up checkout session");
      }

      if (!data.found) {
        setRecoverMessage(
          data.message ??
            "No active or recently settled checkout was found for that email."
        );
        return;
      }

      if (data.status === "PAID") {
        setRecoveredPaidReceipt({
          orderId: data.orderId,
          receiptUrl: data.receiptUrl,
        });
        return;
      }

      const recoveredStage = fromServerHeartbeatStage(data.checkoutStage);
      const restoredSession: PersistedCheckoutSession = {
        orderId: data.orderId,
        productSlug: product.slug,
        orderIdempotencyKey: data.orderIdempotencyKey,
        paymentIdempotencyKey: makeClientKey("paykey"),
        invoiceString: data.invoiceString,
        paymentHash: data.paymentHash,
        expiresAt: data.expiresAt,
        stage: recoveredStage,
        e2eeLinkKey: e2eeLinkKeyRef.current ?? undefined,
        downloadToken: data.downloadToken ?? undefined,
        updatedAt: new Date().toISOString(),
      };
      persistSession(restoredSession);
      setStage(recoveredStage);
      setRestoredFromCrash(true);
      setRecoverOpen(false);
      void pollOrderStatus(restoredSession);
    } catch (err) {
      setRecoverMessage(
        err instanceof Error ? err.message : "Failed to recover checkout"
      );
    } finally {
      setRecoverBusy(false);
    }
  };

  const copyInvoice = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(session.invoiceString);
      setCopiedInvoice(true);
      setTimeout(() => setCopiedInvoice(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const track = useMemo(
    () => buildCheckoutTrack(stage, product.type),
    [product.type, stage]
  );

  const msRemaining = session ? Date.parse(session.expiresAt) - nowMs : 0;
  const isOutOfStock =
    product.type === "PHYSICAL" &&
    product.stockCount !== null &&
    product.stockCount <= 0;
  const showStockBadge =
    product.type === "PHYSICAL" &&
    !isOutOfStock &&
    product.showInventory !== false &&
    product.stockCount !== null &&
    product.stockCount > 0;
  const missingE2eeKey = Boolean(
    product.type === "DIGITAL" &&
      product.e2eeClientEncrypted &&
      hashChecked &&
      !e2eeLinkKey
  );

  const isPaymentStage =
    stage === "awaiting_payment" ||
    stage === "sent" ||
    stage === "detected" ||
    stage === "unlocking";
  const isTwoColDesktop =
    product.active !== false &&
    !isOutOfStock &&
    !missingE2eeKey &&
    (isPaymentStage || (stage === "shipping" && productImages.length > 0));

  const productGalleryBlock =
    productImages.length > 0 ? (
      <div className="w-full">
        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[16px] border border-line bg-surface-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={productImages[activeImageIdx] ?? productImages[0]}
            alt={product.title}
            className="size-full object-cover"
          />
          {productImages.length > 1 ? (
            <span className="absolute bottom-2.5 right-2.5 rounded-full bg-black/70 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur-sm">
              {activeImageIdx + 1} / {productImages.length}
            </span>
          ) : null}
        </div>
        {productImages.length > 1 ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 pb-0.5">
            {productImages.map((url, idx) => (
              <button
                key={url}
                type="button"
                onClick={() => setActiveImageIdx(idx)}
                aria-label={`View product image ${idx + 1}`}
                className={`relative size-14 shrink-0 overflow-hidden rounded-[10px] border-2 transition-all ${
                  idx === activeImageIdx
                    ? "border-accent ring-2 ring-accent/25"
                    : "border-line opacity-70 hover:opacity-100"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`${product.title} thumbnail ${idx + 1}`}
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    ) : null;

  const statusBannersBlock = (
    <>
      {restoredFromCrash && stage !== "paid" ? (
        <div className="flex w-full items-center justify-between gap-2 rounded-[12px] bg-crypto-bg px-3.5 py-2 text-left text-[12px] text-crypto-accent">
          <span>
            Resumed your active Fiber checkout session automatically.
          </span>
          <button
            type="button"
            onClick={handleResetCheckout}
            className="shrink-0 font-semibold underline"
          >
            Start fresh
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="w-full rounded-[12px] bg-danger-bg px-4 py-3 text-left text-[13px] font-medium text-danger">
          {error}
        </div>
      ) : null}
    </>
  );

  return (
    <div className="min-h-dvh bg-bg text-fg">
      {/* Uniform Checkout Canvas — seamless background with no horizontal divider */}
      <div className="bg-bg px-4 pt-5 pb-20 text-fg sm:pt-6 sm:pb-24">
        <div
          className={`mx-auto flex flex-col items-center transition-[max-width] duration-200 ${
            isTwoColDesktop ? "max-w-[600px] lg:max-w-[1040px]" : "max-w-[600px]"
          }`}
        >
          <div className="mb-4 flex w-full justify-end">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-medium text-fg shadow-xs transition-colors hover:bg-surface-2"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="size-3.5 text-accent-text" />
              <span>{theme === "dark" ? "Light" : "Dark"}</span>
            </button>
          </div>
          {/* Two-tone High-Contrast Product + Amount Card */}
          <div className="grid w-full grid-cols-[minmax(0,1fr)_auto] overflow-hidden rounded-[20px] border border-line shadow-[0_20px_44px_-22px_rgba(0,0,0,0.28)]">
            <div className="flex min-w-0 items-center gap-3.5 bg-[#ffffff] px-4 py-4 text-[#1c1917] sm:px-5">
              <CartlyLogo className="size-10 shrink-0 rounded-[11px] shadow-sm" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-heading text-[18px] font-bold tracking-tight text-[#1c1917] sm:text-[21px]">
                    {product.title}
                  </h1>
                  <span className="rounded-full bg-[#fff7e6] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#b85d08]">
                    {product.type}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[13px] font-medium text-[#57534e]">
                  {product.merchantName}
                </p>
              </div>
            </div>

            <div className="flex flex-col items-end justify-center bg-[#181615] px-4 py-3.5 text-[#faf8f5] sm:px-6">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#b8b0a6]">
                Amount due
              </span>
              <p className="mt-0.5 font-heading text-2xl font-bold leading-none tracking-tight tabular-nums text-[#faf8f5] sm:text-[30px]">
                {product.priceDisplay}
                <span className="ml-1 text-[0.45em] font-semibold text-[#ff9900]">
                  {product.asset}
                </span>
              </p>
            </div>
          </div>

          {/* 4-Step Animated Fiber Status Track */}
          {product.active !== false && !isOutOfStock && !missingE2eeKey ? (
            <div className="mt-6 flex w-full justify-center">
              <CheckoutStatusTrack
                steps={track.steps}
                currentIndex={track.currentIndex}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Main Checkout Card */}
      <main
        className={`mx-auto -mt-12 px-4 pb-16 transition-[max-width] duration-200 ${
          isTwoColDesktop ? "max-w-[600px] lg:max-w-[1040px]" : "max-w-[600px]"
        }`}
      >
        <div className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-7">
          {product.active === false ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              {productGalleryBlock}
              <Chip tone="warn">Sales Paused</Chip>
              <div>
                <h2 className="font-heading text-xl font-semibold text-fg">
                  {product.title}
                </h2>
                <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted">
                  {product.description}
                </p>
              </div>
              <div className="w-full rounded-[14px] border border-line bg-surface-2/40 p-4 text-[13px] text-muted">
                This product is currently paused by{" "}
                <strong className="text-fg">{product.merchantName}</strong>.
                Checkout is disabled until the merchant resumes sales.
              </div>
            </div>
          ) : isOutOfStock ? (
            <div className="flex flex-col items-center gap-4 py-5 text-center">
              {productGalleryBlock}
              <Chip tone="danger">Out of Stock</Chip>
              <div>
                <h2 className="font-heading text-xl font-semibold text-fg">
                  {product.title} is sold out
                </h2>
                <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted">
                  {product.description}
                </p>
              </div>
              <div className="w-full rounded-[14px] border border-danger/30 bg-danger-bg/60 p-4 text-[13px] text-fg">
                This product is currently out of stock (0 remaining). Checkout
                is unavailable until{" "}
                <strong className="font-semibold">{product.merchantName}</strong>{" "}
                restocks.
              </div>
            </div>
          ) : missingE2eeKey ? (
            <div className="flex flex-col items-center gap-4 py-4 text-center">
              {productGalleryBlock}
              <Chip tone="warn">Zero-Knowledge Key Missing</Chip>
              <div>
                <h2 className="font-heading text-xl font-semibold text-fg">
                  Full encrypted payment link required
                </h2>
                <p className="mt-2 max-w-md text-[14px] leading-relaxed text-muted">
                  <strong className="text-fg">{product.title}</strong> is a
                  digital product encrypted by{" "}
                  <strong className="text-fg">{product.merchantName}</strong>.
                  Cartly never sees the file or holds the full decryption key.
                </p>
              </div>
              <div className="w-full rounded-[14px] border border-line bg-surface-2/40 p-4 text-[13px] text-muted">
                This link is missing its{" "}
                <code className="font-mono font-semibold text-fg">#…</code>{" "}
                key fragment. Ask{" "}
                <strong className="text-fg">{product.merchantName}</strong> for
                the complete payment link so your browser can decrypt the file
                after payment.
              </div>
            </div>
          ) : (
            <>
              {/* STAGE: BUYER DETAILS (DIGITAL: NAME+EMAIL | PHYSICAL: NAME+EMAIL+VALIDATED SHIPPING) */}
              {stage === "shipping" ? (
                <div
                  className={
                    productImages.length > 0
                      ? "grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-7"
                      : "flex flex-col gap-4"
                  }
                >
                  {productImages.length > 0 ? (
                    <div className="flex min-w-0 flex-col justify-between gap-4 lg:h-[580px] lg:overflow-y-auto lg:border-r lg:border-line lg:pr-7">
                      {productGalleryBlock}
                      {product.description ? (
                        <div className="rounded-[14px] border border-line bg-surface-2/35 p-4 text-left">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                            About this product
                          </p>
                          <p className="mt-1.5 text-[13px] leading-relaxed text-fg">
                            {product.description}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div
                    className={`flex min-w-0 flex-col justify-center gap-4 ${
                      productImages.length > 0
                        ? "lg:h-[580px] lg:overflow-y-auto"
                        : ""
                    }`}
                  >
                    {statusBannersBlock}
                    <form onSubmit={handleShippingSubmit} noValidate className="flex flex-col gap-4">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h2 className="font-heading text-lg font-semibold text-fg">
                            {product.type === "PHYSICAL"
                              ? "Shipping & receipt details"
                              : "Delivery & receipt details"}
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {showStockBadge ? (
                              <Chip
                                tone={(product.stockCount ?? 0) <= 5 ? "warn" : "muted"}
                              >
                                {(product.stockCount ?? 0) <= 5
                                  ? `Only ${product.stockCount} left in stock`
                                  : `${product.stockCount} in stock`}
                              </Chip>
                            ) : null}
                            {product.type === "DIGITAL" && product.e2eeClientEncrypted ? (
                              <Chip tone="teal">Zero-Knowledge E2EE</Chip>
                            ) : null}
                          </div>
                        </div>
                        <p className="mt-0.5 text-[13px] text-muted">
                          {product.type === "PHYSICAL"
                            ? `Enter where ${product.merchantName} should ship ${product.title} and where to send your receipt & tracking updates.`
                            : product.e2eeClientEncrypted
                              ? `End-to-end encrypted by ${product.merchantName}. Cartly never sees the file—your browser decrypts it directly after Fiber payment.`
                              : `Enter your name and email so we can send your verifiable Fiber payment receipt for ${product.title}.`}
                        </p>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                          <FloatingLabelInput
                            id="checkout-buyer-name"
                            label="Full name"
                            required
                            value={buyerName}
                            onChange={(e) => {
                              setBuyerName(e.target.value);
                              setFieldErrors((f) => ({ ...f, buyerName: "" }));
                            }}
                          />
                          {fieldErrors.buyerName ? (
                            <span className="text-[11px] text-danger">{fieldErrors.buyerName}</span>
                          ) : null}
                        </div>
                        <div className="flex flex-col gap-1">
                          <FloatingLabelInput
                            id="checkout-buyer-email"
                            label="Email for receipt"
                            type="email"
                            required
                            value={buyerEmail}
                            onChange={(e) => {
                              setBuyerEmail(e.target.value);
                              setFieldErrors((f) => ({ ...f, buyerEmail: "" }));
                            }}
                          />
                          {fieldErrors.buyerEmail ? (
                            <span className="text-[11px] text-danger">{fieldErrors.buyerEmail}</span>
                          ) : null}
                        </div>
                      </div>

                      {product.type === "PHYSICAL" ? (
                        <>
                          <div className="flex flex-col gap-1">
                            <FloatingLabelInput
                              id="checkout-line1"
                              label="Street address"
                              required
                              value={line1}
                              onChange={(e) => {
                                setLine1(e.target.value);
                                setFieldErrors((f) => ({ ...f, line1: "" }));
                              }}
                            />
                            {fieldErrors.line1 ? (
                              <span className="text-[11px] text-danger">{fieldErrors.line1}</span>
                            ) : null}
                          </div>

                          <div className="grid gap-4 sm:grid-cols-3">
                            <div className="flex flex-col gap-1">
                              <FloatingLabelInput
                                id="checkout-city"
                                label="City"
                                required
                                value={city}
                                onChange={(e) => {
                                  setCity(e.target.value);
                                  setFieldErrors((f) => ({ ...f, city: "" }));
                                }}
                              />
                              {fieldErrors.city ? (
                                <span className="text-[11px] text-danger">{fieldErrors.city}</span>
                              ) : null}
                            </div>
                            <div className="flex flex-col gap-1">
                              <FloatingLabelInput
                                id="checkout-postal"
                                label="Postal code"
                                required
                                value={postalCode}
                                onChange={(e) => {
                                  setPostalCode(e.target.value);
                                  setFieldErrors((f) => ({ ...f, postalCode: "" }));
                                }}
                              />
                              {fieldErrors.postalCode ? (
                                <span className="text-[11px] text-danger">{fieldErrors.postalCode}</span>
                              ) : null}
                            </div>
                            <div className="flex flex-col gap-1">
                              <FloatingLabelInput
                                id="checkout-country"
                                label="Country"
                                required
                                value={country}
                                onChange={(e) => {
                                  setCountry(e.target.value);
                                  setFieldErrors((f) => ({ ...f, country: "" }));
                                }}
                              />
                              {fieldErrors.country ? (
                                <span className="text-[11px] text-danger">{fieldErrors.country}</span>
                              ) : null}
                            </div>
                          </div>
                        </>
                      ) : null}

                      <button
                        type="submit"
                        disabled={busy}
                        className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
                      >
                        {busy ? "Generating Fiber invoice…" : "Continue to Fiber payment"}
                      </button>

                      <div className="mt-1 border-t border-line pt-3">
                        <button
                          type="button"
                          onClick={() => {
                            setRecoverOpen((v) => !v);
                            setRecoverMessage(null);
                            setRecoveredPaidReceipt(null);
                          }}
                          className="flex w-full items-center justify-between text-left text-[12.5px] font-medium text-muted transition-colors hover:text-fg"
                        >
                          <span>Device crashed or switched devices? Recover active checkout</span>
                          <span className="font-semibold text-accent-text">
                            {recoverOpen ? "Hide" : "Recover"}
                          </span>
                        </button>

                        {recoverOpen ? (
                          <div className="mt-3 space-y-2.5 rounded-[14px] border border-line bg-surface-2/40 p-3.5">
                            <p className="text-[12px] leading-relaxed text-muted">
                              Active checkouts sync to Cartly every second. Enter the email
                              you used earlier to resume your live Fiber invoice or view a
                              settled receipt.
                            </p>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
                              <div className="flex-1">
                                <FloatingLabelInput
                                  id="checkout-recover-email"
                                  label="Checkout email"
                                  type="email"
                                  value={recoverEmail}
                                  onChange={(e) => {
                                    setRecoverEmail(e.target.value);
                                    setRecoverMessage(null);
                                  }}
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleRecoverCheckout()}
                                disabled={recoverBusy || !recoverEmail.trim()}
                                className="inline-flex h-[46px] shrink-0 items-center justify-center rounded-xl border border-line bg-surface px-4 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
                              >
                                {recoverBusy ? "Checking…" : "Recover"}
                              </button>
                            </div>

                            {recoverMessage ? (
                              <p className="text-[12px] text-warn">{recoverMessage}</p>
                            ) : null}

                            {recoveredPaidReceipt ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success-bg px-3 py-2 text-[12px] text-success">
                                <span>
                                  Your payment already settled ({recoveredPaidReceipt.orderId.slice(0, 12)}…).
                                </span>
                                <Link
                                  href={recoveredPaidReceipt.receiptUrl}
                                  className="font-semibold underline"
                                >
                                  View Receipt
                                </Link>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </form>
                  </div>
                </div>
              ) : null}

              {/* STAGE: AWAITING PAYMENT / SENT / DETECTED / UNLOCKING — 2 equal columns on desktop */}
              {isPaymentStage && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:gap-7">
                  {/* LEFT COLUMN: Product Gallery, Session/Error Alerts & Fiber Amount Hero */}
                  <div className="flex min-w-0 flex-col items-center justify-between gap-4 text-center lg:h-[600px] lg:overflow-y-auto lg:border-r lg:border-line lg:pr-7">
                    {productGalleryBlock ? (
                      productGalleryBlock
                    ) : (
                      <div className="w-full rounded-[16px] border border-line bg-surface-2/35 p-5 text-left">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                          {product.merchantName}
                        </p>
                        <h2 className="mt-1 font-heading text-xl font-semibold text-fg">
                          {product.title}
                        </h2>
                        {product.description ? (
                          <p className="mt-2 text-[13px] leading-relaxed text-muted">
                            {product.description}
                          </p>
                        ) : null}
                      </div>
                    )}

                    <div className="flex w-full flex-col gap-3">
                      {statusBannersBlock}
                    </div>

                    {/* Single-chain Fiber PayHero */}
                    <div className="my-auto flex flex-col items-center gap-2 py-2">
                      <span className="font-heading text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                        Send exact amount on Nervos Fiber
                      </span>
                      <p className="font-heading text-4xl font-bold tracking-tight tabular-nums text-fg sm:text-5xl">
                        {product.priceDisplay}{" "}
                        <span className="text-[0.45em] font-semibold text-muted">
                          {product.asset}
                        </span>
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <div className="inline-flex items-center rounded-full border border-line bg-surface-2/60 px-3.5 py-1 text-[12px] font-semibold text-fg">
                          {product.asset} on Nervos Fiber Network
                        </div>
                        {product.asset === "SUSD" ? (
                          <a
                            href="https://susd.truthixify.dev/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded-full border border-accent/40 bg-accent-container px-3 py-1 text-[11.5px] font-semibold text-accent-text hover:underline"
                          >
                            Need testnet SUSD? Open Faucet
                          </a>
                        ) : product.asset === "CUSD" ? (
                          <a
                            href="/faucet"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded-full border border-accent/40 bg-accent-container px-3 py-1 text-[11.5px] font-semibold text-accent-text hover:underline"
                          >
                            Need testnet CUSD? Open Faucet
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* RIGHT COLUMN: Zero-Knowledge E2EE, Invoice QR, Wallet Pay Actions & Countdown */}
                  <div className="flex min-w-0 flex-col items-center justify-center gap-4 text-center lg:h-[600px] lg:overflow-y-auto">
                    {product.type === "DIGITAL" && product.fileSha256 ? (
                      <div className="w-full rounded-[12px] bg-crypto-bg px-3.5 py-2.5 text-left text-[12px] text-crypto-accent">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold">
                            {product.e2eeClientEncrypted
                              ? `Zero-Knowledge E2EE: ${product.fileName}`
                              : `Atomic Pay-to-Decrypt: ${product.fileName}`}
                          </p>
                          {product.e2eeClientEncrypted ? (
                            <span className="rounded-full bg-surface/60 px-2 py-0.5 text-[10px] font-semibold">
                              Unreadable to Cartly
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate font-mono opacity-85">
                          SHA-256: {product.fileSha256}
                        </p>
                      </div>
                    ) : null}

                    {/* Active Processing Transition Banner */}
                    {stage !== "awaiting_payment" ? (
                      <div className="w-full rounded-[16px] border border-line bg-surface-2/40 p-5 text-left">
                        <div className="flex items-center gap-3">
                          <DotMatrixLoader size={20} className="text-accent" />
                          <p className="font-heading text-[15px] font-semibold text-fg">
                            {stage === "sent"
                              ? "Payment sent to Fiber Network…"
                              : stage === "detected"
                                ? "Payment detected on Fiber channel…"
                                : product.type === "DIGITAL"
                                  ? unlockStep === "decrypting"
                                    ? product.e2eeClientEncrypted
                                      ? "Combining link key + Fiber preimage & decrypting locally…"
                                      : "Unwrapping FEK & decrypting file in-browser…"
                                    : "HTLC preimage revealed — unlocking file…"
                                  : "Settling order & updating sales dashboard…"}
                          </p>
                        </div>
                        <p className="mt-1.5 text-[13px] text-muted">
                          Safe to refresh or close — your checkout state is synced
                          both locally and on the server.
                        </p>
                      </div>
                    ) : session ? (
                      <>
                        {/* Scannable Fiber Invoice QR */}
                        <div className="rounded-[18px] border border-line bg-white p-3.5 shadow-sm">
                          <QRCodeSVG
                            value={session.invoiceString}
                            size={172}
                            level="M"
                          />
                        </div>

                        {/* Copyable Invoice String */}
                        <div className="flex w-full items-center gap-2 rounded-control border border-line bg-surface-2/40 px-3 py-2">
                          <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">
                            {session.invoiceString}
                          </code>
                          <button
                            type="button"
                            onClick={copyInvoice}
                            className="shrink-0 rounded-md bg-surface px-2.5 py-1 text-[12px] font-semibold text-fg ring-1 ring-line hover:text-accent-text"
                          >
                            {copiedInvoice ? "Copied" : "Copy"}
                          </button>
                        </div>

                        {product.isDemoProduct ? (
                          /* Demo Store ONLY: 1-Click Demo Wallet CTA */
                          <button
                            type="button"
                            onClick={handleDemoWalletPay}
                            disabled={busy}
                            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-50"
                          >
                            <Icon name="wallet" className="size-4" />
                            Pay {product.priceDisplay} {product.asset} with Demo Wallet
                          </button>
                        ) : (
                          /* Live Merchant Checkout: JoyID Passkey / CKB Wallet (CCC) + EVM Wallet + Native Fiber QR */
                          <div className="flex w-full flex-col gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCccWalletPay()}
                              disabled={busy}
                              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-50"
                            >
                              <Icon name="wallet" className="size-4" />
                              {busy
                                ? "Authorizing in Wallet…"
                                : cccSigner && cccBuyerAddress
                                  ? `Pay with ${cccWallet?.name ?? "CKB Wallet"} (${cccBuyerAddress.slice(0, 8)}…${cccBuyerAddress.slice(-5)})`
                                  : "Connect JoyID / CKB Wallet & Pay"}
                            </button>

                            {cccSigner && cccBuyerAddress ? (
                              <button
                                type="button"
                                onClick={() => openCccModal()}
                                disabled={busy}
                                className="text-center text-[12px] font-medium text-accent-text hover:underline"
                              >
                                Switch CKB / JoyID wallet
                              </button>
                            ) : null}

                            <button
                              type="button"
                              onClick={() => void handleEvmWalletPay()}
                              disabled={busy}
                              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
                            >
                              {connectedWallet && /^0x/i.test(connectedWallet)
                                ? `Pay with MetaMask / EVM (${connectedWallet.slice(0, 6)}…${connectedWallet.slice(-4)})`
                                : "Pay with MetaMask / EVM Wallet"}
                            </button>

                            <p className="text-[11.5px] text-muted">
                              Supports <strong>JoyID Passkey</strong> &amp; CKB wallets via Nervos CCC, MetaMask/EVM wallets, or scan the QR with a native Fiber wallet.
                            </p>
                          </div>
                        )}

                        <p className="text-[12px] text-muted tabular-nums">
                          Invoice expires in{" "}
                          <strong className="text-fg">
                            {formatCountdown(msRemaining)}
                          </strong>{" "}
                          | Idempotent retry protection active
                        </p>
                      </>
                    ) : (
                      <p className="py-8 text-[13px] text-muted">
                        Creating Fiber invoice…
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* STAGE: PAID (PORTED STACKED RESULT) */}
              {stage === "paid" && session ? (
                <div className="flex flex-col items-center gap-5 text-center">
                  <span className="grid size-14 place-items-center rounded-full bg-success-bg text-success">
                    <Icon name="check" className="size-7 stroke-[2.4]" />
                  </span>

                  <div>
                    <h2 className="font-heading text-2xl font-semibold tracking-tight text-fg">
                      Payment settled on Fiber
                    </h2>
                    <p className="mt-1 text-[14px] text-muted">
                      {product.type === "DIGITAL"
                        ? product.e2eeClientEncrypted
                          ? "End-to-end decrypted in your browser via your link key + Fiber HTLC preimage. Cartly never saw this file."
                          : "HTLC preimage revealed and file decrypted cleanly in your browser."
                        : `Order confirmed. Shipping details have been sent to ${product.merchantName}.`}
                    </p>
                  </div>

                  {product.type === "DIGITAL" && decryptedUrl ? (
                    <div className="flex w-full flex-col gap-3 rounded-[16px] border border-line bg-crypto-bg p-4 text-left">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-crypto-accent">
                          {product.e2eeClientEncrypted
                            ? "Zero-Knowledge E2EE Verified"
                            : "Cryptographic Integrity Verified"}
                        </span>
                        <Chip tone="success">SHA-256 Match</Chip>
                      </div>
                      <p className="truncate font-mono text-[11px] text-crypto-accent/90">
                        {verifiedSha256}
                      </p>
                      <a
                        href={decryptedUrl}
                        download={decryptedFileName ?? "deliverable"}
                        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-control bg-accent px-4 text-[14px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
                      >
                        <Icon name="digital" className="size-4" />
                        Download {decryptedFileName ?? "decrypted file"}
                      </a>
                    </div>
                  ) : null}

                  <dl className="w-full divide-y divide-line rounded-[14px] border border-line bg-surface-2/30 px-4 text-left text-[13px]">
                    <div className="flex justify-between py-2.5">
                      <dt className="text-muted">Order ID</dt>
                      <dd className="font-mono font-medium text-fg">
                        {session.orderId}
                      </dd>
                    </div>
                    <div className="flex justify-between py-2.5">
                      <dt className="text-muted">Paid</dt>
                      <dd className="font-semibold tabular-nums text-fg">
                        {product.priceDisplay} {product.asset}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-muted">On-chain proof</dt>
                      <dd>
                        <a
                          href={session.explorerUrl ?? "https://pudge.explorer.nervos.org"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                        >
                          View on Nervos Explorer
                        </a>
                      </dd>
                    </div>
                  </dl>

                  <div className="flex w-full flex-col gap-2.5 sm:flex-row">
                    <Link
                      href={`/receipt/${session.orderId}`}
                      className="inline-flex h-11 flex-1 items-center justify-center rounded-control border border-line bg-surface px-4 text-[14px] font-semibold text-fg transition-colors hover:bg-surface-2"
                    >
                      View Verifiable Receipt
                    </Link>
                    <button
                      type="button"
                      onClick={handleResetCheckout}
                      className="inline-flex h-11 items-center justify-center rounded-control bg-surface-2 px-4 text-[14px] font-medium text-muted hover:text-fg"
                    >
                      Buy again
                    </button>
                  </div>
                </div>
              ) : null}

              {/* STAGE: EXPIRED OR FAILED */}
              {(stage === "expired" || stage === "failed") && (
                <div className="flex flex-col items-center gap-4 py-4 text-center">
                  <span className="grid size-12 place-items-center rounded-full bg-warn-bg text-warn">
                    <Icon name="alert" className="size-6" />
                  </span>
                  <div>
                    <h2 className="font-heading text-xl font-semibold text-fg">
                      {stage === "expired" ? "Invoice expired" : "Payment failed"}
                    </h2>
                    <p className="mt-1 text-[13px] text-muted">
                      Generate a fresh Fiber invoice to continue safely with no
                      duplicate charges.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetCheckout}
                    className="inline-flex h-10 items-center justify-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover"
                  >
                    Refresh Fiber invoice
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        <p className="mt-5 text-center text-[12px] text-muted">
          Non-custodial checkout powered by{" "}
          <strong className="text-fg">Cartly</strong> on Nervos Fiber Network
        </p>
      </main>
    </div>
  );
}
