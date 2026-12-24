import { useEffect, useState } from 'react';
import type { VisibleArea } from './visible-area';

/** A keyboard takes more than this. A browser bar that slides away takes less. */
const keyboard = 120;

/** The part of the page above the on-screen keyboard. Null without a keyboard. */
export function useVisibleArea(): VisibleArea | null {
  const [area, setArea] = useState<VisibleArea | null>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () =>
      setArea((current) => {
        // Zooming in with two fingers also makes the visible part smaller.
        if (view.scale > 1.01 || window.innerHeight - view.height < keyboard)
          return null;
        const next = { top: view.offsetTop, height: view.height };
        return current?.top === next.top && current.height === next.height
          ? current
          : next;
      });
    update();
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);
  // The form gets smaller, which can move the field that is being filled out of sight.
  const height = area?.height;
  useEffect(() => {
    if (height) document.activeElement?.scrollIntoView({ block: 'center' });
  }, [height]);
  return area;
}
