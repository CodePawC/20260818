import React, { useId } from 'react';

interface MedTechLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'icon' | 'horizontal' | 'compact';
  showSubtitle?: boolean;
  className?: string;
  theme?: 'dark' | 'light';
}

/**
 * MEDTECH OS — International Swiss-Precision Medical Technology Emblem
 * Clean Apple-squircle architectural vessel with geometric precision medical cross
 * and optical sapphire accent segment. Crisp at every DPI and across all themes.
 */
export const MedTechLogo: React.FC<MedTechLogoProps> = ({
  size = 'md',
  variant = 'horizontal',
  showSubtitle = true,
  className = '',
  theme = 'dark'
}) => {
  const uid = useId().replace(/:/g, '');

  const iconDimensions = {
    sm: { w: 28, h: 28, textMain: 'text-[0.95rem]', textSub: 'text-[10px]' },
    md: { w: 34, h: 34, textMain: 'text-[1.12rem]', textSub: 'text-[11px]' },
    lg: { w: 44, h: 44, textMain: 'text-[1.35rem]', textSub: 'text-xs' },
    xl: { w: 56, h: 56, textMain: 'text-[1.65rem]', textSub: 'text-xs' }
  }[size];

  const bgGradId = `medtech-bg-${uid}`;
  const sheenGradId = `medtech-sheen-${uid}`;
  const accentGradId = `medtech-accent-${uid}`;

  const iconSvg = (
    <div
      className={`relative shrink-0 flex items-center justify-center transition-transform duration-200 select-none ${className}`}
      style={{ width: iconDimensions.w, height: iconDimensions.h }}
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        aria-hidden="true"
      >
        <defs>
          {/* Deep architectural titanium-obsidian base */}
          <linearGradient id={bgGradId} x1="12" y1="8" x2="88" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1D2432" />
            <stop offset="55%" stopColor="#101520" />
            <stop offset="100%" stopColor="#090D16" />
          </linearGradient>

          {/* Subtle top-right sapphire optical sheen */}
          <radialGradient id={sheenGradId} cx="78%" cy="18%" r="70%">
            <stop offset="0%" stopColor="#2997FF" stopOpacity="0.42" />
            <stop offset="55%" stopColor="#0071E3" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#0071E3" stopOpacity="0" />
          </radialGradient>

          {/* Signature precision cyan-blue medical accent */}
          <linearGradient id={accentGradId} x1="50" y1="22" x2="78" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#5AC8FA" />
            <stop offset="100%" stopColor="#0071E3" />
          </linearGradient>
        </defs>

        {/* 1. Apple-grade super-ellipse squircle vessel */}
        <rect x="4" y="4" width="92" height="92" rx="23" fill={`url(#${bgGradId})`} />
        <rect x="4" y="4" width="92" height="92" rx="23" fill={`url(#${sheenGradId})`} />
        {/* Crisp inner optical glass rim */}
        <rect
          x="5.25"
          y="5.25"
          width="89.5"
          height="89.5"
          rx="21.75"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="1.5"
        />

        {/* 2. Swiss geometric precision medical cross (modular interlocking architecture) */}
        {/* Vertical primary stem */}
        <rect x="42" y="23" width="16" height="54" rx="5" fill="#FFFFFF" />
        {/* Left horizontal wing */}
        <rect x="23" y="42" width="23" height="16" rx="5" fill="#FFFFFF" />
        {/* Right precision accent wing — international MedTech signature */}
        <rect x="54" y="42" width="23" height="16" rx="5" fill={`url(#${accentGradId})`} />

        {/* 3. Subtle optical core join detail */}
        <circle cx="50" cy="50" r="3.4" fill="#0D1320" />
      </svg>
    </div>
  );

  if (variant === 'icon') {
    return iconSvg;
  }

  const isLight = theme === 'light';

  return (
    <div className={`flex items-center gap-3 min-w-0 ${className}`}>
      {iconSvg}

      <div className="min-w-0 flex-1 select-none">
        <div className="flex items-baseline gap-1 whitespace-nowrap">
          <span
            className={`font-semibold tracking-[-0.035em] leading-none ${iconDimensions.textMain} ${
              isLight ? 'text-[#1D1D1F]' : 'text-white'
            }`}
          >
            MEDTECH
          </span>
          <span
            className={`font-light tracking-[0.02em] leading-none ${iconDimensions.textMain} ${
              isLight ? 'text-[#0066CC]' : 'text-[#2997FF]'
            }`}
          >
            OS
          </span>
        </div>

        {showSubtitle && (
          <div
            className={`font-medium uppercase tracking-[0.14em] mt-1.5 whitespace-nowrap leading-none ${iconDimensions.textSub} ${
              isLight ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            Clinical Engineering Platform
          </div>
        )}
      </div>
    </div>
  );
};
