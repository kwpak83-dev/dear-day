import assert from "node:assert/strict";
import test from "node:test";
import { calendarDayClass, invitationEventDate } from "../lib/invitation-event-date.mjs";

test("event date uses full weekday names and Korean wall-clock time", () => {
  const date = invitationEventDate("2027-10-31", "14:00");
  assert.equal(date.koreanDate, "2027년 10월 31일 일요일");
  assert.equal(date.englishDate, "Sunday, October 31, 2027");
  assert.equal(date.koreanTime, "오후 2시");
  assert.equal(date.englishTime, "2:00 PM");
  assert.equal(new Date(date.targetDateTime).toISOString(), "2027-10-31T05:00:00.000Z");
  for (const [time, korean, english] of [
    ["10:30", "오전 10시 30분", "10:30 AM"],
    ["12:00", "오후 12시", "12:00 PM"],
    ["00:00", "오전 12시", "12:00 AM"],
    ["9:05", "오전 9시 5분", "9:05 AM"],
  ]) {
    const date = invitationEventDate("2026-12-19", time);
    assert.equal(date.koreanTime, korean);
    assert.equal(date.englishTime, english);
  }
});

test("missing and invalid dates do not generate calendar cells; missing time leaves date visible", () => {
  for (const date of [undefined, "", "2027-02-29", "2027-04-31"]) {
    assert.equal(invitationEventDate(date, "14:00"), null);
  }
  const date = invitationEventDate("2028-02-29");
  assert.deepEqual([date.daysInMonth, date.firstDay, date.koreanTime, date.englishTime], [29, 2, "", ""]);
  assert.equal(date.targetDateTime, "2028-02-29T00:00:00+09:00");
  assert.equal(invitationEventDate("2026-12-31").daysInMonth, 31);
  assert.equal(invitationEventDate("2027-01-01").firstDay, 5);
});

test("calendar colors honor event selection, official holidays, and weekends in order", () => {
  const style = (year, month, day, selected) => {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    return calendarDayClass(weekday, { year, month, day, selected });
  };
  assert.equal(style(2027, 10, 9, true), "is-event-day");
  assert.equal(style(2027, 10, 9), "is-calendar-holiday");
  assert.equal(style(2027, 10, 11), "is-calendar-holiday");
  assert.equal(style(2027, 10, 16), "is-calendar-saturday");
  assert.equal(style(2027, 10, 17), "is-calendar-holiday");
  assert.equal(style(2027, 10, 18), "");
  for (const [year, month, days] of [
    [2026, 2, [16, 17, 18]], [2026, 5, [1, 24, 25]], [2026, 6, [3, 6]],
    [2026, 7, [17]], [2026, 9, [24, 25, 26]], [2027, 2, [6, 7, 8, 9]],
    [2027, 5, [1, 3, 13]], [2027, 7, [17, 19]], [2027, 9, [14, 15, 16]],
  ]) for (const day of days) assert.equal(style(year, month, day), "is-calendar-holiday");
  assert.equal(style(2026, 9, 28), "");
  assert.equal(style(2028, 5, 5), "");
});
