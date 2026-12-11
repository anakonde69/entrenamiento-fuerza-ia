import { SessionRating } from "../types";

/** 10 niveles de verde (índice 0) a rojo (índice 9) */
export const RATING_COLORS: string[] = [
  "#16a34a", "#22c55e", "#65a30d", "#84cc16", "#eab308",
  "#f59e0b", "#f97316", "#ea580c", "#dc2626", "#991b1b",
];

/** Caras de la más feliz (verde) a la peor (rojo) */
export const RATING_FACES: string[] = ["😁", "😄", "😊", "🙂", "😐", "😕", "😟", "😣", "😫", "😵"];

export type RatingKey = "startFatigue" | "satisfaction" | "endFatigue";

export interface RatingQuestion {
  key: RatingKey;
  label: string;
  short: string;
  /** true → valor alto es bueno (satisfacción) */
  higherIsBetter: boolean;
  lowLabel: string;
  highLabel: string;
}

export const RATING_QUESTIONS: RatingQuestion[] = [
  { key: "startFatigue", label: "Cansancio al inicio de la sesión", short: "Cansancio inicio", higherIsBetter: false, lowLabel: "Muy fresco", highLabel: "Agotado" },
  { key: "satisfaction", label: "Satisfacción general con la sesión", short: "Satisfacción", higherIsBetter: true, lowLabel: "Nada satisfecho", highLabel: "Muy satisfecho" },
  { key: "endFatigue", label: "Cansancio al final de la sesión", short: "Cansancio final", higherIsBetter: false, lowLabel: "Muy fresco", highLabel: "Agotado" },
];

/** Índice de color (0 verde … 9 rojo) para un valor 1–10 */
export function ratingColorIndex(q: RatingQuestion, value: number): number {
  const v = Math.min(10, Math.max(1, Math.round(value)));
  return q.higherIsBetter ? 10 - v : v - 1;
}

/** Valor 1–10 a partir de la posición visual (0 verde … 9 rojo) */
export function valueFromColorIndex(q: RatingQuestion, idx: number): number {
  return q.higherIsBetter ? 10 - idx : idx + 1;
}

export function ratingColor(q: RatingQuestion, value: number): string {
  return RATING_COLORS[ratingColorIndex(q, value)];
}

export function ratingFace(q: RatingQuestion, value: number): string {
  return RATING_FACES[ratingColorIndex(q, value)];
}

export function hasAnyRating(r?: SessionRating | null): boolean {
  return !!r && RATING_QUESTIONS.some(q => typeof r[q.key] === "number" && (r[q.key] as number) > 0);
}
