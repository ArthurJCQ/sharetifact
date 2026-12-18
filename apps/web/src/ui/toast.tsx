import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from "react";

export type ToastStatus = "info" | "positive" | "negative";
type Toast = { id: number; message: ReactNode; status: ToastStatus };
type ToastApi = { show: (message: ReactNode, options?: { status?: ToastStatus; duration?: number }) => void };

const ToastContext = createContext<ToastApi | null>(null);

/** Notifications éphémères, annoncées aux lecteurs d'écran (région aria-live). */
export function ToastProvider({ closeLabel, children }: { closeLabel: string; children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const api = useMemo<ToastApi>(
    () => ({
      show(message, { status = "info", duration = 5000 } = {}) {
        const id = ++nextId.current;
        setToasts((list) => [...list.slice(-2), { id, message, status }]);
        window.setTimeout(() => dismiss(id), duration);
      },
    }),
    [dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="ui-toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`ui-toast ui-toast--${t.status}`}>
            <span>{t.message}</span>
            <button type="button" className="ui-toast__close" aria-label={closeLabel} onClick={() => dismiss(t.id)}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé sous <ToastProvider>");
  return ctx;
}
