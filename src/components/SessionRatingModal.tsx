import React, { useState } from "react";
import { SessionRating } from "../types";
import {
  RATING_COLORS, RATING_FACES, RATING_QUESTIONS,
  ratingColorIndex, valueFromColorIndex,
} from "../utils/sessionRating";

interface Props {
  initial?: SessionRating;
  onSave: (rating: SessionRating) => void;
  onSkip: () => void;
}

export default function SessionRatingModal({ initial, onSave, onSkip }: Props) {
  const [values, setValues] = useState<SessionRating>({ ...(initial || {}) });
  const allAnswered = RATING_QUESTIONS.every(q => typeof values[q.key] === "number");

  return (
    <div className="fixed inset-0 bg-black/95 backdrop-blur-xl z-[140] flex items-center justify-center p-3">
      <div className="bg-zinc-950 border border-red-500/30 rounded-3xl max-w-lg w-full p-5 space-y-5 shadow-2xl max-h-[94vh] overflow-y-auto">
        <div className="text-center space-y-1">
          <span className="text-[10px] font-mono font-black text-red-500 tracking-wider uppercase">Valora tu sesión</span>
          <h2 className="text-lg font-black text-white">¿Cómo ha ido el entreno?</h2>
          <p className="text-xs text-zinc-400">Elige una cara en cada pregunta (verde = mejor, rojo = peor)</p>
        </div>

        {RATING_QUESTIONS.map(q => {
          const val = values[q.key];
          const selIdx = typeof val === "number" ? ratingColorIndex(q, val) : -1;
          return (
            <div key={q.key} className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{q.label}</span>
                {selIdx >= 0 && (
                  <span
                    className="text-xs font-mono font-black px-2 py-0.5 rounded-md text-white"
                    style={{ backgroundColor: RATING_COLORS[selIdx] }}
                  >
                    {val}/10
                  </span>
                )}
              </div>
              <div className="grid grid-cols-10 gap-1">
                {RATING_FACES.map((face, idx) => {
                  const selected = idx === selIdx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setValues(prev => ({ ...prev, [q.key]: valueFromColorIndex(q, idx) }))}
                      className={`aspect-square rounded-full flex items-center justify-center text-lg sm:text-xl transition-all cursor-pointer ${
                        selected ? "scale-110 ring-2 ring-white shadow-lg" : selIdx >= 0 ? "opacity-45" : "opacity-90 hover:opacity-100"
                      }`}
                      style={{ backgroundColor: RATING_COLORS[idx] }}
                      title={`${valueFromColorIndex(q, idx)}/10`}
                    >
                      {face}
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-zinc-500">
                <span>{q.higherIsBetter ? q.highLabel : q.lowLabel}</span>
                <span>{q.higherIsBetter ? q.lowLabel : q.highLabel}</span>
              </div>
            </div>
          );
        })}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onSkip}
            className="flex-1 py-2.5 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white text-xs font-bold uppercase cursor-pointer"
          >
            Omitir
          </button>
          <button
            type="button"
            disabled={!allAnswered}
            onClick={() => onSave(values)}
            className="flex-[2] py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black uppercase cursor-pointer"
          >
            Guardar valoración
          </button>
        </div>
      </div>
    </div>
  );
}
