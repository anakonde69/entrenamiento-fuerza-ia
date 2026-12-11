import React from "react";
import { SessionRating } from "../types";
import { RATING_QUESTIONS, ratingColor, ratingFace, hasAnyRating } from "../utils/sessionRating";

export default function SessionRatingBadges({ rating, onEdit }: { rating?: SessionRating; onEdit?: () => void }) {
  if (!hasAnyRating(rating)) {
    return onEdit ? (
      <button
        type="button"
        onClick={onEdit}
        className="text-[10px] font-mono font-bold text-zinc-400 hover:text-white border border-dashed border-zinc-700 rounded-lg px-2 py-1 cursor-pointer"
      >
        + Valorar sesión
      </button>
    ) : null;
  }
  return (
    <div className="grid grid-cols-3 gap-1.5" onClick={onEdit} role={onEdit ? "button" : undefined}>
      {RATING_QUESTIONS.map(q => {
        const v = rating![q.key];
        if (typeof v !== "number") return <div key={q.key} />;
        return (
          <div
            key={q.key}
            className={`rounded-lg px-1.5 py-1 text-center border border-white/10 ${onEdit ? "cursor-pointer" : ""}`}
            style={{ backgroundColor: ratingColor(q, v) + "33" }}
            title="Toca para editar la valoración"
          >
            <span className="text-[9px] font-mono text-zinc-300 uppercase block leading-tight">{q.short}</span>
            <span className="text-sm font-bold text-white">
              {ratingFace(q, v)} <span className="font-mono text-xs" style={{ color: ratingColor(q, v) }}>{v}/10</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
