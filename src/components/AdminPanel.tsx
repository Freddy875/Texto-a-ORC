import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Eye,
  Loader2,
  RotateCcw,
  Save,
  X,
  XCircle,
} from 'lucide-react';
import type { AdminContact, AppSettings, TransferRequest, UserProfile } from '../types';
import { ADMIN_EMAIL } from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatRelativeDate } from '../lib/credits';

interface AdminPanelProps {
  settings: AppSettings;
  onSettingsUpdated: (next: AppSettings) => void;
}

export function AdminPanel({ settings, onSettingsUpdated }: AdminPanelProps) {
  const [subTab, setSubTab] = useState<'transfers' | 'users' | 'settings'>('transfers');
  const [requests, setRequests] = useState<TransferRequest[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [viewingReceipt, setViewingReceipt] = useState<{
    request: TransferRequest;
    dataUrl: string | null;
    loading: boolean;
  } | null>(null);

  const [formSettings, setFormSettings] = useState<AppSettings>(settings);
  const [notificationEmail, setNotificationEmail] = useState(ADMIN_EMAIL);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setFormSettings(settings);
  }, [settings]);

  const loadAdminData = async () => {
    setLoadingData(true);
    setErrorMsg(null);
    try {
      const reqSnap = await getDocs(
        query(collection(db, 'transferRequests'), orderBy('createdAt', 'desc'), limit(100)),
      );
      setRequests(reqSnap.docs.map((d) => d.data() as TransferRequest));

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(100)));
      setUsers(usersSnap.docs.map((d) => d.data() as UserProfile));

      const contactSnap = await getDoc(doc(db, 'appConfig', 'adminContact'));
      if (contactSnap.exists()) {
        const contact = contactSnap.data() as AdminContact;
        setNotificationEmail(contact.notificationEmail || ADMIN_EMAIL);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron cargar los datos.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'admin_panel');
      } catch {
        // surfaced cleanly in UI state
      }
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, []);

  const openReceiptModal = async (request: TransferRequest) => {
    setViewingReceipt({ request, dataUrl: null, loading: true });
    try {
      const snap = await getDoc(doc(db, 'transferReceipts', request.id));
      if (snap.exists()) {
        const data = snap.data() as { imageDataUrl?: string };
        setViewingReceipt({ request, dataUrl: data.imageDataUrl || null, loading: false });
      } else {
        setViewingReceipt({ request, dataUrl: null, loading: false });
      }
    } catch {
      setViewingReceipt({ request, dataUrl: null, loading: false });
    }
  };

  const handleDecision = async (req: TransferRequest, status: 'approved' | 'rejected') => {
    setActionBusyId(req.id);
    setErrorMsg(null);
    try {
      const note = (adminNotes[req.id] || '').trim().slice(0, 400);
      const batch = writeBatch(db);
      const reqRef = doc(db, 'transferRequests', req.id);
      batch.update(reqRef, {
        status,
        adminNote: note,
        updatedAt: serverTimestamp(),
      });

      if (status === 'approved') {
        const expiresAt = Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000);
        const userRef = doc(db, 'users', req.userId);
        batch.update(userRef, {
          plan: 'premium',
          dailyLimit: settings.premiumDailyLimit,
          dailyUsed: 0,
          periodCreditsLimit: settings.premiumMaxPeriodCredits,
          periodCreditsUsed: 0,
          premiumExpiresAt: expiresAt,
          periodResetAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo actualizar la solicitud.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleToggleUserPlan = async (u: UserProfile, targetPlan: 'free' | 'premium') => {
    setActionBusyId(u.uid);
    setErrorMsg(null);
    try {
      const expiresAt =
        targetPlan === 'premium'
          ? Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000)
          : null;
      await updateDoc(doc(db, 'users', u.uid), {
        plan: targetPlan,
        dailyLimit:
          targetPlan === 'premium' ? settings.premiumDailyLimit : settings.freeDailyLimit,
        dailyUsed: 0,
        periodCreditsLimit:
          targetPlan === 'premium' ? settings.premiumMaxPeriodCredits : 10000,
        periodCreditsUsed: 0,
        premiumExpiresAt: expiresAt,
        updatedAt: serverTimestamp(),
      });
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cambiar el plan.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleResetUserCredits = async (u: UserProfile) => {
    setActionBusyId(u.uid);
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        dailyUsed: 0,
        updatedAt: serverTimestamp(),
      });
      await loadAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudieron recargar los créditos.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMessage(null);
    setErrorMsg(null);

    try {
      const sanitized: AppSettings = {
        premiumPriceMxn: Math.max(1, Number(formSettings.premiumPriceMxn) || 89),
        freeDailyLimit: Math.max(1, Number(formSettings.freeDailyLimit) || 10),
        premiumDailyLimit: Math.max(1, Number(formSettings.premiumDailyLimit) || 50),
        premiumMaxPeriodCredits: Math.max(
          1,
          Number(formSettings.premiumMaxPeriodCredits) || 800,
        ),
        bankName: formSettings.bankName.trim().slice(0, 100),
        accountHolder: formSettings.accountHolder.trim().slice(0, 120),
        clabe: formSettings.clabe.trim().slice(0, 32),
        accountNumber: formSettings.accountNumber.trim().slice(0, 32),
        transferInstructions: formSettings.transferInstructions.trim().slice(0, 500),
      };

      await setDoc(doc(db, 'appConfig', 'settings'), {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'appConfig', 'adminContact'), {
        notificationEmail: notificationEmail.trim().slice(0, 254),
        updatedAt: serverTimestamp(),
      });

      onSettingsUpdated(sanitized);
      setSettingsMessage('Configuración guardada en Firebase.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error guardando la configuración.');
    } finally {
      setSavingSettings(false);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#f6f4f4]">Panel administrador</h1>
          <p className="mt-1.5 text-sm text-[#a69ea0]">
            Revisa comprobantes de transferencia, administra usuarios y configura tus datos bancarios.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAdminData()}
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#141112] px-3.5 py-2 text-xs font-medium text-white hover:border-[#dc1d2e]/50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Actualizar
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex w-fit items-center gap-1 rounded-xl border border-white/10 bg-[#141112] p-1">
        <button
          type="button"
          onClick={() => setSubTab('transfers')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition whitespace-nowrap ${
            subTab === 'transfers' ? 'bg-[#dc1d2e] text-white' : 'text-[#a69ea0] hover:text-white'
          }`}
        >
          Transferencias ({pendingCount} pendientes)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('users')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition whitespace-nowrap ${
            subTab === 'users' ? 'bg-[#dc1d2e] text-white' : 'text-[#a69ea0] hover:text-white'
          }`}
        >
          Usuarios ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('settings')}
          className={`rounded-lg px-4 py-2 text-xs font-medium transition whitespace-nowrap ${
            subTab === 'settings' ? 'bg-[#dc1d2e] text-white' : 'text-[#a69ea0] hover:text-white'
          }`}
        >
          Configuración
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[#ef233c]/45 bg-[#2d090e] p-3 text-xs text-[#ffd7dc]">
          {errorMsg}
        </div>
      )}

      {loadingData ? (
        <div className="flex items-center gap-2 py-12 text-sm text-[#a69ea0]">
          <Loader2 className="h-4 w-4 animate-spin text-[#ef233c]" />
          Cargando datos de administración...
        </div>
      ) : subTab === 'transfers' ? (
        requests.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 bg-[#110e0f] p-10 text-center text-sm text-[#736b6d]">
            No hay solicitudes de transferencia registradas todavía.
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map((req) => (
              <div
                key={req.id}
                className="rounded-2xl border border-white/10 bg-[#141112] p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-white">{req.userName}</h3>
                      <span className="text-xs text-[#a69ea0]">· {req.userEmail}</span>
                      <span
                        className={`text-xs font-semibold ${
                          req.status === 'approved'
                            ? 'text-emerald-400'
                            : req.status === 'rejected'
                              ? 'text-[#ef233c]'
                              : 'text-amber-400'
                        }`}
                      >
                        · {req.status === 'approved' ? 'Aprobada' : req.status === 'rejected' ? 'Rechazada' : 'Pendiente'}
                      </span>
                    </div>
                    <p className="text-xs text-[#d4cecf] tabular-nums">
                      Monto: <strong>${req.amountMxn} MXN</strong> · Concepto:{' '}
                      {req.concept || 'Sin concepto'} · {formatRelativeDate(req.createdAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void openReceiptModal(req)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1c1819] px-3 py-1.5 text-xs font-medium text-white hover:border-[#dc1d2e]/50 whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Ver comprobante
                    </button>

                    {req.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusyId === req.id}
                          onClick={() => void handleDecision(req, 'approved')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Aprobar
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === req.id}
                          onClick={() => void handleDecision(req, 'rejected')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#dc1d2e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#ef233c] disabled:opacity-50 whitespace-nowrap"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Rechazar
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {req.status === 'pending' && (
                  <input
                    type="text"
                    value={adminNotes[req.id] || ''}
                    onChange={(e) =>
                      setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    maxLength={400}
                    placeholder="Nota opcional para el usuario (ej. pago confirmado o imagen borrosa)..."
                    className="mt-3 w-full rounded-xl border border-white/8 bg-[#0b090a] px-3.5 py-2 text-xs text-white placeholder-[#736b6d] outline-none focus:border-[#dc1d2e]"
                  />
                )}
              </div>
            ))}
          </div>
        )
      ) : subTab === 'users' ? (
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#141112]">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-white/8 bg-[#100d0e] text-[#a69ea0]">
              <tr>
                <th className="px-4 py-3 font-medium">Usuario</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium text-right">Uso diario</th>
                <th className="px-4 py-3 font-medium text-right">Total</th>
                <th className="px-4 py-3 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8">
              {users.map((u) => (
                <tr key={u.uid} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-white">{u.displayName}</p>
                    <p className="text-[#a69ea0]">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 font-medium text-[#d4cecf]">
                    {u.plan === 'admin' ? 'Admin' : u.plan === 'premium' ? 'Premium' : 'Gratis'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-white">
                    {u.dailyUsed} / {u.dailyLimit}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#a69ea0]">
                    {u.totalExtractions}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.plan !== 'admin' && (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={actionBusyId === u.uid}
                          onClick={() => void handleResetUserCredits(u)}
                          className="rounded-lg border border-white/10 bg-[#1c1819] px-2.5 py-1 text-[11px] text-white hover:border-[#dc1d2e]/50 whitespace-nowrap"
                        >
                          Recargar
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === u.uid}
                          onClick={() =>
                            void handleToggleUserPlan(u, u.plan === 'premium' ? 'free' : 'premium')
                          }
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium text-white whitespace-nowrap ${
                            u.plan === 'premium'
                              ? 'bg-[#2c2527] hover:bg-[#3f3538]'
                              : 'bg-[#dc1d2e] hover:bg-[#ef233c]'
                          }`}
                        >
                          {u.plan === 'premium' ? 'Pasar a Gratis' : 'Dar Premium'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <form
          onSubmit={handleSaveSettings}
          className="space-y-6 rounded-2xl border border-white/10 bg-[#141112] p-6"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Precio Premium (MXN/mes)
              </label>
              <input
                type="number"
                min={1}
                max={50000}
                value={formSettings.premiumPriceMxn}
                onChange={(e) =>
                  setFormSettings((p) => ({ ...p, premiumPriceMxn: Number(e.target.value) }))
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
              <div className="mt-1.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setFormSettings((p) => ({ ...p, premiumPriceMxn: 89 }))}
                  className="text-[11px] text-[#a69ea0] hover:text-white underline"
                >
                  Usar $89
                </button>
                <button
                  type="button"
                  onClick={() => setFormSettings((p) => ({ ...p, premiumPriceMxn: 50 }))}
                  className="text-[11px] text-[#a69ea0] hover:text-white underline"
                >
                  Usar $50
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Límite diario Gratis
              </label>
              <input
                type="number"
                min={1}
                max={1000}
                value={formSettings.freeDailyLimit}
                onChange={(e) =>
                  setFormSettings((p) => ({ ...p, freeDailyLimit: Number(e.target.value) }))
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Límite diario Premium
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={formSettings.premiumDailyLimit}
                onChange={(e) =>
                  setFormSettings((p) => ({ ...p, premiumDailyLimit: Number(e.target.value) }))
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Máx. créditos periodo Premium
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                value={formSettings.premiumMaxPeriodCredits}
                onChange={(e) =>
                  setFormSettings((p) => ({
                    ...p,
                    premiumMaxPeriodCredits: Number(e.target.value),
                  }))
                }
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-white/8 pt-5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">Banco</label>
              <input
                type="text"
                maxLength={100}
                value={formSettings.bankName}
                onChange={(e) => setFormSettings((p) => ({ ...p, bankName: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">Titular</label>
              <input
                type="text"
                maxLength={120}
                value={formSettings.accountHolder}
                onChange={(e) => setFormSettings((p) => ({ ...p, accountHolder: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">CLABE</label>
              <input
                type="text"
                maxLength={32}
                value={formSettings.clabe}
                onChange={(e) => setFormSettings((p) => ({ ...p, clabe: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Número de cuenta
              </label>
              <input
                type="text"
                maxLength={32}
                value={formSettings.accountNumber}
                onChange={(e) => setFormSettings((p) => ({ ...p, accountNumber: e.target.value }))}
                className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 font-mono text-sm text-white outline-none focus:border-[#dc1d2e]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
              Correo destino para comprobantes (referencia privada)
            </label>
            <input
              type="email"
              maxLength={254}
              value={notificationEmail}
              onChange={(e) => setNotificationEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 text-sm text-white outline-none focus:border-[#dc1d2e]"
            />
            <p className="mt-1 text-[11px] text-[#736b6d]">
              Para envío automático por correo electrónico, configura RESEND_API_KEY y
              ADMIN_NOTIFICATION_EMAIL en Settings &gt; Secrets.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
              Instrucciones visibles al usuario
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={formSettings.transferInstructions}
              onChange={(e) =>
                setFormSettings((p) => ({ ...p, transferInstructions: e.target.value }))
              }
              className="w-full rounded-xl border border-white/10 bg-[#0b090a] px-3.5 py-2 text-sm text-white outline-none focus:border-[#dc1d2e]"
            />
          </div>

          {settingsMessage && (
            <p className="text-xs font-medium text-emerald-400">{settingsMessage}</p>
          )}

          <button
            type="submit"
            disabled={savingSettings}
            className="inline-flex items-center gap-2 rounded-xl bg-[#dc1d2e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#ef233c] disabled:opacity-60 whitespace-nowrap"
          >
            {savingSettings ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Guardar configuración
          </button>
        </form>
      )}

      {/* Receipt Preview Modal */}
      {viewingReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#dc1d2e]/45 bg-[#120f10]">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div>
                <h4 className="text-sm font-bold text-white">
                  Comprobante de {viewingReceipt.request.userName}
                </h4>
                <p className="text-xs text-[#a69ea0]">
                  ${viewingReceipt.request.amountMxn} MXN ·{' '}
                  {viewingReceipt.request.concept || 'Sin concepto'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                aria-label="Cerrar comprobante"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#a69ea0] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-[260px] items-center justify-center bg-[#070607] p-4">
              {viewingReceipt.loading ? (
                <Loader2 className="h-6 w-6 animate-spin text-[#ef233c]" />
              ) : viewingReceipt.dataUrl ? (
                <img
                  src={viewingReceipt.dataUrl}
                  alt="Comprobante de transferencia"
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] rounded-lg object-contain"
                />
              ) : (
                <p className="text-sm text-[#736b6d]">No se encontró imagen adjunta.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
