/**
 * BodyPhotoCapture — weekly progress photos
 * Storage: Firebase Storage (images) + Firestore (metadata)
 * Falls back to IndexedDB for offline captures; syncs when connection restored.
 */
import { useState, useRef, useEffect, useCallback } from "react";
import { Camera, X, Download, Trash2, Video, FlipHorizontal, User, CloudUpload, Loader2, Zap, ZapOff, ZoomIn, ZoomOut, Timer } from "lucide-react";
import { auth, db } from "../lib/firebase";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject, getBlob } from "firebase/storage";
import { onAuthStateChanged } from "firebase/auth";
import {
  collection, addDoc, query, where, getDocs, deleteDoc, doc,
} from "firebase/firestore";

// ─── Types ───────────────────────────────────────────────────────────────────
interface BodyPhoto {
  id: string;          // Firestore doc id or local id
  date: string;        // "2024-01-15"
  label: string;
  timestamp: number;
  storageUrl?: string; // remote URL (Firestore-backed)
  storagePath?: string; // path in Firebase Storage
  dataUrl?: string;    // local fallback (IndexedDB-backed)
  synced: boolean;
}

// ─── IndexedDB (local cache / offline) ───────────────────────────────────────
const DB_NAME = "xopats_body_photos";
const STORE   = "photos";

function openPhotoDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror  = () => rej(r.error);
  });
}
async function idbGetAll(): Promise<BodyPhoto[]> {
  try {
    const db = await openPhotoDB();
    return new Promise((res, rej) => {
      const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
      req.onsuccess = () => res((req.result as BodyPhoto[]).sort((a, b) => a.timestamp - b.timestamp));
      req.onerror  = () => rej(req.error);
    });
  } catch { return []; }
}
async function idbSave(p: BodyPhoto) {
  try {
    const db = await openPhotoDB();
    await new Promise<void>((res, rej) => {
      const req = db.transaction(STORE, "readwrite").objectStore(STORE).put(p);
      req.onsuccess = () => res();
      req.onerror  = () => rej(req.error);
    });
  } catch { /* ignore */ }
}
async function idbDelete(id: string) {
  try {
    const db = await openPhotoDB();
    await new Promise<void>((res, rej) => {
      const req = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
      req.onsuccess = () => res();
      req.onerror  = () => rej(req.error);
    });
  } catch { /* ignore */ }
}

