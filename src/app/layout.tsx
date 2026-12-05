import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cartly — Instant Hosted Checkout on Fiber Network",
  description:
    "Accept sub-second RUSD and CKB payments on Nervos Fiber Network with instant payment links, cryptographic pay-to-decrypt digital delivery, and storefront checkout.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
