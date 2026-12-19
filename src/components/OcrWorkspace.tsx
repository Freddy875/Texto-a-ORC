import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { OcrApiResult, UserProfile } from '../types';
import { formatDurationMs, type CreditStatus } from '../lib/credits';
import { downloadTextFile, fileToDataUrl } from '../lib/images';

interface OcrWorkspaceProps {
  profile: UserProfile;
  credits: CreditStatus;
  recentResults: Array<OcrApiResult & { id: string; previewUrl?: string }>;
  onExtractImages: (
    files: Array<{ file: File; previewUrl: string }>,
    instructions: string,
    source: 'workspace',
  ) => Promise<OcrApiResult[]>;
  onGoToPremium: () => void;
}

interface QueuedFile {
  id: string;
  file: File;
  previewUrl: string;
}

export function OcrWorkspace({
  profile,
  credits,
  recentResults,
  onExtractImages,
  onGoToPremium,
}: OcrWorkspaceProps) {
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [instructions, setInstructions] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const enqueueFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    const added: QueuedFile[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const previewUrl = await fileToDataUrl(file);
      added.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl,
      });
    }
    if (added.length === 0) {
      setError('Selecciona únicamente archivos de imagen (JPG, PNG, WEBP).');
      return;
    }
    setQueue((prev) => [...prev, ...added].slice(0, 20));
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleExtract = async () => {
    if (queue.length === 0) {
      inputRef.current?.click();
      return;
    }
    setError(null);
    setProcessing(true);
    try {
      await onExtractImages(
        queue.map((q) => ({ file: q.file, previewUrl: q.previewUrl })),
        instructions,
        'workspace',
      );
      setQueue([]);
      setInstructions('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron procesar las imágenes.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const quotaPct = credits.isAdmin
    ? 0
    : Math.min(100, Math.round((credits.dailyUsedEffective / Math.max(1, credits.dailyLimit)) * 100));

  return (
    <div className="space-y-8">
      {/* Page Title */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#f6f4f4] sm:text-4xl">
            Extraer texto OCR
          </h1>
          <p className="mt-1.5 text-sm text-[#a69ea0]">
            Sube imágenes una por una o en lote. Cada imagen consume 1 crédito.
          </p>
        </div>
        {!credits.isAdmin && profile.plan === 'free' && (
          <button
            type="button"
            onClick={onGoToPremium}
            className="inline-flex items-center justify-center rounded-lg border border-[#dc1d2e]/50 bg-[#2d090e]/60 px-4 py-2 text-xs font-semibold text-[#ffd7dc] transition hover:bg-[#3d0910] whitespace-nowrap shrink-0"
          >
            Mejorar a Premium (50/día)
          </button>
        )}
      </div>

      {/* Quota Progress Line (matches PDF top progress bar) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-[#a69ea0]">
          <span>
            {credits.isAdmin
              ? 'Acceso ilimitado de administrador'
              : `Uso diario (${profile.plan === 'premium' ? 'Plan Premium' : 'Plan Gratis'})`}
          </span>
          <span className="font-mono text-[#f6f4f4] tabular-nums">
            {credits.isAdmin
              ? `${profile.totalExtractions} extraídas en total`
              : `${credits.dailyUsedEffective} de ${credits.dailyLimit} usadas`}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1c1819]">
          <div
            className="h-full rounded-full bg-[#dc1d2e] transition-all duration-300"
            style={{ width: credits.isAdmin ? '100%' : `${quotaPct}%` }}
          />
        </div>
      </div>

      {/* Hero Crimson Callout & Drop Zone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          void enqueueFiles(e.dataTransfer.files);
        }}
        className={`hero-crimson-panel rounded-2xl p-6 transition sm:p-8 ${
          isDraggingOver ? 'ring-2 ring-[#ef233c]' : ''
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void enqueueFiles(e.target.files)}
        />

        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h2 className="text-xl font-bold text-[#f6f4f4] sm:text-2xl">
              Empieza subiendo tus imágenes aquí
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#c6bcbf]">
              Arrastra una o varias fotografías, capturas, recibos o documentos escaneados.
              Respetamos párrafos, números y saltos de línea.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-[#141112] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#1f1a1c] whitespace-nowrap shrink-0"
            >
              <ImagePlus className="h-4 w-4" />
              Elegir imágenes
            </button>
            <button
              type="button"
              disabled={processing}
              onClick={() => void handleExtract()}
              className="inline-flex items-center gap-2 rounded-xl bg-[#dc1d2e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#ef233c] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {processing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Extrayendo...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  {queue.length > 0 ? `Extraer texto (${queue.length})` : 'Subir y extraer'}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Optional Instruction Bar */}
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={300}
            placeholder="Instrucción opcional (ej. conserva formato de tabla o solo números)..."
            className="flex-1 rounded-xl border border-white/10 bg-[#0f0c0d]/90 px-4 py-2.5 text-sm text-white placeholder-[#736b6d] outline-none focus:border-[#dc1d2e]"
          />
        </div>

        {/* Queued Files */}
        {queue.length > 0 && (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
            {queue.map((item) => (
              <div
                key={item.id}
                className="group relative overflow-hidden rounded-xl border border-white/10 bg-[#0f0c0d]"
              >
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  referrerPolicy="no-referrer"
                  className="h-24 w-full object-cover"
                />
                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <span className="truncate text-[11px] text-[#d4cecf]">{item.file.name}</span>
                  <button
                    type="button"
                    onClick={() => setQueue((prev) => prev.filter((q) => q.id !== item.id))}
                    aria-label="Eliminar de la cola"
                    className="shrink-0 text-[#a69ea0] hover:text-[#ef233c]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#ef233c]/45 bg-[#2d090e] p-3 text-xs text-[#ffd7dc]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef233c]" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 divide-y divide-white/8 rounded-2xl border border-white/8 bg-[#120f10] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-[#a69ea0]">Créditos disponibles hoy</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
            {credits.isAdmin ? 'Ilimitado' : `${credits.availableNow} / ${credits.dailyLimit}`}
          </p>
          <p className="mt-1 text-xs text-[#736b6d]">1 crédito por imagen subida</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#a69ea0]">Próxima recarga diaria (24h)</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
            {credits.isAdmin
              ? 'No aplica'
              : formatDurationMs(credits.nextDailyRechargeMs)}
          </p>
          <p className="mt-1 text-xs text-[#736b6d]">Cuenta desde tu última subida</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#a69ea0]">
            {profile.plan === 'premium' ? 'Créditos del periodo (máx. 800)' : 'Total histórico'}
          </p>
          <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
            {profile.plan === 'premium'
              ? `${credits.periodRemaining} / ${credits.periodLimit}`
              : `${profile.totalExtractions}`}
          </p>
          <p className="mt-1 text-xs text-[#736b6d]">
            {profile.plan === 'premium'
              ? `Recarga semanal en ${formatDurationMs(credits.nextPeriodRechargeMs)}`
              : 'Imágenes procesadas en tu cuenta'}
          </p>
        </div>
      </div>

      {/* Results Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-[#f6f4f4]">Resultados de esta sesión</h3>
          <span className="text-xs text-[#736b6d] tabular-nums">
            {recentResults.length} {recentResults.length === 1 ? 'imagen' : 'imágenes'}
          </span>
        </div>

        {recentResults.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 bg-[#110e0f] px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#d4cecf]">
              Aún no has extraído texto en esta sesión
            </p>
            <p className="mt-1 text-xs text-[#736b6d]">
              Sube imágenes arriba o usa el chat flotante en la esquina para comenzar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {recentResults.map((item) => (
              <article
                key={item.id}
                className="flex flex-col rounded-2xl border border-white/10 bg-[#141112] p-5"
              >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-[#f6f4f4]">
                      {item.fileName}
                    </h4>
                    <p className="mt-0.5 text-xs text-[#a69ea0] tabular-nums">
                      {item.language} · {item.wordCount} palabras · {item.charCount} caracteres
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopy(item.id, item.extractedText)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1819] px-3 py-1.5 text-xs font-medium text-white transition hover:border-[#dc1d2e]/50 whitespace-nowrap"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copiar
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTextFile(item.fileName, item.extractedText)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#dc1d2e] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#ef233c] whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" />
                      .txt
                    </button>
                  </div>
                </div>

                {item.previewUrl && (
                  <img
                    src={item.previewUrl}
                    alt={item.fileName}
                    referrerPolicy="no-referrer"
                    className="mb-3 h-36 w-full rounded-xl border border-white/8 object-cover"
                  />
                )}

                <textarea
                  readOnly
                  value={item.extractedText}
                  rows={8}
                  aria-label={`Texto extraído de ${item.fileName}`}
                  className="w-full flex-1 resize-y rounded-xl border border-white/8 bg-[#0b090a] p-3.5 font-mono text-xs leading-relaxed text-[#ece7e8] outline-none focus:border-[#dc1d2e]/60"
                />
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
