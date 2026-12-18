import { db } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/merchant-session";

export type EmailTemplate =
  | "welcome"
  | "buyer_receipt"
  | "merchant_sale"
  | "shipping_update"
  | "email_confirmed"
  | "email_verification"
  | "password_reset";

interface SendTransactionalEmailInput {
  merchantId: string;
  orderId?: string | null;
  toEmail: string;
  subject: string;
  template: EmailTemplate;
  html: string;
}

export function isEmailProviderConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function getEmailFromAddress(): string {
  return (
    process.env.EMAIL_FROM?.trim() || "Cartly <receipts@cartly.incepture.dev>"
  );
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  const appUrl = getAppBaseUrl();
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#fcfbfa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1c1917;">
    <div style="max-width:540px;margin:0 auto;background:#ffffff;border:1px solid #e6e1da;border-radius:16px;overflow:hidden;">
      <div style="padding:20px 24px;border-bottom:1px solid #e6e1da;background:#121110;color:#faf8f5;">
        <strong style="font-size:16px;letter-spacing:-0.02em;">Cartly</strong>
        <span style="margin-left:8px;font-size:12px;color:#f04e13;">Nervos Fiber Commerce</span>
      </div>
      <div style="padding:24px;">
        <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#1c1917;">${escapeHtml(title)}</h1>
        ${bodyHtml}
      </div>
      <div style="padding:16px 24px;border-top:1px solid #e6e1da;background:#f5f2ee;font-size:12px;color:#78716c;">
        Powered by <a href="${escapeHtml(appUrl)}" style="color:#f04e13;text-decoration:none;font-weight:600;">Cartly</a> · Non-custodial checkout on Nervos Fiber Network.
      </div>
    </div>
  </body>
</html>`;
}

/**
 * Dispatches a transactional email using the single platform-wide RESEND_API_KEY.
 * When RESEND_API_KEY is unset, records the email cleanly in EmailLog with status "PREVIEW".
 * Never throws so checkout and fulfillment flows stay resilient.
 */
export async function sendTransactionalEmail(
  input: SendTransactionalEmailInput
): Promise<{ status: "SENT" | "PREVIEW" | "FAILED"; providerId?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = getEmailFromAddress();

  if (!input.toEmail || !input.toEmail.includes("@") || input.toEmail.endsWith("@wallet.cartly.app") || input.toEmail.endsWith("@cartly.demo")) {
    try {
      await db.emailLog.create({
        data: {
          merchantId: input.merchantId,
          orderId: input.orderId ?? null,
          toEmail: input.toEmail || "unset",
          subject: input.subject,
          template: input.template,
          status: "PREVIEW",
          error: "Skipped live delivery for demo/wallet placeholder email",
        },
      });
    } catch {
      // Ignore logging errors
    }
    return { status: "PREVIEW" };
  }

  if (!apiKey) {
    try {
      await db.emailLog.create({
        data: {
          merchantId: input.merchantId,
          orderId: input.orderId ?? null,
          toEmail: input.toEmail,
          subject: input.subject,
          template: input.template,
          status: "PREVIEW",
        },
      });
    } catch {
      // Ignore logging errors
    }
    return { status: "PREVIEW" };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.toEmail],
        subject: input.subject,
        html: input.html,
      }),
      signal: AbortSignal.timeout(10_000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

    if (!res.ok) {
      await db.emailLog.create({
        data: {
          merchantId: input.merchantId,
          orderId: input.orderId ?? null,
          toEmail: input.toEmail,
          subject: input.subject,
          template: input.template,
          status: "FAILED",
          error: data.message ?? `Resend HTTP ${res.status}`,
        },
      });
      return { status: "FAILED" };
    }

    await db.emailLog.create({
      data: {
        merchantId: input.merchantId,
        orderId: input.orderId ?? null,
        toEmail: input.toEmail,
        subject: input.subject,
        template: input.template,
        status: "SENT",
        providerId: data.id ?? null,
      },
    });
    return { status: "SENT", providerId: data.id };
  } catch (err) {
    try {
      await db.emailLog.create({
        data: {
          merchantId: input.merchantId,
          orderId: input.orderId ?? null,
          toEmail: input.toEmail,
          subject: input.subject,
          template: input.template,
          status: "FAILED",
          error: err instanceof Error ? err.message : "Email dispatch failed",
        },
      });
    } catch {
      // Ignore
    }
    return { status: "FAILED" };
  }
}

export async function sendMerchantWelcomeEmail(params: {
  merchantId: string;
  storeName: string;
  toEmail: string;
}) {
  const appUrl = getAppBaseUrl();
  const html = wrapEmailLayout(
    `Welcome to Cartly, ${params.storeName}!`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
      Your merchant workspace is ready. Next step: add your payout wallet address (CKB, Fiber pubkey, or EVM) so payments settle directly to you with 0% platform custody, then publish your first Digital or Physical product.
    </p>
    <p style="margin:20px 0 0;">
      <a href="${escapeHtml(appUrl)}/app/products/new" style="display:inline-block;background:#f04e13;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px;">Set Payout Wallet &amp; Create Product</a>
    </p>`
  );

  return sendTransactionalEmail({
    merchantId: params.merchantId,
    toEmail: params.toEmail,
    subject: `Welcome to Cartly — ${params.storeName} is ready`,
    template: "welcome",
    html,
  });
}

