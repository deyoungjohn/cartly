"use client";

import { createContext, useContext, type ReactNode } from "react";
import {
  AnimatedToastStack,
  useAnimatedToastStack,
  type ToastInput,
} from "@/components/ui/animated-toast-stack";

interface ToastContextValue {
  showToast: (input: ToastInput) => string;
  updateToast: (id: string, patch: Partial<Omit<ToastInput, "id">>) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const {
    toasts,
    showToast,
    updateToast,
    dismissToast,
    clearToasts,
    pause,
    resume,
  } = useAnimatedToastStack({
    defaultDuration: 3800,
    limit: 5,
  });

  return (
    <ToastContext.Provider
      value={{ showToast, updateToast, dismissToast, clearToasts }}
    >
      {children}
      <AnimatedToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        position="bottom-right"
        maxVisible={4}
        onPause={pause}
        onResume={resume}
      />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
