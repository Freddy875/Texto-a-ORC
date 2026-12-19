import type { Timestamp } from 'firebase/firestore';

export type UserPlan = 'free' | 'premium' | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  plan: UserPlan;
  dailyLimit: number;
  dailyUsed: number;
  periodCreditsUsed: number;
  periodCreditsLimit: number;
  totalExtractions: number;
  lastUploadAt?: Timestamp | null;
  periodResetAt?: Timestamp | null;
  premiumExpiresAt?: Timestamp | null;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OcrExtraction {
  id: string;
  userId: string;
  fileName: string;
  mimeType: string;
  extractedText: string;
  charCount: number;
  wordCount: number;
  language: string;
  source: 'workspace' | 'chat';
  createdAt?: Timestamp;
}

export interface OcrApiResult {
  fileName: string;
  mimeType: string;
  extractedText: string;
  language: string;
  summary: string;
  charCount: number;
  wordCount: number;
}

export interface TransferRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  planRequested: 'premium';
  amountMxn: number;
  concept: string;
  receiptFileName: string;
  hasReceipt: boolean;
  emailNotified: boolean;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AppSettings {
  premiumPriceMxn: number;
  freeDailyLimit: number;
  premiumDailyLimit: number;
  premiumMaxPeriodCredits: number;
  bankName: string;
  accountHolder: string;
  clabe: string;
  accountNumber: string;
  transferInstructions: string;
  updatedAt?: Timestamp;
}

export interface AdminContact {
  notificationEmail: string;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  fileName?: string;
  previewUrl?: string;
  language?: string;
  charCount?: number;
  createdAt: string;
  isError?: boolean;
}

export type ActiveTab = 'ocr' | 'history' | 'premium' | 'admin';

export const ADMIN_EMAIL = 'Fer875NandoSM@gmail.com';
export const FREE_DAILY_LIMIT = 10;
export const FREE_PERIOD_LIMIT = 10000;
export const PREMIUM_DAILY_LIMIT = 50;
export const PREMIUM_MAX_PERIOD_CREDITS = 800;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  premiumPriceMxn: 89,
  freeDailyLimit: 10,
  premiumDailyLimit: 50,
  premiumMaxPeriodCredits: 800,
  bankName: 'Pendiente de configurar por el administrador',
  accountHolder: 'Pendiente de configurar',
  clabe: '000000000000000000',
  accountNumber: '0000000000',
  transferInstructions:
    'Realiza la transferencia por el monto exacto indicado, agrega el concepto opcional y sube una captura legible de tu comprobante. El administrador validará tu pago para activar Premium.',
};
