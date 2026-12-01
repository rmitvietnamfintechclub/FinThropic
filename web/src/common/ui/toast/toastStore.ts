// The one list of toasts for the whole site. Call `toast.show` from any client code; `<Toaster />`
// in the root layout draws them. No business logic here.

export type ToastTone = "error" | "info" | "success";

export interface ToastInput {
  /** Showing a toast with an id already on screen replaces it and restarts its time. */
  id: string;
  tone: ToastTone;
  title: string;
  /** Extra lines under the title. */
  lines?: string[];
  /** Milliseconds on screen. 0 keeps it until it is dismissed. */
  duration: number;
  /** False removes the close button, swipe and Escape. */
  dismissible?: boolean;
  /** Hovering or focusing pauses the time, unless false (for a real countdown). */
  pausable?: boolean;
  /** Called once when it closes, however it closes. Not called when it is replaced. */
  onClose?: () => void;
}

export interface ToastItem extends ToastInput {
  /** Changes on every show, so the timer and the countdown line start again. */
  version: number;
  leaving: boolean;
}

/** Time for the exit animation before a closed toast is removed. */
export const TOAST_EXIT_MS = 280;

const EMPTY: ToastItem[] = [];
let items: ToastItem[] = EMPTY;
let version = 0;
const listeners = new Set<() => void>();

function set(next: ToastItem[]) {
  items = next;
  listeners.forEach((listener) => listener());
}

function dismiss(id: string) {
  const found = items.find((item) => item.id === id && !item.leaving);
  if (!found) return;
  set(items.map((item) => (item === found ? { ...item, leaving: true } : item)));
  found.onClose?.();
  setTimeout(() => {
    // Only remove the toast that was closed, not a newer one with the same id.
    set(items.filter((item) => !(item.id === id && item.version === found.version)));
  }, TOAST_EXIT_MS);
}

export const toast = {
  show(input: ToastInput) {
    const item: ToastItem = { ...input, version: ++version, leaving: false };
    set([...items.filter((other) => other.id !== input.id), item]);
  },
  dismiss,
  /** Removes everything at once, without callbacks. For tests. */
  reset() {
    set(EMPTY);
  },
};

export const toastList = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  get: () => items,
  getOnServer: () => EMPTY,
};
