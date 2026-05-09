import type { CardState, DeckSettings, Quality } from "./types";

export const DEFAULT_SETTINGS: DeckSettings = {
  ef_initial: 2.5,
  ef_min: 1.3,
  ef_max: 3.0,
  interval_first_success: 1,
  interval_second_success: 6,
  hard_factor: 1.2,
  lapse_resets_n: true,
  lapse_resets_interval_to: 1,
};

export function newCardState(today: string, settings: DeckSettings): CardState {
  return {
    n: 0,
    ef: settings.ef_initial,
    interval: 0,
    due: today,
    last_review: null,
    reps: 0,
    lapses: 0,
    history: [],
  };
}

export function review(
  state: CardState,
  q: Quality,
  today: string,
  settings: DeckSettings,
): CardState {
  const next: CardState = {
    ...state,
    history: [...state.history],
  };
  next.reps += 1;

  if (q < 3) {
    if (settings.lapse_resets_n) next.n = 0;
    next.interval = settings.lapse_resets_interval_to;
    next.lapses += 1;
  } else {
    if (next.n === 0) {
      next.interval = settings.interval_first_success;
    } else if (next.n === 1) {
      next.interval = settings.interval_second_success;
    } else if (q === 3) {
      next.interval = Math.round(next.interval * settings.hard_factor);
    } else {
      next.interval = Math.round(next.interval * next.ef);
    }
    next.n += 1;
  }

  // EF update applies on every review (lapse or success).
  next.ef = next.ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (next.ef < settings.ef_min) next.ef = settings.ef_min;
  if (next.ef > settings.ef_max) next.ef = settings.ef_max;
  next.ef = Math.round(next.ef * 10000) / 10000;

  if (next.interval < 1) next.interval = 1;

  next.last_review = today;
  next.due = addDays(today, next.interval);

  next.history.push({
    date: today,
    q,
    ef_after: next.ef,
    interval_after: next.interval,
  });

  // Leech detection: 8 lapses or saturated EF after 3+ lapses.
  if (next.lapses >= 8 || (next.ef <= settings.ef_min && next.lapses >= 3)) {
    next.leech = true;
  }

  return next;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isDue(due: string, today: string): boolean {
  return due <= today;
}
