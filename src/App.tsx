import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CreditCard,
  History,
  Loader2,
  LogOut,
  Menu,
  ScanText,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { computeCreditStatus, formatDurationMs } from './lib/credits';
import { generateSafeId } from './lib/images';
import {
  ADMIN_EMAIL,
  DEFAULT_APP_SETTINGS,
  FREE_DAILY_LIMIT,
  FREE_PERIOD_LIMIT,
  type ActiveTab,
  type AppSettings,
  type OcrApiResult,
  type OcrExtraction,
  type TransferRequest,
  type UserProfile,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { OcrWorkspace } from './components/OcrWorkspace';
import { HistoryView } from './components/HistoryView';
import { PremiumView } from './components/PremiumView';
import { AdminPanel } from './components/AdminPanel';
import { FloatingOcrChat } from './components/FloatingOcrChat';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [historyItems, setHistoryItems] = useState<OcrExtraction[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [myRequests, setMyRequests] = useState<TransferRequest[]>([]);
  const [recentResults, setRecentResults] = useState<
    Array<OcrApiResult & { id: string; previewUrl?: string }>
  >([]);
  const [activeTab, setActiveTab] = useState<ActiveTab>('ocr');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const [bootError, setBootError] = useState<string | null>(null);

  // Refresh countdowns every 60 seconds
  useEffect(() => {
    const timer = window.setInterval(() => setTickNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setHistoryItems([]);
        setMyRequests([]);
        setRecentResults([]);
        setActiveTab('ocr');
      }
    });
    return unsub;
  }, []);

  // Ensure user profile exists and subscribe to live profile updates
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    let cancelled = false;

    const ensureProfile = async () => {
      setBootError(null);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const isBootAdmin =
            firebaseUser.emailVerified && firebaseUser.email === ADMIN_EMAIL;
          await setDoc(userRef, {
            uid,
            email: firebaseUser.email || '',
            displayName: (
              firebaseUser.displayName ||
              firebaseUser.email?.split('@')[0] ||
              'Usuario'
            ).slice(0, 120),
            ...(firebaseUser.photoURL ? { photoURL: firebaseUser.photoURL.slice(0, 512) } : {}),
            plan: isBootAdmin ? 'admin' : 'free',
            dailyLimit: isBootAdmin ? 9999 : FREE_DAILY_LIMIT,
            dailyUsed: 0,
            periodCreditsUsed: 0,
            periodCreditsLimit: isBootAdmin ? 100000 : FREE_PERIOD_LIMIT,
            totalExtractions: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'No se pudo cargar tu perfil.');
        }
      }
    };

    void ensureProfile();

    const unsub = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        }
      },
      (err) => {
        console.error('Profile listener error:', err);
      },
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authReady, firebaseUser]);

  // Load app settings
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const loadSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'appConfig', 'settings'));
        if (snap.exists()) {
          setSettings({ ...DEFAULT_APP_SETTINGS, ...(snap.data() as Partial<AppSettings>) });
        }
      } catch {
        // Fallback to default settings until admin saves custom config
      }
    };
    void loadSettings();
  }, [authReady, firebaseUser]);

  // Load OCR history
  const loadHistory = useCallback(async () => {
    if (!firebaseUser) return;
    setLoadingHistory(true);
    try {
      const q = query(
        collection(db, 'users', firebaseUser.uid, 'extractions'),
        where('userId', '==', firebaseUser.uid),
        orderBy('createdAt', 'desc'),
        limit(50),
      );
      const snap = await getDocs(q);
      setHistoryItems(snap.docs.map((d) => d.data() as OcrExtraction));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, `users/${firebaseUser.uid}/extractions`);
      } catch {
        // Avoid crashing UI on initial index warmup
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [firebaseUser]);

  // Load user's own transfer requests
  const loadMyRequests = useCallback(async () => {
    if (!firebaseUser) return;
    try {
      const q = query(
        collection(db, 'transferRequests'),
        where('userId', '==', firebaseUser.uid),
        orderBy('createdAt', 'desc'),
        limit(20),
      );
      const snap = await getDocs(q);
      setMyRequests(snap.docs.map((d) => d.data() as TransferRequest));
    } catch {
      // ignore if empty or index not ready
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    void loadHistory();
    void loadMyRequests();
  }, [authReady, firebaseUser, loadHistory, loadMyRequests]);

  const credits = useMemo(() => computeCreditStatus(profile, tickNow), [profile, tickNow]);

  const isAdminUser =
    profile?.plan === 'admin' ||
    Boolean(firebaseUser?.emailVerified && firebaseUser?.email === ADMIN_EMAIL);

  const handleExtractImages = useCallback(
    async (
      files: Array<{ file: File; previewUrl: string }>,
      instructions: string,
      source: 'workspace' | 'chat',
    ): Promise<OcrApiResult[]> => {
      if (!firebaseUser || !profile) {
        throw new Error('Inicia sesión para extraer texto.');
      }

      const freshCredits = computeCreditStatus(profile, Date.now());
      const count = files.length;

      if (!freshCredits.isAdmin && freshCredits.availableNow < count) {
        if (freshCredits.availableNow === 0) {
          const waitText = formatDurationMs(freshCredits.nextDailyRechargeMs);
          throw new Error(
            `Alcanzaste tu límite de ${freshCredits.dailyLimit} imágenes. Se recargará en ${waitText} o mejora a Premium.`,
          );
        }
        throw new Error(
          `Solo te quedan ${freshCredits.availableNow} crédito(s) disponibles ahora y seleccionaste ${count} imagen(es).`,
        );
      }

      const idToken = await firebaseUser.getIdToken();
      const response = await fetch('/api/ocr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          instructions,
          images: files.map((f) => ({
            fileName: f.file.name,
            mimeType: f.file.type || 'image/jpeg',
            base64: f.previewUrl,
          })),
        }),
      });

      const payload = (await response.json()) as {
        results?: OcrApiResult[];
        error?: string;
      };

      if (!response.ok || !payload.results) {
        throw new Error(payload.error || 'No se pudo procesar la imagen.');
      }

      const results = payload.results;

      // Persist extractions and update credit counters atomically
      const batch = writeBatch(db);
      const userRef = doc(db, 'users', firebaseUser.uid);

      const newDailyUsed = freshCredits.isAdmin
        ? profile.dailyUsed + results.length
        : freshCredits.needsDailyReset
          ? results.length
          : freshCredits.dailyUsedEffective + results.length;

      const newPeriodUsed = freshCredits.isAdmin
        ? profile.periodCreditsUsed + results.length
        : freshCredits.needsPeriodReset
          ? results.length
          : freshCredits.periodUsedEffective + results.length;

      const userPatch: Record<string, unknown> = {
        dailyUsed: Math.min(profile.dailyLimit, newDailyUsed),
        periodCreditsUsed: Math.min(profile.periodCreditsLimit, newPeriodUsed),
        totalExtractions: (profile.totalExtractions || 0) + results.length,
        lastUploadAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (freshCredits.needsPeriodReset || !profile.periodResetAt) {
        userPatch.periodResetAt = serverTimestamp();
      }

      batch.update(userRef, userPatch);

      const sessionEntries: Array<OcrApiResult & { id: string; previewUrl?: string }> = [];

      results.forEach((res, idx) => {
        const extId = generateSafeId('ext');
        const extRef = doc(db, 'users', firebaseUser.uid, 'extractions', extId);
        const safeText = res.extractedText.slice(0, 100000);
        const safeFileName = (res.fileName || 'imagen.png').slice(0, 200);
        const safeMime = (res.mimeType || 'image/jpeg').slice(0, 64);
        const safeLang = (res.language || 'Español').slice(0, 40);

        batch.set(extRef, {
          id: extId,
          userId: firebaseUser.uid,
          fileName: safeFileName,
          mimeType: safeMime,
          extractedText: safeText,
          charCount: safeText.length,
          wordCount: safeText.trim() ? safeText.trim().split(/\s+/).length : 0,
          language: safeLang,
          source,
          createdAt: serverTimestamp(),
        });

        sessionEntries.push({
          ...res,
          id: extId,
          previewUrl: files[idx]?.previewUrl,
        });
      });

      try {
        await batch.commit();
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, `users/${firebaseUser.uid}`);
      }

      setRecentResults((prev) => [...sessionEntries, ...prev]);
      void loadHistory();
      return results;
    },
    [firebaseUser, profile, loadHistory],
  );

  const handleDeleteExtraction = async (extractionId: string) => {
    if (!firebaseUser) return;
    try {
      await deleteDoc(doc(db, 'users', firebaseUser.uid, 'extractions', extractionId));
      setHistoryItems((prev) => prev.filter((item) => item.id !== extractionId));
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `users/${firebaseUser.uid}/extractions/${extractionId}`,
      );
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b090a] text-[#a69ea0]">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-[#dc1d2e]" />
          Cargando TextoOCR...
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b090a] p-6 text-[#f6f4f4]">
        <div className="text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#dc1d2e]" />
          <p className="mt-3 text-sm text-[#a69ea0]">Sincronizando tu cuenta con Firebase...</p>
          {bootError && (
            <p className="mt-2 max-w-sm text-xs text-[#ef233c]">{bootError}</p>
          )}
        </div>
      </div>
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    counter?: string;
  }> = [
    {
      id: 'ocr',
      label: 'Extraer texto',
      icon: ScanText,
      counter: credits.isAdmin ? '∞' : String(credits.availableNow),
    },
    {
      id: 'history',
      label: 'Historial',
      icon: History,
      counter: String(historyItems.length),
    },
    {
      id: 'premium',
      label: 'Planes y pago',
      icon: CreditCard,
    },
    ...(isAdminUser
      ? [
          {
            id: 'admin' as ActiveTab,
            label: 'Administrador',
            icon: ShieldCheck,
          },
        ]
      : []),
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-[#070607] px-4 py-6">
      <div>
        {/* Brand */}
        <div className="mb-8 flex items-center justify-between px-2">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#dc1d2e] text-white">
              <ScanText className="h-5 w-5" />
            </div>
            <span className="font-[var(--font-display)] text-lg font-bold tracking-tight text-white">
              TextoOCR
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Cerrar menú"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#a69ea0] hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="space-y-1.5" aria-label="Navegación principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'sidebar-active-glow text-white'
                    : 'text-[#a69ea0] hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </span>
                {item.counter !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                      active ? 'bg-black/45 text-white' : 'bg-white/6 text-[#a69ea0]'
                    }`}
                  >
                    {item.counter}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Summary & Account */}
      <div className="space-y-4 border-t border-white/8 pt-5 px-1">
        <div className="space-y-1 text-xs text-[#a69ea0]">
          <p>
            Plan:{' '}
            <strong className="text-white">
              {profile.plan === 'admin'
                ? 'Administrador'
                : profile.plan === 'premium'
                  ? 'Premium'
                  : 'Gratis'}
            </strong>
          </p>
          {!credits.isAdmin && (
            <p className="tabular-nums">
              Recarga 24h:{' '}
              <strong className="text-[#e6e1e2]">
                {formatDurationMs(credits.nextDailyRechargeMs)}
              </strong>
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#120f10] p-2.5">
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-white">{profile.displayName}</p>
            <p className="truncate text-[11px] text-[#736b6d]">{profile.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#a69ea0] transition hover:bg-white/8 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0b090a] text-[#f6f4f4] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:h-screen lg:w-64 lg:shrink-0 lg:border-r lg:border-white/8">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/8 bg-[#070607]/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#dc1d2e] text-white">
            <ScanText className="h-4 w-4" />
          </div>
          <span className="font-[var(--font-display)] text-base font-bold text-white">
            TextoOCR
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Abrir menú"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 text-white"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative h-full w-72 max-w-[82vw] border-r border-white/10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main className="min-w-0 flex-1 px-5 py-8 sm:px-8 lg:px-12 lg:py-10">
        <div className="mx-auto max-w-5xl pb-24">
          {activeTab === 'ocr' && (
            <OcrWorkspace
              profile={profile}
              credits={credits}
              recentResults={recentResults}
              onExtractImages={handleExtractImages}
              onGoToPremium={() => setActiveTab('premium')}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              items={historyItems}
              loading={loadingHistory}
              onDelete={handleDeleteExtraction}
            />
          )}

          {activeTab === 'premium' && (
            <PremiumView
              profile={profile}
              settings={settings}
              myRequests={myRequests}
              onSubmitted={() => void loadMyRequests()}
            />
          )}

          {activeTab === 'admin' && isAdminUser && (
            <AdminPanel
              settings={settings}
              onSettingsUpdated={(next) => setSettings(next)}
            />
          )}
        </div>
      </main>

      {/* Always-available Draggable Floating OCR Chat & Bubble */}
      <FloatingOcrChat credits={credits} onExtractImages={handleExtractImages} />
    </div>
  );
}
