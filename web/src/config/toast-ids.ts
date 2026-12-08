// Ids of toasts that one package shows and another closes (packages cannot import each other).
export const TOAST_IDS = {
  /** A message waiting for the person on the sign-in page, such as after declining. */
  signInNotice: "sign-in-notice",
} as const;
