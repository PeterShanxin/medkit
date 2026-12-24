import { useSyncExternalStore } from 'react';

/** Larger text would leave less than one word on a line of a phone. */
const largest = 2;

/**
 * The text size that the person chose, relative to the usual one. An iPhone has it in its
 * settings and tells a page through this font. Other browsers have their own setting.
 */
function measure(): number {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:medium';
  const usual = CSS.supports('font', '-apple-system-body') ? 17 : 16;
  if (usual === 17) probe.style.font = '-apple-system-body';
  document.body.append(probe);
  const size = Number.parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  // Desktop Safari has this font too, at a fixed size of 13 pixels.
  return size > usual ? Math.min(size / usual, largest) : 1;
}

let current: number | undefined;
const read = () => (current ??= measure());

function subscribe(changed: () => void) {
  const update = () => {
    if (document.visibilityState === 'hidden') return;
    const next = measure();
    if (next === current) return;
    current = next;
    changed();
  };
  document.addEventListener('visibilitychange', update);
  window.addEventListener('resize', update);
  return () => {
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('resize', update);
  };
}

export const useTextScale = () => useSyncExternalStore(subscribe, read);
