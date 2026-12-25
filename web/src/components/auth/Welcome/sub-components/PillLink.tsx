import { ArrowRight } from "lucide-react";
import SpecularButton from "@/common/ui/SpecularButton";
import { BUTTON_BASE, GOLD_SPECULAR } from "@/common/ui/brand/buttonStyle";

/** A link that looks like the page's button, with an arrow badge. It stays a real link.
 * Gold, because navy cannot be seen on the dark ground. */
export function PillLink({ href, children }: { href: string; children: string }) {
  return (
    <SpecularButton
      {...GOLD_SPECULAR}
      href={href}
      className="group"
      style={{
        ...BUTTON_BASE,
        padding: "0 0.375rem 0 1.5rem",
        outlineColor: "#ffffff",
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
