import type { Timestamp } from 'firebase/firestore';
import type { UserProfile } from '../types';

const MS_24_HOURS = 24 * 60 * 60 * 1000;
const MS_7_DAYS = 7 * 24 * 60 * 60 * 1000;

export function timestampToMs(ts?: Timestamp | null): number | null {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  return null;
}

export interface CreditStatus {
  isAdmin: boolean;
  dailyLimit: number;
  dailyUsedEffective: number;
  dailyRemaining: number;
  needsDailyReset: boolean;
  nextDailyRechargeMs: number | null;
  periodLimit: number;
  periodUsedEffective: number;
  periodRemaining: number;
  needsPeriodReset: boolean;
  nextPeriodRechargeMs: number | null;
  availableNow: number;
  isPremiumActive: boolean;
  premiumExpired: boolean;
}

export function computeCreditStatus(profile: UserProfile | null, nowMs = Date.now()): CreditStatus {
  if (!profile) {
    return {
      isAdmin: false,
      dailyLimit: 10,
      dailyUsedEffective: 0,
      dailyRemaining: 10,
      needsDailyReset: false,
      nextDailyRechargeMs: null,
      periodLimit: 10000,
      periodUsedEffective: 0,
      periodRemaining: 10000,
      needsPeriodReset: false,
      nextPeriodRechargeMs: null,
      availableNow: 10,
      isPremiumActive: false,
      premiumExpired: false,
    };
  }

  const isAdmin = profile.plan === 'admin';
  const premiumExpMs = timestampToMs(profile.premiumExpiresAt);
  const premiumExpired =
    profile.plan === 'premium' && premiumExpMs !== null && premiumExpMs <= nowMs;
  const isPremiumActive = profile.plan === 'premium' && !premiumExpired;

  if (isAdmin) {
    return {
      isAdmin: true,
      dailyLimit: profile.dailyLimit,
      dailyUsedEffective: profile.dailyUsed,
      dailyRemaining: 9999,
      needsDailyReset: false,
      nextDailyRechargeMs: null,
      periodLimit: profile.periodCreditsLimit,
      periodUsedEffective: profile.periodCreditsUsed,
      periodRemaining: 99999,
      needsPeriodReset: false,
      nextPeriodRechargeMs: null,
      availableNow: 9999,
      isPremiumActive: true,
      premiumExpired: false,
    };
  }

  const lastUploadMs = timestampToMs(profile.lastUploadAt);
  const needsDailyReset = lastUploadMs === null || nowMs - lastUploadMs >= MS_24_HOURS;
  const dailyUsedEffective = needsDailyReset ? 0 : profile.dailyUsed;
  const dailyRemaining = Math.max(0, profile.dailyLimit - dailyUsedEffective);
  const nextDailyRechargeMs =
    !needsDailyReset && lastUploadMs !== null ? lastUploadMs + MS_24_HOURS - nowMs : null;

  const periodResetMs = timestampToMs(profile.periodResetAt);
  const needsPeriodReset = periodResetMs === null || nowMs - periodResetMs >= MS_7_DAYS;
  const periodUsedEffective = needsPeriodReset ? 0 : profile.periodCreditsUsed;
  const periodRemaining = Math.max(0, profile.periodCreditsLimit - periodUsedEffective);
  const nextPeriodRechargeMs =
    !needsPeriodReset && periodResetMs !== null ? periodResetMs + MS_7_DAYS - nowMs : null;

  const availableNow =
    profile.plan === 'premium'
      ? Math.min(dailyRemaining, periodRemaining)
      : dailyRemaining;

  return {
    isAdmin: false,
    dailyLimit: profile.dailyLimit,
    dailyUsedEffective,
    dailyRemaining,
    needsDailyReset,
    nextDailyRechargeMs,
    periodLimit: profile.periodCreditsLimit,
    periodUsedEffective,
    periodRemaining,
    needsPeriodReset,
    nextPeriodRechargeMs,
    availableNow,
    isPremiumActive,
    premiumExpired,
  };
}

export function formatDurationMs(ms: number | null): string {
  if (ms === null || ms <= 0) return 'Disponible ahora';
  const totalMinutes = Math.ceil(ms / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

export function formatRelativeDate(ts?: Timestamp | null): string {
  const ms = timestampToMs(ts);
  if (!ms) return 'Reciente';
  return new Date(ms).toLocaleString('es-MX', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
