import { ArrowRight } from "lucide-react";
import SpecularButton from "@/common/ui/SpecularButton";
import { BUTTON_BASE, GOLD_SPECULAR, NAVY_SPECULAR } from "@/common/ui/brand/buttonStyle";

/** A link that looks like the page's button, with an arrow badge. It stays a real link. */
export function PillLink({
  href,
  children,
  tone = "navy",
}: {
  href: string;
  children: string;
  /** Gold is for the dark stage, where navy cannot be seen. */
  tone?: "navy" | "gold";
}) {
  const gold = tone === "gold";
  return (
    <SpecularButton
      {...(gold ? GOLD_SPECULAR : NAVY_SPECULAR)}
      href={href}
      className="group"
      style={{
        ...BUTTON_BASE,
        padding: "0 0.375rem 0 1.5rem",
        ...(gold && { outlineColor: "#ffffff" }),
      }}
    >
      {children}
      <span className="ml-1.5 grid size-9 place-items-center rounded-full bg-white text-ink">
        <ArrowRight
          aria-hidden
          className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
        />
      </span>
    </SpecularButton>
  );
}
