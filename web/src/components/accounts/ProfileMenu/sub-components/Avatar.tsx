/** The first letters of the first and last word of a name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  const letters = picked.map((word) => Array.from(word)[0] ?? "").join("");
  return letters.toLocaleUpperCase() || "?";
}

/** There is no photo upload: the avatar is the person's initials. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-grid flex-none place-items-center rounded-full bg-brand-gold font-semibold text-on-gold ${large ? "size-16 text-xl" : "size-9 text-sm"}`}
    >
      {initialsOf(name)}
    </span>
  );
}
