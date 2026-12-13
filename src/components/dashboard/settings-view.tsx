"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { E2eeVaultCard } from "@/components/dashboard/e2ee-vault-card";
import { PageHeader } from "@/components/dashboard/page-header";
import { useDashboardSession } from "@/components/dashboard/sidebar";
import { useToast } from "@/components/providers/toast-provider";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Icon } from "@/components/ui/icons";
import {
  MorphingTabs,
  type MorphingTabsItem,
} from "@/components/ui/morphing-tabs";
import { CardHeading, Chip } from "@/components/ui/primitives";

interface NodeHealth {
  configured: boolean;
  online: boolean;
  nodeId?: string;
  version?: string;
  channelCount?: number;
  error?: string;
}

interface FiberHealthResponse {
  currency: string;
  merchantNode: NodeHealth;
  demoBuyerNode: NodeHealth;
}

interface EmailLogRow {
  id: string;
  orderId: string | null;
  toEmail: string;
  subject: string;
  template: string;
  status: string;
  providerId: string | null;
  error: string | null;
  createdAt: string;
}

type SettingsTabId =
  | "store-profile"
  | "e2ee-key-vault"
  | "web-notifications"
  | "fiber-status"
  | "email-delivery-log";

const VALID_TABS: ReadonlySet<string> = new Set<SettingsTabId>([
  "store-profile",
  "e2ee-key-vault",
  "web-notifications",
  "fiber-status",
  "email-delivery-log",
]);

function formatFiberNetworkLabel(currency?: string): string {
  switch (currency) {
    case "Fibb":
      return "Fiber Mainnet";
    case "Fibt":
      return "Fiber Testnet (Pudge)";
    case "Fibd":
      return "Fiber Devnet";
    default:
      return "Fiber Testnet (Pudge)";
  }
}

