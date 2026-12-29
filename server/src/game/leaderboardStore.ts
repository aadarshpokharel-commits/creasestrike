import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Bus } from '../cloud/bus.js';
import type { GameMode, LeaderboardAggregate, LeaderboardEntry } from '@creasestrike/shared';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const FILE_PATH = path.join(DATA_DIR, 'leaderboard.json');

const SHARED_KEY = 'cs:leaderboard';
const MOST = 500;

/** Kept in a file, or in Redis when several copies of the server share it. */
export class LeaderboardStore {
  private entries: LeaderboardEntry[] = [];

  constructor(private bus?: Bus) {
    if (!bus) this.load();
  }

  /** Catches up with scores added through other copies of the server. */
  async refresh(): Promise<void> {
    if (!this.bus) return;
    try {
      this.entries = (await this.bus.allOf(SHARED_KEY)).map((t) => JSON.parse(t) as LeaderboardEntry);
    } catch (err) {
      console.warn('[CreaseStrike Server] leaderboard:', err instanceof Error ? err.message : err);
    }
  }

  private load(): void {
    try {
      if (fs.existsSync(FILE_PATH)) {
        const raw = fs.readFileSync(FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.entries = parsed;
        }
      }
    } catch {
      this.entries = [];
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE_PATH, JSON.stringify(this.entries, null, 2), 'utf-8');
    } catch {
      // Non-fatal on read-only filesystems
    }
  }

  list(mode?: GameMode, limit = 25): LeaderboardEntry[] {
    const filtered = mode ? this.entries.filter((e) => e.mode === mode) : this.entries;
    return [...filtered]
      .sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate || a.createdAt - b.createdAt)
      .slice(0, Math.min(100, Math.max(1, limit)));
  }

  aggregatePlayers(mode?: GameMode, limit = 25): LeaderboardAggregate[] {
    const filtered = mode ? this.entries.filter((e) => e.mode === mode) : this.entries;
    const map = new Map<string, LeaderboardAggregate>();

    for (const e of filtered) {
      const key = e.playerName.trim().toLowerCase();
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          playerName: e.playerName,
          totalRuns: e.runs,
          highestScore: e.runs,
          gamesPlayed: 1,
          totalBalls: e.balls,
          totalFours: e.fours,
          totalSixes: e.sixes,
          strikeRate: e.strikeRate,
          bestDistance: e.bestDistance,
          lastPlayedAt: e.createdAt,
        });
      } else {
        existing.totalRuns += e.runs;
        existing.highestScore = Math.max(existing.highestScore, e.runs);
        existing.gamesPlayed += 1;
        existing.totalBalls += e.balls;
        existing.totalFours += e.fours;
        existing.totalSixes += e.sixes;
        existing.strikeRate =
          existing.totalBalls > 0
            ? Math.round((existing.totalRuns / existing.totalBalls) * 1000) / 10
            : 0;
        existing.bestDistance = Math.max(existing.bestDistance, e.bestDistance);
        existing.lastPlayedAt = Math.max(existing.lastPlayedAt, e.createdAt);
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.totalRuns - a.totalRuns || b.highestScore - a.highestScore)
      .slice(0, Math.min(100, Math.max(1, limit)));
  }

  async add(input: Omit<LeaderboardEntry, 'id' | 'createdAt' | 'strikeRate'>): Promise<LeaderboardEntry> {
    await this.refresh();
    const playerName = input.playerName.trim().slice(0, 24) || 'Striker';
    const runs = Math.max(0, Math.min(999, Math.round(input.runs)));
    const balls = Math.max(1, Math.min(999, Math.round(input.balls)));
    const wickets = Math.max(0, Math.min(10, Math.round(input.wickets)));
    const fours = Math.max(0, Math.round(input.fours));
    const sixes = Math.max(0, Math.round(input.sixes));
    const bestDistance = Math.max(0, Math.round(input.bestDistance * 10) / 10);
    const strikeRate = Math.round((runs / balls) * 1000) / 10;

    const entry: LeaderboardEntry = {
      id: crypto.randomUUID(),
      playerName,
      mode: input.mode,
      runs,
      wickets,
      balls,
      fours,
      sixes,
      strikeRate,
      bestDistance,
      createdAt: Date.now(),
    };

    this.entries.push(entry);
    this.entries.sort((a, b) => b.runs - a.runs || b.strikeRate - a.strikeRate);
    const dropped = this.entries.slice(MOST);
    this.entries = this.entries.slice(0, MOST);
    if (this.bus) {
      await this.bus.addTo(SHARED_KEY, entry.id, JSON.stringify(entry));
      await this.bus.dropFrom(SHARED_KEY, dropped.map((e) => e.id));
    } else this.save();
    return entry;
  }
}
