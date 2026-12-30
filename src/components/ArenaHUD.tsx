import { useState } from 'react';
import { RotateCcw, SlidersHorizontal, Sun, X } from 'lucide-react';
import type {
  CameraPresetId,
  LightingPreset,
  QualityTier,
  RendererBackend,
} from '../engine/types';

interface ArenaHUDProps {
  activePreset: CameraPresetId;
  activeLighting: LightingPreset;
  activeQuality: QualityTier;
  backend: RendererBackend;
  onSelectPreset: (preset: CameraPresetId) => void;
  onSelectLighting: (lighting: LightingPreset) => void;
  onSelectQuality: (quality: QualityTier) => void;
  onResetCamera: () => void;
}

const VIEW_ITEMS: { id: CameraPresetId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'gate', label: 'South Gate' },
  { id: 'well', label: 'Central Well' },
  { id: 'walls', label: 'Walls' },
  { id: 'meadow', label: 'Meadow' },
  { id: 'plan', label: 'Plan' },
];

const LIGHTING_ITEMS: { id: LightingPreset; label: string }[] = [
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'noon', label: 'Noon' },
  { id: 'overcast', label: 'Overcast' },
];

const QUALITY_ITEMS: { id: QualityTier; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
];

export function ArenaHUD({
  activePreset,
  activeLighting,
  activeQuality,
  backend,
  onSelectPreset,
  onSelectLighting,
  onSelectQuality,
  onResetCamera,
}: ArenaHUDProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
      {/* Top edge: wordmark left, display settings trigger right */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto select-none">
          <h1 className="font-display text-lg font-semibold tracking-wide text-[#f3efe6] drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)] sm:text-xl">
            Iron Lion Arena
          </h1>
          <p className="mt-0.5 text-xs tracking-wide text-[#d8d0c0]/85 drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
            <span className="tabular-nums">40 × 40 m</span>
            <span className="mx-1.5 opacity-60" aria-hidden="true">·</span>
            <span className="tabular-nums">15 m walls</span>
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
            <div className="hud-transition mt-2.5 w-64 rounded-xl border border-white/12 bg-[#111317]/82 p-4 text-[#f3efe6] shadow-2xl backdrop-blur-md">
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
                  <span>Render quality</span>
                  <span className="font-mono-tech text-[11px] text-[#a79f91]">{backend}</span>
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/35 p-1">
                  {QUALITY_ITEMS.map((item) => {
                    const active = activeQuality === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectQuality(item.id)}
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

              <p className="mt-3.5 border-t border-white/10 pt-2.5 text-[11px] leading-relaxed text-[#a79f91]">
                South wall arched gate · Centered stone well · Free orbit camera
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Bottom edge: compact centered inspection camera toolbar + subtle orbit hint */}
      <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="hidden text-[11px] text-[#d8d0c0]/75 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] sm:block">
          Drag to orbit · Scroll to zoom · Right-drag to pan
        </div>

        <nav
          aria-label="Camera views"
          className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-white/12 bg-[#101215]/72 p-1 shadow-xl backdrop-blur-md"
        >
          {VIEW_ITEMS.map((item) => {
            const active = activePreset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPreset(item.id)}
                className={`hud-transition rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] ${
                  active
                    ? 'bg-[#c9a461] text-[#141311]'
                    : 'text-[#ded6c6] hover:bg-white/10 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <span className="mx-0.5 h-4 w-px bg-white/15 shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={onResetCamera}
            aria-label="Reset camera"
            title="Reset camera"
            className="hud-transition inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#ded6c6] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a461] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </nav>

        <div className="hidden text-[11px] text-[#d8d0c0]/70 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] lg:block tabular-nums">
          South gate (−Z) · North wall (+Z)
        </div>
      </div>
    </div>
  );
}
