/**
 * WCAG 2.x contrast helpers. Used by tests to keep every text and icon color on the
 * RMusic green readable (4.5:1 for text, 3:1 for large text and icons).
 */

type Rgb = [number, number, number];

function parseColor(input: string): { rgb: Rgb; alpha: number } {
  const hex = input.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const v = hex[1];
    return {
      rgb: [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)],
      alpha: 1,
    };
  }
  const rgba = input
    .trim()
    .match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (rgba) {
    return {
      rgb: [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])],
      alpha: rgba[4] === undefined ? 1 : Number(rgba[4]),
    };
  }
  throw new Error(`Unsupported color: ${input}`);
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Paints `fg` (hex or rgba) over an opaque `bg` and returns the resulting RGB. */
export function blendOver(fg: string, bg: string): Rgb {
  const top = parseColor(fg);
  const base = parseColor(bg);
  return [0, 1, 2].map((i) =>
    Math.round(top.rgb[i] * top.alpha + base.rgb[i] * (1 - top.alpha))
  ) as Rgb;
}

/** Contrast ratio between a foreground (may be translucent) and an opaque background. */
export function contrastRatio(fg: string, bg: string): number {
  const base = parseColor(bg).rgb;
  const top = blendOver(fg, bg);
  const a = luminance(top);
  const b = luminance(base);
  const [hi, lo] = a >= b ? [a, b] : [b, a];
  return (hi + 0.05) / (lo + 0.05);
}
