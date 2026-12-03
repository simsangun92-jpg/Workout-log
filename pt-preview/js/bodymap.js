/* bodymap.js — 회원 통증 부위 도식(앞면·뒷면)
 *  · 사람 모양 SVG 위에서 아픈 부위를 터치로 켜고 끈다.
 *  · 좌·우는 회원 신체 기준(정면 그림에서는 회원 왼쪽이 화면 오른쪽).
 *  · 통증이 없으면 그림 없이 "특이 통증 없음"으로만 보여 준다.
 */

export const PAIN_PARTS = [
  ["neck", "목·경추"],
  ["shoulder_l", "어깨(좌)"], ["shoulder_r", "어깨(우)"],
  ["chest", "가슴"],
  ["upper_back", "등·흉추"],
  ["low_back", "허리·요추"],
  ["abdomen", "복부"],
  ["pelvis", "골반·고관절"],
  ["glute_l", "엉덩이(좌)"], ["glute_r", "엉덩이(우)"],
  ["elbow_l", "팔꿈치(좌)"], ["elbow_r", "팔꿈치(우)"],
  ["wrist_l", "손목·손(좌)"], ["wrist_r", "손목·손(우)"],
  ["thigh_l", "허벅지 앞(좌)"], ["thigh_r", "허벅지 앞(우)"],
  ["ham_l", "햄스트링(좌)"], ["ham_r", "햄스트링(우)"],
  ["knee_l", "무릎(좌)"], ["knee_r", "무릎(우)"],
  ["shin_l", "정강이(좌)"], ["shin_r", "정강이(우)"],
  ["calf_l", "종아리(좌)"], ["calf_r", "종아리(우)"],
  ["ankle_l", "발목·발(좌)"], ["ankle_r", "발목·발(우)"]
];

const LABEL = Object.fromEntries(PAIN_PARTS);
const ORDER = PAIN_PARTS.map(([id]) => id);

export function painLabel(id) { return LABEL[id] || id; }

/* 카탈로그 순서로 정렬한 부위 이름 */
export function painLabels(ids = []) {
  const set = new Set(ids);
  return ORDER.filter((id) => set.has(id)).map((id) => LABEL[id]);
}

/* ---------------- 그림 ---------------- */
const SIL = `
<ellipse class="pm-sil" cx="60" cy="16.5" rx="12" ry="14"/>
<path class="pm-sil" d="M54 27h12v8H54z"/>
<path class="pm-sil" d="M40 44C41 37 48 33 54 32h12c6 1 13 5 14 12 1 8-1 14-2 22s-2 16-3 24c-1 10-1 20-1 28v8c0 4-6 6-14 6s-14-2-14-6v-8c0-8 0-18-1-28-1-8-2-16-3-24-1-8-3-14-2-22Z"/>
<path class="pm-limb" d="M42 46 37 82 33 114" stroke-width="9"/>
<path class="pm-limb" d="M78 46 83 82 87 114" stroke-width="9"/>
<circle class="pm-sil" cx="32.5" cy="119" r="4.6"/>
<circle class="pm-sil" cx="87.5" cy="119" r="4.6"/>
<path class="pm-limb" d="M52.5 126 51.5 172" stroke-width="13"/>
<path class="pm-limb" d="M67.5 126 68.5 172" stroke-width="13"/>
<path class="pm-limb" d="M51 172 50 208" stroke-width="10"/>
<path class="pm-limb" d="M69 172 70 208" stroke-width="10"/>
<ellipse class="pm-sil" cx="48.5" cy="212" rx="7.6" ry="4.6"/>
<ellipse class="pm-sil" cx="71.5" cy="212" rx="7.6" ry="4.6"/>`;

function reg(id, html) {
  return `<g class="pm-reg" data-part="${id}">${html}</g>`;
}
const f = (h) => `<g class="pm-f">${h}</g>`;
const l = (h) => `<g class="pm-l">${h}</g>`;

