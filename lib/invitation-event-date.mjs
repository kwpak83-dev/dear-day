// Gregorian dates from the 2026 and 2027 Korean almanacs. The 2027
// announcement also confirms the additions of May 1 and July 17 in 2026.
// https://www.kasa.go.kr/bbs/BBSMSTR_000000000010/view.do?nttId=B000000001860Pe2zT3
// https://www.kasa.go.kr/prog/plcyBrf/brief/kor/sub01_01_04/view.do?plcyBrfNo=431
const holidays = {
  2026: new Set([101, 216, 217, 218, 301, 302, 501, 505, 524, 525, 603, 606,
    717, 815, 817, 924, 925, 926, 1003, 1005, 1009, 1225]),
  2027: new Set([101, 206, 207, 208, 209, 301, 501, 503, 505, 513, 606,
    717, 719, 815, 816, 914, 915, 916, 1003, 1004, 1009, 1011, 1225, 1227]),
};

export const calendarWeekdays = ["일", "월", "화", "수", "목", "금", "토"];
const englishDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "long", day: "numeric", year: "numeric", weekday: "long",
});
const twoDigits = value => String(value).padStart(2, "0");

// Stored date and time strings describe the event's Korean wall clock.
// UTC is used only as a neutral calendar for date arithmetic and weekday labels.
export function invitationEventDate(dateValue, timeValue) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue ?? "")) return null;
  const date = new Date(dateValue + "T00:00:00Z");
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== dateValue) return null;
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const weekday = date.getUTCDay();
  const firstDay = (weekday - (day - 1) % 7 + 7) % 7;
  const endOfMonth = new Date(+date);
  endOfMonth.setUTCMonth(month, 0);
  const daysInMonth = endOfMonth.getUTCDate();
  const rawTime = timeValue || "";
  const parts = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(rawTime);
  const hour = parts ? Number(parts[1]) : 0;
  const minute = parts ? Number(parts[2]) : 0;
  const hour12 = hour % 12 || 12;
  return {
    year, month, day, firstDay, daysInMonth,
    koreanDate: `${year}년 ${month}월 ${day}일 ${calendarWeekdays[weekday]}요일`,
    englishDate: englishDate.format(date),
    koreanTime: parts ? `${hour < 12 ? "오전" : "오후"} ${hour12}시${minute ? ` ${minute}분` : ""}` : rawTime,
    englishTime: parts ? `${hour12}:${twoDigits(minute)} ${hour < 12 ? "AM" : "PM"}` : rawTime,
    targetDateTime: `${dateValue}T${twoDigits(hour)}:${twoDigits(minute)}:00+09:00`,
  };
}

export function calendarDayClass(weekday, { year, month, day, selected = false } = {}) {
  if (selected) return "is-event-day";
  if (weekday === 0 || holidays[year]?.has(month * 100 + day)) return "is-calendar-holiday";
  if (weekday === 6) return "is-calendar-saturday";
  return "";
}
