/**
 * Subtle tactile feedback on supported mobile devices (Dieter Rams click feel).
 */
export function haptic(pattern: number | number[] = 10): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors in restricted contexts
  }
}
