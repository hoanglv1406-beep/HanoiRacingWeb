import type { Race } from "../src/race/race";
export interface BumpResult { first: number | null; force: number; drop: number; contact: number; near: number; high: number; stillTouching: boolean | null; moved: number; hash: number; steps: number; done: boolean }
export const PLAN: { push: number; brake: number; seconds: number };
export function bumpProbe(plan: typeof PLAN, press: (throttle: boolean, brake: boolean) => void): { out: BumpResult; step(race: Race): void };
export function judgeBump(result: BumpResult, square?: boolean): string[];
