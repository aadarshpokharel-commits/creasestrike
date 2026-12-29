import type { ShotType } from '@creasestrike/shared';
import { DEG, clamp, cross, dot } from '../math';
import type { StrokeReading } from '../types';

/** What the shots are told apart by. Yaws are for a right-hander: positive is the off side. */
export interface ShotFeatures {
  /** Direction of travel over the ground; 0 is back at the bowler. */
  path: number;
  /** How steeply the bat was rising, against the player's own ordinary drive. */
  attack: number;
  /** Tilt of the blade: -90 hangs straight down, 0 is flat, positive has the toe above the hands. */
  blade: number;
  /** Which way the toe points; beyond 90 is behind the batter. */
  toe: number;
  power: number;
  /** The face against the direction of travel, in the player's view. */
  open: number;
}

type Range = readonly [middle: number, spread: number];
interface ShotShape {
  shot: ShotType;
  /** When two shots are equally likely, the lower one is played. */
  risk: number;
  path?: Range;
  attack?: Range;
  blade?: Range;
  toe?: Range;
  power?: Range;
}

/** The classifier's whole knowledge of cricket shots. Tune it with recordings in the motion dashboard. */
export const SHOT_SHAPES: readonly ShotShape[] = [
  { shot: 'straight_drive', risk: 1, path: [0, 11], attack: [0, 17], blade: [-72, 26] },
  { shot: 'cover_drive', risk: 1, path: [32, 15], attack: [0, 17], blade: [-68, 26] },
  { shot: 'on_drive', risk: 1, path: [-30, 14], attack: [0, 17], blade: [-68, 26] },
  { shot: 'lofted_shot', risk: 4, path: [0, 34], attack: [46, 15], blade: [-42, 24] },
  { shot: 'pull_shot', risk: 3, path: [-88, 30], attack: [0, 20], blade: [-2, 15] },
  { shot: 'hook_shot', risk: 4, path: [-88, 32], attack: [6, 24], blade: [33, 14] },
  { shot: 'sweep_shot', risk: 2, path: [-82, 28], attack: [0, 20], blade: [-39, 14] },
  // Two natural cuts: punched out to the off side, or swung round with the toe pointing off
  { shot: 'cut_shot', risk: 2, path: [82, 32], attack: [-34, 17], blade: [2, 24], toe: [85, 45] },
  { shot: 'square_cut', risk: 2, path: [82, 28], attack: [0, 15], blade: [-3, 18], toe: [25, 45] },
  { shot: 'square_cut', risk: 2, path: [18, 26], attack: [0, 18], blade: [-3, 17], toe: [104, 26], power: [0.75, 0.26] },
  { shot: 'late_cut', risk: 2, path: [62, 24], attack: [-10, 24], blade: [-6, 20], toe: [150, 20], power: [0.38, 0.17] },
];

export interface Recognition { shot: ShotType; confidence: number; second: ShotType | null; features: ShotFeatures }

export class ShotRecognitionEngine {
  constructor(private shapes: readonly ShotShape[] = SHOT_SHAPES) {}

  recognise(r: StrokeReading, side: 1 | -1, power: number, levelDeg = 0): Recognition {
    const features = readFeatures(r, side, power, levelDeg);
    // A gentle push is a block, whatever its line, as long as the bat is anywhere near upright
    const gentle = power < 0.2 || (power < 0.3 && r.rotationDeg < 48);
    if (gentle && (features.blade < -18 || power < 0.12)) {
      return { shot: 'defensive', confidence: clamp(1.15 - power * 2, 0.5, 1), second: null, features };
    }
    let best: ShotShape | null = null;
    let next: ShotShape | null = null;
    let bestFit = Infinity;
    let nextFit = Infinity;
    for (const shape of this.shapes) {
      const fit = misfit(shape, features);
      if (fit < bestFit) {
        if (best && best.shot !== shape.shot) { next = best; nextFit = bestFit; }
        best = shape;
        bestFit = fit;
      } else if (fit < nextFit && shape.shot !== best!.shot) { next = shape; nextFit = fit; }
    }
    const lead = nextFit - bestFit;
    // Too close to call: play the safer of the two
    const safer = next !== null && lead < 0.5 && next.risk < best!.risk;
    const chosen = safer ? next! : best!;
    const clear = 1 / (1 + Math.exp(-lead / 2));
    const confidence = clamp(Math.exp(-bestFit / 14) * (safer ? 1 - clear : clear), 0, 1);
    return { shot: chosen.shot, confidence, second: safer ? best!.shot : next?.shot ?? null, features };
  }
}

function misfit(s: ShotShape, f: ShotFeatures): number {
  let sum = 0;
  const add = (r: Range | undefined, v: number, round = false) => {
    if (!r) return;
    let d = v - r[0];
    if (round) d = ((d + 540) % 360) - 180;
    sum += (d / r[1]) ** 2;
  };
  add(s.path, f.path, true);
  add(s.attack, f.attack);
  add(s.blade, f.blade);
  add(s.toe, f.toe, true);
  add(s.power, f.power);
  return sum;
}

const side3: [number, number, number] = [0, 0, 0];

export function readFeatures(r: StrokeReading, side: 1 | -1, power: number, levelDeg: number): ShotFeatures {
  const { dir, toe, face } = r;
  cross(dir, face, side3);
  let open = Math.atan2(dot(side3, toe), dot(dir, face)) * DEG;
  // Hitting with the back of the phone is not a mistake a player can see, so both sides work
  if (open > 90) open -= 180;
  else if (open < -90) open += 180;
  return {
    path: Math.atan2(dir[0], -dir[2]) * DEG * side,
    attack: Math.asin(clamp(dir[1], -1, 1)) * DEG - levelDeg,
    blade: Math.asin(clamp(toe[1], -1, 1)) * DEG,
    toe: Math.atan2(toe[0], -toe[2]) * DEG * side,
    power,
    open,
  };
}
