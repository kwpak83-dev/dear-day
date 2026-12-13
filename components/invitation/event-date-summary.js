export default function EventDateSummary({ date, fallback, className }) {
  if (!date) return fallback ? <time className={className}>{fallback}</time> : null;
  return <time className={className} dateTime={date.targetDateTime}>
    <span className="dd-event-date-line" lang="ko">
      {date.koreanDate}{date.koreanTime && <>{" "}<span className="dd-event-date-clock">| {date.koreanTime}</span></>}
    </span>
    <span className="dd-event-date-line dd-event-date-english" lang="en">
      {date.englishDate}{date.englishTime && <>{" "}<span className="dd-event-date-clock">| {date.englishTime}</span></>}
    </span>
  </time>;
}
