// LinkGuard MV3 Offscreen Audio Document
// Synthesizes crisp, lightweight Web Audio threat alert chimes with zero external audio assets.

type AlertSeverity = 'high' | 'caution';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  return sharedCtx;
}

function playTone(
  ctx: AudioContext,
  startOffsetSec: number,
  fromFreq: number,
  toFreq: number,
  durationSec: number,
  gainPeak: number,
  type: OscillatorType
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(fromFreq, now);
  osc.frequency.exponentialRampToValueAtTime(toFreq, now + durationSec * 0.7);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

async function playThreatChime(severity: AlertSeverity): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  if (severity === 'high') {
    // Crisp double warning pulse for high-risk threats (BitB, ClickFix, double-ext, high block)
    playTone(ctx, 0, 880, 520, 0.14, 0.09, 'triangle');
    playTone(ctx, 0.18, 920, 480, 0.18, 0.1, 'triangle');
  } else {
    // Soft single caution chime
    playTone(ctx, 0, 620, 540, 0.16, 0.06, 'sine');
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'LG_OFFSCREEN_PLAY_SOUND') return false;
    const severity: AlertSeverity = message.severity === 'high' ? 'high' : 'caution';
    void playThreatChime(severity)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  });
}
