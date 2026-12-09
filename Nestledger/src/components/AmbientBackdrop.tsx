import React from 'react';

export type AmbientScene =
  | 'sheet'
  | 'units'
  | 'expenses'
  | 'water'
  | 'payments'
  | 'reports'
  | 'security'
  | 'auth';

interface AmbientBackdropProps {
  scene: AmbientScene;
  enabled?: boolean;
}

interface DropSpec {
  left: string;
  size: number;
  dur: string;
  delay: string;
  opacity: number;
  driftX: string;
  variant: 'filled' | 'outline' | 'streak';
}

const WATER_DROPS: DropSpec[] = [
  { left: '4%', size: 18, dur: '6.8s', delay: '-1.2s', opacity: 0.34, driftX: '6px', variant: 'filled' },
  { left: '10%', size: 28, dur: '8.4s', delay: '-4.1s', opacity: 0.28, driftX: '-8px', variant: 'outline' },
  { left: '16%', size: 14, dur: '5.6s', delay: '-2.7s', opacity: 0.36, driftX: '4px', variant: 'streak' },
  { left: '22%', size: 22, dur: '7.5s', delay: '-5.8s', opacity: 0.3, driftX: '10px', variant: 'filled' },
  { left: '29%', size: 16, dur: '6.2s', delay: '-0.6s', opacity: 0.32, driftX: '-5px', variant: 'streak' },
  { left: '35%', size: 32, dur: '9.8s', delay: '-6.9s', opacity: 0.24, driftX: '8px', variant: 'outline' },
  { left: '42%', size: 19, dur: '7.1s', delay: '-3.3s', opacity: 0.33, driftX: '-6px', variant: 'filled' },
  { left: '49%', size: 15, dur: '5.9s', delay: '-4.9s', opacity: 0.35, driftX: '5px', variant: 'streak' },
  { left: '56%', size: 26, dur: '8.8s', delay: '-1.8s', opacity: 0.28, driftX: '-9px', variant: 'filled' },
  { left: '63%', size: 17, dur: '6.4s', delay: '-5.2s', opacity: 0.34, driftX: '7px', variant: 'outline' },
  { left: '69%', size: 24, dur: '7.9s', delay: '-2.2s', opacity: 0.3, driftX: '-4px', variant: 'filled' },
  { left: '76%', size: 14, dur: '5.4s', delay: '-3.8s', opacity: 0.36, driftX: '6px', variant: 'streak' },
  { left: '82%', size: 30, dur: '9.2s', delay: '-6.1s', opacity: 0.26, driftX: '-10px', variant: 'outline' },
  { left: '89%', size: 20, dur: '7.2s', delay: '-0.9s', opacity: 0.32, driftX: '5px', variant: 'filled' },
  { left: '95%', size: 16, dur: '6.1s', delay: '-4.5s', opacity: 0.35, driftX: '-6px', variant: 'streak' },
];

const WATER_RIPPLES = [
  { left: '14%', bottom: '6%', size: 110, dur: '5.2s', delay: '-0.8s' },
  { left: '38%', bottom: '4%', size: 140, dur: '6.4s', delay: '-2.9s' },
  { left: '64%', bottom: '7%', size: 120, dur: '5.8s', delay: '-4.1s' },
  { left: '86%', bottom: '5%', size: 105, dur: '4.9s', delay: '-1.7s' },
];

const FLOATING_SLOTS = [
  { left: '6%', size: 44, dur: '19s', delay: '-2s', opacity: 0.24, driftX: '18px', rotStart: '-6deg', rotEnd: '8deg' },
  { left: '19%', size: 58, dur: '24s', delay: '-11s', opacity: 0.2, driftX: '-16px', rotStart: '5deg', rotEnd: '-7deg' },
  { left: '33%', size: 38, dur: '17s', delay: '-6s', opacity: 0.25, driftX: '14px', rotStart: '-4deg', rotEnd: '6deg' },
  { left: '48%', size: 52, dur: '22s', delay: '-15s', opacity: 0.2, driftX: '-20px', rotStart: '7deg', rotEnd: '-5deg' },
  { left: '63%', size: 42, dur: '18s', delay: '-8s', opacity: 0.24, driftX: '22px', rotStart: '-8deg', rotEnd: '5deg' },
  { left: '78%', size: 60, dur: '25s', delay: '-18s', opacity: 0.19, driftX: '-14px', rotStart: '4deg', rotEnd: '-8deg' },
  { left: '90%', size: 40, dur: '16s', delay: '-4s', opacity: 0.25, driftX: '12px', rotStart: '-5deg', rotEnd: '7deg' },
];

