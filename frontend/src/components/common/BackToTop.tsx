import React, { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';

/** Floating "Back to top" button, shown once the user has scrolled down a long page. */
export const BackToTop: React.FC = () => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Back to top"
      title="Back to top"
      className="fixed bottom-6 right-6 z-30 w-10 h-10 rounded-full bg-brand-600 hover:bg-brand-500 text-white shadow-lg shadow-black/30 flex items-center justify-center print:hidden"
    >
      <ArrowUp className="w-4 h-4" />
    </button>
  );
};
