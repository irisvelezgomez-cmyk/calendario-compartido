export const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export const WEEKDAYS_SHORT_ES = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;

const WEEKDAYS_FULL_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatDateISO(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

export function getTodayISO(): string {
  const now = new Date();
  return formatDateISO(now.getFullYear(), now.getMonth(), now.getDate());
}

export function parseISODate(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

export function shiftISODate(iso: string, deltaDays: number): string {
  const parsed = parseISODate(iso);
  if (!parsed) return getTodayISO();
  const d = new Date(parsed.year, parsed.month, parsed.day + deltaDays);
  return formatDateISO(d.getFullYear(), d.getMonth(), d.getDate());
}

export function formatDayHeadingES(iso: string): string {
  const parsed = parseISODate(iso);
  if (!parsed) return iso;
  const date = new Date(parsed.year, parsed.month, parsed.day);
  const weekday = WEEKDAYS_FULL_ES[date.getDay()];
  const month = MONTH_NAMES_ES[parsed.month].toLowerCase();
  return `${weekday}, ${parsed.day} de ${month}`;
}

export function formatMonthTitleES(year: number, monthIndex: number): string {
  return `${MONTH_NAMES_ES[monthIndex]} ${year}`;
}

export interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

/**
 * Generates a Monday-first calendar grid (35 or 42 cells) for a given month.
 */
export function buildMonthGrid(year: number, monthIndex: number): CalendarCell[] {
  const firstDayOfMonth = new Date(year, monthIndex, 1);
  // JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat -> convert to 0 = Mon ... 6 = Sun
  const startWeekday = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, monthIndex, 0).getDate();

  const cells: CalendarCell[] = [];

  // Leading days from previous month
  const prevMonthDate = new Date(year, monthIndex - 1, 1);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth();
  for (let i = startWeekday - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    cells.push({
      iso: formatDateISO(prevYear, prevMonth, day),
      day,
      inCurrentMonth: false,
    });
  }

  // Current month days
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({
      iso: formatDateISO(year, monthIndex, day),
      day,
      inCurrentMonth: true,
    });
  }

  // Trailing days from next month to fill full weeks
  const totalSlots = cells.length <= 35 ? 35 : 42;
  const nextMonthDate = new Date(year, monthIndex + 1, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth = nextMonthDate.getMonth();
  let nextDay = 1;
  while (cells.length < totalSlots) {
    cells.push({
      iso: formatDateISO(nextYear, nextMonth, nextDay),
      day: nextDay,
      inCurrentMonth: false,
    });
    nextDay++;
  }

  return cells;
}

export function isValidTimeHHMM(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function getMonthDateBounds(year: number, monthIndex: number): {
  start: string;
  end: string;
} {
  // Fetch +/- 1 week around month boundaries so adjacent cells in the grid also show dots
  const startD = new Date(year, monthIndex, -6);
  const endD = new Date(year, monthIndex + 1, 7);
  return {
    start: formatDateISO(startD.getFullYear(), startD.getMonth(), startD.getDate()),
    end: formatDateISO(endD.getFullYear(), endD.getMonth(), endD.getDate()),
  };
}
