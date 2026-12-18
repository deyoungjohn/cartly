import type { Metadata } from "next";
import { dmSans, figtree } from "@/app/fonts";
import { CccProvider } from "@/components/providers/ccc-provider";
import { ToastProvider } from "@/components/providers/toast-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    template: "%s | Cartly",
    default: "Cartly — Instant Hosted Checkout on Fiber Network",
  },
  description:
    "Accept sub-second CKB, SUSD, and CUSD payments on Nervos Fiber Network with instant payment links, cryptographic pay-to-decrypt digital delivery, and storefront checkout.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var saved = localStorage.getItem('cartly-theme');
    var theme = saved === 'light' || saved === 'dark' ? saved : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${figtree.variable} ${dmSans.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-bg font-sans text-fg antialiased">
        <ToastProvider>
          <CccProvider>{children}</CccProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
