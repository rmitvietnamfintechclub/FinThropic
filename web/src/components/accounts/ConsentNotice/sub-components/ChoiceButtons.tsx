import { LoaderCircle } from "lucide-react";
import { BUTTON_BASE, NAVY_SPECULAR, PLAIN_SPECULAR } from "@/common/ui/brand/buttonStyle";
import SpecularButton from "@/common/ui/SpecularButton";
import type { Choice } from "../hooks/useConsentNotice.hook";

const SIZE = { ...BUTTON_BASE, width: "100%" };

// On this page the specular light shows only on the button under the pointer: nothing at rest, and
// a reach of 1 px (the smallest the component takes), so a button nearby does not light up.
const HOVER_ONLY = { idleIntensity: 0, proximity: 1 };
// At rest each button is plain. Accept's edge is its own navy; Decline keeps its grey edge, which
// is what makes a white button visible on a white card.
const ACCEPT = { ...NAVY_SPECULAR, ...HOVER_ONLY, baseColor: NAVY_SPECULAR.tint };
const DECLINE = { ...PLAIN_SPECULAR, ...HOVER_ONLY };

const Spinner = () => <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />;

/** Decline and Accept. Accept is the navy primary; both are as large and easy to reach. */
export function ChoiceButtons({
  pending,
  onAccept,
  onDecline,
}: {
  pending: Choice | null;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    // On phones Accept sits on top; from 640 px they share a row, in reading order.
    <div className="flex flex-col-reverse gap-3 sm:grid sm:grid-cols-2">
      <SpecularButton {...DECLINE} style={SIZE} disabled={pending !== null} onClick={onDecline}>
        {pending === "decline" ? (
          <>
            <Spinner />
            Signing out…
          </>
        ) : (
          "Decline"
        )}
      </SpecularButton>
      <SpecularButton {...ACCEPT} style={SIZE} disabled={pending !== null} onClick={onAccept}>
        {pending === "accept" ? (
          <>
            <Spinner />
            Saving…
          </>
        ) : (
          "Accept"
        )}
      </SpecularButton>
    </div>
  );
}