const SCENE_ATMOSPHERE: Record<
  AmbientScene,
  { orbA: string; orbB: string; gridStroke: string }
> = {
  water: {
    orbA: 'bg-sky-400/20',
    orbB: 'bg-cyan-300/18',
    gridStroke: 'rgba(14, 116, 144, 0.045)',
  },
  sheet: {
    orbA: 'bg-blue-400/14',
    orbB: 'bg-slate-400/14',
    gridStroke: 'rgba(27, 54, 93, 0.04)',
  },
  units: {
    orbA: 'bg-indigo-400/14',
    orbB: 'bg-sky-300/14',
    gridStroke: 'rgba(51, 65, 85, 0.04)',
  },
  expenses: {
    orbA: 'bg-amber-400/14',
    orbB: 'bg-rose-300/12',
    gridStroke: 'rgba(180, 83, 9, 0.04)',
  },
  payments: {
    orbA: 'bg-emerald-400/15',
    orbB: 'bg-teal-300/14',
    gridStroke: 'rgba(5, 150, 105, 0.04)',
  },
  reports: {
    orbA: 'bg-sky-400/15',
    orbB: 'bg-indigo-300/14',
    gridStroke: 'rgba(27, 54, 93, 0.045)',
  },
  security: {
    orbA: 'bg-slate-400/16',
    orbB: 'bg-blue-400/12',
    gridStroke: 'rgba(27, 54, 93, 0.045)',
  },
  auth: {
    orbA: 'bg-blue-400/16',
    orbB: 'bg-sky-300/14',
    gridStroke: 'rgba(27, 54, 93, 0.04)',
  },
};

