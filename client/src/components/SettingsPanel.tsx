import { useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { ControlPreference, GraphicsQuality, LightingPreset } from '@creasestrike/shared';
import { ModalDialog } from './ModalDialog';
import { useGameStore } from '../stores/gameStore';
import { audioEngine } from '../services/audioEngine';
import { getSocket } from '../services/socketClient';

export function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useGameStore((s) => s.settings);
  const session = useGameStore((s) => s.session);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const [isFs, setIsFs] = useState(Boolean(document.fullscreenElement));

  const syncPhone = (motionSensitivity: number, handedness: 'right' | 'left') => {
    const sid = session?.sessionId;
    const socket = getSocket();
    if (sid && socket.connected) {
      socket.emit('settings-sync', { sessionId: sid, motionSensitivity, handedness });
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFs(true);
      } else {
        await document.exitFullscreen();
        setIsFs(false);
      }
    } catch {
      // ignore if fullscreen blocked by browser policy
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Settings"
      subtitle="Every option directly controls live graphics, audio, camera, and sensors."
      maxWidth="max-w-xl"
    >
      <div className="space-y-5 text-sm">
        {/* Graphics Quality */}
        <div>
          <div className="mb-1.5 font-semibold text-white">Graphics Quality</div>
          <div className="grid grid-cols-4 gap-2">
            {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => updateSettings({ graphicsQuality: q })}
                className={`rounded-xl border px-2 py-2 text-xs font-bold uppercase tracking-wider transition ${
                  settings.graphicsQuality === q
                    ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Adjusts shadow resolution, crowd density, pixel ratio, and antialiasing live.
          </p>
        </div>

        {/* Stadium Time / Lighting */}
        <div>
          <div className="mb-1.5 font-semibold text-white">Stadium Lighting</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['golden', 'Golden Hour'],
                ['day', 'Bright Day'],
                ['night', 'Floodlit Night'],
              ] as [LightingPreset, string][]
            ).map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                onClick={() => updateSettings({ lightingPreset: preset })}
                className={`rounded-xl border px-3 py-2 text-xs font-bold uppercase tracking-wider transition ${
                  settings.lightingPreset === preset
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Sound & Music Volumes */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold">
              <span className="text-slate-200">SFX & Crowd Volume</span>
              <span className="font-mono text-emerald-300">{Math.round(settings.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateSettings({ volume: v });
                audioEngine.setConfig(settings.soundEnabled, v, settings.musicVolume);
              }}
              className="h-2 w-full accent-emerald-400"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold">
              <span className="text-slate-200">Music Volume</span>
              <span className="font-mono text-sky-300">{Math.round(settings.musicVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.musicVolume}
              onChange={(e) => {
                const m = Number(e.target.value);
                updateSettings({ musicVolume: m });
                audioEngine.setConfig(settings.soundEnabled, settings.volume, m);
              }}
              className="h-2 w-full accent-sky-400"
            />
          </div>
        </div>

        {/* Camera & Motion Sensitivity */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold">
              <span className="text-slate-200">Camera Sensitivity</span>
              <span className="font-mono text-amber-300">{settings.cameraSensitivity.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={1.6}
              step={0.1}
              value={settings.cameraSensitivity}
              onChange={(e) => updateSettings({ cameraSensitivity: Number(e.target.value) })}
              className="h-2 w-full accent-amber-400"
            />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-semibold">
              <span className="text-slate-200">Motion Bat Sensitivity</span>
              <span className="font-mono text-emerald-300">{settings.motionSensitivity.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.8}
              step={0.1}
              value={settings.motionSensitivity}
              onChange={(e) => {
                const ms = Number(e.target.value);
                updateSettings({ motionSensitivity: ms });
                syncPhone(ms, settings.handedness);
              }}
              className="h-2 w-full accent-emerald-400"
            />
          </div>
        </div>

        {/* Control Selection & Stance */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 font-semibold text-white">Control Selection</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(['auto', 'phone', 'keyboard'] as ControlPreference[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => updateSettings({ controlPreference: c })}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold uppercase transition ${
                    settings.controlPreference === c
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 font-semibold text-white">Batting Stance</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['right', 'left'] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => {
                    updateSettings({ handedness: h });
                    syncPhone(settings.motionSensitivity, h);
                  }}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold uppercase transition ${
                    settings.handedness === h
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                      : 'border-white/10 bg-white/5 text-slate-300'
                  }`}
                >
                  {h}-Handed
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Toggles + Fullscreen */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showTrajectoryGuide}
              onChange={(e) => updateSettings({ showTrajectoryGuide: e.target.checked })}
              className="h-4 w-4 accent-emerald-400"
            />
            Pitch Bounce Marker
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => {
                updateSettings({ soundEnabled: e.target.checked });
                audioEngine.setConfig(e.target.checked, settings.volume, settings.musicVolume);
              }}
              className="h-4 w-4 accent-emerald-400"
            />
            Audio Enabled
          </label>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/20"
          >
            {isFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {isFs ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}
