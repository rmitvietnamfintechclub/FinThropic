// Runs before the first paint, so a reload in dark mode does not flash white. It repeats the rules
// of src/common/ui/appearance/appearanceStore.ts, only for the pages that follow the chosen look.
(function () {
  if (!/^\/chat(\/|$)/.test(location.pathname)) return;
  try {
    var saved = JSON.parse(localStorage.getItem("finthropic-appearance") || "{}") || {};
    var pick = function (value, choices) {
      return choices.indexOf(value) >= 0 ? value : choices[0];
    };
    var mode = pick(saved.mode, ["light", "dark", "system"]);
    var root = document.documentElement;
    var systemDark = matchMedia("(prefers-color-scheme: dark)").matches;
    root.classList.toggle("dark", mode === "dark" || (mode === "system" && systemDark));
    root.setAttribute("data-accent", pick(saved.accent, ["club", "ocean", "forest", "plum"]));
    root.setAttribute("data-corners", pick(saved.corners, ["rounded", "square"]));
    root.setAttribute("data-text-size", pick(saved.textSize, ["default", "large"]));
  } catch (error) {
    // The page then starts in the default look.
  }
})();
