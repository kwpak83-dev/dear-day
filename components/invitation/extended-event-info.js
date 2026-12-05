import { isExtendedEventInfoEnabled } from "../../lib/event-config";

export default function ExtendedEventInfo({ invitation, eventTypeConfig }) {
  if (!isExtendedEventInfoEnabled(invitation)) return null;
  const fields = eventTypeConfig?.fields || {};
  const details = fields.details;
  const externalLink = fields.external_link;
  const brandImage = fields.brand_image;
  const showDetails = details?.state && details.state !== "none" && String(invitation.details || "").trim();
  const showLink = externalLink?.state && externalLink.state !== "none" && String(invitation.externalLink || "").trim();
  const showImage = brandImage?.state && brandImage.state !== "none" && String(invitation.brandImageUrl || "").trim();
  if (!showDetails && !showLink && !showImage) return null;
  return <section className="dd-extended-event-info">
    {showImage && <img src={invitation.brandImageUrl} alt={brandImage?.label || "로고·대표이미지"} loading="lazy" fetchPriority="low" decoding="async" />}
    {showDetails && <div><p className="section-kicker">MORE INFO</p><h2 className="dd-extended-event-title">추가 정보 안내</h2><p className="dd-extended-event-copy">{invitation.details}</p></div>}
    {showLink && <a className="dd-extended-event-link" href={invitation.externalLink} target="_blank" rel="noopener noreferrer">자세히 보기 ↗</a>}
  </section>;
}
