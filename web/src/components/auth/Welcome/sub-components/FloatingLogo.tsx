import Image from "next/image";

// The still of the logo from the intro video, floating in 3D (docs/design/THEME.md).
const LOGO = { src: "/brand/finthropic-logo.png", width: 624, height: 477 };

/** Darker copies stacked behind the front face give the flat artwork a thickness when it tilts. */
const DEPTH_LAYERS = [5, 4, 3, 2, 1];
const LAYER_GAP_PX = 3;

export function FloatingLogo() {
  return (
    <div className="w-[min(18rem,78vw)] sm:w-96 lg:w-[28rem] xl:w-[36rem]">
      <div className="welcome-stage">
        <div className="welcome-float">
          {DEPTH_LAYERS.map((layer) => (
            <Image
              key={layer}
              {...LOGO}
              alt=""
              aria-hidden
              loading="eager"
              unoptimized
              className="welcome-depth"
              style={{ transform: `translateZ(${-layer * LAYER_GAP_PX}px)` }}
            />
          ))}
          {/* The front face. The liquid reveal lines its white copy up with this one. */}
          <Image
            {...LOGO}
            data-hero-logo
            alt="FinThropic logo"
            loading="eager"
            unoptimized
            className="relative h-auto w-full"
          />
        </div>
      </div>
      <div aria-hidden className="welcome-shadow" />
    </div>
  );
}
