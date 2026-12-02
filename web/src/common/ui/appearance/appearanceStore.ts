// The look a person has chosen, kept in this browser. `<AppearanceScope />` puts it on <html> for
// the signed-in pages; globals.css turns those attributes into colours. The keys and values are
// repeated in public/brand/appearance-gate.js, which runs before the first paint.

export const APPEARANCE_KEY = "finthropic-appearance";

export const APPEARANCE_CHOICES = {
  mode: ["light", "dark", "system"],
  accent: ["club", "ocean", "forest", "plum"],
  corners: ["rounded", "square"],
  textSize: ["default", "large"],
} as const;

export type Appearance = {
  [K in keyof typeof APPEARANCE_CHOICES]: (typeof APPEARANCE_CHOICES)[K][number];
};

export const DEFAULT_APPEARANCE: Appearance = {
  mode: "light",
  accent: "club",
  corners: "rounded",
  textSize: "default",
};

/** Anything missing or unknown becomes the default, so a damaged value cannot break the page. */
export function parseAppearance(raw: string | null): Appearance {
  let saved: Record<string, unknown> = {};
  try {
    saved = (JSON.parse(raw ?? "{}") as Record<string, unknown>) ?? {};
  } catch {}
  const pick = <K extends keyof Appearance>(key: K): Appearance[K] =>
    (APPEARANCE_CHOICES[key] as readonly unknown[]).includes(saved[key])
      ? (saved[key] as Appearance[K])
      : DEFAULT_APPEARANCE[key];
  return {
    mode: pick("mode"),
    accent: pick("accent"),
    corners: pick("corners"),
    textSize: pick("textSize"),
  };
}

const listeners = new Set<() => void>();
let current: Appearance | undefined;

function read(): string | null {
  try {
    return window.localStorage.getItem(APPEARANCE_KEY);
  } catch {
    return null; // Storage can be blocked; the choice then lasts until the page is closed.
  }
}

export const appearanceStore = {
  get(): Appearance {
    current ??= parseAppearance(read());
    return current;
  },
  getOnServer: () => DEFAULT_APPEARANCE,
  set(change: Partial<Appearance>) {
    current = { ...appearanceStore.get(), ...change };
    try {
      window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(current));
    } catch {}
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Reads storage again. For tests. */
  reload() {
    current = undefined;
  },
};

const ATTRIBUTES = ["data-accent", "data-corners", "data-text-size"];

export function applyAppearance(root: HTMLElement, look: Appearance, systemDark: boolean) {
  const dark = look.mode === "dark" || (look.mode === "system" && systemDark);
  root.classList.toggle("dark", dark);
  root.setAttribute("data-accent", look.accent);
  root.setAttribute("data-corners", look.corners);
  root.setAttribute("data-text-size", look.textSize);
}

export function clearAppearance(root: HTMLElement) {
  root.classList.remove("dark");
  ATTRIBUTES.forEach((name) => root.removeAttribute(name));
}
