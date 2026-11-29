// lib/chart-engine/annotations/types.ts
// Professional Mode (2026-11-19) - the market-structure annotations drawn on the native chart:
// zones (FVG, order blocks, breakers, premium / discount / OTE), support / resistance levels with touch counts,
// structure breaks (BOS / CHoCH), liquidity sweeps, chart patterns and session markers.
// Every annotation is anchored in REAL time / price space (never pixels), exactly like DrawingObject, and is
// computed by pure functions from the candle series (compute.ts). These are DESCRIPTIVE structure maps: they say
// where price did something, not where it will go. Our own tests found no reliable directional edge in these
// concepts, so no annotation carries a prediction.

export type AnnotationGroup = "zones" | "levels" | "structure" | "pdOte" | "sessions" | "patterns" | "at24";

export const ANNOTATION_GROUPS: readonly AnnotationGroup[] = ["zones", "levels", "structure", "pdOte", "sessions", "patterns"];

export const ANNOTATION_GROUP_LABELS: Record<AnnotationGroup, string> = {
  zones: "Zones (OB / FVG)",
  levels: "S/R levels",
  structure: "Structure (BOS / CHoCH / sweep)",
  pdOte: "Premium / discount / OTE",
  sessions: "Sessions (London / New York)",
  patterns: "Patterns",
  at24: "AT24 indicators (demo)",
};

export type ZoneKind = "fvg" | "orderBlock" | "breaker" | "premium" | "discount" | "ote" | "zonePro" | "session";
export type Bias = "bullish" | "bearish";

interface Base {
  id: string;
  group: AnnotationGroup;
  /** Short label drawn on the chart ("Supply OB", "CHoCH", "Double Top", ...). */
  label: string;
}

export interface ZoneAnnotation extends Base {
  type: "zone";
  kind: ZoneKind;
  bias: Bias | null;
  /** Epoch ms of the candle where the zone starts (its left edge). */
  startTime: number;
  /** Epoch ms where the zone ends; null = extends to the right edge (still active). */
  endTime: number | null;
  low: number;
  high: number;
}

export interface LevelAnnotation extends Base {
  type: "level";
  price: number;
  touches: number;
  startTime: number;
}

export interface StructureAnnotation extends Base {
  type: "structure";
  kind: "BOS" | "CHoCH";
  bias: Bias;
  /** The swing point that was broken (left end of the line) and the candle that broke it (right end). */
  fromTime: number;
  toTime: number;
  price: number;
}

export interface MarkerAnnotation extends Base {
  type: "marker";
  kind: "sweep" | "setup";
  bias: Bias;
  time: number;
  price: number;
}

export interface PatternAnnotation extends Base {
  type: "pattern";
  kind: "doubleTop" | "doubleBottom";
  /** The two peaks / troughs and the neckline. */
  t1: number;
  t2: number;
  price1: number;
  price2: number;
  neckline: number;
}

export interface SessionAnnotation extends Base {
  type: "session";
  session: "LDN" | "NY";
  time: number;
}

/** AT24 Divergence Pro (demo): an RSI divergence between two confirmed swings; the line joins the two swing extremes. No plan, no scorecard. */
export interface DivergenceAnnotation extends Base {
  type: "divergence";
  bias: Bias;
  t1: number;
  t2: number;
  price1: number;
  price2: number;
}

/** AT24 Regime Pulse (demo): a small badge in the chart corner with the current regime, trend quality and volatility rank. */
export interface RegimeAnnotation extends Base {
  type: "regime";
  regime: "TREND" | "STRONG TREND" | "RANGE" | "CHOP" | "QUIET" | "MIXED";
  er: number;
  rank: number;
  /** Squeeze Meter state text ("SQUEEZE ON 8 bars" / "released 2 bars ago"), empty when there is no squeeze. */
  squeeze: string;
}

/** A labelled horizontal line from startTime to the right edge (AT24 Round Levels, Expected Range). colorKey picks the palette entry. */
export interface HLineAnnotation extends Base {
  type: "hline";
  price: number;
  startTime: number;
  colorKey: "gold" | "aqua" | "red" | "green" | "grey";
  dashed: boolean;
}

export type ChartAnnotation = ZoneAnnotation | LevelAnnotation | StructureAnnotation | MarkerAnnotation | PatternAnnotation | SessionAnnotation | DivergenceAnnotation | RegimeAnnotation | HLineAnnotation;

export interface AnnotationCounts {
  total: number;
  lines: number;
  zones: number;
  markers: number;
  levels: number;
  patterns: number;
  sessions: number;
  at24: number;
}

export interface AnnotationResult {
  annotations: ChartAnnotation[];
  /** AT24 demo indicators (group "at24"). Kept apart from `annotations` on purpose: the trade plan, readout and blog charts read `annotations` and must never be influenced by the demo layer. */
  at24?: ChartAnnotation[];
  counts: AnnotationCounts;
  /** Swing size parameter and ATR used - shown in the panel so the numbers can be re-checked. */
  params: { swingBars: number; atr: number };
}

/** Which annotation groups are visible. Everything is off in "clean chart" mode. */
export type AnnotationLayers = Record<AnnotationGroup, boolean>;

export const ALL_LAYERS_ON: AnnotationLayers = { zones: true, levels: true, structure: true, pdOte: true, sessions: true, patterns: true, at24: true };
export const ALL_LAYERS_OFF: AnnotationLayers = { zones: false, levels: false, structure: false, pdOte: false, sessions: false, patterns: false, at24: false };

/** Everything the Layers popup controls: the annotation groups, the on-chart trade plan box, and the user's own drawings. */
export type ChartLayers = AnnotationLayers & { plan: boolean; drawings: boolean };

/** Default after Analyze: the structure map and the plan box on; session lines and chart patterns off (they clutter the chart, one click turns them on). */
export const PRO_LAYERS_DEFAULT: ChartLayers = { zones: true, levels: true, structure: true, pdOte: true, sessions: true, patterns: false, at24: false, plan: true, drawings: true };

/** "Clean chart": every AI layer off, the user's own drawings stay. */
export const PRO_LAYERS_CLEAN: ChartLayers = { zones: false, levels: false, structure: false, pdOte: false, sessions: false, patterns: false, at24: false, plan: false, drawings: true };
