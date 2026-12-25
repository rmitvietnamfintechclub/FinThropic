import "./styles/bands.css";

const REPEAT = Array.from({ length: 6 }, (_, i) => i);

/** Two crossing bands of huge words. They move with the scroll, so they rest when the reader does. */
export function Bands() {
  return (
    <div aria-hidden className="bands relative mt-20 flex h-[22rem] items-center lg:h-[44rem]">
      <div className="band band-back bg-[#2f4bff] text-white">
        <p>
          {REPEAT.map((i) => (
            <span key={i}>Check the source.</span>
          ))}
        </p>
      </div>
      <div className="band bg-brand-gold text-ink">
        <p>
          {REPEAT.map((i) => (
            <span key={i}>Ask the club.</span>
          ))}
        </p>
      </div>
    </div>
  );
}