// ─── Silhouette SVG ───────────────────────────────────────────────────────────
function HumanSilhouette() {
  return (
    <svg
      viewBox="0 0 120 340"
      fill="none"
      className="absolute pointer-events-none"
      style={{ top: "8%", left: "50%", transform: "translateX(-50%)", height: "82%", width: "auto", filter: "drop-shadow(0 0 6px rgba(255,255,255,0.4))" }}
    >
      <circle cx="60" cy="26" r="22" stroke="white" strokeWidth="2.5" />
      <path d="M53 47 L53 58 L67 58 L67 47" stroke="white" strokeWidth="2" />
      <path d="M20 68 Q60 58 100 68 L105 170 Q60 182 15 170 Z" stroke="white" strokeWidth="2.5" fill="none" />
      <path d="M20 68 L4 135 Q2 150 8 162" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M100 68 L116 135 Q118 150 112 162" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <ellipse cx="8"   cy="169" rx="7" ry="9" stroke="white" strokeWidth="2" />
      <ellipse cx="112" cy="169" rx="7" ry="9" stroke="white" strokeWidth="2" />
      <path d="M15 170 Q60 185 105 170 L108 205 Q60 215 12 205 Z" stroke="white" strokeWidth="2.5" fill="none" />
      <path d="M34 205 L27 295 Q26 308 32 318" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M86 205 L93 295 Q94 308 88 318" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <ellipse cx="31" cy="325" rx="16" ry="8" stroke="white" strokeWidth="2" />
      <ellipse cx="89" cy="325" rx="16" ry="8" stroke="white" strokeWidth="2" />
      <line x1="0" y1="58"  x2="120" y2="58"  stroke="white" strokeWidth="1" strokeDasharray="4 3" opacity="0.35" />
      <line x1="0" y1="118" x2="120" y2="118" stroke="white" strokeWidth="1" strokeDasharray="4 3" opacity="0.35" />
      <line x1="0" y1="170" x2="120" y2="170" stroke="white" strokeWidth="1" strokeDasharray="4 3" opacity="0.35" />
      <line x1="0" y1="205" x2="120" y2="205" stroke="white" strokeWidth="1" strokeDasharray="4 3" opacity="0.35" />
    </svg>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function BodyPhotoCapture() {
  const [photos,          setPhotos]          = useState<BodyPhoto[]>([]);
  const [loading,         setLoading]         = useState(true);
  const [syncing,         setSyncing]         = useState(false);
  const [cameraOpen,      setCameraOpen]      = useState(false);
  const [facingMode,      setFacingMode]      = useState<"user"|"environment">("environment");
  const [overlayMode,     setOverlayMode]     = useState<"silhouette"|"ghost"|"none">("silhouette");
  const [photoLabel,      setPhotoLabel]      = useState("Semana 1");
  const [confirmDelete,   setConfirmDelete]   = useState<string|null>(null);
  const [expandedPhoto,   setExpandedPhoto]   = useState<BodyPhoto|null>(null);
  const [videoGenerating, setVideoGenerating] = useState(false);
  const [videoProgress,   setVideoProgress]   = useState(0);
  const [videoUrl,        setVideoUrl]        = useState<string|null>(null);
  const [msPerPhoto,      setMsPerPhoto]      = useState(1000);
  const [cameraError,     setCameraError]     = useState<string|null>(null);
  const [videoError,      setVideoError]      = useState<string|null>(null);
  const [uploadingId,     setUploadingId]     = useState<string|null>(null);
  const [flashOn,         setFlashOn]         = useState(false);
  const [flashSupported,  setFlashSupported]  = useState(false);
  const [zoomLevel,       setZoomLevel]       = useState(1);
  const [timerSecs,       setTimerSecs]       = useState<0|3|10>(0);
  const [countdown,       setCountdown]       = useState<number|null>(null);
  const [screenFlash,     setScreenFlash]     = useState(false);

  const videoRef  = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream|null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const uid = () => auth.currentUser?.uid;
  const storage = getStorage();

  // ─── Load photos: merge Firestore + unsynced IndexedDB ───────────────────
  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const userId = uid();
        let cloudPhotos: BodyPhoto[] = [];

        if (userId) {
          const q = query(
            collection(db, "bodyPhotos"),
            where("userId", "==", userId)
          );
          const snap = await getDocs(q);
          cloudPhotos = snap.docs.map(d => ({
            id: d.id,
            date: d.data().date,
            label: d.data().label,
            timestamp: d.data().timestamp,
            storageUrl: d.data().storageUrl,
            storagePath: d.data().storagePath,
            synced: true,
          }));
        }

        // Also load IndexedDB photos (may include offline captures)
        const localPhotos = await idbGetAll();
        // Reuse local copies of cloud photos (faster, no CORS)
        const localById = new Map(localPhotos.map(p => [p.id, p]));
        cloudPhotos = cloudPhotos.map(p => ({ ...p, dataUrl: localById.get(p.id)?.dataUrl }));
        const cloudIds = new Set(cloudPhotos.map(p => p.id));
        const unsyncedLocal = localPhotos.filter(p => !p.synced && !cloudIds.has(p.id));

        const merged = [
          ...cloudPhotos,
          ...unsyncedLocal,
        ].sort((a, b) => a.timestamp - b.timestamp);

        setPhotos(merged);
      } catch (e) {
        console.error("Error loading photos:", e);
        // Fallback to IndexedDB only
        const localPhotos = await idbGetAll();
        setPhotos(localPhotos);
      } finally {
        setLoading(false);
      }
    };
    const unsub = onAuthStateChanged(auth, () => { load(); });
    return () => unsub();
  }, []);

  // Auto-label
  useEffect(() => {
    setPhotoLabel(`Semana ${photos.length + 1}`);
  }, [photos.length]);

  // ─── Upload a photo to Firebase Storage + Firestore ──────────────────────
  const uploadToFirebase = async (photo: BodyPhoto): Promise<BodyPhoto | null> => {
    const userId = uid();
    if (!userId || !photo.dataUrl) return null;
    try {
      // Convert dataUrl to blob
      const res  = await fetch(photo.dataUrl);
      const blob = await res.blob();
      const path  = `body-photos/${userId}/${photo.id}.jpg`;
      const fileRef = storageRef(storage, path);
      await uploadBytes(fileRef, blob, { contentType: "image/jpeg" });
      const url = await getDownloadURL(fileRef);

      // Save metadata to Firestore
      const firestoreDoc = await addDoc(collection(db, "bodyPhotos"), {
        userId,
        date:      photo.date,
        label:     photo.label,
        timestamp: photo.timestamp,
        storageUrl: url,
        storagePath: path,
      });

      const synced: BodyPhoto = {
        ...photo,
        id: firestoreDoc.id,
        storageUrl: url,
        storagePath: path,
        dataUrl: photo.dataUrl, // keep local copy
        synced: true,
      };
      // Update IndexedDB with new Firestore id
      await idbDelete(photo.id);
      await idbSave(synced);
      return synced;
    } catch (e) {
      console.error("Error uploading photo:", e);
      return null;
    }
  };

  // ─── Sync all unsynced local photos ──────────────────────────────────────
  const syncUnsynced = async () => {
    if (syncing) return;
    const toSync = photos.filter(p => !p.synced && p.dataUrl);
    if (toSync.length === 0) return;
    setSyncing(true);
    for (const photo of toSync) {
      setUploadingId(photo.id);
      const synced = await uploadToFirebase(photo);
      if (synced) {
        setPhotos(prev => prev.map(p => p.id === photo.id ? synced : p));
      }
    }
    setUploadingId(null);
    setSyncing(false);
  };

  // ─── Camera ───────────────────────────────────────────────────────────────
  const startCamera = useCallback(async (mode: "user"|"environment") => {
    setCameraError(null);
    if (streamRef.current) streamRef.current.getTracks().forEach(t => t.stop());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      const track = stream.getVideoTracks()[0];
      let caps: Record<string, unknown> | undefined;
      try { caps = track?.getCapabilities?.() as Record<string, unknown>; } catch { caps = undefined; }
      setFlashSupported(!!(caps && caps["torch"]));
    } catch {
      setCameraError("No se pudo acceder a la cámara. Comprueba los permisos del navegador.");
    }
  }, []);

  useEffect(() => {
    if (cameraOpen) {
      startCamera(facingMode);
    } else {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    }
  }, [cameraOpen, facingMode, startCamera]);

  // ─── Flash ────────────────────────────────────────────────────────────────
  // Intentar torch en la cámara trasera (silencia errores si no soportado).
  const setTorch = async (on: boolean) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as unknown as MediaTrackConstraintSet] });
    } catch { /* torch no soportado en este navegador */ }
  };

  // Shutter: temporizador → flash → captura → apagar flash
  const handleShutter = async () => {
    if (countdown !== null) return;
    if (timerSecs > 0) {
      for (let n = timerSecs; n > 0; n--) {
        setCountdown(n);
        await new Promise(res => setTimeout(res, 1000));
      }
      setCountdown(null);
    }
    if (flashOn) {
      // Pantalla blanca siempre (ilumina al sujeto desde la pantalla / feedback visual)
      setScreenFlash(true);
      // Si es cámara trasera, también intentar torch del LED
      if (facingMode === "environment") await setTorch(true);
      // Esperar a que el navegador renderice el flash de pantalla antes de capturar
      await new Promise(res => requestAnimationFrame(() => setTimeout(res, 300)));
    }
    await capturePhoto();
    setScreenFlash(false);
    if (flashOn && facingMode === "environment") await setTorch(false);
  };

  // ─── Capture ──────────────────────────────────────────────────────────────
  const capturePhoto = async () => {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    const vw = v.videoWidth  || 720;
    const vh = v.videoHeight || 1280;
    c.width  = vw;
    c.height = vh;
    const ctx = c.getContext("2d")!;
    if (facingMode === "user") { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    const sw = vw / zoomLevel, sh = vh / zoomLevel;
    ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL("image/jpeg", 0.85);

    const localId = "photo_" + Date.now();
    const localPhoto: BodyPhoto = {
      id: localId,
      date: new Date().toISOString().split("T")[0],
      label: photoLabel.trim() || `Foto ${photos.length + 1}`,
      dataUrl,
      timestamp: Date.now(),
      synced: false,
    };

    // Save locally first (immediate feedback)
    await idbSave(localPhoto);
    setPhotos(prev => [...prev, localPhoto]);
    setCameraOpen(false);

    // Then upload to Firebase in background
    if (uid()) {
      setUploadingId(localId);
      const synced = await uploadToFirebase(localPhoto);
      if (synced) {
        setPhotos(prev => prev.map(p => p.id === localId ? synced : p));
      }
      setUploadingId(null);
    }
  };

  // ─── Delete ───────────────────────────────────────────────────────────────
  const handleDelete = async (id: string) => {
    const photo = photos.find(p => p.id === id);
    if (!photo) return;

    // Delete from Firestore + Storage if synced
    if (photo.synced) {
      try {
        await deleteDoc(doc(db, "bodyPhotos", id));
        const userId = uid();
        if (userId) {
          const path = photo.storagePath || `body-photos/${userId}/${id}.jpg`;
          try { await deleteObject(storageRef(storage, path)); } catch { /* may not exist */ }
        }
      } catch (e) { console.error("Error deleting from Firebase:", e); }
    }

    // Delete locally
    await idbDelete(id);
    setPhotos(prev => prev.filter(p => p.id !== id));
    setConfirmDelete(null);
    if (expandedPhoto?.id === id) setExpandedPhoto(null);
  };

  // ─── Video timelapse ──────────────────────────────────────────────────────
  const generateVideo = async () => {
    if (photos.length < 2) return;
    setVideoGenerating(true);
    setVideoProgress(0);
    setVideoUrl(null);
    setVideoError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width = 720; canvas.height = 1280;
      const ctx = canvas.getContext("2d")!;

      let mimeType = "video/webm;codecs=vp9";
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
      if (!mimeType || !canvas.captureStream) {
        setVideoError("Tu navegador no soporta generación de vídeo. Usa Chrome o Firefox.");
        setVideoGenerating(false);
        return;
      }

      const stream   = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };

      await new Promise<void>(resolve => {
        recorder.onstop = () => { setVideoUrl(URL.createObjectURL(new Blob(chunks, { type: mimeType }))); resolve(); };
        recorder.start(100);

        let i = 0;
        const drawNext = () => {
          if (i >= photos.length) { setTimeout(() => recorder.stop(), 300); return; }
          const photo = photos[i];
          const imgSrc = photo.dataUrl || photo.storageUrl || "";
          if (!imgSrc) { i++; drawNext(); return; }
          const img = new Image();
          if (!photo.dataUrl && photo.storagePath) {
            getBlob(storageRef(storage, photo.storagePath))
              .then(b => { img.src = URL.createObjectURL(b); })
              .catch(() => { img.crossOrigin = "anonymous"; img.src = imgSrc; });
          }
          if (photo.storageUrl && !photo.dataUrl) img.crossOrigin = "anonymous";
          img.onload = () => {
            ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 720, 1280);
            const scale = Math.max(720 / img.width, 1280 / img.height);
            ctx.drawImage(img, (720 - img.width * scale) / 2, (1280 - img.height * scale) / 2, img.width * scale, img.height * scale);
            ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillRect(0, 1180, 720, 100);
            ctx.fillStyle = "#fff"; ctx.font = "bold 38px sans-serif"; ctx.textAlign = "center";
            ctx.fillText(photo.label, 360, 1222);
            ctx.fillStyle = "#aaa"; ctx.font = "24px sans-serif";
            ctx.fillText(photo.date, 360, 1258);
            setVideoProgress(Math.round(((i + 1) / photos.length) * 100));
            i++;
            setTimeout(drawNext, msPerPhoto);
          };
          img.onerror = () => { i++; drawNext(); };
          if (photo.dataUrl || !photo.storagePath) img.src = imgSrc;
        };
        drawNext();
      });
    } catch (e) {
      setVideoError("Error al generar el vídeo. Inténtalo de nuevo.");
    } finally {
      setVideoGenerating(false);
    }
  };

  const getPhotoSrc = (photo: BodyPhoto) => photo.dataUrl || photo.storageUrl || "";
  const lastPhoto   = photos.length > 0 ? photos[photos.length - 1] : null;
  const unsyncedCount = photos.filter(p => !p.synced).length;

  if (loading) {
    return (
      <div className="bg-zinc-950 rounded-2xl border border-zinc-900 p-5 flex items-center justify-center h-32">
        <Loader2 className="w-5 h-5 text-zinc-600 animate-spin" />
      </div>
    );
  }

  return (
    <div className="bg-zinc-950 rounded-2xl border border-zinc-900 p-5 shadow-xl space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-black text-white uppercase flex items-center gap-2">
            <Camera className="w-4 h-4 text-red-500 shrink-0" />Fotos de Progreso
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5 leading-tight">
            Foto semanal con guía · sincronizado con tu cuenta
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unsyncedCount > 0 && uid() && (
            <button type="button"
              onClick={syncUnsynced}
              disabled={syncing}
              className="flex items-center gap-1.5 px-2.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              title={`${unsyncedCount} foto${unsyncedCount !== 1 ? "s" : ""} sin sincronizar`}
            >
              {syncing
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <CloudUpload className="w-3.5 h-3.5 text-yellow-500" />
              }
              <span className="text-yellow-500">{unsyncedCount}</span>
            </button>
          )}
          <button type="button"
            onClick={() => setCameraOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-black uppercase tracking-wide transition-colors cursor-pointer shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />Foto
          </button>
        </div>
      </div>

      {/* Gallery */}
      {photos.length === 0 ? (
        <div className="h-36 flex flex-col items-center justify-center text-zinc-600 border border-dashed border-zinc-800 rounded-xl gap-2">
          <User className="w-8 h-8" />
          <p className="text-xs text-center px-4">Aún no tienes fotos. ¡Haz tu primera foto ahora!</p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map(photo => (
            <div
              key={photo.id}
              className="relative cursor-pointer rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800"
              style={{ aspectRatio: "9/16" }}
              onClick={() => setExpandedPhoto(photo)}
            >
              <img
                src={getPhotoSrc(photo)}
                alt={photo.label}
                className="w-full h-full object-cover"
                crossOrigin={photo.storageUrl && !photo.dataUrl ? "anonymous" : undefined}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-1.5">
                <p className="text-white text-[10px] font-bold leading-tight truncate">{photo.label}</p>
                <p className="text-zinc-400 text-[9px]">{photo.date}</p>
              </div>
              {/* Sync indicator */}
              {(!photo.synced || uploadingId === photo.id) && (
                <div className="absolute top-1.5 right-1.5">
                  {uploadingId === photo.id
                    ? <Loader2 className="w-3.5 h-3.5 text-yellow-400 animate-spin drop-shadow" />
                    : <CloudUpload className="w-3.5 h-3.5 text-yellow-400 drop-shadow" />
                  }
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Video generator */}
      {photos.length >= 2 && (
        <div className="border border-zinc-800 rounded-xl p-4 space-y-3">
          <h4 className="text-xs font-black text-white uppercase tracking-wide flex items-center gap-2">
            <Video className="w-3.5 h-3.5 text-red-500" />Crear vídeo de transformación
          </h4>
          <div className="flex items-center gap-3">
            <label className="text-xs text-zinc-400 shrink-0">Duración por foto:</label>
            <select
              value={msPerPhoto}
              onChange={e => setMsPerPhoto(Number(e.target.value))}
              className="flex-1 bg-zinc-900 border border-zinc-800 text-white rounded-lg px-2 py-1.5 text-xs cursor-pointer"
            >
              <option value={500}>0.5 seg</option>
              <option value={1000}>1 seg</option>
              <option value={2000}>2 seg</option>
              <option value={3000}>3 seg</option>
            </select>
          </div>
          {videoError && <p className="text-xs text-red-400 text-center">{videoError}</p>}
          {videoGenerating ? (
            <div className="space-y-2">
              <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
                <div className="h-full bg-red-600 transition-all rounded-full" style={{ width: `${videoProgress}%` }} />
              </div>
              <p className="text-xs text-zinc-400 text-center">Generando vídeo… {videoProgress}%</p>
            </div>
          ) : videoUrl ? (
            <div className="space-y-2">
              <p className="text-xs text-green-400 text-center">¡Vídeo listo! ({photos.length} fotos)</p>
              <a
                href={videoUrl}
                download={`xopats-transformacion-${new Date().toISOString().split("T")[0]}.webm`}
                className="flex items-center justify-center gap-2 w-full py-2.5 bg-green-700 hover:bg-green-600 text-white rounded-xl text-xs font-black uppercase transition-colors"
              >
                <Download className="w-3.5 h-3.5" />Descargar vídeo
              </a>
              <button type="button"
                onClick={() => { setVideoUrl(null); generateVideo(); }}
                className="w-full py-1.5 text-zinc-500 text-xs hover:text-white transition-colors"
              >
                Regenerar
              </button>
            </div>
          ) : (
            <button type="button"
              onClick={generateVideo}
              className="w-full flex items-center justify-center gap-2 py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white rounded-xl text-xs font-black uppercase tracking-wide transition-colors cursor-pointer"
            >
              <Video className="w-3.5 h-3.5 text-red-500" />
              Generar vídeo ({photos.length} fotos)
            </button>
          )}
        </div>
      )}

      {/* ═══ CAMERA MODAL ═══ */}
      {cameraOpen && (
        <div className="fixed inset-0 z-[300] bg-black flex flex-col">
          <div className="flex items-center justify-between p-3 shrink-0 bg-black/70">
            <button type="button" onClick={() => setCameraOpen(false)} className="p-2 text-white bg-zinc-900/80 rounded-full cursor-pointer">
              <X className="w-5 h-5" />
            </button>
            <input
              value={photoLabel}
              onChange={e => setPhotoLabel(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
              maxLength={24}
              className="bg-black/70 border border-zinc-700 text-white text-sm text-center rounded-xl px-3 py-1.5 w-36 focus:outline-none focus:border-red-600"
              placeholder="Etiqueta…"
            />
            <div className="flex gap-2">
              <button type="button"
                onClick={() => setFlashOn(f => !f)}
                className={`p-2 rounded-full cursor-pointer ${flashOn ? "bg-yellow-400 text-black" : "bg-zinc-900/80 text-white"}`}
                title="Flash"
              >
                {flashOn ? <Zap className="w-5 h-5" /> : <ZapOff className="w-5 h-5" />}
              </button>
              <button type="button"
                onClick={() => setTimerSecs(t => t === 0 ? 3 : t === 3 ? 10 : 0)}
                className={`p-2 rounded-full cursor-pointer flex items-center gap-1 ${timerSecs ? "bg-red-600 text-white" : "bg-zinc-900/80 text-white"}`}
                title="Temporizador"
              >
                <Timer className="w-5 h-5" />{timerSecs > 0 && <span className="text-xs font-black">{timerSecs}s</span>}
              </button>
              <button type="button"
                onClick={() => { setFacingMode(f => f === "user" ? "environment" : "user"); setZoomLevel(1); setFlashOn(false); }}
                className="p-2 text-white bg-zinc-900/80 rounded-full cursor-pointer"
                title="Cambiar cámara"
              >
                <FlipHorizontal className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 overflow-hidden bg-zinc-950">
            {cameraError ? (
              <div className="flex items-center justify-center h-full text-red-400 text-sm px-6 text-center">{cameraError}</div>
            ) : (
              <video ref={videoRef} autoPlay playsInline muted
                className="w-full h-full object-cover"
                style={{ transform: `${facingMode === "user" ? "scaleX(-1) " : ""}scale(${zoomLevel})`, transformOrigin: "center center" }}
              />
            )}
            {!cameraError && overlayMode === "silhouette" && <HumanSilhouette />}
            {!cameraError && overlayMode === "ghost" && lastPhoto && (
              <img
                src={getPhotoSrc(lastPhoto)}
                alt="ghost"
                crossOrigin={lastPhoto.storageUrl && !lastPhoto.dataUrl ? "anonymous" : undefined}
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                style={{ opacity: 0.55 }}
              />
            )}
            {countdown !== null && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <span className="text-white text-8xl font-black drop-shadow-[0_0_20px_rgba(0,0,0,0.9)]">{countdown}</span>
              </div>
            )}
            {screenFlash && <div className="absolute inset-0 bg-white z-10 pointer-events-none" />}
            {!cameraError && (
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute left-1/2 inset-y-0 w-px bg-white/8" style={{ transform: "translateX(-50%)" }} />
                <div className="absolute top-1/3 inset-x-0 h-px bg-white/8" />
                <div className="absolute top-2/3 inset-x-0 h-px bg-white/8" />
              </div>
            )}
          </div>

          <div className="bg-black/80 p-4 pb-8 shrink-0 space-y-4">
            <div className="flex justify-center gap-2">
              {(["silhouette","ghost","none"] as const).map(mode => {
                const disabled = mode === "ghost" && !lastPhoto;
                return (
                  <button type="button"
                    key={mode}
                    onClick={() => !disabled && setOverlayMode(mode)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      overlayMode === mode ? "bg-red-600 text-white" : "bg-zinc-800 text-zinc-400 hover:text-white"
                    } ${disabled ? "opacity-30 cursor-not-allowed" : ""}`}
                  >
                    {mode === "silhouette" ? "Silueta" : mode === "ghost" ? "Foto anterior" : "Sin guía"}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-3 px-2">
              <button type="button" onClick={() => setZoomLevel(z => Math.max(1, +(z - 0.5).toFixed(2)))} className="p-1.5 text-zinc-300 bg-zinc-800 rounded-full cursor-pointer"><ZoomOut className="w-4 h-4" /></button>
              <input type="range" min="1" max="4" step="0.1" value={zoomLevel}
                onChange={e => setZoomLevel(Number(e.target.value))}
                className="flex-1 accent-red-600 cursor-pointer" />
              <button type="button" onClick={() => setZoomLevel(z => Math.min(4, +(z + 0.5).toFixed(2)))} className="p-1.5 text-zinc-300 bg-zinc-800 rounded-full cursor-pointer"><ZoomIn className="w-4 h-4" /></button>
              <span className="text-xs text-white font-mono w-9 text-right">{zoomLevel.toFixed(1)}×</span>
            </div>
            <div className="flex justify-center gap-2">
              {[1, 2, 3].map(z => (
                <button type="button" key={z} onClick={() => setZoomLevel(z)}
                  className={`w-10 h-8 rounded-full text-xs font-black cursor-pointer ${Math.abs(zoomLevel - z) < 0.05 ? "bg-white text-black" : "bg-zinc-800 text-zinc-300"}`}>
                  {z}×
                </button>
              ))}
            </div>
            <div className="flex justify-center">
              <button type="button"
                onClick={handleShutter}
                disabled={!!cameraError}
                className="w-20 h-20 rounded-full border-4 border-white bg-white/10 hover:bg-white/20 transition-colors cursor-pointer flex items-center justify-center disabled:opacity-30"
              >
                <div className="w-14 h-14 rounded-full bg-white" />
              </button>
            </div>
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}

      {/* ═══ EXPANDED PHOTO ═══ */}
      {expandedPhoto && (
        <div className="fixed inset-0 z-[300] bg-black/97 flex flex-col">
          <div className="flex items-center justify-between p-4 shrink-0">
            <div>
              <p className="text-white font-black text-sm">{expandedPhoto.label}</p>
              <p className="text-zinc-400 text-xs">{expandedPhoto.date}
                {expandedPhoto.synced && <span className="ml-2 text-green-500 text-[10px]">✓ Sincronizado</span>}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button"
                onClick={() => setConfirmDelete(expandedPhoto.id)}
                className="p-2 text-red-400 hover:text-white hover:bg-red-900/60 rounded-xl transition-colors cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
              </button>
              <button type="button"
                onClick={() => setExpandedPhoto(null)}
                className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            <img
              src={getPhotoSrc(expandedPhoto)}
              alt={expandedPhoto.label}
              className="max-w-full max-h-full object-contain rounded-xl"
              crossOrigin={expandedPhoto.storageUrl && !expandedPhoto.dataUrl ? "anonymous" : undefined}
            />
          </div>
        </div>
      )}

      {/* ═══ CONFIRM DELETE ═══ */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[350] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm">
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-6 max-w-xs w-full text-center space-y-4 shadow-2xl">
            <Trash2 className="w-8 h-8 text-red-500 mx-auto" />
            <p className="text-white text-sm font-bold">¿Eliminar esta foto?</p>
            <p className="text-zinc-400 text-xs">Se eliminará de todos tus dispositivos. No se puede deshacer.</p>
            <div className="flex gap-3">
              <button type="button"
                onClick={() => setConfirmDelete(null)}
                className="flex-1 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button type="button"
                onClick={() => handleDelete(confirmDelete)}
                className="flex-1 py-2.5 bg-red-700 hover:bg-red-600 text-white rounded-xl text-xs font-black transition-colors cursor-pointer"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
