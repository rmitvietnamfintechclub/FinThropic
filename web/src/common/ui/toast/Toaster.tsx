"use client";

import { useSyncExternalStore } from "react";
import { SwipeToast } from "./SwipeToast";
import { toastList, type ToastItem } from "./toastStore";
import "./toast.css";

/**
 * Where every toast on the site appears: bottom right, or along the bottom on phones. It sits in
 * the root layout, so both live regions are on the page before any message arrives, which is what
 * lets screen readers announce it. Errors interrupt; other messages wait their turn.
 */
export function Toaster() {
  const items = useSyncExternalStore(toastList.subscribe, toastList.get, toastList.getOnServer);
  const draw = (list: ToastItem[]) =>
    list.map((item) => <SwipeToast key={`${item.id}-${item.version}`} item={item} />);

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-[100] flex flex-col gap-2.5 sm:right-8 sm:bottom-8 sm:left-auto sm:w-[356px]">
      <div role="status" aria-live="polite" className="flex flex-col gap-2.5 empty:hidden">
        {draw(items.filter((item) => item.tone !== "error"))}
      </div>
      <div role="alert" className="flex flex-col gap-2.5">
        {draw(items.filter((item) => item.tone === "error"))}
      </div>
    </div>
  );
}
