import "server-only";

// Content Security Policy for pages (PBI-011.3, docs/adr/0010-security-baseline.md), following
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md. web/src/proxy.ts makes a
// nonce per request and sets the policy; Next.js reads the nonce from the request header and adds
// it to its own scripts, and the root layout adds it to the scripts that run before the first paint.
// API routes get a fixed policy in next.config.ts.

export const CSP_HEADER = "Content-Security-Policy";
/** Request header that carries the nonce to the root layout. Never sent to the browser. */
export const NONCE_HEADER = "x-nonce";

/** 128 random bits, base64. A fresh one for every page request. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export type PagePolicyInput = {
  nonce: string;
  /** NEXT_PUBLIC_SUPABASE_URL; only its origin is used. */
  supabaseUrl: string;
  /** Development needs eval for React's debugging and inline styles for the dev overlay and hot
   * reload, which add <style> elements without the nonce (Next.js CSP guide). */
  isDev: boolean;
};

export function buildPagePolicy({ nonce, supabaseUrl, isDev }: PagePolicyInput): string {
  const supabase = new URL(supabaseUrl).origin;
  // A nonce turns 'unsafe-inline' off, so development drops it from the style sources.
  const styleElements = isDev ? "'self' 'unsafe-inline'" : `'self' 'nonce-${nonce}'`;
  return [
    "default-src 'self'",
    // 'strict-dynamic': a script with the nonce may load others; 'self' and hosts are then ignored.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // <style> and <link rel=stylesheet>: same origin or the nonce. style-src-elem repeats it because
    // a browser that knows style-src-attr reads the two split directives instead of style-src.
    `style-src ${styleElements}`,
    `style-src-elem ${styleElements}`,
    // style="" attributes. React renders `style` props (the landing hero, React Bits motion, chat)
    // as attributes in the server HTML, and a nonce cannot cover an attribute: without this every
    // page logs violations and the hero loses its look. An attribute cannot run script, and
    // img-src still limits any url() in it. See docs/adr/0025-content-security-policy.md.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "media-src 'self'",
    `connect-src 'self' ${supabase}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
