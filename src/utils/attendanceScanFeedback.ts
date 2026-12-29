/**
 * Camera QR scan gating and Web Audio feedback for teacher/admin scanners.
 * Same-token repeats are ignored; a different student's QR is accepted immediately.
 */

export const SAME_TOKEN_COOLDOWN_MS = 4000;
export const TOKEN_LEAVE_FRAME_MS = 800;
export const SCAN_AUDIO_GUARD_MS = 280;

export interface ScanGateDecision {
  accept: boolean;
  reason: 'first' | 'repeat' | 'cooldown' | 'in-frame' | 'empty';
}

interface TokenMemory {
  lastAcceptedAt: number;
  lastSeenAt: number;
  leftFrameAt: number;
}

export function createQrScanGate(
  cooldownMs = SAME_TOKEN_COOLDOWN_MS,
  leaveFrameMs = TOKEN_LEAVE_FRAME_MS
) {
  const tokens = new Map<string, TokenMemory>();
  let visiblePayload = '';

  const memoryFor = (payload: string): TokenMemory => {
    const existing = tokens.get(payload);
    if (existing) return existing;
    const created: TokenMemory = { lastAcceptedAt: 0, lastSeenAt: 0, leftFrameAt: 0 };
    tokens.set(payload, created);
    return created;
  };

  const markLeftIfNeeded = (payload: string, now: number) => {
    if (!payload) return;
    const memory = tokens.get(payload);
    if (!memory || memory.lastSeenAt <= 0) return;
    if (now - memory.lastSeenAt >= leaveFrameMs) {
      memory.leftFrameAt = memory.lastSeenAt;
    }
  };

  return {
    noteVisible(payload: string, now = Date.now()): void {
      const cleaned = String(payload || '').trim();
      if (!cleaned) {
        this.noteEmpty(now);
        return;
      }
      if (visiblePayload && visiblePayload !== cleaned) {
        markLeftIfNeeded(visiblePayload, now);
      }
      const memory = memoryFor(cleaned);
      memory.lastSeenAt = now;
      visiblePayload = cleaned;
    },

    noteEmpty(now = Date.now()): void {
      if (!visiblePayload) return;
      markLeftIfNeeded(visiblePayload, now);
      const memory = tokens.get(visiblePayload);
      if (memory && memory.leftFrameAt >= memory.lastSeenAt && memory.lastSeenAt > 0) {
        visiblePayload = '';
      }
    },

    shouldAccept(payload: string, now = Date.now()): ScanGateDecision {
      const cleaned = String(payload || '').trim();
      if (!cleaned) return { accept: false, reason: 'empty' };
      const memory = memoryFor(cleaned);
      if (memory.lastAcceptedAt <= 0) {
        return { accept: true, reason: 'first' };
      }
      const elapsed = now - memory.lastAcceptedAt;
      if (elapsed < cooldownMs) {
        return { accept: false, reason: 'cooldown' };
      }
      const leftSinceAccept = memory.leftFrameAt >= memory.lastAcceptedAt;
      const stillInFrame =
        visiblePayload === cleaned && now - memory.lastSeenAt < leaveFrameMs;
      if (!leftSinceAccept || stillInFrame) {
        return { accept: false, reason: 'in-frame' };
      }
      return { accept: true, reason: 'repeat' };
    },

    markAccepted(payload: string, now = Date.now()): void {
      const cleaned = String(payload || '').trim();
      if (!cleaned) return;
      const memory = memoryFor(cleaned);
      memory.lastAcceptedAt = now;
      memory.lastSeenAt = now;
      visiblePayload = cleaned;
    },
  };
}

type ScanToneKind = 'success' | 'duplicate' | 'error';

let sharedContext: AudioContext | null = null;
let lastToneAt = 0;
let toneBusyUntil = 0;

function audioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return ctor || null;
}

export async function resumeScanAudio(): Promise<void> {
  try {
    const Ctor = audioContextCtor();
    if (!Ctor) return;
    if (!sharedContext || sharedContext.state === 'closed') {
      sharedContext = new Ctor();
    }
    if (sharedContext.state === 'suspended') {
      await sharedContext.resume();
    }
  } catch {
    // Audio is optional on locked-down WebViews.
  }
}

function envelope(
  gain: GainNode,
  ctx: AudioContext,
  start: number,
  peak: number,
  attack: number,
  hold: number,
  release: number
) {
  gain.gain.cancelScheduledValues(start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + attack);
  gain.gain.setValueAtTime(peak, start + attack + hold);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + attack + hold + release);
}

function playTone(
  ctx: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  peak: number,
  type: OscillatorType
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, start);
  envelope(gain, ctx, start, peak, 0.012, Math.max(0.02, duration - 0.08), 0.07);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration);
}

export function playScanFeedback(kind: ScanToneKind): void {
  const nowMs = Date.now();
  if (nowMs < toneBusyUntil || nowMs - lastToneAt < SCAN_AUDIO_GUARD_MS) {
    return;
  }
  lastToneAt = nowMs;
  toneBusyUntil = nowMs + (kind === 'success' ? 420 : 360);

  try {
    navigator.vibrate?.(kind === 'success' ? 28 : [18, 40, 18]);
  } catch {
    // Haptics are optional.
  }

  void resumeScanAudio().then(() => {
    const ctx = sharedContext;
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    try {
      if (kind === 'success') {
        playTone(ctx, 1046.5, t, 0.16, 0.07, 'sine');
        playTone(ctx, 1318.51, t + 0.11, 0.22, 0.065, 'triangle');
      } else if (kind === 'duplicate') {
        playTone(ctx, 392.0, t, 0.09, 0.045, 'sine');
        playTone(ctx, 329.63, t + 0.12, 0.11, 0.038, 'sine');
      } else {
        playTone(ctx, 246.94, t, 0.14, 0.04, 'sine');
      }
    } catch {
      // Ignore synthesis failures.
    }
  });
}

export function scanFeedbackKind(result: { ok: boolean; code?: string }): ScanToneKind {
  if (result.ok) return 'success';
  if (result.code === 'DUPLICATE_SCAN') return 'duplicate';
  return 'error';
}
