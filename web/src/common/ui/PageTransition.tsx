import { ViewTransition, type ReactNode } from "react";

/**
 * Around the content of one admin page: it fades in when a link opens the page, and slides a little
 * when the link says which way it goes (transitionTypes "nav-forward" or "nav-back"). The page that
 * leaves goes at once: a scrolled one would be drawn over the sidebar. Values: globals.css.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition
      enter={{
        "nav-forward": "page-forward",
        "nav-back": "page-back",
        default: "page-fade",
      }}
      default="none"
    >
      <div>{children}</div>
    </ViewTransition>
  );
}
