import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Battery,
  CheckCircle2,
  Copy,
  Keyboard,
  Loader2,
  RefreshCw,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { useGameStore } from '../stores/gameStore';
import { findController, type ControllerAddress } from '../services/apiClient';

interface ConnectionModalProps {
  open: boolean;
  onClose: () => void;
  onStartMatch: () => void;
  onRecreateSession: () => void;
}

export function ConnectionModal({
  open,
  onClose,
  onStartMatch,
  onRecreateSession,
}: ConnectionModalProps) {
  const session = useGameStore((s) => s.session);
  const connectionStatus = useGameStore((s) => s.connectionStatus);
  const controllerSensorMode = useGameStore((s) => s.controllerSensorMode);
  const controllerBattery = useGameStore((s) => s.controllerBattery);

  const [qrDataUrl, setQrDataUrl] = useState('');
  const calibration = useGameStore((s) => s.calibrationProgress);
  const [where, setWhere] = useState<ControllerAddress | null>(null);
  const [address, setAddress] = useState<string>();
  const controllerUrl = where?.url ?? '';
  const [copied, setCopied] = useState(false);

  const serverDown = connectionStatus === 'disconnected';

  useEffect(() => {
    setQrDataUrl(''); // never show a code for an old session
    if (!open || serverDown || !session?.sessionId) return;
    let active = true;
    findController(session.sessionId, address).then(async (found) => {
      if (!active) return;
      setWhere(found);
      const { url } = found;
      try {
        const dataUrl = await QRCode.toDataURL(url, {
          width: 240,
          margin: 2,
          color: { dark: '#060c18', light: '#f8fafc' },
        });
        if (active) setQrDataUrl(dataUrl);
      } catch {
        // ignore QR error
      }
    });
    return () => {
      active = false;
    };
  }, [open, serverDown, session?.sessionId, address]);

  const handleCopy = async () => {
    if (!controllerUrl) return;
    try {
      await navigator.clipboard.writeText(controllerUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const phoneConnected = Boolean(session?.controllerConnected);
  const phoneReady = Boolean(session?.controllerReady);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Connect Phone Controller"
      subtitle="Scan with your smartphone camera on the same Wi-Fi network."
      maxWidth="max-w-xl"
    >
      <div className="grid gap-5 sm:grid-cols-[220px,minmax(0,1fr)]">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-slate-950/60 p-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR code to connect mobile cricket bat controller"
              className="h-44 w-44 rounded-xl bg-white p-1.5 shadow-lg"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-xl bg-slate-900">
              {serverDown ? (
                <WifiOff className="h-8 w-8 text-red-400" aria-hidden="true" />
              ) : (
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" aria-hidden="true" />
              )}
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 rounded-lg bg-white/5 px-3 py-1.5">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">ID</span>
            <span className="font-mono text-base font-bold tracking-widest text-emerald-300">
              {(!serverDown && session?.sessionId) || '------'}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-4">
          <div className="space-y-3">
            <div
              className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${
                phoneReady
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : phoneConnected
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : connectionStatus === 'session_expired' || connectionStatus === 'disconnected'
                      ? 'border-red-400/40 bg-red-500/15 text-red-200'
                      : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              }`}
            >
              {phoneReady ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : phoneConnected ? (
                <Smartphone className="h-5 w-5 shrink-0 text-sky-400" aria-hidden="true" />
              ) : connectionStatus === 'disconnected' || connectionStatus === 'session_expired' ? (
                <WifiOff className="h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
              ) : (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-amber-400" aria-hidden="true" />
              )}
              <span>
                {phoneReady
                  ? `Ready! (${controllerSensorMode === 'touch' ? 'Swipe Pad' : 'Motion Bat'})`
                  : phoneConnected
                    ? calibration
                      ? `${calibration.message}${calibration.step === 'swings' ? ` (${calibration.swings} of 3)` : ''}`
                      : `${session?.controllerDeviceLabel || 'Phone'} connected. Tap “Use as a bat” on it`
                    : connectionStatus === 'disconnected'
                      ? 'The game server is not running'
                      : connectionStatus === 'session_expired'
                        ? 'Session expired — generate a new QR'
                        : qrDataUrl
                          ? 'Waiting for phone to scan…'
                          : 'Making your code…'}
              </span>
            </div>

            {/* Only display battery when genuinely reported by the mobile device API */}
            {phoneConnected && controllerBattery && (
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200">
                <Battery className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span>
                  Phone Battery: <strong className="font-mono">{Math.round(controllerBattery.level * 100)}%</strong>
                  {controllerBattery.charging ? ' (charging)' : ''}
                </span>
              </div>
            )}

            {serverDown ? (
              <p className="text-xs leading-relaxed text-slate-300">
                {import.meta.env.DEV ? (
                  <>The code needs the game server. Start it with <code className="font-mono text-emerald-300">npm run dev</code> in the game’s folder. </>
                ) : (
                  <>Phone play needs the game server, and this site cannot reach one. Keyboard play works without it. </>
                )}
                The code appears here by itself once the server is running.
              </p>
            ) : (
            <ol className="space-y-1.5 text-xs leading-relaxed text-slate-300">
              <li>1. Put the phone on the same Wi-Fi and scan the code with its camera.</li>
              {!where || where.secure ? (
                <li>2. The first time, the phone warns that the connection is not private. That is this computer’s own certificate: choose Advanced (or Show Details), then continue.</li>
              ) : (
                <li>2. This address is not HTTPS, so phones will only offer the swipe pad, not motion.</li>
              )}
              <li>3. Tap “Use as a bat”, allow motion, and follow the steps.</li>
              <li>Page not loading? Check both are on the same Wi-Fi, and that Windows Firewall allows Node.js.</li>
            </ol>
            )}

            {!serverDown && (where?.addresses.length ?? 0) > 1 && (
              <label className="flex items-center gap-2 text-xs text-slate-300">
                This computer’s address
                <select
                  value={where!.address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="rounded-lg border border-white/15 bg-slate-950 px-2 py-1 font-mono"
                >
                  {where!.addresses.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
            )}

            {controllerUrl && !serverDown && (
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2">
                <code className="min-w-0 flex-1 truncate text-[11px] text-slate-300">{controllerUrl}</code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onStartMatch}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 font-display text-lg font-extrabold uppercase tracking-wider text-slate-950 transition hover:bg-emerald-400"
            >
              {phoneConnected ? (
                <>
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  Start Playing
                </>
              ) : (
                <>
                  <Keyboard className="h-4 w-4" aria-hidden="true" />
                  Play with Keyboard
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onRecreateSession}
              title="Generate new session ID"
              aria-label="Generate new session ID"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-slate-300 transition hover:bg-white/15 hover:text-white"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
