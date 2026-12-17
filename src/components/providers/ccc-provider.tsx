"use client";

import { ccc } from "@ckb-ccc/connector-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

const sharedDefaultTestnetClient = new ccc.ClientPublicTestnet();

// Guard against @ckb-ccc/connector upgrading an SSR <ccc-connector> element
// before @lit/react assigns `.client`, which otherwise throws
// "Cannot read properties of undefined (reading 'addressPrefix')".
if (typeof window !== "undefined") {
  const ConnectorCtor = customElements.get("ccc-connector") as
    | (CustomElementConstructor & {
        prototype: {
          client?: unknown;
          __cartlyClientGuarded?: boolean;
          connectedCallback?: () => void;
          willUpdate?: (changed: Map<PropertyKey, unknown>) => void;
        };
      })
    | undefined;
  if (ConnectorCtor?.prototype && !ConnectorCtor.prototype.__cartlyClientGuarded) {
    const proto = ConnectorCtor.prototype;
    proto.__cartlyClientGuarded = true;
    const origConnected = proto.connectedCallback;
    proto.connectedCallback = function (...args: unknown[]) {
      if (!this.client) {
        this.client = sharedDefaultTestnetClient;
      }
      return origConnected?.apply(this, args as []);
    };
    const origWillUpdate = proto.willUpdate;
    proto.willUpdate = function (changed: Map<PropertyKey, unknown>) {
      if (!this.client) {
        this.client = sharedDefaultTestnetClient;
      }
      return origWillUpdate?.call(this, changed);
    };
  }
  document.querySelectorAll("ccc-connector").forEach((el) => {
    const connectorEl = el as HTMLElement & { client?: unknown };
    if (!connectorEl.client) {
      connectorEl.client = sharedDefaultTestnetClient;
    }
  });
}

type WalletCategoryTab = "ckb" | "other";

const TABS_CONTAINER_ID = "cartly-ccc-wallet-tabs";
const TABS_STYLE_ID = "cartly-ccc-wallet-tabs-style";

const TABS_CSS = `
#${TABS_CONTAINER_ID} {
  padding: 12px 16px 4px;
  background: var(--background, #ffffff);
  box-sizing: border-box;
}
#${TABS_CONTAINER_ID} .cartly-tab-track {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: #f1efec;
  border: 1px solid #e4dfd8;
  box-sizing: border-box;
}
#${TABS_CONTAINER_ID} .cartly-tab-btn {
  appearance: none;
  border: 0;
  border-radius: 999px;
  padding: 7px 12px;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  color: #57534e;
  background: transparent;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}
#${TABS_CONTAINER_ID} .cartly-tab-btn:hover {
  color: #1c1917;
}
#${TABS_CONTAINER_ID} .cartly-tab-btn[aria-selected="true"] {
  background: #e47911;
  color: #121110;
  box-shadow: 0 2px 6px rgba(228, 121, 17, 0.28);
}
`;

