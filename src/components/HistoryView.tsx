import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Search, Trash2 } from 'lucide-react';
import type { OcrExtraction } from '../types';
import { formatRelativeDate } from '../lib/credits';
import { downloadTextFile } from '../lib/images';

interface HistoryViewProps {
  items: OcrExtraction[];
  loading: boolean;
  onDelete: (id: string) => Promise<void>;
}

export function HistoryView({ items, loading, onDelete }: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'workspace' | 'chat'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.extractedText.toLowerCase().includes(q)
      );
    });
  }, [items, search, sourceFilter]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#f6f4f4]">Historial guardado</h1>
        <p className="mt-1.5 text-sm text-[#a69ea0]">
          Textos extraídos guardados en Firebase en tu cuenta (últimos 50 registros).
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#736b6d]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por archivo o contenido..."
            className="w-full rounded-xl border border-white/10 bg-[#141112] py-2.5 pl-10 pr-4 text-sm text-white placeholder-[#736b6d] outline-none focus:border-[#dc1d2e]"
          />
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#141112] p-1">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'workspace', label: 'Panel' },
            { id: 'chat', label: 'Chat' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceFilter(tab.id as 'all' | 'workspace' | 'chat')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                sourceFilter === tab.id
                  ? 'bg-[#dc1d2e] text-white'
                  : 'text-[#a69ea0] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-2xl border border-white/8 bg-[#141112]"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/12 bg-[#110e0f] px-6 py-14 text-center">
          <p className="text-sm font-medium text-[#d4cecf]">
            {items.length === 0
              ? 'Todavía no tienes extracciones guardadas'
              : 'No se encontraron coincidencias con tu búsqueda'}
          </p>
          <p className="mt-1 text-xs text-[#736b6d]">
            Cada imagen que proceses se almacenará automáticamente aquí.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-white/10 bg-[#141112] p-5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-[#f6f4f4]">
                    {item.fileName}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#a69ea0] tabular-nums">
                    {formatRelativeDate(item.createdAt)} ·{' '}
                    {item.source === 'chat' ? 'Chat flotante' : 'Panel OCR'} · {item.language} ·{' '}
                    {item.wordCount} palabras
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1819] px-3 py-1.5 text-xs font-medium text-white transition hover:border-[#dc1d2e]/50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    .txt
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDelete(item.id)}
                    aria-label="Eliminar registro"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#1c1819] text-[#a69ea0] transition hover:border-[#ef233c]/60 hover:text-[#ef233c] disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <pre className="mt-3 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/8 bg-[#0b090a] p-3 font-mono text-xs leading-relaxed text-[#e5dfe0]">
                {item.extractedText}
              </pre>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
