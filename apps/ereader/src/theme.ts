/**
 * Ink and Paper design tokens for the reader, the same system as the main
 * mobile app (apps/mobile/src/theme.ts, apps/mobile/docs/DESIGN.md). The colour
 * values are a copy of packages/core/tokens.json that scripts/check-tokens.mjs
 * keeps honest. Components read from here; no hex literals elsewhere.
 */
import { Platform, type TextStyle } from "react-native";

export const colors = {
  paper: "#F1F0ED",
  surface: "#FFFFFF",
  surfaceSunken: "#F6F5F2",
  raised: "#FFFFFF",
  hover: "#E7E6E2",
  ink: "#1A1918",
  inkBody: "#2B2A28",
  inkSoft: "#6B6964",
  inkFaint: "#85837E",
  hairline: "#E2E0DB",
  hairlineSoft: "#ECEAE6",
  accent: "#1A1918",
  accentPressed: "#000000",
  accentWash: "#ECEBE7",
  marker: "#FFE896",
  markerInk: "#1A1918",
  live: "#2E9E6B",
  liveWash: "#DDF1E4",
  warn: "#A26A00",
  danger: "#C4392B",
  dangerWash: "#F8E7E4",
  onAccent: "#FFFFFF",
} as const;

export type Palette = Record<keyof typeof colors, string>;

export const darkColors: Palette = {
  paper: "#0F0F0E",
  surface: "#181817",
  surfaceSunken: "#121211",
  raised: "#232321",
  hover: "#1E1E1C",
  ink: "#F0EFEC",
  inkBody: "#D6D4CF",
  inkSoft: "#A19F99",
  inkFaint: "#7F7D78",
  hairline: "#2A2A28",
  hairlineSoft: "#292927",
  accent: "#F0EFEC",
  accentPressed: "#FFFFFF",
  accentWash: "#272725",
  marker: "#4D4012",
  markerInk: "#FFE08A",
  live: "#3FBF8A",
  liveWash: "#17301F",
  warn: "#E2B24D",
  danger: "#E06456",
  dangerWash: "#2E2020",
  onAccent: "#151514",
};

/** Modal scrim, the same in both schemes. */
export const scrim = "rgba(15, 15, 14, 0.45)";

/** A highlight on the page: the accent, washed. Pending versus saved is told
 * apart by a dashed outline, not by colour. */
export const highlightFill = {
  light: "rgba(43, 68, 199, 0.22)",
  dark: "rgba(124, 140, 248, 0.28)",
} as const;

/** Copy area: a lighter dim than the scrim, as the page under it is what is
 * being chosen, and a faint lift inside the dragged rectangle. */
export const capture = {
  dim: "rgba(20, 22, 28, 0.28)",
  fill: "rgba(255, 255, 255, 0.18)",
} as const;

/** 4-based spacing scale. Screen gutter = 20. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
  gutter: 20,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 20,
  full: 999,
} as const;

/** The one allowed floating shadow (active sheet, floating bars). Elsewhere use hairlines.
 * shadowColor is the scrim's ink, rgba(20, 22, 28) as hex. */
export const shadow = {
  floating: {
    shadowColor: "#14161C",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
  },
} as const;

// System fallbacks for the two DESIGN.md roles. `serif` renders a serif on both OSes.
const serif = Platform.select({ ios: "Georgia", android: "serif", default: "serif" });
const sans = Platform.select({ ios: "System", android: "sans-serif", default: undefined });

export const fonts = { serif, sans } as const;

type TypeRole = Pick<TextStyle, "fontFamily" | "fontSize" | "lineHeight" | "fontWeight" | "color">;

export type TypeRoles = Record<
  "title" | "docTitle" | "body" | "button" | "label" | "meta",
  TypeRole
>;

/** Build the type scale against a palette so dark mode uses the dark ink. */
export function makeType(c: Palette): TypeRoles {
  return {
    title: { fontFamily: serif, fontSize: 28, lineHeight: 34, fontWeight: "600", color: c.ink },
    docTitle: { fontFamily: serif, fontSize: 18, lineHeight: 24, fontWeight: "500", color: c.ink },
    body: { fontFamily: sans, fontSize: 16, lineHeight: 24, fontWeight: "400", color: c.ink },
    button: { fontFamily: sans, fontSize: 16, lineHeight: 20, fontWeight: "600", color: c.ink },
    label: { fontFamily: sans, fontSize: 14, lineHeight: 18, fontWeight: "500", color: c.inkSoft },
    meta: { fontFamily: sans, fontSize: 13, lineHeight: 16, fontWeight: "400", color: c.inkSoft },
  };
}
