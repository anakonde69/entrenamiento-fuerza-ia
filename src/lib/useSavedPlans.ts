import { useEffect, useState } from 'react';
import { doc, FieldPath, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { safeGetItem, safeSetItem, safeRemoveItem } from './storage';
import type { SavedWorkoutPlan } from '../types';

type Plans = Record<string, SavedWorkoutPlan | null>;
const legacyKey = 'cached_saved_workout_plans';

function readCache(key: string): Plans {
  try {
    const cached = safeGetItem(key);
    if (cached) return JSON.parse(cached) ?? {};
    const legacy = JSON.parse(safeGetItem(legacyKey) || '[]');
    if (Array.isArray(legacy)) return Object.fromEntries(legacy.map(p => [p.id, p]));
  } catch (error) {
    console.warn('No se pudieron leer los planes locales', error);
  }
  return {};
}

// Las fotos incrustadas se recuperan del catálogo, no del documento del perfil.
function compact(plan: SavedWorkoutPlan): SavedWorkoutPlan {
  return { ...plan, exercises: plan.exercises.map(ex => ({
    ...ex, imageUrl: ex.imageUrl?.startsWith('data:') ? '' : ex.imageUrl || ''
  })) };
}

export function useSavedPlans(uid: string) {
  const key = `${legacyKey}:${uid}`;
  const [plans, setPlans] = useState<Plans>(() => readCache(key));
  const [pending, setPending] = useState<Plans>(() => {
    try { return JSON.parse(safeGetItem(`${key}:pending`) || '{}') || {}; }
    catch { return {}; }
  });
  const [syncError, setSyncError] = useState(false);
  const [cacheError, setCacheError] = useState(false);

  useEffect(() => {
    const ok = safeSetItem(key, JSON.stringify(plans));
    if (ok) safeRemoveItem(legacyKey);
    const queued = safeSetItem(`${key}:pending`, JSON.stringify(pending));
    setCacheError(!ok || !queued);
  }, [key, plans, pending]);

  useEffect(() => {
    const profile = doc(db, 'userProfiles', uid);
    return onSnapshot(profile, snapshot => {
      const remote: Plans = snapshot.data()?.savedWorkoutPlans ?? {};
      // Los planes antiguos solo locales sobreviven a un perfil vacío. null marca una baja.
      setPlans(previous => ({ ...previous, ...remote }));
    }, error => {
      console.warn('No se pudieron leer los planes en Firestore', error);
      setSyncError(true);
    });
  }, [uid]);

  useEffect(() => {
    const ids = Object.keys(pending);
    if (!ids.length) return;
    // Reemplazar solo los planes editados, sin sobrescribir otros planes ni datos del perfil.
    const data = JSON.parse(JSON.stringify(pending));
    setDoc(doc(db, 'userProfiles', uid), { savedWorkoutPlans: data }, {
      mergeFields: ids.map(id => new FieldPath('savedWorkoutPlans', id))
    }).then(() => {
      setSyncError(false);
      setPending(current => {
        const next = { ...current };
        for (const id of ids) if (current[id] === pending[id]) delete next[id];
        return Object.keys(next).length === Object.keys(current).length ? current : next;
      });
    }).catch(error => {
      console.warn('No se pudieron sincronizar los planes', error);
      setSyncError(true);
    });
  }, [uid, pending]);

  function savePlan(id: string, plan: SavedWorkoutPlan | null) {
    const value = plan && compact(plan);
    setPlans(previous => ({ ...previous, [id]: value }));
    setPending(previous => ({ ...previous, [id]: value }));
  }

  const savedPlans = Object.values({ ...plans, ...pending })
    .filter((p): p is SavedWorkoutPlan => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { savedPlans, savePlan, syncError, cacheError };
}
