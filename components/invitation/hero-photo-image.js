"use client";

import { useCallback, useState } from "react";
import { heroZoomOutImageStyle } from "../../lib/hero-photo-zoom-out.mjs";

function ZoomedOutPhoto({ zoomOut, style, src, ...props }) {
  const [ratio, setRatio] = useState(null);
  const measure = useCallback(image => {
    if (image?.naturalWidth > 0 && image?.naturalHeight > 0) {
      setRatio(image.naturalWidth / image.naturalHeight);
    }
  }, []);
  const originalStyle = heroZoomOutImageStyle(zoomOut, ratio);
  return <div style={{position:"absolute",inset:0,containerType:"size"}}>
    <img {...props} src={src} ref={measure} onLoad={event => measure(event.currentTarget)}
      style={{...style,...originalStyle}} />
  </div>;
}

export default function HeroPhotoImage({ zoomOut, style, src, ...props }) {
  // Existing zoom-in and explicit contain mode retain their exact markup/style.
  if (!(zoomOut?.zoom > 0 && zoomOut.zoom < 1) || style?.objectFit !== "cover") {
    return <img {...props} src={src} style={style} />;
  }
  return <ZoomedOutPhoto key={src} {...props} src={src} style={style} zoomOut={zoomOut} />;
}