export async function sendOrderPaidEmails(params: {
  merchantId: string;
  merchantName: string;
  merchantEmail: string;
  notifyMerchantOnSale?: boolean;
  orderId: string;
  productTitle: string;
  productType: "DIGITAL" | "PHYSICAL";
  amountDisplay: string;
  asset: string;
  paymentHash: string;
  buyerEmail?: string | null;
  buyerName?: string | null;
}) {
  const appUrl = getAppBaseUrl();
  const receiptUrl = `${appUrl}/receipt/${params.orderId}`;

  // 1. Merchant sale notification (respects merchant opt-out; buyers can never opt out)
  if (params.notifyMerchantOnSale !== false) {
  const merchantHtml = wrapEmailLayout(
    `New ${params.amountDisplay} ${params.asset} Sale!`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
      <strong>${escapeHtml(params.productTitle)}</strong> (${escapeHtml(params.productType)}) just settled on Nervos Fiber Network.
    </p>
    <div style="background:#f5f2ee;border-radius:12px;padding:14px;font-size:13px;margin:14px 0;">
      <div><strong>Amount:</strong> ${escapeHtml(params.amountDisplay)} ${escapeHtml(params.asset)}</div>
      <div><strong>Order ID:</strong> ${escapeHtml(params.orderId)}</div>
      <div><strong>Payment Hash:</strong> <code>${escapeHtml(params.paymentHash.slice(0, 18))}…</code></div>
      ${params.buyerName ? `<div><strong>Buyer:</strong> ${escapeHtml(params.buyerName)}</div>` : ""}
    </div>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(appUrl)}/app/sales" style="display:inline-block;background:#f04e13;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px;">View Order in Dashboard</a>
    </p>`
  );

  await sendTransactionalEmail({
    merchantId: params.merchantId,
    orderId: params.orderId,
    toEmail: params.merchantEmail,
    subject: `New sale: ${params.productTitle} (${params.amountDisplay} ${params.asset})`,
    template: "merchant_sale",
    html: merchantHtml,
  });
  }

  // 2. Buyer receipt email (if buyer provided an email)
  if (params.buyerEmail) {
    const buyerHtml = wrapEmailLayout(
      `Payment Confirmed — ${params.productTitle}`,
      `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
        Thanks for your purchase from <strong>${escapeHtml(params.merchantName)}</strong>. Your payment of <strong>${escapeHtml(params.amountDisplay)} ${escapeHtml(params.asset)}</strong> settled on Nervos Fiber Network.
      </p>
      <div style="background:#f5f2ee;border-radius:12px;padding:14px;font-size:13px;margin:14px 0;">
        <div><strong>Order ID:</strong> ${escapeHtml(params.orderId)}</div>
        <div><strong>Fulfillment:</strong> ${
          params.productType === "DIGITAL"
            ? "Cryptographically unlocked via Fiber HTLC preimage"
            : "Awaiting shipment from merchant"
        }</div>
        <div><strong>Payment Hash:</strong> <code>${escapeHtml(params.paymentHash.slice(0, 18))}…</code></div>
      </div>
      <p style="margin:18px 0 0;">
        <a href="${escapeHtml(receiptUrl)}" style="display:inline-block;background:#f04e13;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px;">View Verifiable Receipt</a>
      </p>`
    );

    await sendTransactionalEmail({
      merchantId: params.merchantId,
      orderId: params.orderId,
      toEmail: params.buyerEmail,
      subject: `Receipt from ${params.merchantName} — ${params.productTitle}`,
      template: "buyer_receipt",
      html: buyerHtml,
    });
  }
}

export async function sendOrderShippedEmail(params: {
  merchantId: string;
  merchantName: string;
  orderId: string;
  productTitle: string;
  buyerEmail?: string | null;
  trackingNumber?: string | null;
}) {
  if (!params.buyerEmail) return;
  const appUrl = getAppBaseUrl();
  const receiptUrl = `${appUrl}/receipt/${params.orderId}`;

  const html = wrapEmailLayout(
    `Your order has shipped!`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
      <strong>${escapeHtml(params.merchantName)}</strong> marked your order for <strong>${escapeHtml(params.productTitle)}</strong> as shipped.
    </p>
    ${
      params.trackingNumber
        ? `<div style="background:#f5f2ee;border-radius:12px;padding:14px;font-size:13px;margin:14px 0;">
             <strong>Tracking Number:</strong> <code>${escapeHtml(params.trackingNumber)}</code>
           </div>`
        : ""
    }
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(receiptUrl)}" style="display:inline-block;background:#f04e13;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px;">View Order Receipt</a>
    </p>`
  );

  return sendTransactionalEmail({
    merchantId: params.merchantId,
    orderId: params.orderId,
    toEmail: params.buyerEmail,
    subject: `Your ${params.productTitle} order has shipped`,
    template: "shipping_update",
    html,
  });
}

