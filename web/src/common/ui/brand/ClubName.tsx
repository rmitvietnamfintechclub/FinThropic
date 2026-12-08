// "RMIT Vietnam FinTech Club", coloured like the club logo: "Fin" gold, "Tech Club" navy, the rest
// ink. A brand-name exception to the theme rules (docs/design/THEME.md): use it for this name only.
// Used beside the mark in the brand header. `partClassName` decides how the two parts wrap.
export function ClubName({ partClassName }: { partClassName: string }) {
  return (
    <>
      <span className={`${partClassName} text-ink`}>RMIT Vietnam</span>{" "}
      <span className={`${partClassName} text-brand-navy`}>
        <span className="text-brand-gold">Fin</span>Tech Club
      </span>
    </>
  );
}
