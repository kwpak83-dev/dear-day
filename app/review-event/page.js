"use client";

import { useEffect, useState } from "react";
import { inquiryRequest } from "../../lib/inquiry-browser";
import { prepareInquiryPhoto } from "../../lib/prepare-inquiry-photo";

const endpoint = "/api/smartstore/reviews";
const statusLabel = {pending:"확인 대기",granted:"지급 완료",rejected:"반려"};
const date = value => value ? new Date(value).toLocaleDateString("ko-KR",{timeZone:"Asia/Seoul"}) : "—";

export default function ReviewEventPage() {
  const [data,setData] = useState(null);
  const [order,setOrder] = useState("");
  const [refreshOrder,setRefreshOrder] = useState("");
  const [message,setMessage] = useState("");
  const [login,setLogin] = useState(false);
  const [busy,setBusy] = useState(false);
  const [proof,setProof] = useState(null);

  async function load() {
    setData(await inquiryRequest(endpoint));
    setLogin(false);
  }
  useEffect(()=>{
    void load().catch(error=>{setLogin(error.status===401);setMessage(error.message);});
  },[]);
  async function run(work) {
    setBusy(true);
    setMessage("");
    try { await work(); }
    catch(error) {setLogin(error.status===401);setMessage(error.message);}
    finally {setBusy(false);}
  }
  function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const photo = new FormData(form).get("proof");
    return run(async()=>{
      const bytes = await prepareInquiryPhoto(photo);
      await inquiryRequest(endpoint+"?order="+encodeURIComponent(order),{
        method:"POST",body:bytes,
      });
      form.reset();
      setOrder("");
      setProof(null);
      setMessage("리뷰 신청을 접수했어요.");
      await load();
    });
  }

  return <main style={{maxWidth:760,margin:"auto",padding:24,color:"#59483a"}}>
    <h1>스마트스토어 리뷰 이벤트</h1>
    <p role="status">{message}</p>
    {login && <a href="/?login=required&returnUrl=%2Freview-event">로그인하고 참여 내역 확인</a>}
    {data && <>
      {data.open ? <section>
        <p>{data.settings.starts_on} ~ {data.settings.ends_on} (한국시간) · 이용권 {data.settings.reward_quantity}개</p>
        <p>구매확정 후 해당 이용권으로 초대장을 발행하고 작성하신 리뷰를 제출해 주세요. 리뷰의 별점이나 내용의 긍정 여부는 심사 조건에 포함되지 않아요.</p>
        <p>증빙에는 다른 사람의 사진, 전화번호, 주소 등 불필요한 개인정보가 보이지 않도록 가려 주세요.</p>
        <form onSubmit={submit}>
          <label>신청할 구매 내역 <select required value={order} onChange={event=>setOrder(event.target.value)}>
            <option value="">구매 내역 선택</option>
            {data.options.map(item=><option key={item.product_order_id} value={item.product_order_id}>
              {date(item.paid_at)} · {item.snapshot.name} · {item.product_order_id}
            </option>)}
          </select></label>
          {!data.options.length && <p>현재 신청할 수 있는 구매 내역이 없어요.</p>}
          <p><label>리뷰 캡처 이미지 <input name="proof" type="file" required accept="image/jpeg,image/png,image/webp" /></label></p>
          <button type="submit" disabled={busy||!order}>{busy?"처리 중…":"신청하기"}</button>
        </form>
        {data.orders.length>0 && <p>
          <label>구매확정 상태 재확인 <select value={refreshOrder} onChange={event=>setRefreshOrder(event.target.value)}>
            <option value="">구매 내역 선택</option>
            {data.orders.map(item=><option key={item.product_order_id} value={item.product_order_id}>
              {date(item.paid_at)} · {item.snapshot.name} · {item.product_order_id}
            </option>)}
          </select></label>{" "}
          <button type="button" disabled={busy||!refreshOrder} onClick={()=>run(async()=>{
            await inquiryRequest(endpoint+"?refresh&order="+encodeURIComponent(refreshOrder),{method:"POST"});
            await load();
            setMessage("구매 상태를 다시 확인했어요.");
          })}>상태 확인</button>
        </p>}
      </section> : <p>현재 신규 신청을 받지 않아요.</p>}

      <section>
        <h2>내 신청 내역</h2>
        {data.applications.length===0 && <p>신청 내역이 없어요.</p>}
        <ul>{data.applications.map(item=>{
          const current = item.evidence.find(image=>image.id===item.evidence_key && !image.deleted_at);
          return <li key={item.id} style={{marginBlock:12}}>
            {date(item.submitted_at)} · {item.order.snapshot.name} · {item.product_order_id} · {item.revoked_at?"지급 후 회수":statusLabel[item.status]}
            {item.status==="granted" && <> · 이용권 {item.reward_quantity}개 · 만료 {date(item.reward?.expires_at)}</>}
            {item.rejection_reason && <div>반려 사유 {item.rejection_reason}</div>}
            {current && <button type="button" disabled={busy} onClick={()=>run(async()=>{
              const result = await inquiryRequest(endpoint+"?evidence="+current.id);
              setProof({id:current.id,url:result.url});
            })}>증빙 보기</button>}
            {proof?.id===current?.id && proof && <p><img src={proof.url} alt="제출한 리뷰 증빙" style={{maxWidth:"100%"}} /></p>}
          </li>;
        })}</ul>
      </section>
    </>}
  </main>;
}
