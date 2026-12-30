import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  Check,
  Clipboard,
  Copy,
  ExternalLink,
  Loader2,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { DEFAULT_SETTINGS, LinkGuardSettings, RdapInfo, RiskAssessment } from '../types/linkguard';
import { evaluateRisk } from '../engine/riskEngine';
import { fetchRdapDomainAge } from '../engine/storage';
import { PixelAccentStrip, PixelScore } from './PixelAssets';

interface QrCodeScannerProps {
  settings?: LinkGuardSettings;
  onInspectUrl?: (url: string) => void;
  onSendToAi?: (payload: string) => void;
  onQrScanComplete?: (payload: string, assessment: RiskAssessment) => void;
}

type QrPayloadKind =
  | 'url'
  | 'dangerous_scheme'
  | 'upi'
  | 'wifi'
  | 'contact_scheme'
  | 'text';

interface ClassifiedPayload {
  raw: string;
  kind: QrPayloadKind;
  primaryUrl: string | null;
  schemeLabel: string;
  warningNote?: string;
}

const URL_IN_TEXT_RE = /https?:\/\/[^\s"'<>]+/i;
const DANGEROUS_SCHEME_RE = /^(javascript|data|vbscript|file):/i;
const CONTACT_SCHEME_RE = /^(mailto|tel|sms|smsto):/i;

function classifyQrPayload(raw: string): ClassifiedPayload {
  const trimmed = raw.trim();

  if (DANGEROUS_SCHEME_RE.test(trimmed)) {
    const scheme = trimmed.split(':')[0].toUpperCase();
    return {
      raw: trimmed,
      kind: 'dangerous_scheme',
      primaryUrl: null,
      schemeLabel: `${scheme}: URI`,
      warningNote: `QR code attempts to invoke a dangerous ${scheme}: scheme. Do not open or paste it into your browser address bar.`,
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return {
      raw: trimmed,
      kind: 'url',
      primaryUrl: trimmed,
      schemeLabel: trimmed.toLowerCase().startsWith('http://') ? 'HTTP Link (Unencrypted)' : 'HTTPS Link',
    };
  }

  if (/^upi:\/\//i.test(trimmed)) {
    return {
      raw: trimmed,
      kind: 'upi',
      primaryUrl: null,
      schemeLabel: 'UPI Payment URI',
      warningNote: 'Payment QR codes can trigger direct transfers. Confirm the exact payee name and amount before entering your PIN.',
    };
  }

  if (/^WIFI:/i.test(trimmed)) {
    return {
      raw: trimmed,
      kind: 'wifi',
      primaryUrl: null,
      schemeLabel: 'Wi-Fi Config',
      warningNote: 'Verify you trust the network owner before joining an unfamiliar Wi-Fi network from a QR sticker.',
    };
  }

  if (CONTACT_SCHEME_RE.test(trimmed)) {
    const scheme = trimmed.split(':')[0].toUpperCase();
    return {
      raw: trimmed,
      kind: 'contact_scheme',
      primaryUrl: null,
      schemeLabel: `${scheme}: Action`,
      warningNote: 'Review the recipient and message content carefully before sending.',
    };
  }

  const embeddedMatch = trimmed.match(URL_IN_TEXT_RE);
  if (embeddedMatch) {
    return {
      raw: trimmed,
      kind: 'text',
      primaryUrl: embeddedMatch[0],
      schemeLabel: 'Text with URL',
    };
  }

  // Handle bare domain QR payloads like "secure-login.xyz/auth"
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed) && !/\s/.test(trimmed)) {
    return {
      raw: trimmed,
      kind: 'url',
      primaryUrl: `https://${trimmed}`,
      schemeLabel: 'Domain Link',
    };
  }

  return {
    raw: trimmed,
    kind: 'text',
    primaryUrl: null,
    schemeLabel: 'Plain Text',
  };
}

function decodeImageElement(img: HTMLImageElement): string | null {
  const maxDim = 1600;
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) return null;

  const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  const width = Math.max(1, Math.round(naturalW * scale));
  const height = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const imageData = ctx.getImageData(0, 0, width, height);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return decoded?.data ?? null;
}

