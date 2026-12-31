import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildIronLionArena, type ArenaController } from './arena/buildArena';
import { ArenaHUD } from './components/ArenaHUD';
import { detectRecommendedQuality } from './engine/detectQuality';
import type { LightingPreset, QualityTier, RendererBackend } from './engine/types';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<ArenaController | null>(null);

  const detected = useMemo(() => detectRecommendedQuality(), []);

  const [ready, setReady] = useState(false);
  const [progress, setProgress] = useState('Preparing arena courtyard');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [backend, setBackend] = useState<RendererBackend>('WebGPU');
  const [activeLighting, setActiveLighting] = useState<LightingPreset>('afternoon');
  const [activeQuality, setActiveQuality] = useState<QualityTier>(detected.tier);
  const [isPointerLocked, setIsPointerLocked] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    buildIronLionArena(canvas, detected.tier, 'afternoon', {
      onProgress: (label) => {
        if (!cancelled) setProgress(label);
      },
      onPointerLockChange: (locked) => {
        if (!cancelled) setIsPointerLocked(locked);
      },
      onContextLost: () => {
        if (!cancelled) setContextLost(true);
      },
      onContextRestored: () => {
        if (!cancelled) setContextLost(false);
      },
    })
      .then((ctrl) => {
        if (cancelled) {
          ctrl.dispose();
          return;
        }
        controllerRef.current = ctrl;
        setBackend(ctrl.backend);
        setReady(true);
      })
      .catch((err) => {
        console.error('Failed to initialize Iron Lion Arena:', err);
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Unable to initialize 3D graphics context on this device.',
          );
        }
      });

    return () => {
      cancelled = true;
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, [detected.tier]);

  const handleSelectLighting = useCallback((lighting: LightingPreset) => {
    setActiveLighting(lighting);
    controllerRef.current?.setLightingPreset(lighting);
  }, []);

  const handleSelectQuality = useCallback((tier: QualityTier) => {
    setActiveQuality(tier);
    controllerRef.current?.setQuality(tier);
  }, []);

  const handleEnterExplore = useCallback(() => {
    controllerRef.current?.requestPointerLock();
  }, []);

  const handleReleaseMouse = useCallback(() => {
    controllerRef.current?.exitPointerLock();
  }, []);

  const handleResetCamera = useCallback(() => {
    controllerRef.current?.resetCamera();
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#141518]">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none outline-none"
        aria-label="Interactive first-person 3D exploration of the Iron Lion medieval fortress courtyard"
      />

      {ready && !errorMsg && (
        <ArenaHUD
          activeLighting={activeLighting}
          activeQuality={activeQuality}
          detectedQuality={detected.tier}
          backend={backend}
          isPointerLocked={isPointerLocked}
          onSelectLighting={handleSelectLighting}
          onSelectQuality={handleSelectQuality}
          onEnterExplore={handleEnterExplore}
          onReleaseMouse={handleReleaseMouse}
          onResetCamera={handleResetCamera}
        />
      )}

      {/* Styled loading backdrop fading smoothly once the first PBR frame is ready */}
      <div
        className={`hud-transition pointer-events-none fixed inset-0 z-20 flex flex-col items-center justify-center bg-[#141518] transition-opacity duration-500 ${
          ready && !errorMsg ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden={ready && !errorMsg}
      >
        <div className="flex max-w-sm flex-col items-center px-6 text-center">
          <div className="mb-5 h-px w-16 bg-[#c9a461]/70" aria-hidden="true" />
          <h2 className="font-display text-2xl font-semibold tracking-wider text-[#f3efe6]">
            Iron Lion Arena
          </h2>
          {errorMsg ? (
            <p className="mt-3 text-sm leading-relaxed text-[#d98a7c]">
              {errorMsg}
            </p>
          ) : (
            <>
              <p className="mt-2.5 text-xs tracking-wide text-[#b5ab9b]">{progress}</p>
              <div className="mt-5 h-[2px] w-44 overflow-hidden rounded-full bg-white/10">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-[#c9a461]" />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Graphics context recovery banner */}
      {contextLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#141518]/85 p-6 text-center backdrop-blur-sm">
          <div className="max-w-sm rounded-xl border border-white/15 bg-[#1b1d22] p-6">
            <h2 className="font-display text-lg text-[#f3efe6]">Display Context Interrupted</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#b5ab9b]">
              The graphics context was temporarily lost. Waiting for automatic recovery.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
