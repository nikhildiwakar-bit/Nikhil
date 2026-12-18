'use strict';
// Pure attendance calculations. No database, no clock: everything is passed in, so it is unit-tested.
const { toLocal, localToUtcMs, hhmmToMin, addDays } = require('./time');

// Shift window for a work date, as UTC ms. A shift whose end <= start ends the next day.
function shiftWindow(shift, workDate, tz) {
  const s = hhmmToMin(shift.start_time);
  let e = hhmmToMin(shift.end_time);
  if (e <= s) e += 1440;
  return { startMs: localToUtcMs(workDate, s, tz), endMs: localToUtcMs(workDate, e, tz) };
}

// Which work date does a check-in at `instant` belong to?
// A check-in that falls inside yesterday's overnight shift window belongs to yesterday.
function workDateFor(instantMs, shift, tz) {
  const local = toLocal(instantMs, tz);
  if (shift) {
    const prev = addDays(local.date, -1);
    const w = shiftWindow(shift, prev, tz);
    if (hhmmToMin(shift.end_time) <= hhmmToMin(shift.start_time) && instantMs < w.endMs) return prev;
  }
  return local.date;
}

// Minutes worked, net of break. Break is deducted only from a span longer than the break.
function workedMinutes(inMs, outMs, breakMinutes) {
  const span = Math.max(0, Math.floor((outMs - inMs) / 60000));
  return span > breakMinutes ? span - breakMinutes : span;
}

function lateMinutes(inMs, shift, workDate, tz) {
  if (!shift) return 0;
  const { startMs } = shiftWindow(shift, workDate, tz);
  const late = Math.floor((inMs - startMs) / 60000);
  return late > shift.grace_minutes ? late : 0;
}

function earlyMinutes(outMs, shift, workDate, tz) {
  if (!shift) return 0;
  const { endMs } = shiftWindow(shift, workDate, tz);
  return Math.max(0, Math.ceil((endMs - outMs) / 60000));
}

// Full evaluation of a day. checkOut may be null (open session).
function evaluate({ checkInMs, checkOutMs, shift, workDate, tz }) {
  const late = lateMinutes(checkInMs, shift, workDate, tz);
  if (checkOutMs == null) {
    return { status: 'present', late_minutes: late, early_minutes: 0, worked_minutes: 0 };
  }
  const brk = shift ? shift.break_minutes : 0;
  const worked = workedMinutes(checkInMs, checkOutMs, brk);
  const early = earlyMinutes(checkOutMs, shift, workDate, tz);
  let status;
  if (!shift) status = 'present';
  else if (worked >= shift.full_day_minutes) status = 'present';
  else if (worked >= shift.half_day_minutes) status = 'half_day';
  else status = 'absent';
  return { status, late_minutes: late, early_minutes: early, worked_minutes: worked };
}

// Working days between two dates (inclusive), honouring weekly working days and joining date.
function workingDays(from, to, workingWeekdays, { isoWeekday, dateRange }) {
  return dateRange(from, to).filter((d) => workingWeekdays.includes(isoWeekday(d)));
}

module.exports = { shiftWindow, workDateFor, workedMinutes, lateMinutes, earlyMinutes, evaluate, workingDays };
