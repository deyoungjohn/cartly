"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/dashboard/page-header";
import { Card, CardHeading, Chip } from "@/components/ui/primitives";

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

interface DeliveryRow {
  id: string;
  orderId: string;
  event: string;
  targetUrl: string;
  statusCode: number | null;
  lastError: string | null;
  createdAt: string;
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

export function SettingsView() {
  const [name, setName] = useState("Nusantara Studio");
  const [email, setEmail] = useState("");
  const [notifyOnSale, setNotifyOnSale] = useState(true);
  const [walletAddress, setWalletAddress] = useState("");
  const [fiberNodePubkey, setFiberNodePubkey] = useState("");
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [emailFrom, setEmailFrom] = useState("Cartly <receipts@cartly.incepture.dev>");
  const [emailLogs, setEmailLogs] = useState<EmailLogRow[]>([]);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [deliveries, setDeliveries] = useState<DeliveryRow[]>([]);
  const [health, setHealth] = useState<FiberHealthResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
            setWalletAddress(s.merchant.walletAddress ?? "");
            setFiberNodePubkey(s.merchant.fiberNodePubkey ?? "");
            setWebhookUrl(s.merchant.webhookUrl ?? "");
            setWebhookSecret(s.merchant.webhookSecret ?? "");
          }
          setDeliveries(s.deliveries ?? []);
          setEmailLogs(s.emailLogs ?? []);
          if (s.emailProvider) {
            setEmailConfigured(Boolean(s.emailProvider.configured));
            setEmailFrom(s.emailProvider.fromAddress ?? "Cartly <receipts@cartly.incepture.dev>");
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

  const handleSave = async (rotateWebhookSecret = false) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          notifyOnSale,
          walletAddress,
          fiberNodePubkey,
          webhookUrl,
          rotateWebhookSecret,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save settings");
      if (data.merchant?.webhookSecret) {
        setWebhookSecret(data.merchant.webhookSecret);
      }
      setNotice(
        rotateWebhookSecret
          ? "Webhook signing secret rotated and saved."
          : "Merchant settings saved."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/settings/test-webhook", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Webhook test failed");
      setNotice(
        `Signed test webhook delivered (HTTP ${data.statusCode}).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to send test webhook"
      );
    } finally {
      setTestingWebhook(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Settings"
        description="Configure your merchant identity, Fiber dual-node connection, and HMAC-SHA256 webhook endpoint."
      />

      <div className="flex flex-col gap-5">
        {notice ? (
          <div className="rounded-[12px] bg-success-bg px-4 py-3 text-[13px] font-medium text-success">
            {notice}
          </div>
        ) : null}
        {error ? (
          <div className="rounded-[12px] bg-danger-bg px-4 py-3 text-[13px] font-medium text-danger">
            {error}
          </div>
        ) : null}

        {/* Fiber Dual-Node Live Health */}
        <Card className="p-5 sm:p-6">
          <CardHeading
            icon="activity"
            tint="teal"
            title="Fiber Network dual-node health"
            description="Live JSON-RPC status for your server-side Merchant FNN and Demo Buyer FNN."
            aside={
              <Chip tone="teal">
                Network: {health?.currency ?? "Fibt"}
              </Chip>
            }
          />

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {[
              { title: "Merchant FNN (Invoices & Settlement)", node: health?.merchantNode },
              { title: "Demo Buyer FNN (1-Click Checkout)", node: health?.demoBuyerNode },
            ].map(({ title, node }) => (
              <div
                key={title}
                className="rounded-[14px] border border-line bg-surface-2/35 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-fg">{title}</p>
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
                        : "Not configured"}
                  </Chip>
                </div>
                {node?.online ? (
                  <div className="mt-2 space-y-1 text-[12px] text-muted">
                    <p className="truncate font-mono">
                      Node: {node.nodeId}
                    </p>
                    <p>
                      v{node.version} · {node.channelCount ?? 0} open{" "}
                      {node.channelCount === 1 ? "channel" : "channels"}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2 text-[12px] text-muted">
                    {node?.error ??
                      "Set MERCHANT_FNN_RPC_URL and DEMO_BUYER_FNN_RPC_URL on your VPS."}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>

        {/* Merchant Profile & Webhook Config */}
        <Card className="p-5 sm:p-6">
          <CardHeading
            icon="settings"
            tint="accent"
            title="Merchant & webhook configuration"
            description="Cartly signs every order.paid webhook with X-Cartly-Signature (HMAC-SHA256)."
          />

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-fg">
                Merchant display name
              </span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-10 rounded-control border border-line bg-bg/60 px-3 text-[14px] text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-fg">
                Merchant Fiber node pubkey (optional)
              </span>
              <input
                value={fiberNodePubkey}
                onChange={(e) => setFiberNodePubkey(e.target.value)}
                placeholder="0x02..."
                className="h-10 rounded-control border border-line bg-bg/60 px-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium text-fg">
                  Notification email (optional for wallet accounts)
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@yourstore.com"
                  className="h-10 rounded-control border border-line bg-bg/60 px-3 text-[14px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
              </label>

              <div className="flex items-center justify-between gap-3 rounded-control border border-line bg-surface-2/40 px-3.5 py-2.5">
                <div>
                  <p className="text-[13px] font-medium text-fg">
                    Email me on every sale
                  </p>
                  <p className="text-[11px] text-muted">
                    Buyers always receive receipts &amp; shipping updates.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notifyOnSale}
                  onClick={() => setNotifyOnSale((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    notifyOnSale ? "bg-accent" : "bg-line"
                  }`}
                >
                  <span
                    className={`inline-block size-4 transform rounded-full bg-white shadow transition-transform ${
                      notifyOnSale ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-fg">
                Payout wallet address (required before creating products)
              </span>
              <input
                value={walletAddress}
                onChange={(e) => setWalletAddress(e.target.value)}
                placeholder="ckt1... / ckb1... / Fiber pubkey / 0x..."
                className="h-10 rounded-control border border-line bg-bg/60 px-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-fg">
                Webhook endpoint URL
              </span>
              <input
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://yourstore.com/api/webhooks/cartly"
                className="h-10 rounded-control border border-line bg-bg/60 px-3 font-mono text-[13px] text-fg placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </label>

            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-fg">
                HMAC-SHA256 signing secret
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-control border border-line bg-surface-2/50 px-3 py-2 font-mono text-[12px] text-fg">
                  {webhookSecret
                    ? showSecret
                      ? webhookSecret
                      : `${webhookSecret.slice(0, 8)}••••••••••••••••••••••••${webhookSecret.slice(-6)}`
                    : "Generated on first database boot"}
                </code>
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => !s)}
                  className="h-9 rounded-control border border-line bg-surface px-3 text-[12px] font-medium text-fg hover:bg-surface-2"
                >
                  {showSecret ? "Hide" : "Reveal"}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="h-9 rounded-control border border-line bg-surface px-3 text-[12px] font-medium text-fg hover:bg-surface-2 disabled:opacity-50"
                >
                  Rotate secret
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave(false)}
                className="inline-flex h-10 items-center rounded-control bg-accent px-5 text-[14px] font-semibold text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                {saving ? "Saving…" : "Save settings"}
              </button>
              <button
                type="button"
                disabled={testingWebhook || !webhookUrl.trim()}
                onClick={() => void handleTestWebhook()}
                className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
              >
                {testingWebhook ? "Sending test…" : "Send test webhook"}
              </button>
            </div>
          </div>
        </Card>

        {/* Transactional Email Outbox */}
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">
                Transactional emails
              </h2>
              <p className="text-[13px] text-muted">
                Sender: <span className="font-mono">{emailFrom}</span> ·{" "}
                {emailLogs.length}{" "}
                {emailLogs.length === 1 ? "email" : "emails"} logged
              </p>
            </div>
            <Chip tone={emailConfigured ? "success" : "warn"}>
              {emailConfigured ? "Resend Live" : "Preview Outbox (RESEND_API_KEY unset)"}
            </Chip>
          </div>

          {emailLogs.length === 0 ? (
            <div className="mt-4 flex min-h-[110px] items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 text-[13px] text-muted">
              Buyer receipts, merchant sale alerts, and shipping notifications appear here automatically.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-line text-[12px] text-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Template</th>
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
                      <td className="py-2.5 pr-4 text-fg">
                        {log.subject}
                      </td>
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
        </Card>

        {/* Recent Webhook Deliveries */}
        <Card className="p-5 sm:p-6">
          <h2 className="text-[15px] font-semibold text-fg">
            Recent webhook deliveries
          </h2>
          <p className="text-[13px] text-muted">
            {deliveries.length}{" "}
            {deliveries.length === 1 ? "delivery" : "deliveries"}
          </p>

          {deliveries.length === 0 ? (
            <div className="mt-4 flex min-h-[120px] items-center justify-center rounded-[14px] border border-dashed border-line bg-surface-2/25 text-[13px] text-muted">
              No webhook deliveries logged yet.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-line text-[12px] text-muted">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Event</th>
                    <th className="py-2 pr-4 font-medium">Order</th>
                    <th className="py-2 pr-4 font-medium">Target</th>
                    <th className="py-2 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 pr-4 font-mono text-fg">
                        {d.event}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-muted">
                        {d.orderId}
                      </td>
                      <td className="py-2.5 pr-4 truncate font-mono text-muted">
                        {d.targetUrl}
                      </td>
                      <td className="py-2.5">
                        <Chip
                          tone={
                            d.statusCode && d.statusCode < 300
                              ? "success"
                              : "danger"
                          }
                        >
                          {d.statusCode ? `HTTP ${d.statusCode}` : d.lastError ?? "Failed"}
                        </Chip>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
