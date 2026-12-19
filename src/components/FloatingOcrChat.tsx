import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  Download,
  GripHorizontal,
  Loader2,
  MessageSquare,
  Minus,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatMessage, OcrApiResult } from '../types';
import type { CreditStatus } from '../lib/credits';
import { downloadTextFile, fileToDataUrl } from '../lib/images';

interface FloatingOcrChatProps {
  credits: CreditStatus;
  onExtractImages: (
    files: Array<{ file: File; previewUrl: string }>,
    instructions: string,
    source: 'chat',
  ) => Promise<OcrApiResult[]>;
}

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
}

const BUBBLE_SIZE = 60;
const CHAT_WIDTH = 368;
const CHAT_HEIGHT = 510;

function clampPos(x: number, y: number, w: number, h: number) {
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(8, y), maxY),
  };
}

export function FloatingOcrChat({ credits, onExtractImages }: FloatingOcrChatProps) {
  const [isBubble, setIsBubble] = useState(false);
  const [position, setPosition] = useState(() => {
    const w = Math.min(CHAT_WIDTH, window.innerWidth - 24);
    const h = Math.min(CHAT_HEIGHT, window.innerHeight - 24);
    return {
      x: Math.max(12, window.innerWidth - w - 24),
      y: Math.max(12, window.innerHeight - h - 24),
    };
  });

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '¡Hola! Sube una o varias imágenes desde el botón de cámara y extraeré todo el texto al instante. Puedes arrastrarme a cualquier lugar o minimizarme en burbuja.',
      createdAt: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [prompt, setPrompt] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [processing, setProcessing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  const effectiveWidth = isBubble ? BUBBLE_SIZE : Math.min(CHAT_WIDTH, window.innerWidth - 16);
  const effectiveHeight = isBubble ? BUBBLE_SIZE : Math.min(CHAT_HEIGHT, window.innerHeight - 16);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, processing]);

  useEffect(() => {
    const handleResize = () => {
      setPosition((prev) => clampPos(prev.x, prev.y, effectiveWidth, effectiveHeight));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [effectiveWidth, effectiveHeight]);

  // Keep inside viewport when toggling between bubble and chat
  useEffect(() => {
    setPosition((prev) => clampPos(prev.x, prev.y, effectiveWidth, effectiveHeight));
  }, [isBubble, effectiveWidth, effectiveHeight]);

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    // Do not start dragging when clicking action buttons inside header
    if ((e.target as HTMLElement).closest('[data-no-drag="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
    };
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const state = dragStateRef.current;
    if (!state.dragging) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      state.moved = true;
    }
    setPosition(clampPos(state.originX + dx, state.originY + dy, effectiveWidth, effectiveHeight));
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>, onClickBubble?: () => void) => {
    const state = dragStateRef.current;
    if (!state.dragging) return;
    state.dragging = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    if (!state.moved && onClickBubble) {
      onClickBubble();
    }
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const accepted: PendingImage[] = [];
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith('image/')) continue;
      const previewUrl = await fileToDataUrl(file);
      accepted.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        previewUrl,
      });
    }
    setPendingImages((prev) => [...prev, ...accepted].slice(0, 10));
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removePending = (id: string) => {
    setPendingImages((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (processing) return;

    if (pendingImages.length === 0) {
      if (prompt.trim()) {
        const nowTime = new Date().toLocaleTimeString('es-MX', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `u_${Date.now()}`,
            role: 'user',
            text: prompt.trim(),
            createdAt: nowTime,
          },
          {
            id: `a_${Date.now() + 1}`,
            role: 'assistant',
            text: 'Para extraer texto, adjunta una o más imágenes con el botón de cámara de abajo y presiona la flecha roja.',
            createdAt: nowTime,
          },
        ]);
        setPrompt('');
      } else {
        fileInputRef.current?.click();
      }
      return;
    }

    const batch = [...pendingImages];
    const currentPrompt = prompt.trim();
    const timeLabel = new Date().toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
    });

    setPendingImages([]);
    setPrompt('');
    setProcessing(true);

    setMessages((prev) => [
      ...prev,
      ...batch.map((item) => ({
        id: `u_${item.id}`,
        role: 'user' as const,
        text: currentPrompt || `Extraer texto de ${item.file.name}`,
        fileName: item.file.name,
        previewUrl: item.previewUrl,
        createdAt: timeLabel,
      })),
    ]);

    try {
      const results = await onExtractImages(
        batch.map((b) => ({ file: b.file, previewUrl: b.previewUrl })),
        currentPrompt,
        'chat',
      );
      const replyTime = new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setMessages((prev) => [
        ...prev,
        ...results.map((r, idx) => ({
          id: `a_${Date.now()}_${idx}`,
          role: 'assistant' as const,
          text: r.extractedText || 'No se detectó texto legible en la imagen.',
          fileName: r.fileName,
          language: r.language,
          charCount: r.charCount,
          createdAt: replyTime,
        })),
      ]);
    } catch (err) {
      const replyTime = new Date().toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Error al procesar las imágenes.',
          createdAt: replyTime,
          isError: true,
        },
      ]);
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

  const applyQuickChip = (text: string) => {
    setPrompt(text);
    if (pendingImages.length === 0) {
      fileInputRef.current?.click();
    }
  };

  if (isBubble) {
    return (
      <button
        type="button"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={(e) => endDrag(e, () => setIsBubble(false))}
        aria-label="Abrir chat flotante OCR"
        style={{
          transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
          width: BUBBLE_SIZE,
          height: BUBBLE_SIZE,
          touchAction: 'none',
        }}
        className="fixed left-0 top-0 z-50 flex cursor-grab items-center justify-center rounded-full border border-[#ef233c]/70 bg-[#dc1d2e] text-white shadow-[0_14px_34px_rgba(220,29,46,0.45)] transition-transform active:cursor-grabbing hover:bg-[#ef233c]"
      >
        <MessageSquare className="h-6 w-6" />
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-[#0b090a] bg-[#0b090a] px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
          {credits.isAdmin ? '∞' : credits.availableNow}
        </span>
      </button>
    );
  }

  return (
    <aside
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        width: effectiveWidth,
        height: effectiveHeight,
      }}
      className="floating-chat-shell fixed left-0 top-0 z-50 flex flex-col overflow-hidden rounded-2xl"
    >
      {/* Draggable Header */}
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={(e) => endDrag(e)}
        style={{ touchAction: 'none' }}
        className="flex cursor-grab items-center justify-between border-b border-white/8 bg-[#120f10] px-4 py-3 select-none active:cursor-grabbing"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <GripHorizontal className="h-4 w-4 shrink-0 text-[#736b6d]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[#f6f4f4]">Asistente OCR</p>
            <p className="truncate font-mono text-[11px] text-[#a69ea0] tabular-nums">
              {credits.isAdmin
                ? 'Modo administrador'
                : `${credits.availableNow} disponibles hoy`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1" data-no-drag="true">
          <button
            type="button"
            onClick={() => setIsBubble(true)}
            aria-label="Minimizar a burbuja"
            title="Modo burbuja"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#a69ea0] transition hover:bg-white/8 hover:text-white"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#3d0910] border border-[#dc1d2e]/35 text-[#f6f4f4]'
                  : msg.isError
                    ? 'bg-[#2d090e] border border-[#ef233c]/45 text-[#ffd7dc]'
                    : 'bg-[#1b1819] border border-white/8 text-[#ebe7e8]'
              }`}
            >
              {msg.previewUrl && (
                <img
                  src={msg.previewUrl}
                  alt={msg.fileName || 'Imagen subida'}
                  referrerPolicy="no-referrer"
                  className="mb-2 max-h-36 w-full rounded-lg object-cover border border-white/10"
                />
              )}
              {msg.fileName && msg.role === 'assistant' && (
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-[#a69ea0]">
                  <span className="truncate font-medium text-[#d4cecf]">{msg.fileName}</span>
                  {msg.language && (
                    <span className="shrink-0 tabular-nums">
                      {msg.language} · {msg.charCount ?? 0} car.
                    </span>
                  )}
                </div>
              )}
              <p className="whitespace-pre-wrap break-words text-[13px] font-mono">{msg.text}</p>
              {msg.role === 'assistant' && msg.fileName && !msg.isError && (
                <div className="mt-2.5 flex items-center gap-2 border-t border-white/8 pt-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.text)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#d4cecf] hover:text-white whitespace-nowrap"
                  >
                    {copiedId === msg.id ? (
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
                    onClick={() => downloadTextFile(msg.fileName || 'ocr.txt', msg.text)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#d4cecf] hover:text-white whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .txt
                  </button>
                </div>
              )}
            </div>
            <span className="mt-1 px-1 text-[10px] text-[#736b6d] tabular-nums">{msg.createdAt}</span>
          </div>
        ))}

        {processing && (
          <div className="flex items-center gap-2 rounded-xl border border-white/8 bg-[#1b1819] px-3.5 py-2.5 text-xs text-[#d4cecf]">
            <Loader2 className="h-4 w-4 animate-spin text-[#ef233c]" />
            Extrayendo texto de tus imágenes...
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Quick Chips */}
      <div className="flex gap-1.5 overflow-x-auto border-t border-white/6 px-3 py-2">
        <button
          type="button"
          onClick={() => applyQuickChip('Respeta tablas y columnas')}
          className="shrink-0 rounded-full border border-white/10 bg-[#171415] px-2.5 py-1 text-[11px] text-[#d4cecf] transition hover:border-[#dc1d2e]/50 hover:text-white whitespace-nowrap"
        >
          Mantener tablas
        </button>
        <button
          type="button"
          onClick={() => applyQuickChip('Solo texto sin encabezados')}
          className="shrink-0 rounded-full border border-white/10 bg-[#171415] px-2.5 py-1 text-[11px] text-[#d4cecf] transition hover:border-[#dc1d2e]/50 hover:text-white whitespace-nowrap"
        >
          Texto limpio
        </button>
        <button
          type="button"
          onClick={() =>
            setMessages([
              {
                id: `welcome_${Date.now()}`,
                role: 'assistant',
                text: 'Conversación reiniciada. Sube una imagen para extraer su texto.',
                createdAt: new Date().toLocaleTimeString('es-MX', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              },
            ])
          }
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[#171415] px-2.5 py-1 text-[11px] text-[#a69ea0] transition hover:text-white whitespace-nowrap"
        >
          <Trash2 className="h-3 w-3" />
          Limpiar
        </button>
      </div>

      {/* Pending Images Strip */}
      {pendingImages.length > 0 && (
        <div className="flex gap-2 overflow-x-auto border-t border-white/8 bg-[#120f10] px-3 py-2">
          {pendingImages.map((img) => (
            <div key={img.id} className="relative shrink-0">
              <img
                src={img.previewUrl}
                alt={img.file.name}
                referrerPolicy="no-referrer"
                className="h-12 w-12 rounded-lg border border-white/15 object-cover"
              />
              <button
                type="button"
                onClick={() => removePending(img.id)}
                aria-label="Quitar imagen"
                className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#dc1d2e] text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="border-t border-white/8 bg-[#100d0e] p-2.5"
      >
        <div className="flex items-end gap-2 rounded-2xl border border-white/10 bg-[#181415] px-3 py-2 focus-within:border-[#dc1d2e]/60">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Subir imágenes"
            title="Adjuntar imágenes"
            className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#a69ea0] transition hover:bg-white/8 hover:text-white"
          >
            <Camera className="h-4 w-4" />
          </button>
          <textarea
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Nota opcional o sube imagen..."
            className="max-h-20 flex-1 resize-none bg-transparent py-1 text-sm text-white placeholder-[#736b6d] outline-none"
          />
          <button
            type="submit"
            disabled={processing}
            aria-label="Extraer texto"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dc1d2e] text-white transition hover:bg-[#ef233c] disabled:opacity-50"
          >
            {processing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
          </button>
        </div>
      </form>
    </aside>
  );
}
