/**
 * Selfnote design tokens (UI v2, "desk and sheet"), the single source of truth
 * for the mobile UI. See apps/mobile/docs/DESIGN.md. Components must read from
 * here; no hard-coded hex elsewhere. Swapping `colors` is what makes dark mode
 * a value change rather than a refactor. The values are a copy of
 * packages/core/tokens.json, checked by scripts/check-tokens.mjs.
 */
import { Platform, type TextStyle } from "react-native";
import { labelTint, type TintName } from "@selfnote/core";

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
  // Content tints (tokens.json "tints"): labels, page icons, callouts, due
  // chips. <name>Bg with <name>Ink text is a chip; <name>Solid is a glyph.
  violetBg: "#ECE5FA",
  violetInk: "#5B3BA8",
  violetSolid: "#6E4FC9",
  amberBg: "#FBEBC8",
  amberInk: "#7A5200",
  amberSolid: "#A26A00",
  blueBg: "#EAF1FB",
  blueInk: "#1D4F91",
  blueSolid: "#2F6BBF",
  greenBg: "#DDF1E4",
  greenInk: "#1F6B43",
  greenSolid: "#2F7D55",
  roseBg: "#FBE1E6",
  roseInk: "#9B2C47",
  roseSolid: "#B5415C",
} as const;

/** Dark palette: the same keys as `colors`, resolved by ThemeProvider. */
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
  violetBg: "#2A2145",
  violetInk: "#C3AEF5",
  violetSolid: "#A58BF0",
  amberBg: "#3A2D0E",
  amberInk: "#F0C766",
  amberSolid: "#E2B24D",
  blueBg: "#18263C",
  blueInk: "#A9CBF5",
  blueSolid: "#7FB0F0",
  greenBg: "#17301F",
  greenInk: "#8FD3A8",
  greenSolid: "#6FC494",
  roseBg: "#3D1A23",
  roseInk: "#F2A3B5",
  roseSolid: "#EE8FA5",
};

/** Resolve a palette from the OS color scheme. */
export function resolveColors(scheme: "light" | "dark" | null | undefined) {
  return scheme === "dark" ? darkColors : colors;
}

export type { TintName };

/** One content tint in a palette: `bg` with `ink` text is a chip, `solid` a glyph. */
export interface Tint {
  bg: string;
  ink: string;
  solid: string;
}

export function tint(c: Palette, name: TintName): Tint {
  return { bg: c[`${name}Bg`], ink: c[`${name}Ink`], solid: c[`${name}Solid`] };
}

/**
 * A label's tint in a palette. The tint is picked by labelTint in
 * @selfnote/core, the same function the web app uses, so a label has the same
 * colour on every client.
 */
export function labelColors(c: Palette, label: { name: string; color?: string | null }): Tint {
  return tint(c, labelTint(label));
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
  /** The top corners of the list sheet on Pages. */
  sheet: 22,
  full: 999,
} as const;

/**
 * The load-bearing sizes (DESIGN.md, Sizes): rows and sheet items 52, bars 56,
 * the tab bar 56 plus the bottom safe area, every target at least 44 and most
 * 48.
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
  /** The search field on the desk. */
  search: 46,
  /** A filter chip on the desk (the Pages label row). */
  chip: 30,
  /** A label chip in a page's meta row, and other chips inside rows. */
  chipSmall: 24,
} as const;

/**
 * On a tablet, list screens centre their content in one column this wide
 * (DESIGN.md, Tablets). Phones are narrower, so it changes nothing there.
 * Spread `layout.column` into a content style.
 */
export const layout = {
  column: { width: "100%", maxWidth: 720, alignSelf: "center" },
} as const;

/** The one scrim behind sheets and dialogs (tokens.json "scrim"). */
export const scrim = "rgba(15, 15, 14, 0.45)";

/** Behind a full-screen image preview: near black in both themes. */
export const lightbox = "rgba(0, 0, 0, 0.85)";

/**
 * The one floating shadow (tokens.json "shadowFloating", as near as a native
 * shadow gets): the FAB, bottom sheets, the toast. Elsewhere use hairlines.
 * The colour is the light ink in both themes; on the dark desk it barely
 * shows, which is intended.
 */
export const shadow = {
  floating: {
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 6,
  },
  /** A faint lift for things raised off the desk (the search field). */
  raised: {
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
} as const;

// Fonts: Newsreader for the user's words and Inter for the interface, bundled
// (src/fonts.ts) and loaded before the first render. One family per weight,
// because Android does not pick a weight out of a custom family by fontWeight.
// `serif`/`sans` stay as system fallbacks for anything outside the type scale.
const serif = Platform.select({ ios: "Georgia", android: "serif", default: "serif" });
const sans = Platform.select({ ios: "System", android: "sans-serif", default: undefined });

export const fonts = {
  serif,
  sans,
  serifMedium: "Newsreader_500Medium",
  serifSemiBold: "Newsreader_600SemiBold",
  sansRegular: "Inter_400Regular",
  sansMedium: "Inter_500Medium",
  sansSemiBold: "Inter_600SemiBold",
  /** No mono face is bundled: the system one. */
  mono: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }),
} as const;

type TypeRole = Pick<
  TextStyle,
  "fontFamily" | "fontSize" | "lineHeight" | "fontWeight" | "color" | "letterSpacing"
>;

export type TypeRoles = Record<
  | "screenTitle"
  | "pageTitle"
  | "title"
  | "barTitle"
  | "emptyLine"
  | "rowTitle"
  | "body"
  | "button"
  | "label"
  | "meta",
  TypeRole
>;

/**
 * The phone type scale (DESIGN.md, Type), built against a palette so dark mode
 * uses the dark ink. Newsreader is for the user's words and for screen titles;
 * Inter is for everything that is navigation or a control, page names in rows
 * included. Nothing is set below 12.
 */
export function makeType(c: Palette): TypeRoles {
  return {
    /** A top-level screen's title on the desk (Pages, Tasks, Graph, More). */
    screenTitle: {
      fontFamily: fonts.serifSemiBold,
      fontSize: 34,
      lineHeight: 38,
      letterSpacing: -0.68,
      color: c.ink,
    },
    /** A page's own title. The editor draws it in the WebView; this is the native copy. */
    pageTitle: {
      fontFamily: fonts.serifSemiBold,
      fontSize: 35,
      lineHeight: 39,
      letterSpacing: -0.7,
      color: c.ink,
    },
    /** Sheet and dialog titles, the sign-in wordmark. */
    title: { fontFamily: fonts.serifSemiBold, fontSize: 26, lineHeight: 32, color: c.ink },
    /** The title in a pushed screen's 56 bar (Settings, History). */
    barTitle: { fontFamily: fonts.serifSemiBold, fontSize: 20, lineHeight: 26, color: c.ink },
    /** The one line of an empty state. */
    emptyLine: { fontFamily: fonts.serifMedium, fontSize: 18, lineHeight: 24, color: c.inkSoft },
    /** A page name in a row: navigation, so Inter 16 / 500. */
    rowTitle: { fontFamily: fonts.sansMedium, fontSize: 16, lineHeight: 22, color: c.ink },
    body: { fontFamily: fonts.sansRegular, fontSize: 16, lineHeight: 24, color: c.ink },
    button: { fontFamily: fonts.sansMedium, fontSize: 16, lineHeight: 20, color: c.ink },
    label: { fontFamily: fonts.sansMedium, fontSize: 14, lineHeight: 18, color: c.inkSoft },
    meta: { fontFamily: fonts.sansRegular, fontSize: 13, lineHeight: 17, color: c.inkSoft },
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
