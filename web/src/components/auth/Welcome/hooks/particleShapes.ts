// The pictures the welcome page's particles form, one per screen. Each is drawn on a hidden canvas and
// turned into points: x, y, z (about -1 to 1) and r, g, b. No club content: only simple marks.

export const FLOATS_PER_POINT = 6;
const SIZE = 360;
const GOLD = "#e4b550";
const PALE = "#dfe5ff";
const BLUE = "#5b78ff";
/** This share of the points never joins a picture and stays around it as dust. */
const DUST = 0.1;
/** The mark fills this share of the logo file from the top; the name is below it. */
const MARK_SHARE = 0.66;

type Draw = (context: CanvasRenderingContext2D) => void;

function page(c: CanvasRenderingContext2D, x: number, y: number, w: number, colour: string) {
  const h = w * 1.3;
  c.strokeStyle = colour;
  c.lineWidth = 5;
  c.beginPath();
  c.roundRect(x, y, w, h, 8);
  c.stroke();
  c.fillStyle = colour;
  for (let line = 0; line < 6; line += 1) {
    c.fillRect(x + w * 0.16, y + h * (0.16 + line * 0.12), w * (line % 3 === 2 ? 0.42 : 0.68), 5);
  }
}

function bubble(
  c: CanvasRenderingContext2D,
  [x, y, w, h]: [number, number, number, number],
  colour: string,
  word: string,
  tail: number,
) {
  c.strokeStyle = c.fillStyle = colour;
  c.lineWidth = 9;
  c.lineJoin = "round";
  c.beginPath();
  c.roundRect(x, y, w, h, 26);
  c.stroke();
  c.beginPath();
  c.moveTo(x + tail - 18, y + h);
  c.lineTo(x + tail, y + h + 30);
  c.lineTo(x + tail + 18, y + h);
  c.fill();
  c.font = `800 ${h * 0.62}px sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(word, x + w / 2, y + h / 2 + 5);
}

/** "Ask" and "Hỏi": the question, in either language. */
const question: Draw = (c) => {
  bubble(c, [20, 40, 220, 116], GOLD, "Ask", 54);
  bubble(c, [120, 200, 220, 116], PALE, "Hỏi", 166);
};

const documents: Draw = (c) => {
  const pages: [number, number, string][] = [
    [-0.26, 72, BLUE],
    [0.26, 288, BLUE],
    [0, 180, PALE],
  ];
  for (const [turn, x, colour] of pages) {
    c.save();
    c.translate(x, turn === 0 ? 180 : 196);
    c.rotate(turn);
    // Each sheet covers the one behind it, so its edges stay clear.
    c.globalCompositeOperation = "destination-out";
    c.fillRect(-70, -90, 140, 180);
    c.globalCompositeOperation = "source-over";
    page(c, -62, -80, 124, colour);
    c.restore();
  }
};

/** One page with the passage that holds the answer marked in gold. */
const source: Draw = (c) => {
  c.strokeStyle = PALE;
  c.lineWidth = 6;
  c.beginPath();
  c.roundRect(70, 14, 220, 332, 14);
  c.stroke();
  c.fillStyle = PALE;
  for (const y of [50, 74, 98, 246, 270, 294]) {
    c.fillRect(98, y, y === 98 || y === 294 ? 96 : 164, 7);
  }
  c.fillStyle = GOLD;
  c.beginPath();
  c.roundRect(86, 142, 188, 60, 8);
  c.fill();
};

/** A magnifying glass with nothing in it. */
const nothingFound: Draw = (c) => {
  c.strokeStyle = GOLD;
  c.lineCap = "round";
  c.lineWidth = 22;
  c.beginPath();
  c.arc(152, 150, 104, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = 34;
  c.beginPath();
  c.moveTo(236, 234);
  c.lineTo(320, 318);
  c.stroke();
  c.strokeStyle = PALE;
  c.lineWidth = 12;
  c.beginPath();
  c.moveTo(112, 150);
  c.lineTo(192, 150);
  c.stroke();
};

function points(draw: Draw, count: number, depth: number): Float32Array | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  draw(context);
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  const filled: number[] = [];
  for (let i = 0; i < SIZE * SIZE; i += 1) if (data[i * 4 + 3] > 128) filled.push(i);
  if (filled.length === 0) return null;

  const result = new Float32Array(count * FLOATS_PER_POINT);
  const dustFrom = Math.floor(count * (1 - DUST));
  for (let i = 0; i < count; i += 1) {
    const at = i * FLOATS_PER_POINT;
    if (i >= dustFrom) {
      const spread = () => (Math.random() - 0.5) * 5;
      result.set([spread(), spread(), spread() * 0.5, 0.45, 0.55, 1], at);
      continue;
    }
    const pixel = filled[Math.floor(Math.random() * filled.length)];
    let [r, g, b] = [0, 1, 2].map((channel) => data[pixel * 4 + channel] / 255);
    // The logo's navy half cannot be seen on the dark stage, so its dark points turn pale.
    if (0.3 * r + 0.59 * g + 0.11 * b < 0.35) [r, g, b] = [0.87, 0.9, 1];
    const x = ((pixel % SIZE) + Math.random()) / SIZE;
    const y = (Math.floor(pixel / SIZE) + Math.random()) / SIZE;
    result.set([x * 2 - 1, 1 - y * 2, (Math.random() - 0.5) * depth, r, g, b], at);
  }
  return result;
}

/** One set of points per screen, in page order. Null when the browser cannot draw them. */
export function buildShapes(logo: HTMLImageElement, count: number): Float32Array[] | null {
  // The mark only: the name under it is too fine for particles, and the headline says it.
  const width = logo.naturalWidth;
  const side = logo.naturalHeight * MARK_SHARE;
  const drawLogo: Draw = (c) =>
    c.drawImage(logo, (width - side) / 2, 0, side, side, 0, 0, SIZE, SIZE);
  const shapes = [
    points(drawLogo, count, 0.16),
    points(question, count, 0.08),
    points(documents, count, 0.12),
    points(source, count, 0.1),
    points(nothingFound, count, 0.18),
  ];
  return shapes.every((shape) => shape !== null) ? shapes : null;
}

/**
 * Where the page is between two pictures. `position` counts screens (1.5 is halfway from the second
 * to the third). Each picture holds still around its own screen, so its text can be read.
 */
export function morphAt(position: number, shapeCount: number) {
  const clamped = Math.min(Math.max(position, 0), shapeCount - 1);
  const from = Math.min(Math.floor(clamped), shapeCount - 2);
  const mix = Math.min(Math.max((clamped - from - 0.2) / 0.6, 0), 1);
  return { from, mix };
}
