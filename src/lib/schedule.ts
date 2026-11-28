import { SpecialtySchedule } from '../db/schema.ts';
import { isValidTimeString } from './validation.ts';

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function getDayOfWeekFromDate(dateStr: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return String(d.getUTCDay()); // "0" (Dom) .. "6" (Sáb)
}

export function generateTimeSlotsForDate(
  scheduleJson: SpecialtySchedule,
  durationMinutes: number,
  dateStr: string
): string[] {
  const dayKey = getDayOfWeekFromDate(dateStr);
  const dayConfig = scheduleJson?.[dayKey];
  if (!dayConfig || !dayConfig.enabled) {
    return [];
  }
  if (!isValidTimeString(dayConfig.start) || !isValidTimeString(dayConfig.end)) {
    return [];
  }

  const startMins = timeToMinutes(dayConfig.start);
  const endMins = timeToMinutes(dayConfig.end);
  const step = Math.max(10, Math.min(240, durationMinutes || 30));

  if (endMins <= startMins) {
    return [];
  }

  const slots: string[] = [];
  for (let current = startMins; current + step <= endMins; current += step) {
    slots.push(minutesToTime(current));
  }
  return slots;
}

export function validateScheduleJson(raw: unknown): SpecialtySchedule | null {
  if (!raw || typeof raw !== 'object') return null;
  const result: SpecialtySchedule = {};
  for (let i = 0; i <= 6; i++) {
    const key = String(i);
    const entry = (raw as Record<string, unknown>)[key];
    if (!entry || typeof entry !== 'object') {
      result[key] = { enabled: false, start: '09:00', end: '17:00' };
      continue;
    }
    const enabled = Boolean((entry as Record<string, unknown>).enabled);
    const start = (entry as Record<string, unknown>).start;
    const end = (entry as Record<string, unknown>).end;
    const validStart = isValidTimeString(start) ? start : '09:00';
    const validEnd = isValidTimeString(end) ? end : '17:00';
    if (enabled && timeToMinutes(validEnd) <= timeToMinutes(validStart)) {
      return null;
    }
    result[key] = { enabled, start: validStart, end: validEnd };
  }
  return result;
}