function renderContextualGlyph(scene: AmbientScene, index: number, size: number) {
  switch (scene) {
    case 'units':
    case 'auth':
      // Architectural apartment facade blocks
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect
            x="9"
            y="6"
            width="30"
            height="36"
            rx="3"
            stroke="#1B365D"
            strokeWidth="1.5"
            fill="rgba(27, 54, 93, 0.05)"
          />
          <rect x="15" y="12" width="6" height="6" rx="1" fill="rgba(27, 54, 93, 0.16)" />
          <rect x="27" y="12" width="6" height="6" rx="1" fill="rgba(27, 54, 93, 0.16)" />
          <rect x="15" y="22" width="6" height="6" rx="1" fill="rgba(27, 54, 93, 0.16)" />
          <rect x="27" y="22" width="6" height="6" rx="1" fill="rgba(27, 54, 93, 0.16)" />
          <rect x="21" y="33" width="6" height="9" rx="1" fill="rgba(27, 54, 93, 0.22)" />
        </svg>
      );

    case 'expenses':
      // Alternating utility receipt slip and rupee coin ring
      if (index % 2 === 0) {
        return (
          <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path
              d="M11 7h26v34l-4.5-3-4 3-4.5-3-4.5 3-4-3-4.5 3V7z"
              stroke="#B45309"
              strokeWidth="1.5"
              fill="rgba(217, 119, 6, 0.06)"
            />
            <line x1="16" y1="15" x2="32" y2="15" stroke="#B45309" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="16" y1="21" x2="28" y2="21" stroke="#B45309" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="16" y1="27" x2="30" y2="27" stroke="#B45309" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        );
      }
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r="16"
            stroke="#B45309"
            strokeWidth="1.5"
            fill="rgba(217, 119, 6, 0.06)"
          />
          <circle cx="24" cy="24" r="11" stroke="#B45309" strokeWidth="1" strokeDasharray="3 3" />
          <path
            d="M19 18h10M19 22h10M19 18c3.5 0 6 1.5 6 4.5s-2.5 4.5-6 4.5l7 6"
            stroke="#B45309"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'payments':
      // Receipt checkmark badge & gliding payment card
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r="16"
            stroke="#047857"
            strokeWidth="1.5"
            fill="rgba(16, 185, 129, 0.07)"
          />
          <path
            d="M16.5 24.5l5 5 10.5-11"
            stroke="#047857"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'reports':
      // Floating PDF document sheet & chart bars
      if (index % 2 === 0) {
        return (
          <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path
              d="M12 7h17l7 7v27H12V7z"
              stroke="#1B365D"
              strokeWidth="1.5"
              fill="rgba(27, 54, 93, 0.05)"
            />
            <path d="M29 7v7h7" stroke="#1B365D" strokeWidth="1.5" />
            <line x1="17" y1="22" x2="31" y2="22" stroke="#1B365D" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="17" y1="28" x2="29" y2="28" stroke="#1B365D" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="17" y1="34" x2="25" y2="34" stroke="#1B365D" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        );
      }
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect x="10" y="24" width="6" height="14" rx="1.5" fill="rgba(27, 54, 93, 0.14)" stroke="#1B365D" strokeWidth="1.3" />
          <rect x="21" y="16" width="6" height="22" rx="1.5" fill="rgba(27, 54, 93, 0.14)" stroke="#1B365D" strokeWidth="1.3" />
          <rect x="32" y="10" width="6" height="28" rx="1.5" fill="rgba(27, 54, 93, 0.14)" stroke="#1B365D" strokeWidth="1.3" />
        </svg>
      );

    case 'security':
      // Architectural shield contour
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path
            d="M24 6l14 5v11c0 9.5-5.8 16.6-14 20-8.2-3.4-14-10.5-14-20V11l14-5z"
            stroke="#1B365D"
            strokeWidth="1.5"
            fill="rgba(27, 54, 93, 0.05)"
          />
          <rect x="19" y="21" width="10" height="8" rx="1.5" stroke="#1B365D" strokeWidth="1.4" />
          <path d="M21 21v-3a3 3 0 016 0v3" stroke="#1B365D" strokeWidth="1.4" />
        </svg>
      );

    case 'sheet':
    default:
      // Drifting ledger sheets & building grid tiles
      return (
        <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <rect
            x="8"
            y="8"
            width="32"
            height="32"
            rx="4"
            stroke="#1B365D"
            strokeWidth="1.4"
            fill="rgba(27, 54, 93, 0.04)"
          />
          <line x1="8" y1="17" x2="40" y2="17" stroke="#1B365D" strokeWidth="1.2" />
          <line x1="20" y1="17" x2="20" y2="40" stroke="#1B365D" strokeWidth="1.2" />
          <line x1="25" y1="24" x2="35" y2="24" stroke="#1B365D" strokeWidth="1.3" strokeLinecap="round" />
          <line x1="25" y1="31" x2="33" y2="31" stroke="#1B365D" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
  }
}