export function QrCodeScanner({
  settings = DEFAULT_SETTINGS,
  onInspectUrl,
  onSendToAi,
  onQrScanComplete,
}: QrCodeScannerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameScanRef = useRef(0);
  const previewUrlRef = useRef<string | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [rdapLoading, setRdapLoading] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [classified, setClassified] = useState<ClassifiedPayload | null>(null);
  const [assessment, setAssessment] = useState<RiskAssessment | null>(null);
  const [copied, setCopied] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const clearPreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      clearPreviewUrl();
    };
  }, [stopCamera, clearPreviewUrl]);

  const analyzeDecodedPayload = useCallback(
    async (rawText: string) => {
      const info = classifyQrPayload(rawText);
      setClassified(info);
      setDecodeError(null);

      if (info.kind === 'dangerous_scheme') {
        const synthetic = evaluateRisk({ url: 'https://blocked-scheme.invalid', settings });
        const dangerousAssessment: RiskAssessment = {
          ...synthetic,
          url: info.raw,
          rootDomain: info.schemeLabel,
          score: 95,
          level: 'high',
          label: 'High Risk',
          signals: [
            {
              id: `qr-scheme-${Date.now()}`,
              layer: 1,
              category: 'url',
              title: `Dangerous ${info.schemeLabel} payload`,
              detail: info.warningNote ?? 'Executable or local-file URI detected in QR code.',
              scoreImpact: 95,
              severity: 'high',
              timestamp: Date.now(),
              evidence: info.raw.slice(0, 120),
            },
          ],
        };
        setAssessment(dangerousAssessment);
        onQrScanComplete?.(info.raw, dangerousAssessment);
        return;
      }

      if (info.primaryUrl) {
        const initial = evaluateRisk({ url: info.primaryUrl, settings });
        setAssessment(initial);

        let finalAssessment = initial;
        if (
          settings.rdapLookupEnabled &&
          !initial.domainInfo.isIpAddress &&
          initial.rootDomain.includes('.')
        ) {
          setRdapLoading(true);
          try {
            const rdap: RdapInfo = await fetchRdapDomainAge(initial.rootDomain);
            finalAssessment = evaluateRisk({ url: info.primaryUrl, settings, rdap });
            setAssessment(finalAssessment);
          } finally {
            setRdapLoading(false);
          }
        }
        onQrScanComplete?.(info.raw, finalAssessment);
        return;
      }

      setAssessment(null);
    },
    [settings, onQrScanComplete]
  );

  const decodeFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setDecodeError('Please select a valid image file (PNG, JPG, WebP, or GIF).');
        return;
      }
      stopCamera();
      setDecoding(true);
      setDecodeError(null);
      setCameraError(null);
      clearPreviewUrl();

      const nextUrl = URL.createObjectURL(file);
      previewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);

      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Could not read image.'));
          img.src = nextUrl;
        });
        const decoded = decodeImageElement(img);
        if (!decoded) {
          setClassified(null);
          setAssessment(null);
          setDecodeError('No QR code found in this image. Try cropping closer or uploading a clearer screenshot.');
          return;
        }
        await analyzeDecodedPayload(decoded);
      } catch {
        setClassified(null);
        setAssessment(null);
        setDecodeError('Could not decode this image file. Try a PNG or JPG screenshot.');
      } finally {
        setDecoding(false);
      }
    },
    [stopCamera, clearPreviewUrl, analyzeDecodedPayload]
  );

  // Support Ctrl+V / Cmd+V image paste while QR scanner is mounted
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            void decodeFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [decodeFile]);

  const handlePasteButton = async () => {
    setDecodeError(null);
    if (!navigator.clipboard?.read) {
      setDecodeError('Clipboard image reading is unavailable here. Press Ctrl+V / Cmd+V or upload an image.');
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], 'pasted-qr.png', { type: imgType });
          await decodeFile(file);
          return;
        }
      }
      setDecodeError('No image found on your clipboard. Copy a QR screenshot first, then paste.');
    } catch {
      setDecodeError('Clipboard permission blocked. Press Ctrl+V / Cmd+V or drag an image into the drop zone.');
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setDecodeError(null);
    clearPreviewUrl();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser. Upload or paste a QR image instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      const tick = (ts: number) => {
        const video = videoRef.current;
        if (!streamRef.current) return;
        if (video && video.readyState >= 2 && ts - lastFrameScanRef.current >= 160) {
          lastFrameScanRef.current = ts;
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (width > 0 && height > 0) {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, width, height);
              const frame = ctx.getImageData(0, 0, width, height);
              const decoded = jsQR(frame.data, frame.width, frame.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded?.data) {
                stopCamera();
                void analyzeDecodedPayload(decoded.data);
                return;
              }
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      requestAnimationFrame(() => {
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          videoRef.current.play().catch(() => {});
        }
        rafRef.current = requestAnimationFrame(tick);
      });
    } catch {
      stopCamera();
      setCameraError('Camera permission was denied or no camera was found. Upload or paste a QR screenshot instead.');
    }
  };

  const handleReset = () => {
    stopCamera();
    clearPreviewUrl();
    setClassified(null);
    setAssessment(null);
    setDecodeError(null);
    setCameraError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCopy = () => {
    if (!classified) return;
    navigator.clipboard?.writeText(classified.raw).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const verdictStyle = assessment
    ? assessment.level === 'high'
      ? {
          color: '#E11D48',
          badge: 'bg-rose-500 text-white border-rose-600',
          label: 'High Risk',
          bg: 'bg-rose-50/70 dark:bg-rose-950/30',
          bar: 'bg-rose-500',
        }
      : assessment.level === 'caution'
      ? {
          color: '#D97706',
          badge: 'bg-amber-400 text-slate-950 border-amber-500',
          label: 'Caution',
          bg: 'bg-amber-50/70 dark:bg-amber-950/30',
          bar: 'bg-amber-400',
        }
      : {
          color: '#059669',
          badge: 'bg-emerald-500 text-slate-950 border-emerald-600',
          label: 'Safe',
          bg: 'bg-emerald-50/70 dark:bg-emerald-950/30',
          bar: 'bg-emerald-500',
        }
    : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Scanner Input Column */}
      <div
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          e.currentTarget.style.setProperty('--mx', `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`);
          e.currentTarget.style.setProperty('--my', `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`);
        }}
        className="lg-spotlight lg:col-span-7 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#6366F1] flex flex-col"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-300">
            <QrCode className="w-4 h-4" />
            QR Code Quishing Scanner
          </div>
          <span className="font-mono text-[10px] uppercase text-slate-500">
            Decoded locally · Never auto-opens
          </span>
        </div>

        <div className="p-5 space-y-4">
          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="lg-pressable inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Image
            </button>
            <button
              type="button"
              onClick={handlePasteButton}
              className="lg-pressable inline-flex items-center gap-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-500 px-3.5 py-2 font-mono text-[11px] font-bold uppercase text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <Clipboard className="w-3.5 h-3.5" />
              Paste Screenshot
            </button>
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : void startCamera())}
              className={`lg-pressable inline-flex items-center gap-1.5 border px-3.5 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer ${
                cameraActive
                  ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-sky-500 text-slate-800 dark:text-slate-200'
              }`}
            >
              {cameraActive ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
              {cameraActive ? 'Stop Camera' : 'Use Camera'}
            </button>
            {(previewUrl || classified) && (
              <button
                type="button"
                onClick={handleReset}
                className="lg-pressable inline-flex items-center gap-1 border border-slate-300 dark:border-slate-700 px-2.5 py-2 font-mono text-[10px] font-bold uppercase text-slate-500 hover:text-slate-950 dark:hover:text-white cursor-pointer ml-auto"
              >
                <X className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void decodeFile(file);
            }}
          />

          {/* Camera Preview OR Drop Zone with Glowing Radar Scan */}
          {cameraActive ? (
            <div className="relative border border-slate-950 dark:border-sky-400/50 bg-slate-950 overflow-hidden aspect-[16/10] flex items-center justify-center shadow-[0_0_28px_-8px_rgba(56,189,248,0.55)]">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
              {/* Ambient dark vignette + live radar viewfinder */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative w-48 h-48 overflow-hidden shadow-[0_0_0_9999px_rgba(2,6,23,0.54),0_0_32px_rgba(56,189,248,0.45)]">
                  {/* Rotating glowing radar sweep */}
                  <div className="lg-qr-radar-sweep" />
                  {/* Concentric radar rings */}
                  <div className="absolute inset-4 rounded-full border border-sky-400/40" />
                  <div className="absolute inset-10 rounded-full border border-[#BEF264]/35" />
                  {/* Expanding sonar ping ring */}
                  <div className="absolute inset-3 rounded-full border border-sky-300/75 lg-qr-radar-ping" />
                  {/* Vertical glowing laser line */}
                  <div className="lg-qr-laser-track">
                    <div className="lg-qr-laser" />
                  </div>
                  {/* Crisp glowing corner brackets */}
                  <span className="absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 border-[#BEF264] shadow-[0_0_8px_rgba(190,242,100,0.8)]" />
                  <span className="absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 border-[#BEF264] shadow-[0_0_8px_rgba(190,242,100,0.8)]" />
                  <span className="absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 border-[#BEF264] shadow-[0_0_8px_rgba(190,242,100,0.8)]" />
                  <span className="absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 border-[#BEF264] shadow-[0_0_8px_rgba(190,242,100,0.8)]" />
                  {/* Center reticle dot */}
                  <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-[#BEF264] shadow-[0_0_10px_#BEF264]" />
                </div>
              </div>
              <span className="absolute bottom-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 bg-slate-950/90 border border-sky-400/40 px-3 py-1 font-mono text-[10px] font-bold uppercase text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.3)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#BEF264] animate-pulse" />
                Scanning · Align QR inside radar
              </span>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void decodeFile(file);
              }}
              onClick={() => !previewUrl && fileInputRef.current?.click()}
              className={`relative overflow-hidden border-2 border-dashed p-6 transition-all flex flex-col items-center justify-center text-center min-h-[240px] gap-3 ${
                dragActive
                  ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 shadow-[inset_0_0_36px_rgba(56,189,248,0.22)]'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-[#0B1120] hover:border-sky-500 dark:hover:border-sky-400/70'
              } ${!previewUrl ? 'cursor-pointer' : ''}`}
            >
              {/* Ambient glowing radar backdrop when idle or dragging */}
              {!previewUrl && !decoding && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                  <div className="relative w-56 h-56 rounded-full border border-sky-500/20 dark:border-sky-400/25 overflow-hidden">
                    <div className="lg-qr-radar-sweep-idle" />
                    <div className="absolute inset-6 rounded-full border border-indigo-500/15 dark:border-sky-400/20" />
                    <div className="absolute inset-14 rounded-full border border-sky-500/20 dark:border-[#BEF264]/20" />
                    <div className="absolute inset-2 rounded-full border border-sky-400/35 dark:border-sky-300/40 lg-qr-radar-ping" />
                  </div>
                </div>
              )}

              {decoding ? (
                <div className="relative z-10 flex flex-col items-center gap-3">
                  <div className="relative w-44 h-44 border border-sky-400/60 bg-slate-950 overflow-hidden flex items-center justify-center shadow-[0_0_28px_rgba(56,189,248,0.45)]">
                    {previewUrl && (
                      <img
                        src={previewUrl}
                        alt="Decoding QR code"
                        className="max-h-full max-w-full object-contain opacity-85"
                      />
                    )}
                    <div className="lg-qr-radar-sweep" />
                    <div className="lg-qr-laser-track">
                      <div className="lg-qr-laser" />
                    </div>
                  </div>
                  <p className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-sky-700 dark:text-sky-300">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Radar scanning QR code...
                  </p>
                </div>
              ) : previewUrl ? (
                <div className="relative z-10 space-y-3 flex flex-col items-center">
                  <div
                    className={`relative p-2 bg-white border-2 transition-shadow ${
                      assessment?.level === 'high'
                        ? 'border-rose-500 shadow-[0_0_24px_-4px_rgba(244,63,94,0.65)]'
                        : assessment?.level === 'caution'
                        ? 'border-amber-400 shadow-[0_0_24px_-4px_rgba(245,158,11,0.6)]'
                        : assessment?.level === 'safe'
                        ? 'border-emerald-500 shadow-[0_0_24px_-4px_rgba(16,185,129,0.55)]'
                        : 'border-indigo-500 shadow-[0_0_24px_-4px_rgba(99,102,241,0.45)]'
                    }`}
                  >
                    <img
                      src={previewUrl}
                      alt="Uploaded QR code preview"
                      className="max-h-44 max-w-full bg-white object-contain"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                    className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Replace image
                  </button>
                </div>
              ) : (
                <div className="relative z-10 flex flex-col items-center gap-3">
                  <div className="w-14 h-14 border border-sky-400/50 bg-white/90 dark:bg-slate-900/90 flex items-center justify-center shadow-[0_0_24px_-4px_rgba(56,189,248,0.45)]">
                    <QrCode className="w-8 h-8 text-indigo-600 dark:text-sky-400" />
                  </div>
                  <div className="space-y-1 max-w-sm">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Drop a QR image here, upload, or press Ctrl+V
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Safely reveal hidden phishing URLs, payment traps, or dangerous URI schemes without opening them.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {cameraError && (
            <div className="border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-500/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium">
              {cameraError}
            </div>
          )}

          {decodeError && (
            <div className="border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 font-medium">
              {decodeError}
            </div>
          )}
        </div>

        <PixelAccentStrip height={8} />
      </div>

      {/* Decoded Result & Risk Verdict Column */}
      <div className="lg:col-span-5 border border-slate-950 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-[5px_5px_0px_#0F172A] dark:shadow-[5px_5px_0px_#0EA5E9] flex flex-col">
        {!classified ? (
          <div className="p-8 text-center space-y-3">
            <ShieldCheck className="w-10 h-10 text-indigo-500 mx-auto" />
            <h3 className="text-base font-bold">Scan any suspicious QR code</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Images are decoded privately inside your browser. If a link is inside, LinkGuard scores it for homographs, brand spoofing, suspicious TLDs, and domain age before you ever visit it.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 lg-enter">
            {/* Score Header when URL or Dangerous Scheme */}
            {assessment && verdictStyle ? (
              <div className={`p-5 flex items-start justify-between gap-4 ${verdictStyle.bg}`}>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`inline-block border px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${verdictStyle.badge}`}>
                      {verdictStyle.label}
                    </span>
                    <span className="border border-slate-300 dark:border-slate-600 bg-white/80 dark:bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-slate-700 dark:text-slate-300">
                      {classified.schemeLabel}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold leading-tight break-all">
                    {assessment.rootDomain}
                  </h3>
                  {rdapLoading && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Checking RDAP domain age...
                    </span>
                  )}
                </div>
                <div className="flex flex-col items-end shrink-0">
                  <PixelScore value={assessment.score} pixelSize={6} color={verdictStyle.color} />
                  <span className="font-mono text-[9px] font-bold uppercase text-slate-500 mt-1">
                    Risk / 100
                  </span>
                  <div className="mt-1 h-1.5 w-[68px] bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-500 ease-out ${verdictStyle.bar}`}
                      style={{ width: `${Math.max(4, Math.min(100, assessment.score))}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-5 bg-slate-50 dark:bg-slate-900/50 space-y-1.5">
                <span className="inline-block border border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                  {classified.schemeLabel}
                </span>
                <h3 className="text-base font-extrabold">QR code decoded safely</h3>
              </div>
            )}

            <div className="p-5 space-y-4">
              {/* Raw Decoded Content (never clickable!) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase text-slate-500">
                    Decoded payload (read-only)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 font-mono text-xs break-all text-slate-900 dark:text-slate-100 select-all">
                  {classified.raw}
                </div>
              </div>

              {classified.warningNote && (
                <div className="flex items-start gap-2 border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 leading-snug">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{classified.warningNote}</span>
                </div>
              )}

              {/* Triggered Signals */}
              {assessment && assessment.signals.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-mono text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400">
                    Risk signals ({assessment.signals.length})
                  </div>
                  <ul className="space-y-1.5">
                    {assessment.signals.slice(0, 5).map((sig) => (
                      <li
                        key={sig.id}
                        className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-2.5 py-1.5"
                      >
                        <ShieldAlert
                          className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                            sig.severity === 'high' ? 'text-rose-600' : 'text-amber-500'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold leading-snug">{sig.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                            {sig.detail}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {assessment && assessment.signals.length === 0 && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                  No phishing, lookalike, or rule violations matched this URL with your current detectors.
                </p>
              )}

              {/* Safe Follow-up Actions */}
              <div className="flex flex-wrap gap-2 pt-1">
                {classified.primaryUrl && onInspectUrl && (
                  <button
                    type="button"
                    onClick={() => onInspectUrl(classified.primaryUrl!)}
                    className="lg-pressable inline-flex items-center gap-1.5 bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 px-3 py-2 font-mono text-[10px] font-bold uppercase cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Inspect in Live Popup
                  </button>
                )}
                {onSendToAi && (
                  <button
                    type="button"
                    onClick={() => onSendToAi(classified.raw)}
                    className="lg-pressable inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-2 font-mono text-[10px] font-bold uppercase cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Analyze with AI
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        <PixelAccentStrip height={8} animated={decoding || rdapLoading} />
      </div>
    </div>
  );
}
