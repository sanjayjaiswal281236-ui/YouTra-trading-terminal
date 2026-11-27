import React, { useEffect, useState } from 'react';

interface AnimatedLogoIntroProps {
  onComplete: () => void;
  durationMs?: number;
}

export const AnimatedLogoIntro: React.FC<AnimatedLogoIntroProps> = ({
  onComplete,
  durationMs = 2150,
}) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const fadeStart = Math.max(800, durationMs - 420);
    const fadeTimer = setTimeout(() => setExiting(true), fadeStart);
    const doneTimer = setTimeout(() => onComplete(), durationMs);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [durationMs, onComplete]);

  const handleSkip = () => {
    if (exiting) return;
    setExiting(true);
    setTimeout(() => onComplete(), 260);
  };

  return (
    <div
      onClick={handleSkip}
      role="status"
      aria-label="Loading YouTra Pro"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer bg-[#050a14] transition-all duration-400 ease-out ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Subtle Radial Glow & Precision Grid Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-65"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 44%, rgba(16, 185, 129, 0.18) 0%, rgba(14, 165, 233, 0.08) 32%, rgba(5, 10, 20, 0) 68%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148, 163, 184, 0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.5) 1px, transparent 1px)',
          backgroundSize: '44px 44px',
        }}
      />

      {/* Center Animated Emblem */}
      <div className="relative flex flex-col items-center">
        <div className="relative w-32 h-32 flex items-center justify-center">
          {/* Concentric Expanding Pulse Rings */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-emerald-400/35 animate-youtra-ring-pulse"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-sky-400/25 animate-youtra-ring-pulse-delayed"
          />

          {/* Orbital Luminous Conic Sweep Ring */}
          <div
            aria-hidden="true"
            className="absolute -inset-1 rounded-[30px] p-[2px] animate-youtra-orbit-spin opacity-90"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, rgba(16,185,129,0.95) 75deg, rgba(56,189,248,0.85) 135deg, transparent 210deg, transparent 360deg)',
              WebkitMask:
                'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              maskComposite: 'exclude',
            }}
          />

          {/* Core Logo Tile with Sheen Sweep */}
          <div className="relative w-24 h-24 rounded-[22px] bg-[#04101f] border border-white/15 overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.65),0_0_32px_rgba(16,185,129,0.22)] animate-youtra-logo-enter">
            <img
              src="/pwa-192x192.png?v=3"
              alt="YouTra Pro"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-youtra-sheen-sweep"
            />
          </div>
        </div>

        {/* Kinetic Brand Typography */}
        <div className="mt-7 text-center space-y-1.5">
          <div className="text-[30px] sm:text-[34px] font-extrabold text-white leading-none animate-youtra-title-rise">
            YouTra <span className="text-emerald-400">Pro</span>
          </div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.26em] text-slate-400 animate-youtra-sub-rise">
            Multi Portfolio Bot
          </div>
        </div>

        {/* Razor-Thin Shimmer Progress Line */}
        <div className="mt-7 w-44 h-[2.5px] rounded-full bg-white/10 overflow-hidden">
          <div className="w-full h-full rounded-full bg-gradient-to-r from-emerald-500 via-teal-300 to-sky-400 animate-youtra-progress-fill" />
        </div>
      </div>
    </div>
  );
};
