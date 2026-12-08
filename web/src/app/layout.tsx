import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import { IntroSplash } from "@/common/ui/IntroSplash";
import { Toaster } from "@/common/ui/toast/Toaster";
import { NONCE_HEADER } from "@/server/security/csp";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FinThropic",
  description: "Answers from the club's own documents, with citations.",
};

// Every page renders per request: a nonce cannot be in a shell prerendered at build time, and with
// 'strict-dynamic' a script without it does not run (Next.js CSP guide, "Dynamic Rendering
// Requirement"). false lets the layout read the request headers outside <Suspense>.
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // The per-request nonce from src/proxy.ts. With 'strict-dynamic' in the policy, 'self' no longer
  // allows the two scripts below, so they need it.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    // suppressHydrationWarning: intro-gate.js sets data-intro on <html> before React hydrates.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Must run before the first paint (see the file); 0.5 KB, same origin, cached. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/brand/intro-gate.js" nonce={nonce} />
        {/* The chosen look of the signed-in pages, also before the first paint. */}
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script src="/brand/appearance-gate.js" nonce={nonce} />
      </head>
      <body className="min-h-full flex flex-col">
        <IntroSplash src="/brand/finthropic-logo-reveal.mp4" />
        {children}
        {/* Every toast on the site appears here: call toast.show() from client code. */}
        <Toaster />
      </body>
    </html>
  );
}
