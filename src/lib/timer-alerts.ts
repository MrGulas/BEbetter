/**
 * Drift-proof timer alerts (Web Audio API gentle gong, vibration, Web Notification)
 * and native mobile OS timer launcher (Android Intent / iOS Shortcuts).
 */

export function playGentleGong(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Warm Tibetan/Japanese bell harmonics (fundamental + soft overtone)
    const freqs = [396, 792, 1188];
    const gains = [0.22, 0.08, 0.03];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gains[idx], now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4 - idx * 0.4);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 2.5);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2800);
  } catch {
    // AudioContext blocked or unsupported
  }
}

export function triggerTimerFinishedAlert(title: string, body?: string): void {
  playGentleGong();

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([140, 80, 140, 80, 220]);
    } catch {
      // Ignore vibration errors
    }
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') {
        new Notification(title, {
          body: body || 'Таймер завершён',
          icon: '/icon-192.png',
        });
      }
    } catch {
      // Ignore notification errors (e.g. mobile Safari without SW)
    }
  }
}

export function requestTimerNotificationPermission(): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'default') {
    try {
      void Notification.requestPermission().catch(() => {});
    } catch {
      // Ignore
    }
  }
}

export function detectMobilePlatform(): 'android' | 'ios' | 'desktop' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  return 'desktop';
}

export function buildNativePhoneTimerUrl(seconds: number, title: string): {
  platform: 'android' | 'ios' | 'desktop';
  url: string;
  hint: string;
} {
  const sec = Math.max(1, Math.round(seconds));
  const platform = detectMobilePlatform();

  if (platform === 'ios') {
    return {
      platform,
      url: `shortcuts://run-shortcut?name=BEbetterTimer&input=text&text=${sec}`,
      hint: 'Для iOS создайте в «Быстрых командах» команду BEbetterTimer, принимающую секунды, или используйте встроенный точный таймер PWA.',
    };
  }

  return {
    platform,
    url: `intent:#Intent;action=android.intent.action.SET_TIMER;i.android.intent.extra.alarm.LENGTH=${sec};S.android.intent.extra.alarm.MESSAGE=${encodeURIComponent(title)};B.android.intent.extra.alarm.SKIP_UI=false;end`,
    hint: 'Откроет системное приложение Часы на Android с предустановленным таймером.',
  };
}

export function launchNativePhoneTimer(seconds: number, title: string): {
  platform: 'android' | 'ios' | 'desktop';
  hint: string;
} {
  const { platform, url, hint } = buildNativePhoneTimerUrl(seconds, title);
  if (typeof window !== 'undefined') {
    window.location.href = url;
  }
  return { platform, hint };
}
