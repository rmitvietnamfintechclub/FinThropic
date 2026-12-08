import Image from "next/image";

/** The first letters of the first and last word of a name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  const letters = picked.map((word) => Array.from(word)[0] ?? "").join("");
  return letters.toLocaleUpperCase() || "?";
}

/** The person's photo, or their initials when there is none. Decorative: the name is beside it. */
export function Avatar({
  name,
  src,
  large = false,
}: {
  name: string;
  src?: string | null;
  large?: boolean;
}) {
  const size = large ? 64 : 36;
  if (src) {
    return (
      <Image
        src={src}
        alt=""
        width={size}
        height={size}
        // Already small, and a data URL cannot go through the image optimiser.
        unoptimized
        className={`flex-none rounded-full object-cover ${large ? "size-16" : "size-9"}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`inline-grid flex-none place-items-center rounded-full bg-brand-gold font-semibold text-on-gold ${large ? "size-16 text-xl" : "size-9 text-sm"}`}
    >
      {initialsOf(name)}
    </span>
  );
}
