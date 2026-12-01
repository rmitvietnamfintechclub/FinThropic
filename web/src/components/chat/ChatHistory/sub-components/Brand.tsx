import Image from "next/image";

export function Brand() {
  return (
    <p className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
      <Image
        src="/brand/finthropic-logo.png"
        alt=""
        width={32}
        height={32}
        // The logo has dark parts, so in dark mode it sits on a small white tile.
        className="size-8 object-contain dark:rounded-lg dark:bg-white dark:p-0.5"
      />
      FinThropic
    </p>
  );
}
