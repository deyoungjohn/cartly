import type { Metadata } from "next";
import { DocsShell } from "@/components/docs/docs-shell";

export const metadata: Metadata = {
  title: "Documentation — Cartly on Nervos Fiber Network",
  description:
    "Architecture, 2-of-2 Zero-Knowledge E2EE v2 specification, Nervos Fiber JSON-RPC 2.0, xUDT assets, Spore DOB receipts, REST API, and signed webhooks.",
};

export default function DocsPage() {
  return <DocsShell />;
}
