import React, { useEffect, useState } from 'react';

interface AnimatedLogoIntroProps {
  onComplete: () => void;
  durationMs?: number;
}

const SPLASH_IMAGE_SRC = '/splash-hero.jpg';

export const AnimatedLogoIntro: React.FC<AnimatedLogoIntroProps> = ({
  onComplete,
  durationMs = 2850,
}) => {
  const [imgLoaded, setImgLoaded] = useState(false);
  const [exiting, setExiting] = useState(false);

  // Fallback so slow connections never stall the splash screen indefinitely
  useEffect(() => {
    const readyFallback = setTimeout(() => setImgLoaded(true), 1200);
    return () => clearTimeout(readyFallback);
  }, []);

  // Start the full display countdown once the image is ready
  useEffect(() => {
    if (!imgLoaded) return;
    const fadeStart = Math.max(1000, durationMs - 450);
    const fadeTimer = setTimeout(() => setExiting(true), fadeStart);
    const doneTimer = setTimeout(() => onComplete(), durationMs);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [imgLoaded, durationMs, onComplete]);

  const handleSkip = () => {
    if (exiting) return;
    setExiting(true);
    setTimeout(() => onComplete(), 260);
  };

  return (
    <div
      onClick={handleSkip}
      role="status"
      aria-label="YouTra Pro Multi Portfolio Bot"
      className={`fixed inset-0 z-[100] flex flex-col overflow-hidden select-none cursor-pointer bg-[#020713] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] transition-all duration-450 ease-out ${
        exiting ? 'opacity-0 scale-[1.01] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Ambient Blurred Full-Bleed Backdrop matching artwork hues on every screen ratio */}
      <img
        src={SPLASH_IMAGE_SRC}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        loading="eager"
        decoding="async"
        className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-110 blur-3xl opacity-35"
      />

      {/* Soft Radial Depth Scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#020713]/55 via-[#020713]/25 to-[#020612]/90"
      />

      {/* Responsive Full-Artwork Stage — Never Crops on Mobile, Tablet, Laptop, or Ultrawide */}
      <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center px-3 pt-3 sm:px-6 sm:pt-5">
        <div className="relative w-full h-full max-w-6xl flex items-center justify-center overflow-hidden">
          <img
            src={SPLASH_IMAGE_SRC}
            alt="YouTra Pro Multi Portfolio Bot"
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgLoaded(true)}
            className="max-w-full max-h-full w-auto h-auto object-contain object-center rounded-xl sm:rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.68)] ring-1 ring-white/10 animate-youtra-hero-zoom"
          />

          {/* Subtle Diagonal Golden Sheen Sweep */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-amber-200/12 to-transparent animate-youtra-sheen-sweep"
          />
        </div>
      </div>

      {/* Dedicated Non-Overlapping Brand Footer */}
      <div className="relative z-10 shrink-0 px-6 py-4 sm:py-5 flex flex-col items-center text-center">
        <div className="text-[24px] sm:text-[30px] font-extrabold tracking-tight text-white leading-none drop-shadow-[0_4px_18px_rgba(0,0,0,0.85)] animate-youtra-title-rise">
          YouTra{' '}
          <span className="bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 bg-clip-text text-transparent">
            Pro
          </span>
        </div>
        <div className="mt-1.5 text-[11px] sm:text-[12.5px] font-bold uppercase tracking-[0.28em] text-amber-300/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] animate-youtra-sub-rise">
          Multi Portfolio Bot
        </div>

        {/* Shimmering Progress Bar */}
        <div className="mt-3 w-48 sm:w-60 h-[3px] rounded-full bg-white/15 overflow-hidden shadow-inner">
          <div className="w-full h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 animate-youtra-progress-fill" />
        </div>
      </div>
    </div>
  );
};
