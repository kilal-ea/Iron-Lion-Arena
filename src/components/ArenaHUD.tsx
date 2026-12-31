import { useState } from 'react';
import { MousePointer2, RotateCcw, SlidersHorizontal, Sun, Unlock, X } from 'lucide-react';
import type { LightingPreset, QualityTier, RendererBackend } from '../engine/types';

interface ArenaHUDProps {
  activeLighting: LightingPreset;
  activeQuality: QualityTier;
  detectedQuality: QualityTier;
  backend: RendererBackend;
  isPointerLocked: boolean;
  onSelectLighting: (lighting: LightingPreset) => void;
  onSelectQuality: (quality: QualityTier) => void;
  onEnterExplore: () => void;
  onReleaseMouse: () => void;
  onResetCamera: () => void;
}

const LIGHTING_ITEMS: { id: LightingPreset; label: string }[] = [
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'noon', label: 'Noon' },
  { id: 'overcast', label: 'Overcast' },
];

const QUALITY_ITEMS: { id: QualityTier; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];

export function ArenaHUD({
  activeLighting,
  activeQuality,
  detectedQuality,
  backend,
  isPointerLocked,
  onSelectLighting,
  onSelectQuality,
  onEnterExplore,
  onReleaseMouse,
  onResetCamera,
}: ArenaHUDProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
      {/* Top edge: minimal wordmark left, environment settings trigger right */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-none select-none">
          <h1 className="font-display text-lg font-semibold tracking-wide text-[#f3efe6] drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)] sm:text-xl">
            Iron Lion Arena
          </h1>
          <p className="mt-0.5 text-xs tracking-wide text-[#d8d0c0]/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
            <span className="tabular-nums">40 × 40 m</span>
            <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
            <span>First-person</span>
            <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
            <span>{backend}</span>
          </p>
        </div>

        <div className="pointer-events-auto relative flex flex-col items-end">
          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            aria-expanded={settingsOpen}
            aria-label="Toggle environment settings"
            className="hud-transition inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#101215]/70 px-3.5 py-2 text-xs font-medium text-[#f3efe6] backdrop-blur-md transition-colors hover:border-white/30 hover:bg-[#181b20]/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] whitespace-nowrap shrink-0"
          >
            {settingsOpen ? (
              <X className="h-3.5 w-3.5 text-[#c9a461]" />
            ) : (
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#c9a461]" />
            )}
            <span>Environment</span>
          </button>

          {settingsOpen && (
            <div className="hud-transition mt-2.5 w-72 rounded-xl border border-white/12 bg-[#111317]/84 p-4 text-[#f3efe6] shadow-2xl backdrop-blur-md">
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#d8d0c0]">
                  <Sun className="h-3.5 w-3.5 text-[#c9a461]" />
                  <span>Lighting</span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/35 p-1">
                  {LIGHTING_ITEMS.map((item) => {
                    const active = activeLighting === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectLighting(item.id)}
                        className={`hud-transition rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] ${
                          active
                            ? 'bg-[#c9a461] text-[#141311]'
                            : 'text-[#d8d0c0] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 border-t border-white/10 pt-3.5">
                <div className="mb-2 flex items-center justify-between text-xs font-medium text-[#d8d0c0]">
                  <span>Graphics quality</span>
                  <span className="font-mono-tech text-[11px] text-[#a79f91]">
                    Auto: {detectedQuality[0].toUpperCase() + detectedQuality.slice(1)}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1 rounded-lg bg-black/35 p-1">
                  {QUALITY_ITEMS.map((item) => {
                    const active = activeQuality === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectQuality(item.id)}
                        className={`hud-transition rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] ${
                          active
                            ? 'bg-[#c9a461] text-[#141311]'
                            : 'text-[#d8d0c0] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-snug text-[#a79f91]">
                  Low targets integrated GPUs. Ultra enables densest grass, 1024px turf, 4K shadows, and SSAO.
                </p>
              </div>

              <div className="mt-3.5 flex items-center gap-2 border-t border-white/10 pt-3">
                <button
                  type="button"
                  onClick={onResetCamera}
                  className="hud-transition inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-[#ded6c6] transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Entrance</span>
                </button>
                {isPointerLocked ? (
                  <button
                    type="button"
                    onClick={onReleaseMouse}
                    className="hud-transition inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-[#ded6c6] transition-colors hover:bg-white/12 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] whitespace-nowrap"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    <span>Release</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onEnterExplore();
                    }}
                    className="hud-transition inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#c9a461] px-2.5 py-1.5 text-xs font-medium text-[#141311] transition-colors hover:bg-[#d8b470] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6] whitespace-nowrap"
                  >
                    <MousePointer2 className="h-3.5 w-3.5" />
                    <span>Explore</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Subtle center reticle strictly while pointer lock is active */}
      {isPointerLocked && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center" aria-hidden="true">
          <div className="h-1 w-1 rounded-full bg-white/60 shadow-[0_0_4px_rgba(0,0,0,0.85)]" />
        </div>
      )}

      {/* Bottom edge: unobtrusive first-person control hint + minimal explore toggle */}
      <div className="flex items-end justify-between gap-4">
        <div className="select-none rounded-lg border border-white/10 bg-[#101215]/55 px-3 py-2 text-[11px] leading-relaxed text-[#e6dfd2]/90 shadow-lg backdrop-blur-sm">
          <div>WASD / Arrows — Move</div>
          <div>Mouse — Look</div>
          <div>ESC — Release mouse</div>
        </div>

        <div className="pointer-events-auto">
          {!isPointerLocked && (
            <button
              type="button"
              onClick={onEnterExplore}
              className="hud-transition inline-flex items-center gap-2 rounded-lg border border-[#c9a461]/45 bg-[#101215]/75 px-3.5 py-2 text-xs font-medium text-[#f3efe6] shadow-xl backdrop-blur-md transition-colors hover:border-[#c9a461] hover:bg-[#191c22]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] whitespace-nowrap"
            >
              <MousePointer2 className="h-3.5 w-3.5 text-[#c9a461]" />
              <span>Click to explore</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
