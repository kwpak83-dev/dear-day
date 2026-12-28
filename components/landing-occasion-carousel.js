"use client";
import { useEffect, useState } from "react";
import LandingCoverMarquee from "./landing-cover-marquee";

import { selectLandingOccasionItems } from "../lib/landing-occasion-items.mjs";
export default function LandingOccasionCarousel() {
 const [items,setItems]=useState([]);
 useEffect(()=>{
  const controller=new AbortController();
  fetch("/api/templates/collection",{signal:controller.signal})
   .then(r=>{if(!r.ok)throw Error("collection unavailable");return r.json()})
   .then(({items:all=[]})=>{
    const selected=selectLandingOccasionItems(all);
    if(!controller.signal.aborted)setItems(selected);
   }).catch(()=>{});
  return()=>controller.abort();
 },[]);
 return <LandingCoverMarquee items={items} speed={100} swipe title="다양한 날을 위한 초대장" emptyText="행사별 초대장 표지를 불러오는 중이에요." ariaLabel="디어데이 행사별 초대장 표지"/>;
}
