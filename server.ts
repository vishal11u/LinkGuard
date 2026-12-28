import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL = 'gemini-helium';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function hasApiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function extractErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err as { status?: number; message?: string };
  const status = typeof raw?.status === 'number' && raw.status >= 400 && raw.status < 600 ? raw.status : 500;
  const msg = raw?.message || 'AI analysis failed. Please try again.';
  if (status === 403 || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return { status: 403, message: 'Check your Gemini API key in Settings > Secrets.' };
  }
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return { status: 429, message: 'AI rate limit reached. Wait a moment and try again.' };
  }
  return { status, message: msg.slice(0, 220) };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, aiConfigured: hasApiKey() });
  });

  // 1. AI Site Security Brief (Structured JSON)
  app.post('/api/ai/explain-site', async (req: Request, res: Response) => {
    if (!hasApiKey()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const url = clampString(req.body?.url, 500);
    const rootDomain = clampString(req.body?.rootDomain, 200);
    const decodedHostname = clampString(req.body?.decodedHostname, 250);
    const score = Number.isFinite(Number(req.body?.score))
      ? Math.max(0, Math.min(100, Math.round(Number(req.body.score))))
      : 0;
    const rawSignals = Array.isArray(req.body?.signals) ? req.body.signals.slice(0, 10) : [];
    const signalsText = rawSignals
      .map((s: any) => `- [L${Number(s?.layer) || 1}] ${clampString(s?.title, 100)}: ${clampString(s?.detail, 220)}`)
      .join('\n');
    const rdapAgeDays =
      typeof req.body?.rdapAgeDays === 'number' && Number.isFinite(req.body.rdapAgeDays)
        ? Math.round(req.body.rdapAgeDays)
        : null;

    if (!rootDomain && !url) {
      res.status(400).json({ error: 'Provide a URL or domain to analyze.' });
      return;
    }

    try {
      const prompt = [
        `URL: ${url || 'unknown'}`,
        `Decoded hostname: ${decodedHostname || rootDomain}`,
        `True root domain: ${rootDomain}`,
        `Automated risk score: ${score}/100`,
        rdapAgeDays !== null ? `Domain age (RDAP): ${rdapAgeDays} days` : 'Domain age (RDAP): unavailable',
        signalsText ? `Detected signals:\n${signalsText}` : 'Detected signals: none',
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a calm, friendly, expert cybersecurity advisor for everyday users. Analyze the provided link scan signals accurately without inventing facts not supported by the signals. Keep every field concise, plain-English, and immediately actionable.',
        input: prompt,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              verdict: {
                type: 'string',
                enum: ['safe', 'caution', 'danger'],
              },
              headline: {
                type: 'string',
                description: 'Short 4-8 word plain-English verdict headline.',
              },
              plainExplanation: {
                type: 'string',
                description: 'Two short sentences explaining what this site appears to be and why.',
              },
              likelyImpersonation: {
                type: 'string',
                description: 'Brand being impersonated, or "None" if not impersonating a brand.',
              },
              recommendedAction: {
                type: 'string',
                description: 'Clear single action the user should take right now.',
              },
              confidence: {
                type: 'integer',
                description: 'Confidence percentage between 50 and 99.',
              },
              safetyTips: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 crisp, tailored safety steps.',
              },
            },
            required: [
              'verdict',
              'headline',
              'plainExplanation',
              'likelyImpersonation',
              'recommendedAction',
              'confidence',
              'safetyTips',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from AI model.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const { status, message } = extractErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. AI Scam / Phishing Message Scanner (Structured JSON)
  app.post('/api/ai/scan-message', async (req: Request, res: Response) => {
    if (!hasApiKey()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const message = clampString(req.body?.message, 4500);
    if (message.length < 6) {
      res.status(400).json({ error: 'Paste at least a short message or link snippet to inspect.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a scam and social-engineering detector protecting users from phishing SMS, WhatsApp texts, fake emails, delivery scams, KYC lures, crypto wallet swaps, and ClickFix prompts. Analyze the pasted message carefully. Flag exact deceptive phrases as redFlags. Be calm and practical.',
        input: `Analyze this suspicious message:\n"""\n${message}\n"""`,
        store: false,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              riskScore: { type: 'integer', description: '0 to 100 scam likelihood score.' },
              verdict: { type: 'string', enum: ['likely_safe', 'suspicious', 'likely_scam'] },
              headline: { type: 'string', description: 'Short 4-8 word verdict.' },
              summary: { type: 'string', description: 'Concise 2-sentence explanation.' },
              tacticsDetected: {
                type: 'array',
                items: { type: 'string' },
                description: 'Psychological tactics (e.g., Artificial Urgency, Brand Spoofing, Credential Lure).',
              },
              redFlags: {
                type: 'array',
                items: { type: 'string' },
                description: 'Short quoted phrases or links from the message that are suspicious.',
              },
              safeNextStep: {
                type: 'string',
                description: 'Exact practical step the user should take.',
              },
            },
            required: [
              'riskScore',
              'verdict',
              'headline',
              'summary',
              'tacticsDetected',
              'redFlags',
              'safeNextStep',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from AI model.' });
        return;
      }

      res.json(JSON.parse(rawText));
    } catch (err) {
      const { status, message: errMsg } = extractErrorMessage(err);
      res.status(status).json({ error: errMsg });
    }
  });

  // 3. Streaming AI Safety Advisor (SSE)
  app.post('/api/ai/ask', async (req: Request, res: Response) => {
    if (!hasApiKey()) {
      res.status(503).json({ error: 'Gemini AI is not configured. Check Settings > Secrets.' });
      return;
    }

    const question = clampString(req.body?.question, 600);
    const context = clampString(req.body?.context, 2400);
    if (!question) {
      res.status(400).json({ error: 'Enter a question for LinkGuard AI.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const stream = await ai.interactions.create({
        model: MODEL,
        system_instruction:
          'You are LinkGuard AI, a calm, concise personal web-security copilot. Answer the user directly in 2 to 4 crisp sentences (or short bullets when helpful). Never use scary jargon. Ground your advice in the provided live scan context.',
        input: context ? `Current Tab Scan Context:\n${context}\n\nUser Question: ${question}` : question,
        generation_config: { thinking_level: 'low' },
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
          writeEvent({ type: 'delta', text: event.delta.text });
        }
      }
      writeEvent({ type: 'done' });
      res.end();
    } catch (err) {
      const { message } = extractErrorMessage(err);
      writeEvent({ type: 'error', message });
      res.end();
    }
  });

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req: Request, res: Response, next) => {
        if (req.path.startsWith('/api/')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LinkGuard server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LinkGuard server:', err);
  process.exit(1);
});