export async function sendNotificationEmailConfirmed(params: {
  merchantId: string;
  storeName: string;
  toEmail: string;
}) {
  const appUrl = getAppBaseUrl();
  const html = wrapEmailLayout(
    `Sale notifications enabled for ${params.storeName}`,
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
      This email address is now linked to your existing Cartly merchant workspace. You can toggle per-sale email alerts on or off anytime in Settings.
    </p>
    <p style="margin:18px 0 0;">
      <a href="${escapeHtml(appUrl)}/app/settings" style="display:inline-block;background:#f04e13;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px;">Manage Notification Preferences</a>
    </p>`
  );

  return sendTransactionalEmail({
    merchantId: params.merchantId,
    toEmail: params.toEmail,
    subject: `Notification email confirmed for ${params.storeName}`,
    template: "email_confirmed",
    html,
  });
}

export async function sendPasswordResetEmail(input: {
  merchantId: string;
  storeName: string;
  toEmail: string;
  resetUrl: string;
}) {
  const html = wrapEmailLayout(
    "Reset your Cartly password",
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;">We received a request to reset the password for <strong>${escapeHtml(input.storeName)}</strong>.</p>
     <p style="margin:0 0 18px;font-size:14px;line-height:1.6;">Click the button below to choose a new password. This link expires in 30 minutes.</p>
     <p style="margin:0 0 18px;">
       <a href="${escapeHtml(input.resetUrl)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#e47911;color:#121110;font-weight:700;font-size:14px;text-decoration:none;">Reset Password</a>
     </p>
     <p style="margin:0;font-size:12px;color:#78716c;line-height:1.5;">If you didn't request this reset, you can safely ignore this email—your password won't change.</p>`
  );

  return sendTransactionalEmail({
    merchantId: input.merchantId,
    toEmail: input.toEmail,
    subject: `Reset your Cartly password — ${input.storeName}`,
    template: "password_reset",
    html,
  });
}

export async function sendEmailVerificationEmail(input: {
  merchantId: string;
  storeName: string;
  toEmail: string;
  verifyUrl: string;
}) {
  const html = wrapEmailLayout(
    "Activate your Cartly merchant email",
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#57534e;">
      Welcome to Cartly, <strong>${escapeHtml(input.storeName)}</strong>. Confirm your email address to activate your merchant workspace and unlock your dashboard.
    </p>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#57534e;">
      Once activated, add your payout wallet address (CKB, JoyID, Fiber, or EVM) to start publishing products with 0% platform custody. This activation link expires in 24 hours.
    </p>
    <p style="margin:0 0 18px;">
      <a href="${escapeHtml(input.verifyUrl)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background:#f04e13;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;">Activate Merchant Account</a>
    </p>
    <p style="margin:0;font-size:12px;color:#78716c;line-height:1.5;">
      If the button does not open, paste this link into your browser:<br />
      <a href="${escapeHtml(input.verifyUrl)}" style="color:#f04e13;word-break:break-all;">${escapeHtml(input.verifyUrl)}</a>
    </p>`
  );

  return sendTransactionalEmail({
    merchantId: input.merchantId,
    toEmail: input.toEmail,
    subject: `Activate your Cartly merchant account — ${input.storeName}`,
    template: "email_verification",
    html,
  });
}