export function SettingsView() {
  const { showToast } = useToast();
  const dashboardSession = useDashboardSession();
  const [activeTab, setActiveTab] = useState<SettingsTabId>("store-profile");
  const [name, setName] = useState("Nusantara Studio");
  const [email, setEmail] = useState("");
  const [notifyOnSale, setNotifyOnSale] = useState(true);
  const [webNotifySales, setWebNotifySales] = useState(true);
  const [webNotifyShipments, setWebNotifyShipments] = useState(true);
  const [webNotifyStock, setWebNotifyStock] = useState(true);
  const [webNotifyAccount, setWebNotifyAccount] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [walletAddress, setWalletAddress] = useState("");
  const [authWalletAddress, setAuthWalletAddress] = useState<string | null>(null);
  const [isWalletRegistered, setIsWalletRegistered] = useState(false);
  const [customFnnRpcUrl, setCustomFnnRpcUrl] = useState("");
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [emailFrom, setEmailFrom] = useState(
    "Cartly <receipts@cartly.incepture.dev>"
  );
  const [emailLogs, setEmailLogs] = useState<EmailLogRow[]>([]);
  const [health, setHealth] = useState<FiberHealthResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync active tab with URL hash so sidebar search deep-links jump directly to the right tab
  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (VALID_TABS.has(hash)) {
        setActiveTab(hash as SettingsTabId);
      }
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const handleTabChange = useCallback((next: SettingsTabId) => {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#${next}`);
    }
  }, []);

  useEffect(() => {
    const loadAll = async () => {
      try {
        const [settingsRes, healthRes] = await Promise.all([
          fetch("/api/settings"),
          fetch("/api/fiber/health"),
        ]);
        if (settingsRes.ok) {
          const s = await settingsRes.json();
          if (s.merchant) {
            setName(s.merchant.name ?? "Nusantara Studio");
            setEmail(s.merchant.email ?? "");
            setNotifyOnSale(s.merchant.notifyOnSale !== false);
            setWebNotifySales(s.merchant.webNotifySales !== false);
            setWebNotifyShipments(s.merchant.webNotifyShipments !== false);
            setWebNotifyStock(s.merchant.webNotifyStock !== false);
            setWebNotifyAccount(s.merchant.webNotifyAccount !== false);
            setWalletAddress(s.merchant.walletAddress ?? "");
            setAuthWalletAddress(s.merchant.authWalletAddress ?? null);
            setIsWalletRegistered(Boolean(s.merchant.isWalletRegistered));
            setCustomFnnRpcUrl(s.merchant.customFnnRpcUrl ?? "");
          }
          setEmailLogs(s.emailLogs ?? []);
          if (s.emailProvider) {
            setEmailConfigured(Boolean(s.emailProvider.configured));
            setEmailFrom(
              s.emailProvider.fromAddress ??
                "Cartly <receipts@cartly.incepture.dev>"
            );
          }
        }
        if (healthRes.ok) {
          setHealth(await healthRes.json());
        }
      } catch {
        // non-fatal offline load
      }
    };
    void loadAll();
  }, []);

  const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const usingCustomFnn = customFnnRpcUrl.trim().startsWith("https://");

  const handleSaveWebPrefs = useCallback(async () => {
    setSavingPrefs(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          webNotifySales,
          webNotifyShipments,
          webNotifyStock,
          webNotifyAccount,
        }),
      });
      const data = await res.json();
      if (!res.ok)
        throw new Error(data.error || "Failed to save notification preferences");
      showToast({
        status: "success",
        title: "Web notification preferences saved.",
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to save notification preferences";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setSavingPrefs(false);
    }
  }, [
    showToast,
    webNotifyAccount,
    webNotifySales,
    webNotifyShipments,
    webNotifyStock,
  ]);

  const handleSave = useCallback(async () => {
    if (name.trim().length < 2) {
      const msg = "Business name must be at least 2 characters.";
      setError(msg);
      showToast({ status: "error", title: msg });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          notifyOnSale: hasValidEmail ? notifyOnSale : false,
          walletAddress: walletAddress.trim(),
          customFnnRpcUrl: customFnnRpcUrl.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      if (data.merchant) {
        setAuthWalletAddress(data.merchant.authWalletAddress ?? null);
        setIsWalletRegistered(Boolean(data.merchant.isWalletRegistered));
      }
      showToast({
        status: "success",
        title: "Store settings saved.",
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to save settings";
      setError(msg);
      showToast({ status: "error", title: msg });
    } finally {
      setSaving(false);
    }
  }, [
    customFnnRpcUrl,
    email,
    hasValidEmail,
    name,
    notifyOnSale,
    showToast,
    walletAddress,
  ]);

  const tabItems = useMemo<MorphingTabsItem<SettingsTabId>[]>(
    () => [
      {
        id: "store-profile",
        label: "Store profile & payout",
        shortLabel: "Store & payout",
        icon: <Icon name="settings" className="size-4" />,
        content: (
          <div id="store-profile">
            <CardHeading
              icon="settings"
              tint="accent"
              title="Store profile & payout settings"
              description="Your business name appears on hosted checkout pages and buyer receipts."
            />

            {error ? (
              <div className="mt-4 rounded-control bg-danger-bg px-4 py-2.5 text-[13px] font-medium text-danger">
                {error}
              </div>
            ) : null}

            <div className="mt-5 flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <FloatingLabelInput
                  id="settings-merchant-name"
                  label="Business / Store name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />

                <FloatingLabelInput
                  id="settings-notification-email"
                  label="Notification email (optional)"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              {isWalletRegistered && authWalletAddress ? (
                <div className="rounded-control border border-line bg-surface-2/40 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-fg">
                      Registration &amp; E2EE vault wallet
                    </span>
                    <Chip tone="muted">Immutable</Chip>
                  </div>
                  <p className="mt-1.5 break-all font-mono text-[12px] text-fg">
                    {authWalletAddress}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    Used for wallet sign-in and zero-knowledge vault key derivation. Updating your payout wallet below will not affect login or vault access.
                  </p>
                </div>
              ) : null}

              <div>
                <FloatingLabelInput
                  id="settings-payout-wallet"
                  label="Payout wallet address (ckt1 / 0x / Fiber pubkey)"
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  className="font-mono text-[13px]"
                />
                <p className="mt-1.5 text-[12px] text-muted">
                  Destination address for Fiber settlement payouts. Can be updated anytime without affecting store login or vault encryption.
                </p>
              </div>

              <div>
                <FloatingLabelInput
                  id="settings-custom-fnn-rpc"
                  label="Bring-Your-Own Fiber Node RPC URL (optional, https://...)"
                  type="url"
                  value={customFnnRpcUrl}
                  onChange={(e) => setCustomFnnRpcUrl(e.target.value)}
                  className="font-mono text-[13px]"
                />
                <p className="mt-1.5 text-[12px] text-muted">
                  Leave blank to use Cartly&apos;s hosted Pudge testnet relay.
                  Provide your own public HTTPS Fiber Network Node (FNN) RPC
                  endpoint to execute payouts directly from your own channels.
                </p>
              </div>

              <div
                className={`flex items-center justify-between gap-3 rounded-control border border-line bg-surface-2/40 px-4 py-3 ${
                  hasValidEmail ? "" : "opacity-65"
                }`}
              >
                <div>
                  <p className="text-[13px] font-medium text-fg">
                    Email me on every sale
                  </p>
                  <p className="text-[12px] text-muted">
                    {hasValidEmail
                      ? "Buyers always receive payment receipts and shipping updates."
                      : "Add a notification email above to enable merchant sale alerts."}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={!hasValidEmail}
                  aria-checked={hasValidEmail && notifyOnSale}
                  onClick={() => {
                    if (hasValidEmail) setNotifyOnSale((v) => !v);
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    !hasValidEmail
                      ? "cursor-not-allowed bg-line opacity-60"
                      : notifyOnSale
                        ? "cursor-pointer bg-accent"
                        : "cursor-pointer bg-line"
                  }`}
                >
                  <span
                    className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                      hasValidEmail && notifyOnSale
                        ? "translate-x-6"
                        : "translate-x-1"
                    }`}
                  />
                </button>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="inline-flex h-10 items-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                >
                  {saving ? "Saving…" : "Save settings"}
                </button>
              </div>
            </div>
          </div>
        ),
      },
      {
        id: "e2ee-key-vault",
        label: "Zero-knowledge",
        shortLabel: "Zero-knowledge",
        icon: <Icon name="digital" className="size-4" />,
        content: <E2eeVaultCard embedded />,
      },
      {
        id: "web-notifications",
        label: "Notifications",
        shortLabel: "Notifications",
        icon: <Icon name="bell" className="size-4" />,
        content: (
          <div id="web-notifications">
            <CardHeading
              icon="bell"
              tint="teal"
              title="Web notifications"
              description="Choose which real-time alerts appear in your bell menu and notifications feed—no email required."
            />

            <div className="mt-5 flex flex-col gap-3">
              {[
                {
                  key: "sales",
                  label: "New sales",
                  desc: "Alert when a customer completes a Fiber checkout.",
                  checked: webNotifySales,
                  toggle: () => setWebNotifySales((v) => !v),
                },
                {
                  key: "shipments",
                  label: "Shipping reminders",
                  desc: "Alert when a physical order is paid and awaiting shipment.",
                  checked: webNotifyShipments,
                  toggle: () => setWebNotifyShipments((v) => !v),
                },
                {
                  key: "stock",
                  label: "Low & out-of-stock alerts",
                  desc: "Alert when an active physical product drops to 3 or fewer units.",
                  checked: webNotifyStock,
                  toggle: () => setWebNotifyStock((v) => !v),
                },
                {
                  key: "account",
                  label: "Account & wallet alerts",
                  desc: "Alert when your payout wallet or store setup needs attention.",
                  checked: webNotifyAccount,
                  toggle: () => setWebNotifyAccount((v) => !v),
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-control border border-line bg-surface-2/40 px-4 py-3"
                >
                  <div>
                    <p className="text-[13px] font-medium text-fg">
                      {item.label}
                    </p>
                    <p className="text-[12px] text-muted">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    onClick={item.toggle}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      item.checked ? "bg-accent" : "bg-line"
                    }`}
                  >
                    <span
                      className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                        item.checked ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              ))}

              <div className="pt-1">
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={() => void handleSaveWebPrefs()}
                  className="inline-flex h-10 items-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                >
                  {savingPrefs ? "Saving…" : "Save preferences"}
                </button>
              </div>
            </div>
          </div>
        ),
      },
      {
        id: "fiber-status",
        label: "Node",
        shortLabel: "Node",
        icon: <Icon name="activity" className="size-4" />,
        content: (
          <div id="fiber-status">
            <CardHeading
              icon="activity"
              tint="teal"
              title="Fiber settlement status"
              description="Live connection status for instant off-chain CKB and CUSD checkout settlement."
              aside={
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={usingCustomFnn ? "success" : "teal"}>
                    {usingCustomFnn
                      ? "Self-Hosted FNN"
                      : "Hosted Testnet Relay"}
                  </Chip>
                  <Chip tone="teal">
                    {formatFiberNetworkLabel(health?.currency)}
                  </Chip>
                </div>
              }
            />

            <div className="mt-4 rounded-[12px] border border-line bg-surface-2/40 px-4 py-3 text-[12.5px] leading-relaxed text-muted">
              {usingCustomFnn ? (
                <span>
                  <strong className="font-semibold text-fg">
                    Non-custodial BYO-FNN mode active:
                  </strong>{" "}
                  Outbound Fiber payouts route directly through your configured
                  HTTPS Fiber Node RPC endpoint. Cartly never holds your node
                  keys.
                </span>
              ) : (
                <span>
                  <strong className="font-semibold text-fg">
                    Hosted Pudge testnet relay active:
                  </strong>{" "}
                  By default, checkout invoices and Fiber payouts use
                  Cartly&apos;s shared Pudge testnet Fiber node for zero-setup
                  testing. For self-custodial production settlement, configure
                  your own HTTPS Fiber Node RPC URL in Store profile &amp;
                  payout.
                </span>
              )}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                {
                  label: "Merchant settlement node",
                  node: health?.merchantNode,
                },
                {
                  label: "Demo checkout wallet node",
                  node: health?.demoBuyerNode,
                },
              ].map(({ label, node }) => (
                <div
                  key={label}
                  className="rounded-[14px] border border-line bg-surface-2/35 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-fg">
                      {label}
                    </span>
                    <Chip
                      tone={
                        node?.online
                          ? "success"
                          : node?.configured
                            ? "danger"
                            : "warn"
                      }
                    >
                      {node?.online
                        ? "Online"
                        : node?.configured
                          ? "Offline"
                          : "Not connected"}
                    </Chip>
                  </div>
                  {node?.online ? (
                    <p className="mt-2 font-mono text-[12px] text-muted">
                      {node.version
                        ? `v${node.version} | ${node.channelCount ?? 0} active ${
                            (node.channelCount ?? 0) === 1
                              ? "channel"
                              : "channels"
                          }`
                        : "Connected | sign in for node version & channel telemetry"}
                    </p>
                  ) : (
                    <p className="mt-2 text-[12px] text-muted">
                      {node?.error ?? "Waiting for Fiber node connection."}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ),
      },
      {
        id: "email-delivery-log",
        label: "Email log",
        shortLabel: "Email log",
        icon: <Icon name="payments" className="size-4" />,
        content: (
          <div id="email-delivery-log">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-fg">
                  Email delivery log
                </h2>
                <p className="text-[13px] text-muted">
                  Sender: <span className="font-mono">{emailFrom}</span> |{" "}
                  {emailLogs.length}{" "}
                  {emailLogs.length === 1 ? "email" : "emails"} logged
                </p>
              </div>
              <Chip tone={emailConfigured ? "success" : "warn"}>
                {emailConfigured ? "Live Delivery" : "Preview Mode"}
              </Chip>
            </div>

            {emailLogs.length === 0 ? (
              <div className="mt-4 flex min-h-[110px] items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 text-[13px] text-muted">
                Buyer receipts, merchant sale alerts, and shipping notifications
                appear here automatically.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-line text-[12px] text-muted">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Type</th>
                      <th className="py-2 pr-4 font-medium">Recipient</th>
                      <th className="py-2 pr-4 font-medium">Subject</th>
                      <th className="py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {emailLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-4 font-mono text-[12px] text-fg">
                          {log.template}
                        </td>
                        <td className="py-2.5 pr-4 text-muted">
                          {log.toEmail}
                        </td>
                        <td className="py-2.5 pr-4 text-fg">{log.subject}</td>
                        <td className="py-2.5">
                          <Chip
                            tone={
                              log.status === "SENT"
                                ? "success"
                                : log.status === "PREVIEW"
                                  ? "teal"
                                  : "danger"
                            }
                          >
                            {log.status}
                          </Chip>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ),
      },
    ],
    [
      customFnnRpcUrl,
      email,
      emailConfigured,
      emailFrom,
      emailLogs,
      error,
      handleSave,
      handleSaveWebPrefs,
      hasValidEmail,
      health?.currency,
      health?.demoBuyerNode,
      health?.merchantNode,
      name,
      notifyOnSale,
      saving,
      savingPrefs,
      usingCustomFnn,
      authWalletAddress,
      isWalletRegistered,
      walletAddress,
      webNotifyAccount,
      webNotifySales,
      webNotifyShipments,
      webNotifyStock,
    ]
  );

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your store profile, payout wallet, zero-knowledge vault, notifications, Fiber node, and email logs."
      />

      {dashboardSession ? (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-4 shadow-card lg:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-accent-container font-heading text-xs font-bold text-accent-text">
              {dashboardSession.session.merchant.name
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? "")
                .join("") || "CT"}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-fg">
                {dashboardSession.session.authenticated
                  ? dashboardSession.session.merchant.name
                  : "Merchant Wallet & Account"}
              </p>
              <p className="truncate text-[12px] text-muted">
                {dashboardSession.session.merchant.walletAddress
                  ? `${dashboardSession.session.merchant.walletAddress.slice(0, 10)}…${dashboardSession.session.merchant.walletAddress.slice(-6)}`
                  : "No payout wallet linked yet"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dashboardSession.openWalletModal}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-control bg-accent px-3.5 text-[12.5px] font-semibold text-accent-ink shadow-xs transition-colors hover:bg-accent-hover"
          >
            <Icon name="wallet" className="size-3.5" />
            {dashboardSession.session.authenticated ? "Manage" : "Connect"}
          </button>
        </div>
      ) : null}

      <MorphingTabs
        items={tabItems}
        value={activeTab}
        onValueChange={handleTabChange}
        ariaLabel="Merchant settings categories"
      />
    </>
  );
}
