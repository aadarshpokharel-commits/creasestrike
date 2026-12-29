import { useEffect, useRef } from 'react';
import type { Frame } from './trace';

export const SURFACE = '#0b1220';
/** x, y, z in a fixed order. Checked for colour-blind separation and contrast on SURFACE. */
export const AXIS_COLOURS = ['#338ced', '#e76624', '#00a888'];
const INK = '#9c9c9c';

export interface ChartMark { t: number; label: string }
export interface ChartView { from: number; to: number; hover: number | null }

/** Lines over time, drawn on a canvas because it redraws sixty times a second while live. */
export function SensorChart({ title, unit, names, pick, frames, marks, view, live, floor, zeroBased = false, onHover }: {
  title: string; unit: string; names: string[]; pick: (f: Frame) => number[];
  frames: () => readonly Frame[]; marks?: () => readonly ChartMark[]; view: () => ChartView;
  live: boolean; floor: number; zeroBased?: boolean; onHover: (t: number | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const props = useRef({ names, pick, frames, marks, view, floor, zeroBased });
  props.current = { names, pick, frames, marks, view, floor, zeroBased };

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const el = canvas.current;
      const g = el?.getContext('2d');
      if (!el || !g) return;
      const p = props.current;
      const [w, h] = [el.clientWidth, el.clientHeight];
      const dpr = Math.min(2, window.devicePixelRatio);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const { from, to, hover } = p.view();
      const seen = p.frames().filter((f) => f.t >= from && f.t <= to);
      let top = p.floor;
      for (const f of seen) for (const v of p.pick(f)) if (Math.abs(v) > top) top = Math.abs(v);
      const unitStep = 10 ** Math.floor(Math.log10(top));
      top = Math.ceil(top / unitStep) * unitStep;
      const low = p.zeroBased ? 0 : -top;
      const [left, right, up, down] = [40, w - 6, 8, h - 8];
      const x = (t: number) => left + ((t - from) / (to - from || 1)) * (right - left);
      const y = (v: number) => down - ((v - low) / (top - low)) * (down - up);
      g.font = '10px ui-monospace, monospace';
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      for (const v of p.zeroBased ? [0, top / 2, top] : [-top, 0, top]) {
        g.strokeStyle = v === 0 ? '#474747' : '#262f42';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(left, y(v)); g.lineTo(right, y(v)); g.stroke();
        g.fillStyle = INK;
        g.fillText(String(Math.round(v * 10) / 10), left - 5, y(v));
      }
      g.lineWidth = 1.75;
      g.lineJoin = 'round';
      p.names.forEach((_, i) => {
        g.strokeStyle = AXIS_COLOURS[i];
        g.beginPath();
        let pen = false;
        let last = 0;
        for (const f of seen) {
          const v = p.pick(f)[i];
          // Lost readings are left as gaps, not joined up
          if (Number.isNaN(v) || (pen && f.t - last > 250)) pen = false;
          if (Number.isNaN(v)) continue;
          if (pen) g.lineTo(x(f.t), y(v)); else g.moveTo(x(f.t), y(v));
          pen = true;
          last = f.t;
        }
        g.stroke();
      });
      g.textAlign = 'left';
      let clear = -Infinity;
      for (const m of p.marks?.() ?? []) {
        if (m.t < from || m.t > to) continue;
        g.strokeStyle = '#efefef';
        g.lineWidth = 1;
        g.setLineDash([3, 3]);
        g.beginPath(); g.moveTo(x(m.t), up); g.lineTo(x(m.t), down); g.stroke();
        g.setLineDash([]);
        const wide = g.measureText(m.label).width;
        const at = Math.min(x(m.t) + 4, right - wide);
        if (at < clear) continue;
        g.fillStyle = '#efefef';
        g.fillText(m.label, at, up + 5);
        clear = at + wide + 6;
      }
      if (hover !== null && hover >= from && hover <= to) {
        g.strokeStyle = '#9c9c9c';
        g.lineWidth = 1;
        g.beginPath(); g.moveTo(x(hover), up); g.lineTo(x(hover), down); g.stroke();
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline gap-3 text-[11px] text-slate-300">
        <strong className="text-slate-100">{title}</strong><span className="text-slate-400">{unit}</span>
        {names.length > 1 && names.map((n, i) => (
          <span key={n} className="flex items-center gap-1"><i className="inline-block h-0.5 w-3 rounded" style={{ background: AXIS_COLOURS[i] }} />{n}</span>
        ))}
      </figcaption>
      <canvas ref={canvas} role="img" aria-label={`${title} over time${live ? ', live' : ''}. The numbers are in the table beside it.`} className="mt-1 h-28 w-full rounded-lg"
        style={{ background: SURFACE }}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const { from, to } = view();
          onHover(from + Math.max(0, Math.min(1, (e.clientX - r.left - 40) / (r.width - 46))) * (to - from));
        }}
        onPointerLeave={() => onHover(null)} />
    </figure>
  );
}
