import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { heroZoomOutImageStyle } from "../lib/hero-photo-zoom-out.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

// Evaluate the exact CSS lengths against the dimensions of the size container.
function box(style, frameWidth, frameHeight) {
  const length = value => {
    const n = Number.parseFloat(value);
    return n / 100 * (value.endsWith("cqw") ? frameWidth : frameHeight);
  };
  const size = value => Math.max(...value.slice(4,-1).split(", ").map(length));
  const anchor = (value, frame) => {
    const [,percent,offset] = value.match(/^calc\(([-\d.]+)% \+ ([-\d.]+)px\)$/);
    return Number(percent) * frame / 100 + Number(offset);
  };
  const width = size(style.width), height = size(style.height);
  const [,x,y] = style.transform.match(/^translate\(([-\d.]+)%, ([-\d.]+)%\)$/);
  return {width,height,left:anchor(style.left,frameWidth)+Number(x)/100*width,top:anchor(style.top,frameHeight)+Number(y)/100*height};
}

test("zooming out reveals the cropped original portrait and landscape regions", () => {
  for (const [w,h,ratio] of [[240,160,1199/1312],[160,240,2],[200,200,1],[123.5,176.25,0.5]]) {
    const coverWidth = Math.max(w,h*ratio), coverHeight = Math.max(h,w/ratio);
    for (const zoom of [0.1,0.5,0.95,0.999]) {
      const image = box(heroZoomOutImageStyle({zoom},ratio),w,h);
      near(image.width,coverWidth*zoom);
      near(image.height,coverHeight*zoom);
      near(image.width/image.height,ratio);
      near(image.left,(w-image.width)/2);
      near(image.top,(h-image.height)/2);
      if (zoom === 0.1) assert.ok(image.left >= 0 && image.top >= 0);
    }
  }
});

test("focus, inverse slot origin, and auto-pan remain continuous with the old cover positioning", () => {
  const w=240,h=160,ratio=0.8;
  for (const settings of [
    {positionX:20,positionY:80,originX:20,originY:80},
    {positionX:20,positionY:80,originX:80,originY:20},
    {positionX:45,positionY:70,originX:30,originY:60,offsetX:-12,offsetY:7},
  ]) {
    const zoom=0.95;
    const image=box(heroZoomOutImageStyle({...settings,zoom},ratio),w,h);
    const coverW=Math.max(w,h*ratio),coverH=Math.max(h,w/ratio);
    near(image.left,(1-zoom)*settings.originX*w/100 + zoom*((w-coverW)*settings.positionX/100+(settings.offsetX??0)));
    near(image.top,(1-zoom)*settings.originY*h/100 + zoom*((h-coverH)*settings.positionY/100+(settings.offsetY??0)));
  }
});

test("no original-image sizing is applied at 1x and above or before image dimensions are known", () => {
  for (const zoom of [0,1,1.5,3,NaN]) assert.equal(heroZoomOutImageStyle({zoom},1.2),null);
  for (const ratio of [null,0,NaN,Infinity]) assert.equal(heroZoomOutImageStyle({zoom:0.5},ratio),null);
});

test("all HERO image entry points share the zoom-out component and preserve explicit contain mode", () => {
  const renderer=read("components/invitation/template-config-render.js");
  assert.ok(renderer.includes("heroImageZoomOut = {...heroImageZoomOut"));
  assert.ok(renderer.includes("<HeroPhotoImage src={assets["));
  for (const name of ["classic","modern","romantic"]) {
    const template=read("components/invitation/templates/"+name+"-template.js");
    assert.ok(template.includes("zoomOut={renderConfig.heroImageZoomOut}"));
  }
  assert.ok(read("components/landing-special-effects-demo.js").includes("zoomOut={heroRender.heroImageZoomOut}"));
  const photo=read("components/invitation/hero-photo-image.js");
  assert.ok(photo.includes('style?.objectFit !== "cover"'));
  assert.ok(photo.includes("naturalWidth / image.naturalHeight"));
  assert.ok(photo.includes('containerType:"size"'));
});
