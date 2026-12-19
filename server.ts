import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const FIREBASE_CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

const firebaseConfig = fs.existsSync(FIREBASE_CONFIG_PATH)
  ? (JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf-8')) as {
      apiKey?: string;
      projectId?: string;
    })
  : {};

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

const DEFAULT_ADMIN_EMAIL = 'Fer875NandoSM@gmail.com';
const MAX_IMAGES_PER_REQUEST = 20;
const MAX_IMAGE_BASE64_LENGTH = 12_000_000;

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

async function verifyFirebaseToken(authHeader: string | undefined): Promise<VerifiedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || !firebaseConfig.apiKey) {
    return null;
  }

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    },
  );

  if (!res.ok) {
    return null;
  }

  const data = (await res.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
    }>;
  };
  const user = data.users?.[0];
  if (!user?.localId || !user?.email) {
    return null;
  }

  return {
    uid: user.localId,
    email: user.email,
    emailVerified: Boolean(user.emailVerified),
    displayName: user.displayName || user.email.split('@')[0] || 'Usuario',
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeMimeType(mime: string): string {
  const lower = (mime || '').toLowerCase().trim();
  if (lower === 'image/jpg') return 'image/jpeg';
  return lower;
}

async function extractTextFromImage(base64Data: string, mimeType: string, instructions?: string) {
  const promptText = instructions?.trim()
    ? `Extrae TODO el texto visible de esta imagen de forma literal y fiel respetando saltos de línea, columnas y tablas cuando aplique. Instrucción adicional del usuario: ${instructions.trim()}`
    : 'Extrae TODO el texto visible de esta imagen de forma literal y fiel, respetando párrafos, listas, números y saltos de línea. No inventes ni resumas nada.';

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'Eres un motor OCR profesional de máxima precisión. Transcribe exactamente el texto presente en la imagen sin omitir ni alucinar contenido. Devuelve JSON válido con extractedText, language y summary.',
    input: [
      {
        type: 'image',
        mime_type: normalizeMimeType(mimeType),
        data: base64Data,
      },
      {
        type: 'text',
        text: promptText,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          extractedText: {
            type: 'string',
            description: 'Exact verbatim text extracted from the image preserving line breaks.',
          },
          language: {
            type: 'string',
            description: 'Detected primary language name in Spanish (e.g. Español, Inglés, Mixto).',
          },
          summary: {
            type: 'string',
            description: 'One short sentence describing what the image contains (in Spanish).',
          },
        },
        required: ['extractedText', 'language', 'summary'],
      },
    },
    store: false,
  });

  const rawOutput = interaction.output_text?.trim() || '';
  if (!rawOutput) {
    throw new Error('El motor OCR no devolvió texto legible.');
  }

  const parsed = JSON.parse(rawOutput) as {
    extractedText?: string;
    language?: string;
    summary?: string;
  };

  return {
    extractedText: String(parsed.extractedText ?? ''),
    language: String(parsed.language ?? 'Español').slice(0, 40),
    summary: String(parsed.summary ?? '').slice(0, 240),
  };
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '30mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ocr', async (req, res) => {
    try {
      const user = await verifyFirebaseToken(req.headers.authorization);
      if (!user) {
        res.status(401).json({ error: 'Inicia sesión para extraer texto de tus imágenes.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'El servicio de extracción OCR no está configurado en el servidor.',
        });
        return;
      }

      const body = req.body as {
        images?: Array<{ base64?: string; mimeType?: string; fileName?: string }>;
        instructions?: string;
      };

      const images = Array.isArray(body?.images) ? body.images : [];
      if (images.length === 0) {
        res.status(400).json({ error: 'Sube al menos una imagen para extraer texto.' });
        return;
      }
      if (images.length > MAX_IMAGES_PER_REQUEST) {
        res.status(400).json({
          error: `Máximo ${MAX_IMAGES_PER_REQUEST} imágenes por envío.`,
        });
        return;
      }

      const instructions =
        typeof body?.instructions === 'string' ? body.instructions.slice(0, 400) : '';

      const results = [];
      for (const item of images) {
        const fileName =
          typeof item?.fileName === 'string' && item.fileName.trim()
            ? item.fileName.trim().slice(0, 200)
            : 'imagen.png';
        const mimeType = normalizeMimeType(typeof item?.mimeType === 'string' ? item.mimeType : '');
        const rawBase64 = typeof item?.base64 === 'string' ? item.base64.trim() : '';

        if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
          res.status(400).json({ error: `Formato de imagen no soportado: ${fileName}` });
          return;
        }
        if (!rawBase64 || rawBase64.length > MAX_IMAGE_BASE64_LENGTH) {
          res.status(400).json({
            error: `La imagen ${fileName} está vacía o excede el tamaño máximo permitido.`,
          });
          return;
        }

        const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
        const extracted = await extractTextFromImage(cleanBase64, mimeType, instructions);

        const text = extracted.extractedText;
        const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;

        results.push({
          fileName,
          mimeType,
          extractedText: text,
          language: extracted.language,
          summary: extracted.summary,
          charCount: text.length,
          wordCount,
        });
      }

      res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error interno al procesar la imagen.';
      console.error('OCR route error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/notify-transfer', async (req, res) => {
    try {
      const user = await verifyFirebaseToken(req.headers.authorization);
      if (!user) {
        res.status(401).json({ error: 'Debes iniciar sesión para enviar tu comprobante.' });
        return;
      }

      const body = req.body as {
        requestId?: string;
        amountMxn?: number;
        concept?: string;
        receiptFileName?: string;
        receiptDataUrl?: string;
      };

      const requestId = typeof body?.requestId === 'string' ? body.requestId.slice(0, 128) : '';
      const amountMxn = Number(body?.amountMxn);
      const concept =
        typeof body?.concept === 'string' && body.concept.trim()
          ? body.concept.trim().slice(0, 160)
          : 'Sin concepto especificado';
      const receiptFileName =
        typeof body?.receiptFileName === 'string' && body.receiptFileName.trim()
          ? body.receiptFileName.trim().slice(0, 200)
          : 'comprobante.jpg';
      const receiptDataUrl =
        typeof body?.receiptDataUrl === 'string' ? body.receiptDataUrl.trim() : '';

      if (!requestId || !Number.isFinite(amountMxn) || amountMxn <= 0 || amountMxn > 50000) {
        res.status(400).json({ error: 'Datos de transferencia inválidos.' });
        return;
      }

      const adminEmail = (process.env.ADMIN_NOTIFICATION_EMAIL || DEFAULT_ADMIN_EMAIL).trim();
      const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
      const resendFrom = (
        process.env.RESEND_FROM_EMAIL || 'TextoOCR <onboarding@resend.dev>'
      ).trim();

      if (!resendApiKey) {
        res.json({
          ok: true,
          emailSent: false,
          destination: adminEmail,
          reason: 'email_provider_not_configured',
        });
        return;
      }

      const attachments: Array<{ filename: string; content: string }> = [];
      const dataUrlMatch = receiptDataUrl.match(
        /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/,
      );
      if (dataUrlMatch && dataUrlMatch[2].length <= 600_000) {
        attachments.push({
          filename: receiptFileName,
          content: dataUrlMatch[2],
        });
      }

      const html = `
        <div style="font-family: system-ui, -apple-system, sans-serif; background:#0b090a; color:#f6f4f4; padding:24px; border-radius:12px; border:1px solid #dc1d2e;">
          <h2 style="margin:0 0 12px; color:#f6f4f4;">Nuevo comprobante de transferencia — TextoOCR</h2>
          <p style="margin:4px 0; color:#d4cecf;"><strong>Solicitud:</strong> ${escapeHtml(requestId)}</p>
          <p style="margin:4px 0; color:#d4cecf;"><strong>Usuario:</strong> ${escapeHtml(user.displayName)} (${escapeHtml(user.email)})</p>
          <p style="margin:4px 0; color:#d4cecf;"><strong>Monto:</strong> $${escapeHtml(String(amountMxn))} MXN</p>
          <p style="margin:4px 0; color:#d4cecf;"><strong>Concepto:</strong> ${escapeHtml(concept)}</p>
          <p style="margin:4px 0; color:#d4cecf;"><strong>Archivo adjunto:</strong> ${escapeHtml(receiptFileName)}</p>
          <p style="margin:16px 0 0; color:#a69ea0; font-size:13px;">Ingresa al panel de Administrador en TextoOCR para aprobar o rechazar esta solicitud.</p>
        </div>
      `;

      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [adminEmail],
          subject: `[TextoOCR] Transferencia Premium $${amountMxn} MXN — ${user.email}`,
          html,
          attachments,
        }),
      });

      if (!resendRes.ok) {
        const errBody = await resendRes.text();
        console.error('Resend API error:', resendRes.status, errBody);
        res.json({
          ok: true,
          emailSent: false,
          destination: adminEmail,
          reason: 'email_send_failed',
        });
        return;
      }

      res.json({
        ok: true,
        emailSent: true,
        destination: adminEmail,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al notificar transferencia.';
      console.error('Notify transfer error:', message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TextoOCR server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
