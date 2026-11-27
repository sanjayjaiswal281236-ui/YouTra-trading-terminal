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
      className={`fixed inset-0 z-[100] overflow-hidden select-none cursor-pointer bg-[#020713] transition-all duration-450 ease-out ${
        exiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Ambient Blurred Full-Bleed Fill for Tall Portrait Viewports */}
      <img
        src={SPLASH_IMAGE_SRC}
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        className="sm:hidden absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-45"
      />

      {/* Full-Screen Animated Hero Artwork */}
      <img
        src={SPLASH_IMAGE_SRC}
        alt="YouTra Pro Multi Portfolio Bot"
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        onLoad={() => setImgLoaded(true)}
        onError={() => setImgLoaded(true)}
        className="relative w-full h-full object-contain sm:object-cover object-center animate-youtra-hero-zoom"
      />

      {/* Subtle Diagonal Golden Sheen Sweep */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-amber-200/15 to-transparent animate-youtra-sheen-sweep"
      />

      {/* Subtle Edge Vignette for Cinematic Depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#020713]/45 via-transparent to-[#020612]/90"
      />

      {/* Bottom Brand Overlay: YouTra Pro · Multi Portfolio Bot */}
      <div className="absolute inset-x-0 bottom-0 z-10 px-6 sm:px-10 pb-6 sm:pb-8 pt-16 bg-gradient-to-t from-[#020612] via-[#020612]/75 to-transparent flex flex-col items-center text-center">
        <div className="text-[28px] sm:text-[36px] font-extrabold text-white leading-none drop-shadow-[0_4px_20px_rgba(0,0,0,0.9)] animate-youtra-title-rise">
          YouTra{' '}
          <span className="bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 bg-clip-text text-transparent">
            Pro
          </span>
        </div>
        <div className="mt-2 text-[11.5px] sm:text-[13.5px] font-bold uppercase tracking-[0.32em] text-amber-300/95 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)] animate-youtra-sub-rise">
          Multi Portfolio Bot
        </div>

        {/* Shimmering Progress Bar */}
        <div className="mt-4 w-56 sm:w-64 h-[3px] rounded-full bg-white/15 overflow-hidden shadow-inner">
          <div className="w-full h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 animate-youtra-progress-fill" />
        </div>
      </div>
    </div>
  );
};
