export type ThemeMode = "light" | "dark";

interface ViewTransitionLike {
  ready: Promise<void>;
}

type DocumentWithTransition = Document & {
  startViewTransition?: (callback: () => void) => ViewTransitionLike;
};

/**
 * Applies Light/Dark theme with a BeUI-inspired rectangle wipe transition
 * via the View Transitions API, gracefully falling back on unsupported browsers
 * or when prefers-reduced-motion is enabled.
 */
export function applyThemeWithRectangleTransition(
  next: ThemeMode,
  onApplied?: (theme: ThemeMode) => void,
): void {
  const commit = () => {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("cartly-theme", next);
    } catch {
      // ignore storage errors
    }
    onApplied?.(next);
  };

  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const prefersReduced =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const doc = document as DocumentWithTransition;
  if (prefersReduced || typeof doc.startViewTransition !== "function") {
    commit();
    return;
  }

  const transition = doc.startViewTransition(() => {
    commit();
  });

  // BeUI rectangle wipe: top-to-bottom for dark mode, bottom-to-top for light mode
  const fromClip = next === "dark" ? "inset(0 0 100% 0)" : "inset(100% 0 0 0)";
  const toClip = "inset(0 0 0 0)";

  void transition.ready
    .then(() => {
      document.documentElement.animate(
        {
          clipPath: [fromClip, toClip],
        },
        {
          duration: 460,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          pseudoElement: "::view-transition-new(root)",
        },
      );
    })
    .catch(() => {
      // ignore interrupted transitions
    });
}