function CccBakedWalletTabs({
  activeTab,
  onSelectTab,
}: {
  activeTab: WalletCategoryTab;
  onSelectTab: (tab: WalletCategoryTab) => void;
}) {
  const { isOpen, wallet } = ccc.useCcc();
  const activeTabRef = useRef<WalletCategoryTab>(activeTab);
  activeTabRef.current = activeTab;

  // Reset to CKB & Fiber tab whenever the selector opens fresh
  useEffect(() => {
    if (isOpen && !wallet) {
      onSelectTab("ckb");
    }
  }, [isOpen, wallet, onSelectTab]);

  // Bake the segmented tab bar directly inside <ccc-dialog>'s Shadow DOM
  // right between .header ("Connect Wallet") and .body (wallet list)
  useEffect(() => {
    if (typeof document === "undefined") return;

    const getDialogShadow = (): {
      dialogEl: HTMLElement;
      dialogShadow: ShadowRoot;
    } | null => {
      const connector = document.querySelector("ccc-connector");
      const selectingScene = connector?.shadowRoot?.querySelector(
        "ccc-selecting-scene"
      ) as HTMLElement | null;
      const dialogEl = selectingScene?.shadowRoot?.querySelector(
        "ccc-dialog"
      ) as HTMLElement | null;
      if (!dialogEl || !dialogEl.shadowRoot) return null;
      return { dialogEl, dialogShadow: dialogEl.shadowRoot };
    };

    const syncBakedTabs = () => {
      const target = getDialogShadow();
      if (!target) return;
      const { dialogEl, dialogShadow } = target;

      const existing = dialogShadow.getElementById(TABS_CONTAINER_ID);
      const isSubView = dialogEl.hasAttribute("canBack") || dialogEl.hasAttribute("canback");

      // Hide when closed, already connected, or drilled into a wallet's sub-view
      if (!isOpen || wallet || isSubView) {
        if (existing) existing.style.display = "none";
        return;
      }

      if (!dialogShadow.getElementById(TABS_STYLE_ID)) {
        const styleEl = document.createElement("style");
        styleEl.id = TABS_STYLE_ID;
        styleEl.textContent = TABS_CSS;
        dialogShadow.appendChild(styleEl);
      }

      let container = existing;
      if (!container) {
        container = document.createElement("div");
        container.id = TABS_CONTAINER_ID;
        container.setAttribute("role", "tablist");
        container.setAttribute("aria-label", "Wallet network category");

        const track = document.createElement("div");
        track.className = "cartly-tab-track";

        const makeBtn = (tab: WalletCategoryTab, label: string) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cartly-tab-btn";
          btn.setAttribute("role", "tab");
          btn.dataset.tab = tab;
          btn.textContent = label;
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            onSelectTab(tab);
          });
          return btn;
        };

        track.appendChild(makeBtn("ckb", "CKB & Fiber"));
        track.appendChild(makeBtn("other", "EVM & Other"));
        container.appendChild(track);

        const bodyEl = dialogShadow.querySelector(".body");
        if (bodyEl && bodyEl.parentNode) {
          bodyEl.parentNode.insertBefore(container, bodyEl);
        } else {
          dialogShadow.appendChild(container);
        }
      }

      container.style.display = "block";
      const buttons = container.querySelectorAll<HTMLButtonElement>(".cartly-tab-btn");
      buttons.forEach((btn) => {
        const isSelected = btn.dataset.tab === activeTabRef.current;
        btn.setAttribute("aria-selected", isSelected ? "true" : "false");
      });
    };

    syncBakedTabs();
    const raf = requestAnimationFrame(syncBakedTabs);
    const t1 = window.setTimeout(syncBakedTabs, 60);
    const t2 = window.setTimeout(syncBakedTabs, 220);

    // Observe Shadow DOM changes so tabs stay synced across Lit updates
    const observers: MutationObserver[] = [];
    const attachObservers = () => {
      const connector = document.querySelector("ccc-connector");
      if (connector?.shadowRoot) {
        const ob1 = new MutationObserver(syncBakedTabs);
        ob1.observe(connector.shadowRoot, { childList: true, subtree: true });
        observers.push(ob1);

        const selectingScene = connector.shadowRoot.querySelector("ccc-selecting-scene");
        if (selectingScene?.shadowRoot) {
          const ob2 = new MutationObserver(syncBakedTabs);
          ob2.observe(selectingScene.shadowRoot, {
            childList: true,
            subtree: true,
            attributes: true,
          });
          observers.push(ob2);
        }
      }
    };
    attachObservers();
    const tObs = window.setTimeout(attachObservers, 150);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(tObs);
      observers.forEach((ob) => ob.disconnect());
    };
  }, [isOpen, wallet, activeTab, onSelectTab]);

  return null;
}

export function CccProvider({ children }: { children: ReactNode }) {
  const [walletTab, setWalletTab] = useState<WalletCategoryTab>("ckb");
  const defaultClient = sharedDefaultTestnetClient;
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
      <CccBakedWalletTabs
        activeTab={walletTab}
        onSelectTab={setWalletTab}
      />
    </ccc.Provider>
  );
}
