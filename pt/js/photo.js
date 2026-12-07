/* photo.js — 사진 공용 유틸
 *  · 몸 기록 화면(member.js)과 체중·식단 AI 피드백 창(weight-ai.js)이 같은 구현을 함께 쓴다.
 *  · 압축은 util.js 의 compressImage() 를 그대로 쓴다(중복 구현 없음).
 */
import { esc } from "./util.js?v=174";

/** 기록(log)의 photos[kind] 를 항상 배열로 */
export function photoList(log, kind) {
  const p = log?.photos?.[kind];
  if (!p) return [];
  return Array.isArray(p) ? p.filter(Boolean) : [p];
}

/* 사진을 카메라로 찍을지 갤러리에서 고를지 선택하는 시트.
   다른 시트(회원 화면 업로드·AI 피드백 창) 위에도 겹쳐 뜨도록 별도 루트(#pick-root)를 쓴다. */
export function pickPhotoSource(title, onPick) {
  let root = document.getElementById("pick-root");
  if (!root) { root = document.createElement("div"); root.id = "pick-root"; document.body.appendChild(root); }
  const prevOverflow = document.body.style.overflow;
  root.innerHTML = `<div class="sheet-back pick-back"><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-grip"></div>
    <h3>${esc(title)}</h3>
    <p class="sub">사진을 어떻게 가져올까요?</p>
    <div class="pick-grid">
      <button type="button" class="pick-card" data-src="camera"><span class="em">📷</span><b>카메라로 찍기</b><span class="tiny">지금 바로 촬영</span></button>
      <button type="button" class="pick-card" data-src="gallery"><span class="em">🖼️</span><b>갤러리에서 고르기</b><span class="tiny">저장된 사진에서 선택</span></button>
    </div>
    <button type="button" class="btn block ghost mt10" data-pick-cancel>취소</button>
  </div></div>`;
  const back = root.querySelector(".sheet-back");
  const close = () => { root.innerHTML = ""; document.body.style.overflow = prevOverflow; };
  back.addEventListener("click", (e) => { if (e.target === back) close(); });
  root.querySelector("[data-pick-cancel]").onclick = close;
  root.querySelectorAll("[data-src]").forEach((b) => {
    b.onclick = () => { const src = b.dataset.src; close(); onPick(src); };
  });
  document.body.style.overflow = "hidden";
}
