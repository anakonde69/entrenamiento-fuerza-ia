import { useState, useRef, useEffect, useCallback } from "react";
import { Camera, X, Download, Trash2, Video, FlipHorizontal, User } from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────
interface BodyPhoto {
  id: string;
  date: string;      // "2024-01-15"
  label: string;
  dataUrl: string;   // "data:image/jpeg;base64,..."
  timestamp: number;
}

// ─── IndexedDB helpers ────────────────────────────────────────────────────────
const DB_NAME = "xopats_body_photos";
const STORE   = "photos";

function openPhotoDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror  = () => rej(r.error);
  });
}
async function dbGetAll(): Promise<BodyPhoto[]> {
  const db = await openPhotoDB();
  return new Promise((res, rej) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => res((req.result as BodyPhoto[]).sort((a, b) => a.timestamp - b.timestamp));
    req.onerror  = () => rej(req.error);
  });
}
async function dbSave(p: BodyPhoto) {
  const db = await openPhotoDB();
  return new Promise<void>((res, rej) => {
    const req = db.transaction(STORE, "readwrite").objectStore(STORE).put(p);
    req.onsuccess = () => res();
    req.onerror  = () => rej(req.error);
  });
}
async function dbDelete(id: string) {
  const db = await openPhotoDB();
  return new Promise<void>((res, rej) => {
    const req = db.transaction(STORE, "readwrite").objectStore(STORE).delete(id);
    req.onsuccess = () => res();
    req.onerror  = () => rej(req.error);
  });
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
      {/* Head */}
      <circle cx="60" cy="26" r="22" stroke="white" strokeWidth="2.5" />
      {/* Neck */}
      <path d="M53 47 L53 58 L67 58 L67 47" stroke="white" strokeWidth="2" />
      {/* Shoulders & torso */}
      <path d="M20 68 Q60 58 100 68 L105 170 Q60 182 15 170 Z" stroke="white" strokeWidth="2.5" fill="none" />
      {/* Arms */}
      <path d="M20 68 L4 135 Q2 150 8 162" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M100 68 L116 135 Q118 150 112 162" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      {/* Hands */}
      <ellipse cx="8"   cy="169" rx="7" ry="9" stroke="white" strokeWidth="2" />
      <ellipse cx="112" cy="169" rx="7" ry="9" stroke="white" strokeWidth="2" />
      {/* Hips */}
      <path d="M15 170 Q60 185 105 170 L108 205 Q60 215 12 205 Z" stroke="white" strokeWidth="2.5" fill="none" />
      {/* Legs */}
      <path d="M34 205 L27 295 Q26 308 32 318" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M86 205 L93 295 Q94 308 88 318" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      {/* Feet */}
      <ellipse cx="31" cy="325" rx="16" ry="8" stroke="white" strokeWidth="2" />
      <ellipse cx="89" cy="325" rx="16" ry="8" stroke="white" strokeWidth="2" />
      {/* Guide lines */}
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

  const videoRef  = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream|null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Load photos from IndexedDB
  useEffect(() => {
    dbGetAll()
      .then(p => { setPhotos(p); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  // Auto-label
  useEffect(() => {
    setPhotoLabel(`Semana ${photos.length + 1}`);
  }, [photos.length]);

  // Start/stop camera stream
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

  // Capture photo
  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    c.width  = v.videoWidth  || 720;
    c.height = v.videoHeight || 1280;
    const ctx = c.getContext("2d")!;
    if (facingMode === "user") { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL("image/jpeg", 0.88);
    const now = new Date();
    const photo: BodyPhoto = {
      id: "photo_" + Date.now(),
      date: now.toISOString().split("T")[0],
      label: photoLabel.trim() || `Foto ${photos.length + 1}`,
      dataUrl,
      timestamp: Date.now(),
    };
    dbSave(photo).then(() => {
      setPhotos(prev => [...prev, photo]);
      setCameraOpen(false);
    });
  };

  // Delete
  const handleDelete = async (id: string) => {
    await dbDelete(id);
    setPhotos(prev => prev.filter(p => p.id !== id));
    setConfirmDelete(null);
    if (expandedPhoto?.id === id) setExpandedPhoto(null);
  };

  // Generate timelapse video
  const generateVideo = async () => {
    if (photos.length < 2) return;
    setVideoGenerating(true);
    setVideoProgress(0);
    setVideoUrl(null);
    setVideoError(null);

    try {
      const canvas = document.createElement("canvas");
      canvas.width  = 720;
      canvas.height = 1280;
      const ctx = canvas.getContext("2d")!;

      if (!canvas.captureStream) {
        setVideoError("Tu navegador no soporta generación de vídeo. Usa Chrome o Firefox.");
        setVideoGenerating(false);
        return;
      }

      let mimeType = "video/webm;codecs=vp9";
      if (!MediaRecorder.isTypeSupported(mimeType)) {
        mimeType = MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : "";
      }
      if (!mimeType) {
        setVideoError("Tu navegador no soporta la grabación de vídeo. Usa Chrome o Firefox.");
        setVideoGenerating(false);
        return;
      }

      const stream   = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };

      await new Promise<void>(resolve => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: mimeType });
          setVideoUrl(URL.createObjectURL(blob));
          resolve();
        };

        recorder.start(100); // collect data every 100ms

        // Draw photos sequentially
        let i = 0;
        const drawNext = () => {
          if (i >= photos.length) {
            setTimeout(() => recorder.stop(), 300);
            return;
          }
          const img = new Image();
          img.onload = () => {
            // Black background
            ctx.fillStyle = "#000";
            ctx.fillRect(0, 0, 720, 1280);
            // Cover-fit image
            const scale = Math.max(720 / img.width, 1280 / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.drawImage(img, (720 - w) / 2, (1280 - h) / 2, w, h);
            // Label bar
            ctx.fillStyle = "rgba(0,0,0,0.6)";
            ctx.fillRect(0, 1180, 720, 100);
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 38px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(photos[i].label, 360, 1222);
            ctx.fillStyle = "#aaaaaa";
            ctx.font = "24px sans-serif";
            ctx.fillText(photos[i].date, 360, 1258);
            setVideoProgress(Math.round(((i + 1) / photos.length) * 100));
            i++;
            setTimeout(drawNext, msPerPhoto);
          };
          img.onerror = () => { i++; drawNext(); };
          img.src = photos[i].dataUrl;
        };
        drawNext();
      });
    } catch (err) {
      setVideoError("Error al generar el vídeo. Intenta de nuevo.");
      console.error(err);
    } finally {
      setVideoGenerating(false);
    }
  };

  const lastPhoto = photos.length > 0 ? photos[photos.length - 1] : null;

  if (loading) return null;

  return (
    <div className="bg-zinc-950 rounded-2xl border border-zinc-900 p-5 shadow-xl space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-black text-white uppercase flex items-center gap-2">
            <Camera className="w-4 h-4 text-red-500 shrink-0" />Fotos de Progreso
          </h3>
          <p className="text-xs text-zinc-500 mt-0.5 leading-tight">
            Foto semanal con guía para comparar tu evolución. Se guardan en este dispositivo.
          </p>
        </div>
        <button
          onClick={() => setCameraOpen(true)}
          className="flex items-center gap-1.5 px-3.5 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl text-xs font-black uppercase tracking-wide transition-colors cursor-pointer shrink-0"
        >
          <Camera className="w-3.5 h-3.5" />Foto
        </button>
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
              <img src={photo.dataUrl} alt={photo.label} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-1.5">
                <p className="text-white text-[10px] font-bold leading-tight truncate">{photo.label}</p>
                <p className="text-zinc-400 text-[9px]">{photo.date}</p>
              </div>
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
              <button
                onClick={() => { setVideoUrl(null); generateVideo(); }}
                className="w-full py-1.5 text-zinc-500 text-xs hover:text-white transition-colors"
              >
                Regenerar
              </button>
            </div>
          ) : (
            <button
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
          {/* Top bar */}
          <div className="flex items-center justify-between p-3 shrink-0 bg-black/70">
            <button
              onClick={() => setCameraOpen(false)}
              className="p-2 text-white bg-zinc-900/80 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <input
              value={photoLabel}
              onChange={e => setPhotoLabel(e.target.value)}
              maxLength={24}
              className="bg-black/70 border border-zinc-700 text-white text-sm text-center rounded-xl px-3 py-1.5 w-36 focus:outline-none focus:border-red-600"
              placeholder="Etiqueta…"
            />
            <button
              onClick={() => setFacingMode(f => f === "user" ? "environment" : "user")}
              className="p-2 text-white bg-zinc-900/80 rounded-full cursor-pointer"
              title="Cambiar cámara"
            >
              <FlipHorizontal className="w-5 h-5" />
            </button>
          </div>

          {/* Camera view */}
          <div className="relative flex-1 overflow-hidden bg-zinc-950">
            {cameraError ? (
              <div className="flex items-center justify-center h-full text-red-400 text-sm px-6 text-center">
                {cameraError}
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
                style={{ transform: facingMode === "user" ? "scaleX(-1)" : "none" }}
              />
            )}

            {/* Silhouette overlay */}
            {!cameraError && overlayMode === "silhouette" && <HumanSilhouette />}

            {/* Ghost (last photo) overlay */}
            {!cameraError && overlayMode === "ghost" && lastPhoto && (
              <img
                src={lastPhoto.dataUrl}
                alt="ghost"
                className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                style={{ opacity: 0.28, mixBlendMode: "screen" }}
              />
            )}

            {/* Grid lines */}
            {!cameraError && (
              <div className="absolute inset-0 pointer-events-none" aria-hidden>
                <div className="absolute left-1/2 inset-y-0 w-px bg-white/8" style={{ transform: "translateX(-50%)" }} />
                <div className="absolute top-1/3 inset-x-0 h-px bg-white/8" />
                <div className="absolute top-2/3 inset-x-0 h-px bg-white/8" />
              </div>
            )}
          </div>

          {/* Bottom controls */}
          <div className="bg-black/80 p-4 pb-8 shrink-0 space-y-4">
            {/* Overlay mode selector */}
            <div className="flex justify-center gap-2">
              {(["silhouette","ghost","none"] as const).map(mode => {
                const disabled = mode === "ghost" && !lastPhoto;
                return (
                  <button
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

            {/* Shutter button */}
            <div className="flex justify-center">
              <button
                onClick={capturePhoto}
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
              <p className="text-zinc-400 text-xs">{expandedPhoto.date}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmDelete(expandedPhoto.id)}
                className="p-2 text-red-400 hover:text-white hover:bg-red-900/60 rounded-xl transition-colors cursor-pointer"
              >
                <Trash2 className="w-5 h-5" />
              </button>
              <button
                onClick={() => setExpandedPhoto(null)}
                className="p-2 text-zinc-400 hover:text-white hover:bg-zinc-800 rounded-xl transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
            <img
              src={expandedPhoto.dataUrl}
              alt={expandedPhoto.label}
              className="max-w-full max-h-full object-contain rounded-xl"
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
            <p className="text-zinc-400 text-xs">Esta acción no se puede deshacer.</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDelete(null)}
                className="flex-1 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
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