const FRONT = [
  reg("neck", f('<rect x="53.5" y="29" width="13" height="8" rx="3.5"/>')),
  reg("shoulder_l", f('<ellipse cx="74" cy="45.5" rx="7.6" ry="6.6"/>')),
  reg("shoulder_r", f('<ellipse cx="46" cy="45.5" rx="7.6" ry="6.6"/>')),
  reg("chest", f('<rect x="48" y="48" width="24" height="21" rx="6"/>')),
  reg("abdomen", f('<rect x="49" y="70" width="22" height="21" rx="6"/>')),
  reg("pelvis", f('<rect x="47" y="94" width="26" height="22" rx="7"/>')),
  reg("elbow_l", f('<circle cx="83.5" cy="82" r="5.2"/>')),
  reg("elbow_r", f('<circle cx="36.5" cy="82" r="5.2"/>')),
  reg("wrist_l", f('<circle cx="87.5" cy="116" r="5.2"/>')),
  reg("wrist_r", f('<circle cx="32.5" cy="116" r="5.2"/>')),
  reg("thigh_l", l('<line x1="67.5" y1="130" x2="68.5" y2="166" stroke-width="11"/>')),
  reg("thigh_r", l('<line x1="52.5" y1="130" x2="51.5" y2="166" stroke-width="11"/>')),
  reg("knee_l", f('<circle cx="68.5" cy="172" r="6.4"/>')),
  reg("knee_r", f('<circle cx="51.5" cy="172" r="6.4"/>')),
  reg("shin_l", l('<line x1="69" y1="178" x2="69.5" y2="206" stroke-width="8.5"/>')),
  reg("shin_r", l('<line x1="51" y1="178" x2="50.5" y2="206" stroke-width="8.5"/>')),
  reg("ankle_l", f('<ellipse cx="71.5" cy="212" rx="7.8" ry="4.6"/>')),
  reg("ankle_r", f('<ellipse cx="48.5" cy="212" rx="7.8" ry="4.6"/>'))
].join("");

const NECK_B = reg("neck", f('<rect x="53.5" y="29" width="13" height="8" rx="3.5"/>'));

const BACK = [
  NECK_B,
  reg("shoulder_l", f('<ellipse cx="46" cy="45.5" rx="7.6" ry="6.6"/>')),
  reg("shoulder_r", f('<ellipse cx="74" cy="45.5" rx="7.6" ry="6.6"/>')),
  reg("upper_back", f('<rect x="48" y="48" width="24" height="24" rx="6"/>')),
  reg("low_back", f('<rect x="49" y="74" width="22" height="19" rx="6"/>')),
  reg("glute_l", f('<ellipse cx="54" cy="112" rx="9" ry="8.4"/>')),
  reg("glute_r", f('<ellipse cx="66" cy="112" rx="9" ry="8.4"/>')),
  reg("elbow_l", f('<circle cx="36.5" cy="82" r="5.2"/>')),
  reg("elbow_r", f('<circle cx="83.5" cy="82" r="5.2"/>')),
  reg("wrist_l", f('<circle cx="32.5" cy="116" r="5.2"/>')),
  reg("wrist_r", f('<circle cx="87.5" cy="116" r="5.2"/>')),
  reg("ham_l", l('<line x1="52.5" y1="132" x2="51.5" y2="166" stroke-width="11"/>')),
  reg("ham_r", l('<line x1="67.5" y1="132" x2="68.5" y2="166" stroke-width="11"/>')),
  reg("knee_l", f('<circle cx="51.5" cy="172" r="6.4"/>')),
  reg("knee_r", f('<circle cx="68.5" cy="172" r="6.4"/>')),
  reg("calf_l", l('<line x1="51" y1="178" x2="50.5" y2="206" stroke-width="8.5"/>')),
  reg("calf_r", l('<line x1="69" y1="178" x2="69.5" y2="206" stroke-width="8.5"/>')),
  reg("ankle_l", f('<ellipse cx="48.5" cy="212" rx="7.8" ry="4.6"/>')),
  reg("ankle_r", f('<ellipse cx="71.5" cy="212" rx="7.8" ry="4.6"/>'))
].join("");

function figure(view, selected) {
  const sel = new Set(selected || []);
  const regions = view === "back" ? BACK : FRONT;
  // 선택된 부위는 .on 클래스를 붙여 색을 준다
  const withOn = regions.replace(/<g class="pm-reg" data-part="([^"]+)">/g, (all, id) =>
    sel.has(id) ? `<g class="pm-reg on" data-part="${id}">` : all
  );
  return `<svg viewBox="0 0 120 226" role="img" aria-label="${view === "back" ? "뒷면" : "정면"} 인체 도식">
    <g class="pm-body">${SIL}</g>
    <g class="pm-zone">${withOn}</g>
  </svg>`;
}

/* selected: 부위 id 배열, opts.compact = 요약용(작게, 선택된 부위만 보이게), opts.caption = 정면/뒷면 글자 */
export function bodyMapHTML(selected = [], opts = {}) {
  const compact = !!opts.compact;
  return `<div class="pm-wrap${compact ? " compact" : ""}">
    <div class="pm-col">
      <div class="pm-fig">${figure("front", selected)}</div>
      ${compact ? "" : '<div class="pm-cap">정면</div>'}
    </div>
    <div class="pm-col">
      <div class="pm-fig">${figure("back", selected)}</div>
      ${compact ? "" : '<div class="pm-cap">뒷면</div>'}
    </div>
  </div>`;
}
