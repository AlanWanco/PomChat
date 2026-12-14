import { flushSync } from 'react-dom';

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => { finished: Promise<void> };
};

let activeTransitionToken = 0;
let fallbackTimerId: number | null = null;

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clearThemeTransitionAttr = (token: number) => {
  if (token !== activeTransitionToken) return;
  delete document.documentElement.dataset.themeTransition;
};

const clearFallbackAttr = () => {
  if (fallbackTimerId !== null) {
    window.clearTimeout(fallbackTimerId);
    fallbackTimerId = null;
  }
  delete document.documentElement.dataset.themeColorFallback;
};

/**
 * Runs a 300ms GPU-composited color cross-fade across the UI when switching
 * primary or secondary theme colors. Falls back to scoped CSS color transitions
 * when View Transitions are unavailable, and skips animation under reduced motion.
 */
export function runThemeColorTransition(apply: () => void): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) {
    apply();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  if (typeof doc.startViewTransition === 'function') {
    clearFallbackAttr();
    const token = ++activeTransitionToken;
    document.documentElement.dataset.themeTransition = 'color';
    try {
      const transition = doc.startViewTransition(() => {
        flushSync(apply);
      });
      void transition.finished.then(
        () => clearThemeTransitionAttr(token),
        () => clearThemeTransitionAttr(token),
      );
      return;
    } catch {
      clearThemeTransitionAttr(token);
    }
  }

  // Fallback for environments without View Transitions
  clearFallbackAttr();
  document.documentElement.dataset.themeColorFallback = '1';
  apply();
  fallbackTimerId = window.setTimeout(() => {
    fallbackTimerId = null;
    delete document.documentElement.dataset.themeColorFallback;
  }, 320);
}

/**
 * Runs the circular clip-path reveal animation when switching between Light and Dark modes.
 */
export function runThemeModeTransition(
  origin: { x: number; y: number } | null,
  apply: () => void,
): void {
  if (typeof document === 'undefined' || prefersReducedMotion()) {
    apply();
    return;
  }

  const doc = document as DocumentWithViewTransition;
  if (typeof doc.startViewTransition !== 'function') {
    apply();
    return;
  }

  clearFallbackAttr();
  const x = origin ? origin.x : window.innerWidth / 2;
  const y = origin ? origin.y : window.innerHeight / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  document.documentElement.style.setProperty('--theme-origin', `${x}px ${y}px`);
  document.documentElement.style.setProperty('--theme-radius', `${radius}px`);

  const token = ++activeTransitionToken;
  document.documentElement.dataset.themeTransition = 'mode';
  try {
    const transition = doc.startViewTransition(() => {
      flushSync(apply);
    });
    void transition.finished.then(
      () => clearThemeTransitionAttr(token),
      () => clearThemeTransitionAttr(token),
    );
  } catch {
    clearThemeTransitionAttr(token);
    apply();
  }
}
