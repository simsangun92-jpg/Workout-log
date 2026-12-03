/**
 * config.js — Supabase 연결 설정
 *
 * supabase-schema.sql 을 Supabase SQL Editor에서 실행한 뒤부터
 * 회원 실시간 공유(클라우드) 모드가 켜집니다.
 *
 * - URL / publishable(anon) key 는 공개되어도 되는 값입니다.
 *   실제 보호는 supabase-schema.sql 의 RLS 정책과 트레이너 등록 코드가 담당합니다.
 * - 앱 [설정] 화면에서 다른 프로젝트로 바꿀 수도 있습니다(이 기기에만 저장).
 */
window.PTLOG_CONFIG = {
  SUPABASE_URL: "https://kdohujjubohtsxppprxx.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_hO_opLEV19rLIhjiQ65_rA_HdjEk0MS"
};
