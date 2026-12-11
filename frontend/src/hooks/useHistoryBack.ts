import { useEffect, useRef } from 'react';

/**
 * Lets the browser's Back button (and a mouse's back button) close a drill-in view or dialog.
 *
 * While `open` is true the view owns one browser history entry; pressing Back closes the view
 * instead of leaving the page. Closing the view any other way (its own Back or Close button,
 * Escape) gives that history entry back, so the browser history stays in step with the screen.
 * Views nest: Back closes only the innermost open one.
 */
let openDepth = 0;

export const useHistoryBack = (open: boolean, close: () => void) => {
  const closeRef = useRef(close);
  closeRef.current = close;
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    if (!open) return;
    const depth = ++openDepth;
    // Pushed after the current render's effects, so a module/sub-page change made in the same step
    // (which the app records in history too) comes first and this entry sits on top of it.
    let pushed = false;
    const timer = window.setTimeout(() => {
      window.history.pushState({ ...(window.history.state || {}), drillDepth: depth }, '');
      pushed = true;
    }, 0);
    let popped = false;
    const onPop = (event: PopStateEvent) => {
      if (popped) return;
      if (((event.state && event.state.drillDepth) || 0) < depth) {
        popped = true;
        closeRef.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      openDepth = Math.max(0, depth - 1);
      window.clearTimeout(timer);
      if (!pushed) return;
      // Closed from the page itself: drop the entry this view added. Not on unmount (switching
      // module), where the module's own history entry is pushed straight after.
      setTimeout(() => {
        if (!popped && mounted.current && window.history.state?.drillDepth === depth) window.history.back();
      }, 0);
    };
  }, [open]);
};
