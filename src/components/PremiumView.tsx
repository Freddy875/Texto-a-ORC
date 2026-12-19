import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  Loader2,
  Upload,
  XCircle,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import type { AppSettings, TransferRequest, UserProfile } from '../types';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatRelativeDate } from '../lib/credits';
import { compressReceiptToDataUrl, generateSafeId } from '../lib/images';

interface PremiumViewProps {
  profile: UserProfile;
  settings: AppSettings;
  myRequests: TransferRequest[];
  onSubmitted: () => void;
}

export function PremiumView({
  profile,
  settings,
  myRequests,
  onSubmitted,
}: PremiumViewProps) {
  const [concept, setConcept] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleReceiptSelected = async (file: File | undefined) => {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('El comprobante debe ser una imagen (JPG, PNG o WEBP).');
      return;
    }
    try {
      const compressed = await compressReceiptToDataUrl(file);
      setReceiptFile(file);
      setReceiptPreview(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen del comprobante.');
    }
  };

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!receiptFile || !receiptPreview) {
      setError('Sube la imagen de tu comprobante de transferencia.');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      setError('Debes iniciar sesión nuevamente.');
      return;
    }

    setSubmitting(true);
    try {
      const requestId = generateSafeId('trf');
      const cleanConcept = concept.trim().slice(0, 160);
      const safeFileName = receiptFile.name.slice(0, 200);

      // Notify server email endpoint (best effort; does not block Firestore storage)
      let emailSent = false;
      try {
        const idToken = await user.getIdToken();
        const notifyRes = await fetch('/api/notify-transfer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            requestId,
            amountMxn: settings.premiumPriceMxn,
            concept: cleanConcept,
            receiptFileName: safeFileName,
            receiptDataUrl: receiptPreview,
          }),
        });
        if (notifyRes.ok) {
          const data = (await notifyRes.json()) as { emailSent?: boolean };
          emailSent = Boolean(data.emailSent);
        }
      } catch {
        // email relay is optional; admin always sees the request inside the Admin Panel
      }

      // Atomic write: metadata + compressed receipt preview
      const batch = writeBatch(db);
      const reqRef = doc(db, 'transferRequests', requestId);
      const receiptRef = doc(db, 'transferReceipts', requestId);

      batch.set(reqRef, {
        id: requestId,
        userId: user.uid,
        userEmail: profile.email,
        userName: profile.displayName || profile.email.split('@')[0],
        planRequested: 'premium',
        amountMxn: settings.premiumPriceMxn,
        concept: cleanConcept,
        receiptFileName: safeFileName,
        hasReceipt: true,
        emailNotified: emailSent,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(receiptRef, {
        requestId,
        userId: user.uid,
        imageDataUrl: receiptPreview,
        mimeType: 'image/jpeg',
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, 'transferRequests');
      }

      setConcept('');
      setReceiptFile(null);
      setReceiptPreview(null);
      if (inputRef.current) inputRef.current.value = '';
      setSuccess(
        emailSent
          ? 'Comprobante enviado correctamente y notificado al administrador por correo.'
          : 'Comprobante registrado correctamente. El administrador lo revisará desde su panel para activar tu cuenta Premium.',
      );
      onSubmitted();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo enviar el comprobante de transferencia.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#f6f4f4]">Planes y transferencia</h1>
        <p className="mt-1.5 text-sm text-[#a69ea0]">
          Sin pasarela de pago: transfiere directamente y sube tu comprobante para activar Premium.
        </p>
      </div>

      {/* Plan Comparison */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-white/10 bg-[#141112] p-6">
          <p className="text-xs font-medium text-[#a69ea0]">Para uso casual</p>
          <h2 className="mt-1 text-xl font-bold text-white">Plan Gratis</h2>
          <p className="mt-4 font-mono text-3xl font-bold text-white tabular-nums">
            $0 <span className="text-sm font-normal text-[#a69ea0]">MXN</span>
          </p>
          <ul className="mt-5 flex-1 space-y-2.5 text-sm text-[#d4cecf]">
            <li>Hasta {settings.freeDailyLimit} imágenes por ciclo</li>
            <li>Recarga automática cada 24 h desde la última subida</li>
            <li>Chat flotante arrastrable en modo burbuja</li>
            <li>Historial guardado en Firebase</li>
          </ul>
          <p className="mt-6 text-xs font-medium text-[#a69ea0]">
            {profile.plan === 'free' ? 'Tu plan actual' : 'Incluido por defecto'}
          </p>
        </div>

        <div className="hero-crimson-panel flex flex-col rounded-2xl p-6">
          <p className="text-xs font-medium text-[#ff9aa6]">Para uso continuo</p>
          <h2 className="mt-1 text-xl font-bold text-white">Plan Premium</h2>
          <p className="mt-4 font-mono text-3xl font-bold text-white tabular-nums">
            ${settings.premiumPriceMxn}{' '}
            <span className="text-sm font-normal text-[#d4cecf]">MXN / mes</span>
          </p>
          <ul className="mt-5 flex-1 space-y-2.5 text-sm text-[#f6f4f4]">
            <li>Hasta {settings.premiumDailyLimit} imágenes diarias</li>
            <li>Recarga cada 24 horas a partir de tu última subida</li>
            <li>Tope de {settings.premiumMaxPeriodCredits} créditos con recarga semanal</li>
            <li>Cobro mensual renovable por transferencia bancaria</li>
          </ul>
          <p className="mt-6 text-xs font-semibold text-[#ffd7dc]">
            {profile.plan === 'premium'
              ? `Activo${profile.premiumExpiresAt ? ` hasta ${formatRelativeDate(profile.premiumExpiresAt)}` : ''}`
              : profile.plan === 'admin'
                ? 'Incluido en cuenta Administrador'
                : 'Actívalo subiendo tu comprobante abajo'}
          </p>
        </div>
      </div>

      {/* Bank Details + Upload Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Bank Account Info */}
        <div className="rounded-2xl border border-white/10 bg-[#141112] p-6 lg:col-span-5">
          <h3 className="text-lg font-bold text-white">Datos para transferencia</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#a69ea0]">
            {settings.transferInstructions}
          </p>

          <dl className="mt-5 space-y-4 text-sm">
            <div>
              <dt className="text-xs text-[#a69ea0]">Banco</dt>
              <dd className="mt-0.5 font-medium text-white">{settings.bankName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#a69ea0]">Titular</dt>
              <dd className="mt-0.5 font-medium text-white">{settings.accountHolder}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b090a] p-3">
              <div className="min-w-0">
                <dt className="text-xs text-[#a69ea0]">CLABE interbancaria</dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-medium text-white tabular-nums">
                  {settings.clabe}
                </dd>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy('clabe', settings.clabe)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#1c1819] px-2.5 py-1.5 text-xs text-white hover:border-[#dc1d2e]/50 whitespace-nowrap"
              >
                {copiedField === 'clabe' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copiada
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar
                  </>
                )}
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#0b090a] p-3">
              <div className="min-w-0">
                <dt className="text-xs text-[#a69ea0]">Número de cuenta</dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-medium text-white tabular-nums">
                  {settings.accountNumber}
                </dd>
              </div>
              <button
                type="button"
                onClick={() => void handleCopy('account', settings.accountNumber)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-[#1c1819] px-2.5 py-1.5 text-xs text-white hover:border-[#dc1d2e]/50 whitespace-nowrap"
              >
                {copiedField === 'account' ? (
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
            </div>
            <div>
              <dt className="text-xs text-[#a69ea0]">Monto a transferir</dt>
              <dd className="mt-0.5 font-mono text-xl font-bold text-[#ef233c] tabular-nums">
                ${settings.premiumPriceMxn} MXN
              </dd>
            </div>
          </dl>
        </div>

        {/* Transfer Proof Upload Form */}
        <form
          onSubmit={handleSubmitTransfer}
          className="rounded-2xl border border-white/10 bg-[#141112] p-6 lg:col-span-7"
        >
          <h3 className="text-lg font-bold text-white">Subir comprobante de transferencia</h3>
          <p className="mt-1 text-xs text-[#a69ea0]">
            Adjunta una captura legible del pago y opcionalmente escribe el concepto utilizado.
          </p>

          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="transfer-concept"
                className="mb-1.5 block text-xs font-medium text-[#d4cecf]"
              >
                Concepto de la transferencia (opcional)
              </label>
              <input
                id="transfer-concept"
                type="text"
                value={concept}
                onChange={(e) => setConcept(e.target.value)}
                maxLength={160}
                placeholder="Ej. Pago Premium diciembre Juan Pérez"
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-4 py-2.5 text-sm text-white placeholder-[#736b6d] outline-none focus:border-[#dc1d2e]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Imagen del comprobante
              </label>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleReceiptSelected(e.target.files?.[0])}
              />
              {receiptPreview ? (
                <div className="relative overflow-hidden rounded-xl border border-white/12 bg-[#0b090a] p-3">
                  <img
                    src={receiptPreview}
                    alt="Vista previa del comprobante"
                    referrerPolicy="no-referrer"
                    className="mx-auto max-h-56 rounded-lg object-contain"
                  />
                  <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#d4cecf]">
                    <span className="truncate">{receiptFile?.name}</span>
                    <button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="shrink-0 font-medium text-[#ef233c] hover:underline whitespace-nowrap"
                    >
                      Cambiar imagen
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-white/20 bg-[#0b090a] px-6 py-10 text-center transition hover:border-[#dc1d2e]/60"
                >
                  <ImagePlus className="h-7 w-7 text-[#ef233c]" />
                  <span className="mt-2.5 text-sm font-medium text-white">
                    Seleccionar captura o foto del comprobante
                  </span>
                  <span className="mt-1 text-xs text-[#736b6d]">JPG, PNG o WEBP</span>
                </button>
              )}
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#ef233c]/45 bg-[#2d090e] p-3 text-xs text-[#ffd7dc]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef233c]" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/50 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{success}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#dc1d2e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#ef233c] disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Enviando comprobante...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Enviar comprobante al administrador
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {/* User's Transfer History */}
      <section className="space-y-3">
        <h3 className="text-lg font-bold text-[#f6f4f4]">Tus solicitudes enviadas</h3>
        {myRequests.length === 0 ? (
          <p className="rounded-2xl border border-white/8 bg-[#120f10] p-5 text-sm text-[#736b6d]">
            Aún no has enviado comprobantes de transferencia.
          </p>
        ) : (
          <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-white/10 bg-[#141112]">
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white tabular-nums">
                    ${req.amountMxn} MXN · {req.concept || 'Sin concepto'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#a69ea0]">
                    {formatRelativeDate(req.createdAt)} · {req.receiptFileName}
                  </p>
                  {req.adminNote && (
                    <p className="mt-1 text-xs text-[#ffd7dc]">Nota del admin: {req.adminNote}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                  {req.status === 'approved' ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Aprobada
                    </span>
                  ) : req.status === 'rejected' ? (
                    <span className="inline-flex items-center gap-1.5 text-[#ef233c]">
                      <XCircle className="h-4 w-4" />
                      Rechazada
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-amber-400">
                      <Clock className="h-4 w-4" />
                      En revisión
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
