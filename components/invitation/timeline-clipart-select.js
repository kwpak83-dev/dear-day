import { normalizeTimelineClipart, TIMELINE_CLIPART_OPTIONS } from "../../lib/timeline-clipart";

export default function TimelineClipartSelect({ value, onChange, style }) {
  return <select value={normalizeTimelineClipart(value)} onChange={event => onChange(event.target.value)} style={style}>
    {TIMELINE_CLIPART_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </select>;
}
