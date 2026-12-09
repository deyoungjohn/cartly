import { NextResponse } from "next/server";
import {
  WALLET_NONCE_COOKIE_NAME,
  createSignedWalletNonce,
} from "@/lib/auth/wallet-challenge";

export const dynamic = "force-dynamic";

export async function GET() {
  const challenge = createSignedWalletNonce();
  const res = NextResponse.json({
    nonce: challenge.nonce,
    issuedAt: challenge.issuedAt,
    expiresAt: challenge.expiresAt,
  });

  res.cookies.set(WALLET_NONCE_COOKIE_NAME, challenge.cookieToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 300,
  });

  return res;
}
