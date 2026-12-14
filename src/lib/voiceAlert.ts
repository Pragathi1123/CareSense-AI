// Web Audio chime + Web Speech API voice alert synthesizer for critical patient emergencies

let audioCtx: AudioContext | null = null;
const lastSpokenByKey = new Map<string, number>();

export function playUrgentChime(): void {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;
    const playTone = (start: number, freq: number, dur: number) => {
      if (!audioCtx) return;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    playTone(now, 880, 0.14);
    playTone(now + 0.18, 1046.5, 0.22);
  } catch {
    // Ignore audio context restriction errors
  }
}

export function speakEmergencyVoice(
  patientId: string,
  patientName?: string,
  wardName?: string,
  reason?: string,
  force = false
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;

  const key = `${patientId}`;
  const now = Date.now();
  const prev = lastSpokenByKey.get(key) || 0;
  // Prevent overlapping repetition for the same patient within 18 seconds unless forced
  if (!force && now - prev < 18000) return false;
  lastSpokenByKey.set(key, now);

  playUrgentChime();

  const spokenId = patientId.split('').join(' ');
  const locationPart = wardName ? ` in ${wardName}` : '';
  const namePart = patientName ? `, ${patientName},` : '';
  const detailPart = reason ? ` ${reason}.` : '';
  const text = `Emergency! Critical patient alert for Patient ${spokenId}${namePart}${locationPart}.${detailPart} Immediate clinical review required.`;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 0.98;
    utter.pitch = 1.04;
    utter.volume = 1;
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function stopEmergencyVoice(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}
