import { create } from 'zustand';
import { useEffect, useCallback } from 'react';

// Toast state management
type ToastType = 'success' | 'error' | 'warning';

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  exiting?: boolean;
  action?: ToastAction;
}

interface ToastStore {
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastType, action?: ToastAction) => void;
  removeToast: (id: number) => void;
  markExiting: (id: number) => void;
}

let nextId = 0;

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  addToast: (message, type = 'success', action) => {
    const id = nextId++;
    set((state) => ({
      toasts: [...state.toasts, { id, message, type, action }],
    }));
  },
  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
  markExiting: (id) =>
    set((state) => ({
      toasts: state.toasts.map((t) =>
        t.id === id ? { ...t, exiting: true } : t
      ),
    })),
}));

// Convenience function for use outside React
export const toast = {
  success: (msg: string, action?: ToastAction) =>
    useToastStore.getState().addToast(msg, 'success', action),
  error: (msg: string) => useToastStore.getState().addToast(msg, 'error'),
  warning: (msg: string) => useToastStore.getState().addToast(msg, 'warning'),
};

// Toast container component — mount once in App.tsx
export default function Toast() {
  const toasts = useToastStore((s) => s.toasts);
  const removeToast = useToastStore((s) => s.removeToast);
  const markExiting = useToastStore((s) => s.markExiting);

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <ToastItem
          key={t.id}
          toast={t}
          onDismiss={() => {
            markExiting(t.id);
            setTimeout(() => removeToast(t.id), 200);
          }}
        />
      ))}
    </div>
  );
}

function ToastItem({
  toast: t,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: () => void;
}) {
  const autoDismiss = useCallback(() => {
    onDismiss();
  }, [onDismiss]);

  useEffect(() => {
    const timer = setTimeout(autoDismiss, 4000);
    return () => clearTimeout(timer);
  }, [autoDismiss]);

  return (
    <div
      className={`toast toast--${t.type} ${t.exiting ? 'toast--exiting' : ''} pointer-events-auto`}
    >
      <span className="flex-1">{t.message}</span>
      {t.action && (
        <button
          onClick={t.action.onClick}
          className="text-hotspot-light hover:text-hotspot font-medium text-xs whitespace-nowrap ml-2 flex-shrink-0"
        >
          {t.action.label}
        </button>
      )}
      <button
        onClick={onDismiss}
        className="text-chrome-400 hover:text-chrome-200 transition-colors ml-2 flex-shrink-0"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