export function AmbientBackdrop({ scene, enabled = true }: AmbientBackdropProps) {
  const palette = SCENE_ATMOSPHERE[scene];

  return (
    <div
      className="no-print fixed inset-0 pointer-events-none overflow-hidden z-0 transition-opacity duration-500"
      aria-hidden="true"
    >
      {/* Subtle architectural micro-grid */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to right, ${palette.gridStroke} 1px, transparent 1px), linear-gradient(to bottom, ${palette.gridStroke} 1px, transparent 1px)`,
          backgroundSize: '48px 48px',
        }}
      />

      {/* Soft atmospheric depth washes */}
      <div
        className={`ambient-orb absolute -top-24 -right-20 w-[440px] h-[440px] rounded-full blur-3xl transition-colors duration-700 ${palette.orbA}`}
        style={{ '--dur': '15s', '--delay': '0s' } as React.CSSProperties}
      />
      <div
        className={`ambient-orb absolute -bottom-28 left-[18%] w-[480px] h-[480px] rounded-full blur-3xl transition-colors duration-700 ${palette.orbB}`}
        style={{ '--dur': '18s', '--delay': '-6s' } as React.CSSProperties}
      />

      {/* Active moving ambient layer */}
      {enabled && scene === 'water' && (
        <>
          {/* Falling Water Drops */}
          {WATER_DROPS.map((drop, idx) => (
            <div
              key={`water-drop-${idx}`}
              className="ambient-drop absolute top-0"
              style={
                {
                  left: drop.left,
                  '--dur': drop.dur,
                  '--delay': drop.delay,
                  '--drop-opacity': drop.opacity,
                  '--drift-x': drop.driftX,
                } as React.CSSProperties
              }
            >
              {drop.variant === 'streak' ? (
                <svg
                  width={Math.round(drop.size * 0.7)}
                  height={Math.round(drop.size * 2.1)}
                  viewBox="0 0 12 36"
                  fill="none"
                >
                  <path
                    d="M6 1C6 1 11 19 11 26C11 30.97 8.76 35 6 35C3.24 35 1 30.97 1 26C1 19 6 1 6 1Z"
                    fill="url(#dropGradStreak)"
                  />
                  <defs>
                    <linearGradient id="dropGradStreak" x1="6" y1="1" x2="6" y2="35" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#38BDF8" stopOpacity="0.15" />
                      <stop offset="1" stopColor="#0284C7" stopOpacity="0.78" />
                    </linearGradient>
                  </defs>
                </svg>
              ) : (
                <svg
                  width={drop.size}
                  height={Math.round(drop.size * 1.4)}
                  viewBox="0 0 24 34"
                  fill="none"
                >
                  <path
                    d="M12 2C12 2 22 14.2 22 22C22 27.5228 17.5228 32 12 32C6.47715 32 2 27.5228 2 22C2 14.2 12 2 12 2Z"
                    fill={drop.variant === 'filled' ? 'rgba(14, 165, 233, 0.24)' : 'rgba(56, 189, 248, 0.08)'}
                    stroke="#0284C7"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M8.5 20.5C8.2 23.2 9.4 25.8 11.4 27"
                    stroke="#FFFFFF"
                    strokeOpacity="0.85"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              )}
            </div>
          ))}

          {/* Gentle Concentric Splash Ripples at the Bottom Edge */}
          {WATER_RIPPLES.map((ripple, idx) => (
            <div
              key={`water-ripple-${idx}`}
              className="ambient-ripple absolute"
              style={
                {
                  left: ripple.left,
                  bottom: ripple.bottom,
                  width: `${ripple.size}px`,
                  height: `${Math.round(ripple.size * 0.34)}px`,
                  '--dur': ripple.dur,
                  '--delay': ripple.delay,
                } as React.CSSProperties
              }
            >
              <svg viewBox="0 0 120 40" className="w-full h-full" fill="none">
                <ellipse cx="60" cy="20" rx="56" ry="16" stroke="#0284C7" strokeOpacity="0.45" strokeWidth="1.4" />
                <ellipse cx="60" cy="20" rx="34" ry="9" stroke="#38BDF8" strokeOpacity="0.4" strokeWidth="1.1" />
              </svg>
            </div>
          ))}
        </>
      )}

      {enabled && scene !== 'water' && (
        <>
          {FLOATING_SLOTS.map((item, idx) => (
            <div
              key={`${scene}-float-${idx}`}
              className={
                scene === 'expenses' || scene === 'reports'
                  ? 'ambient-drift-diag absolute top-0'
                  : 'ambient-float-up absolute top-0'
              }
              style={
                {
                  left: item.left,
                  '--dur': item.dur,
                  '--delay': item.delay,
                  '--item-opacity': item.opacity,
                  '--drift-x': item.driftX,
                  '--rot-start': item.rotStart,
                  '--rot-end': item.rotEnd,
                } as React.CSSProperties
              }
            >
              {renderContextualGlyph(scene, idx, item.size)}
            </div>
          ))}

          {scene === 'security' && (
            <div
              className="ambient-orbit-slow absolute right-[8%] top-[18%] w-72 h-72 opacity-20"
              style={{ '--dur': '54s' } as React.CSSProperties}
            >
              <svg viewBox="0 0 240 240" className="w-full h-full" fill="none">
                <circle cx="120" cy="120" r="108" stroke="#1B365D" strokeWidth="1" strokeDasharray="6 10" />
                <circle cx="120" cy="120" r="76" stroke="#1B365D" strokeWidth="1" strokeDasharray="3 8" />
                <circle cx="120" cy="12" r="4" fill="#1B365D" />
                <circle cx="196" cy="120" r="3" fill="#1B365D" />
              </svg>
            </div>
          )}
        </>
      )}
    </div>
  );
}
