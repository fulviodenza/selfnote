/**
 * Selfnote design tokens — the single source of truth for the mobile UI.
 * See apps/mobile/docs/DESIGN.md. Components must read from here; no hard-coded
 * hex or sizing magic numbers elsewhere. Swapping `colors` is what makes dark
 * mode a value change rather than a refactor.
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

/**
 * Dark palette (DESIGN.md §3.1). Groundwork: same keys as `colors`, so wiring a
 * ThemeProvider that resolves by `useColorScheme()` is a value swap, not a rewrite.
 */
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

/** Resolve a palette from the OS color scheme (for future ThemeProvider wiring). */
export function resolveColors(scheme: "light" | "dark" | null | undefined) {
  return scheme === "dark" ? darkColors : colors;
}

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

/**
 * Sizing rules from DESIGN.md §4, the load-bearing touch-target numbers. The
 * mobile column of the shared control sizes (docs/DESIGN.md F4): rows and
 * sheet items 52, bars 56, the tab bar 56 plus the bottom safe area.
 */
export const sizing = {
  minTarget: 48,
  buttonPrimary: 52,
  buttonSecondary: 48,
  input: 52,
  row: 52,
  bar: 56,
  tabBar: 56,
  fab: 56,
  iconVisual: 44,
} as const;

/**
 * On a tablet, list screens centre their content in one column this wide
 * (DESIGN.md §6). Phones are narrower, so it changes nothing there. Spread
 * `layout.column` into a content style.
 */
export const layout = {
  column: { width: "100%", maxWidth: 720, alignSelf: "center" },
} as const;

/** The one scrim behind sheets and dialogs (tokens.json "scrim"). */
export const scrim = "rgba(15, 15, 14, 0.45)";

/** The one allowed floating shadow (FAB, active sheet). Elsewhere use hairlines. */
export const shadow = {
  floating: {
    shadowColor: "#14161C",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 4,
  },
} as const;

// Fonts: Newsreader and Inter Tight, bundled (src/fonts.ts) and loaded before
// the first render. One family per weight, because Android does not pick a
// weight out of a custom family by fontWeight. `serif`/`sans` stay as
// system fallbacks for anything outside the type scale.
const serif = Platform.select({ ios: "Georgia", android: "serif", default: "serif" });
const sans = Platform.select({ ios: "System", android: "sans-serif", default: undefined });

export const fonts = {
  serif,
  sans,
  serifMedium: "Newsreader_500Medium",
  serifSemiBold: "Newsreader_600SemiBold",
  sansRegular: "InterTight_400Regular",
  sansMedium: "InterTight_500Medium",
  sansSemiBold: "InterTight_600SemiBold",
} as const;

type TypeRole = Pick<TextStyle, "fontFamily" | "fontSize" | "lineHeight" | "fontWeight" | "color">;

export type TypeRoles = Record<
  "title" | "docTitle" | "body" | "button" | "label" | "meta",
  TypeRole
>;

/** Build the type scale against a palette so dark mode uses the dark ink. */
export function makeType(c: Palette): TypeRoles {
  return {
    title: { fontFamily: fonts.serifSemiBold, fontSize: 28, lineHeight: 34, color: c.ink },
    docTitle: { fontFamily: fonts.serifMedium, fontSize: 18, lineHeight: 24, color: c.ink },
    body: { fontFamily: fonts.sansRegular, fontSize: 16, lineHeight: 24, color: c.ink },
    button: { fontFamily: fonts.sansSemiBold, fontSize: 16, lineHeight: 20, color: c.ink },
    label: { fontFamily: fonts.sansMedium, fontSize: 14, lineHeight: 18, color: c.inkSoft },
    meta: { fontFamily: fonts.sansRegular, fontSize: 13, lineHeight: 16, color: c.inkSoft },
  };
}

/** Light-mode type roles (kept for static imports / non-themed contexts). */
export const type: TypeRoles = makeType(colors);

/** Expand a small visual control to the 48px minimum touch target. */
export function hitSlop(visualSize: number, target = sizing.minTarget) {
  const pad = Math.max(0, Math.round((target - visualSize) / 2));
  return { top: pad, bottom: pad, left: pad, right: pad };
}

export const motion = { fast: 100, sheet: 220 } as const;

export const theme = { colors, spacing, radius, sizing, layout, shadow, fonts, type, motion, hitSlop };
export type Theme = typeof theme;
