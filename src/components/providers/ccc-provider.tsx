"use client";

import { ccc } from "@ckb-ccc/connector-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

type WalletCategoryTab = "ckb" | "other";

function CccWalletCategoryTabs({
  activeTab,
  onSelectTab,
}: {
  activeTab: WalletCategoryTab;
  onSelectTab: (tab: WalletCategoryTab) => void;
}) {
  const { isOpen, wallet } = ccc.useCcc();
  const [mounted, setMounted] = useState(false);
  const [topPx, setTopPx] = useState<number>(24);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Reset to CKB & Fiber tab whenever the selector opens fresh
  useEffect(() => {
    if (isOpen && !wallet) {
      onSelectTab("ckb");
    }
  }, [isOpen, wallet, onSelectTab]);

  // Dock the tab bar directly above the CCC modal card (.main inside Shadow DOM)
  useEffect(() => {
    if (!isOpen || wallet || typeof document === "undefined") return;

    const measure = () => {
      const host = document.querySelector("ccc-connector");
      const mainEl = host?.shadowRoot?.querySelector(".main") as HTMLElement | null;
      if (mainEl) {
        const rect = mainEl.getBoundingClientRect();
        if (rect.height > 20) {
          setTopPx(Math.max(12, Math.round(rect.top - 52)));
          return;
        }
      }
      setTopPx(24);
    };

    measure();
    const raf1 = requestAnimationFrame(measure);
    const timer = window.setTimeout(measure, 180);

    const host = document.querySelector("ccc-connector");
    const mainEl = host?.shadowRoot?.querySelector(".main") as HTMLElement | null;
    const ro =
      typeof ResizeObserver !== "undefined" && mainEl
        ? new ResizeObserver(measure)
        : null;
    if (ro && mainEl) ro.observe(mainEl);

    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf1);
      window.clearTimeout(timer);
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [isOpen, wallet, activeTab]);

  if (!mounted || !isOpen || wallet) return null;

  return createPortal(
    <div
      role="tablist"
      aria-label="Wallet network category"
      style={{ top: `${topPx}px` }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed left-1/2 z-[2147483647] grid w-[312px] max-w-[calc(100vw-2rem)] -translate-x-1/2 grid-cols-2 gap-1 rounded-full border border-line bg-surface p-1 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.65)]"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "ckb"}
        onClick={() => onSelectTab("ckb")}
        className={cn(
          "rounded-full px-3 py-1.5 text-center text-[12px] font-semibold transition-all duration-150",
          activeTab === "ckb"
            ? "bg-accent text-accent-ink shadow-xs"
            : "text-muted hover:text-fg"
        )}
      >
        CKB &amp; Fiber
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "other"}
        onClick={() => onSelectTab("other")}
        className={cn(
          "rounded-full px-3 py-1.5 text-center text-[12px] font-semibold transition-all duration-150",
          activeTab === "other"
            ? "bg-accent text-accent-ink shadow-xs"
            : "text-muted hover:text-fg"
        )}
      >
        EVM &amp; Other
      </button>
    </div>,
    document.body
  );
}

export function CccProvider({ children }: { children: ReactNode }) {
  const [walletTab, setWalletTab] = useState<WalletCategoryTab>("ckb");
  const defaultClient = useMemo(() => new ccc.ClientPublicTestnet(), []);
  const clientOptions = useMemo(
    () => [
      {
        name: "CKB Testnet (Pudge)",
        client: defaultClient,
      },
      {
        name: "CKB Mainnet",
        client: new ccc.ClientPublicMainnet(),
      },
    ],
    [defaultClient]
  );

  const signerFilter = useCallback(
    async (signerInfo: ccc.SignerInfo) => {
      const isNativeCkb = signerInfo.signer.type === ccc.SignerType.CKB;
      return walletTab === "ckb" ? isNativeCkb : !isNativeCkb;
    },
    [walletTab]
  );

  return (
    <ccc.Provider
      name="Cartly"
      icon="/icon.svg"
      defaultClient={defaultClient}
      clientOptions={clientOptions}
      signerFilter={signerFilter}
      hideKhie={walletTab !== "ckb"}
    >
      {children}
      <CccWalletCategoryTabs
        activeTab={walletTab}
        onSelectTab={setWalletTab}
      />
    </ccc.Provider>
  );
}
