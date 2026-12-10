/* BrainDeck Evolution Dashboard — Verified Ground-Truth Dataset (2026-10-19 ~ 2026-12-10).
 * Every figure below is directly measured from git history, DEVELOPMENT_HISTORY_MASTER.md,
 * V2_RELEASE_MANIFEST.json, run_v2_mutation_suite.py, and live CI/OTA checks. Zero fabricated values.
 */
(function (root) {
  "use strict";

  const META = Object.freeze({
    project: "BrainDeck",
    subtitle: "FSRS-6 · Rust/WASM · 3-Mode 집중 암기 플랫폼 개발 연대기",
    periodStart: "2026-10-19",
    periodEnd: "2026-12-10",
    elapsedDays: 53,
    activeDevDays: 25,
    totalCommits: 124,
    firstCommit: "d5c3eb9",
    latestCommit: "27bfab1",
    liveVersion: "v2.8.0 (b230)",
    liveOtaFiles: 44,
    liveOtaSizeMb: 9.02,
    ciRunId: "48496849993",
    ciStatus: "PASS",
    collectedAt: "2026-12-10 19:37 KST",
  });

  const KPI_SUMMARY = Object.freeze([
    { id: "commits", label: "누적 커밋", value: 124, unit: "commits", note: "53일간 25개 개발일 · d5c3eb9 → 27bfab1" },
    { id: "score", label: "4대 모델 최종 감사", value: 94.4, unit: "/ 100점", note: "Round 1 (30.5점) 대비 +63.9점 상승" },
    { id: "loc", label: "검증된 코드베이스", value: 117711, unit: "LOC", note: "Python·Kotlin·V2 JS·Rust 총 239개 파일" },
    { id: "tests", label: "자동 검증 & 변이 게이트", value: 562, unit: "tests", note: "Py 437 · Kt 98 · Rs 27 · 변이 15/15 (100%)" },
  ]);

  const COMMIT_TIMELINE = Object.freeze([
    { date: "2026-10-19", count: 5, era: "foundation", label: "Phase 1 시작 · FSRS-5·OCR·macOS/Android 초기 구축" },
    { date: "2026-10-20", count: 7, era: "foundation", label: "K-12 교과·적응형 퀴즈·D-Day 플래너" },
    { date: "2026-10-22", count: 5, era: "foundation", label: "4색 숙련도 바·엔터프라이즈 운영 표준" },
    { date: "2026-10-23", count: 3, era: "core", label: "보안 하드닝·학습 금고 CRUD" },
    { date: "2026-10-24", count: 2, era: "core", label: "520 Golden Vectors · CRDT G-Set" },
    { date: "2026-10-25", count: 4, era: "core", label: "God File 분해·멀티테넌트 격리·RSA/HMAC" },
    { date: "2026-10-26", count: 4, era: "content", label: "v1.0.0 18종 급수별 어휘 완전 분리" },
    { date: "2026-10-27", count: 9, era: "content", label: "Phase 6 Opus v11.0 4대 모델 냉혹 감사 집중 개편" },
    { date: "2026-10-28", count: 7, era: "core", label: "Rust Core + WASM(192KB) 통합 착수" },
    { date: "2026-10-29", count: 8, era: "content", label: "한자 1,728자 Unihan 정본·가족 페르소나 패리티" },
    { date: "2026-11-01", count: 5, era: "security", label: "Phase 8 전수 IP·저작권 리메디에이션 & 58커밋 스크럽" },
    { date: "2026-11-08", count: 2, era: "security", label: "Local-First 무구독·PIPA 프라이버시 하드닝" },
    { date: "2026-11-09", count: 2, era: "ux", label: "Zero-Scroll 학습 아레나·지연 코퍼스 로딩" },
    { date: "2026-11-10", count: 1, era: "ux", label: "3-런타임 커리큘럼 패리티 완결" },
    { date: "2026-11-11", count: 4, era: "security", label: "IDOR·CSRF·압축폭탄 방어 하드닝" },
    { date: "2026-11-12", count: 2, era: "ux", label: "오프라인 bdshare1 공유 & PdfBox OCR" },
    { date: "2026-11-17", count: 3, era: "security", label: "CSP style-src 'self' · 한자 필기장 패리티 · CI" },
    { date: "2026-11-19", count: 1, era: "security", label: "문서·버전 SSOT 동기화" },
    { date: "2026-11-28", count: 6, era: "v2", label: "V2 리빌드 착수 · Rust FSRS-6 21-가중치·섀도 마이그레이션" },
    { date: "2026-11-29", count: 6, era: "v2", label: "V2 3-Mode 셸·보호자 게이트·프린트 스튜디오·WASM 단일 코어" },
    { date: "2026-12-02", count: 12, era: "v2", label: "V2.0 정식 컷오버 · 자동 OTA(ECDSA P-256) · 12종 변이 게이트" },
    { date: "2026-12-04", count: 3, era: "v2", label: "V2 OTA 서명 핀 고정 · 100dvh 무스크롤 락" },
    { date: "2026-12-06", count: 7, era: "v2", label: "18,338장 정답 정제 · 오프라인 licenses.html · V2.4.6" },
    { date: "2026-12-09", count: 14, era: "v2", label: "Sprint 1~3 · SRS-6 덱별 독립 스케줄러 · Dual-Clock V2.8.0 (b230)" },
    { date: "2026-12-10", count: 2, era: "quality", label: "Linux 360×640 패치 · Fail-Closed tsc · M13~M15 변이 · AGENTS.md" },
  ]);

  const AUDIT_ROUNDS = Object.freeze([
    {
      round: "Round 1",
      label: "초기 냉혹 진단",
      total: 30.5,
      axes: { content: 8.5, ui: 9.0, engine: 6.9, ecosystem: 3.9, qa: 2.3 },
    },
    {
      round: "Round 2",
      label: "Opus 1차 개편",
      total: 82.7,
      axes: { content: 23.3, ui: 21.6, engine: 17.5, ecosystem: 12.6, qa: 7.8 },
    },
    {
      round: "Round 3",
      label: "어휘·획수 정밀 감사",
      total: 88.9,
      axes: { content: 25.6, ui: 22.8, engine: 18.4, ecosystem: 13.6, qa: 8.6 },
    },
    {
      round: "Round 4",
      label: "최종 상용 SHIP",
      total: 94.4,
      axes: { content: 28.4, ui: 23.4, engine: 18.9, ecosystem: 14.4, qa: 9.4 },
    },
  ]);

  const AUDIT_AXES = Object.freeze([
    { key: "content", label: "덱 콘텐츠 무결성·깊이", max: 30 },
    { key: "ui", label: "전체 폼·UI/UX·폴드7", max: 25 },
    { key: "engine", label: "학습 엔진·SRS·출제", max: 20 },
    { key: "ecosystem", label: "Anki 도구성·생태계", max: 15 },
    { key: "qa", label: "데이터 QA·자동 검증", max: 10 },
  ]);

  const AUDIT_MODELS_FINAL = Object.freeze([
    { name: "DeepSeek-v4.1", score: 96.0, note: "원점수 100점 환산" },
    { name: "Gemini 4 Argon", score: 95.0, note: "전 5축 95% 이상" },
    { name: "xAI Grok 4.7", score: 94.5, note: "릴리즈 감사 SHIP" },
    { name: "Claude Opus 5.5", score: 92.0, note: "가장 엄격한 기준선 PASS" },
  ]);

  const PHASES = Object.freeze([
    {
      id: "P1",
      phase: "Phase 1",
      version: "v1.0 ~ v5.7",
      period: "2026-10-19 ~ 10-20",
      category: "engine",
      title: "FSRS-5 기반 엔진 & K-12·OCR·멀티플랫폼 출범",
      summary: "기존 SM-2 플래시카드의 Ease Hell을 극복하는 FSRS-5 19-가중치 도메인 코어와 사진/PDF 자동 덱 빌더, macOS·Android 앱의 첫 뼈대를 구축.",
      highlights: [
        "FSRS-5 19-가중치 코어(Python·Kotlin·JS) 및 복습 폭탄 평탄화(Backlog Decompressor)",
        "AI 능동 인출 채점기 · 소크라테스 힌트 · Leech 원자 분할기 도입",
        "macOS Vision/PDFKit & Android ML Kit Korean OCR 기반 사진·PDF 1-Click 덱 생성",
        "2022 개정 교육과정 9대 컬렉션 및 3대 엔진 동시 학습 진도 초기화",
      ],
      metrics: ["첫 커밋 d5c3eb9", "230+ 초기 테스트"],
    },
    {
      id: "P2",
      phase: "Phase 2",
      version: "v5.8 ~ v6.1.2",
      period: "2026-10-20 ~ 10-22",
      category: "ux",
      title: "대용량 1,000+ 마스터리 & D-Day 학습 플래너",
      summary: "시험일(D-Day) 역산 일일 새 카드 할당량 제어와 4색 숙련도 바(Lv.1~Lv.4)를 도입해 대용량 덱의 학습 진도를 한눈에 추적.",
      highlights: [
        "18종 대용량 덱 확장 및 D-Day 역산 일일 할당량 플래너(AnkiStudyPlannerEngine)",
        "응답 시간(Latency) · 연속 정답 스트릭 기반 C4 유창성/혼동 자동 보정",
        "최소 정보 원칙(MIP) 노이즈 필터링 및 4색 숙련도 바·전체 카드 탐색기",
      ],
      metrics: ["18종 대용량 덱", "4단계 숙련도 시각화"],
    },
    {
      id: "P3",
      phase: "Phase 3",
      version: "v7.0 ~ v8.0",
      period: "2026-10-22 ~ 10-23",
      category: "security",
      title: "엔터프라이즈 안정화 · 학습 금고 · 보안 하드닝",
      summary: "Room DB v3 안전 마이그레이션, localStorage 손상 자동 복구, .braindeck.json 학습 금고 백업/복원 및 SEC-01~04 보안 가드를 확립.",
      highlights: [
        "S1~S5 운영 표준 및 BD-Q01~Q16 품질 패치로 실사용 크래시 제로화",
        "카드 직접 CRUD 및 .braindeck.json 무손실 백업/복원",
        "XSS/CSP 방어 및 카메라 임시 파일 즉시 삭제(SEC-01~04)",
      ],
      metrics: ["BD-Q01~Q16 완결", "17개 컬렉션 오염 제거"],
    },
    {
      id: "P4",
      phase: "Phase 4",
      version: "v8.1 ~ v10.0",
      period: "2026-10-24 ~ 10-25",
      category: "engine",
      title: "520 Golden Vectors · CRDT · 모듈 분해 & 암호 무결성",
      summary: "Python·Web·Android 3개 런타임의 100% 수학적 동치(520 벡터)를 달성하고, God File 5종을 Strangler 패턴으로 분해.",
      highlights: [
        "3-Runtime Golden Vectors 520/520 통과 + CRDT G-Set 델타 동기화",
        "God File 5종 35%+ 감축, AES-256-GCM 외부 KEK 볼트, RSA-2048/HMAC-SHA256 서명",
        "12개 테이블 멀티테넌트 격리(user_id) 및 FSRS-5 L-BFGS-B 개인화 최적화기",
      ],
      metrics: ["520/520 골든 벡터", "품사 오분류 83건 교정"],
    },
    {
      id: "P5",
      phase: "Phase 5",
      version: "v1.0.0",
      period: "2026-10-26",
      category: "content",
      title: "정식 출시 v1.0.0 · 18종 급수·수준별 완전 분리",
      summary: "실제 베타 테스터 피드백을 반영해 한자 8급~3급·1800자·사자성어 606개, 영어 5단계, 일본어 JLPT N5~N3의 어휘 중복을 완전히 분리.",
      highlights: [
        "한자 8급(50자)~3급·중고교 1800자·사자성어 606개 급수 간 중복 0건 분리",
        "사자성어 4지선다 1~2글자 혼입 차단 형태소 필터링",
        "영어 5단계(초3·4~토익) · 일본어 JLPT N5~N3 수준별 분리",
      ],
      metrics: ["18종 브레인팩 분리", "사자성어 606개 정제"],
    },
    {
      id: "P6",
      phase: "Phase 6",
      version: "Opus v11.0",
      period: "2026-10-27",
      category: "content",
      title: "4대 프론티어 모델 냉혹 감사 · 30.5점 → 94.4점 대도약",
      summary: "상용 제품과 Anki 24.x 기준으로 4라운드 연속 냉혹 감사를 수행해 19,532문항 전수 정제·폴드7 32조합 가변 레이아웃·Anki .apkg/.colpkg 완전 호환을 달성.",
      highlights: [
        "초등 국어 받아쓰기 vs 맞춤법 중복 1,057건 → 0건, IT 질문==정답 105건 → 0건",
        "영어 2,981 표제어 CMUdict IPA + 100% 고유 예문(재사용 1), 한자 뜻풀이 플레이스홀더 647건 → 0건",
        "갤럭시 Z 폴드7 WindowInfoTracker/힌지 각도 + 32조합 가변 해상도(320dp~900dp)",
        "듀얼 트랙 학습(안키 집중 vs 4지선다 + 타이핑) · .apkg/.colpkg zstd · APK 22.8MB → 18.0MB",
      ],
      metrics: ["94.4 / 100점 SHIP", "19,532문항 G1~G5 통과"],
    },
    {
      id: "P7",
      phase: "Phase 7",
      version: "v1.1.0 (b108)",
      period: "2026-10-28 ~ 10-29",
      category: "engine",
      title: "Rust Core / WASM 192KB 통합 & 한자 1,728자 사전 · 가족 패리티",
      summary: "외부 크레이트 0건의 단일 Rust Core를 네이티브 라이브러리와 192KB WebAssembly로 동시 컴파일하고, 한자 코칭 사전을 106자에서 1,728자로 확장.",
      highlights: [
        "Rust Core(braindeck-core) + 192KB WASM 단일 엔진 (외부 크레이트 0건)",
        "Unihan SHA-256 고정 1,728자 조자·부수·총획 사전(활성 코퍼스 1,292/1,292자 100% 적중)",
        "Android 가족 1-Tap 집중 바(첫째/둘째/중고등/성인) · 10칸 별 도장 · 코칭 배너 패리티",
        "실브라우저 매뉴얼 전 챕터 Live Walkthrough E2E로 런타임 결함 4건 포착·완결",
      ],
      metrics: ["WASM 192 KB", "한자 1,728자 100% 적중"],
    },
    {
      id: "P8",
      phase: "Phase 8",
      version: "v1.1.0 (b109)",
      period: "2026-11-01",
      category: "security",
      title: "전수 IP·상표권·저작권 클린룸 & 공개 Git 58커밋 영구 스크럽",
      summary: "com.braindeck.app 상표권 전환, 18,054문항 저작권 전수 감사(1957년 이전 작고 20인 화이트리스트), 이중 키 OTA Anti-Rollback 및 공개 히스토리 영구 정화.",
      highlights: [
        "18,054문항 비만료 현대문학 원문 인용 0건화 및 3-플랫폼 비제휴 면책 고지",
        "OTA RSA-2048 v2 키 롤오버 & Anti-Rollback 3중 Fail-Closed 차단",
        "THIRD_PARTY_NOTICES 388행 전문 4종 사본 동일 SHA-256 동기화",
        "58개 공개 커밋(2,184 객체) PII·내부 문서·현대문학 블롭 영구 스크럽 완료",
      ],
      metrics: ["18,054문항 저작권 0건", "Track L 3-Family PASS"],
    },
    {
      id: "P9",
      phase: "Phase 9",
      version: "v10.1 ~ v10.5",
      period: "2026-11-08 ~ 11-19",
      category: "security",
      title: "Local-First 무구독 개편 · CSP 엄격화 · 한자 필기장 패리티",
      summary: "PIPA 프라이버시·IDOR/CSRF/압축폭탄 방어, 8.6MB 비차단 지연 코퍼스, CSP style-src 'self'(인라인 style 342건 제거) 및 GitHub Actions CI 자동화 확립.",
      highlights: [
        "IDOR 403 · CSRF Sec-Fetch-Site · zlib 25MB 압축폭탄 방어 · 주니어 클라우드 TTS 차단",
        "인라인 <style> 및 342개 style= 속성 완전 분리 → CSP style-src 'self' 달성",
        "한자 필기장 Canvas DPR 스케일링 ↔ Android Compose 1:1 패리티",
        "GitHub Actions CI(pytest + cargo --locked + Gradle APK) 파이프라인 구축",
      ],
      metrics: ["인라인 style 342 → 0", "Zero-Scroll 아레나"],
    },
    {
      id: "P10",
      phase: "Phase 10",
      version: "v2.0.0 ~ v2.7.1 (b202~b229)",
      period: "2026-11-28 ~ 12-09",
      category: "ux",
      title: "V2 3-Mode 집중 암기 셸 · ECDSA 자동 OTA · SRS-6 덱별 스케줄러",
      summary: "어린이/중고등/프로 3-Mode 순수 MVVM 셸(<=450 LOC)로 전면 리빌드하고, FSRS-6 21-가중치·ECDSA P-256 무중단 OTA·덱별 독립 SRS-6 스케줄러를 완성.",
      highlights: [
        "3-Mode 셸(Kids 보호자 게이트 / Student / Pro) + 8개 뷰포트 100dvh 무스크롤 락",
        "ECDSA P-256 핀 고정 Android WebView 자동 OTA(min_native_shell_code: 212) + Web SW",
        "Sprint 1~3: 이미지 가림막(Image Occlusion) · IndexedDB v2 원자 저장 · CRDT · Opus 5.5 UX 감사",
        "SRS-6 덱별 독립 옵션·3색 실시간 큐 바·학습 스텝[1m,10m]·1스텝 Undo·±5% Fuzzing·Leech 보류",
      ],
      metrics: ["18,338장 정답 정제", "41→44개 파일 ECDSA OTA"],
    },
    {
      id: "P11",
      phase: "Phase 11",
      version: "v2.8.0 (b230)",
      period: "2026-12-09 ~ 12-10",
      category: "quality",
      title: "Dual-Clock 격리 · Fail-Closed tsc · 15/15 변이 테스트 & AGENTS.md",
      summary: "Wall Clock과 Monotonic Clock을 엄격 분리하고, C1~C6 JS 구조 계약·CI Fail-Closed tsc(0에러)·M13~M15 신규 도메인 변이 게이트까지 완결.",
      highlights: [
        "Dual-Clock 격리(INV-1), Partitioned Workload 배지(INV-5), 사라지지 않는 10칸 도장판(INV-6)",
        "Sparse Deck Overrides(v2→v3 오염 기본값 무손실 제거) 및 360×640 Linux CI 뷰포트 보정",
        "types/v2-globals.d.ts 신설 → tsc --noEmit 24에러→0에러 및 CI BD_REQUIRE_TSC=1 강제",
        "변이 테스트 M1~M12 → M1~M15(srs_scheduler·study_policy·day_outcome) 확장 & 테스트 공백 2건 실전 보완",
      ],
      metrics: ["CI 48496849993 PASS", "변이 15/15 (100% Kill)"],
    },
  ]);

  const TECH_STACK = Object.freeze([
    { layer: "Python 도메인·어댑터·서버", files: 67, loc: 41325, detail: "Clean/Hexagonal · SQLite WAL · .apkg/.colpkg · OCR 인제스터" },
    { layer: "Android Kotlin (:domain + :app)", files: 71, loc: 30133, detail: "Compose M3 · Room · ML Kit OCR · ECDSA OTA · 98 @Test" },
    { layer: "Python 자동 테스트 스위트", files: 56, loc: 29635, detail: "437 def test_ · ATDD/BDD/DDT · Playwright Chromium E2E" },
    { layer: "Web V2 3-Mode MVVM 셸 (JS)", files: 35, loc: 10912, detail: "전 파일 <=450 LOC · C1~C6 · W1~W8 · BD_REQUIRE_TSC=1" },
    { layer: "Rust Core / WebAssembly", files: 10, loc: 5706, detail: "외부 크레이트 0건 · FSRS-6 21-weight · 192KB WASM · 27 #[test]" },
  ]);

  const CONTENT_QA_PROOF = Object.freeze([
    { item: "초등 국어 받아쓰기 ↔ 맞춤법 중복", before: "1,057건", after: "0건", status: "cleared" },
    { item: "IT 자격증 질문==정답 오염", before: "105건", after: "0건", status: "cleared" },
    { item: "한자 뜻풀이 플레이스홀더", before: "647건", after: "0건", status: "cleared" },
    { item: "비만료 현대문학 원문 직접 인용", before: "37 블롭", after: "0건 (20인 공유저작물)", status: "cleared" },
    { item: "인라인 HTML style= (CSP 방해)", before: "342건", after: "0건 (style-src 'self')", status: "cleared" },
    { item: "한자 조자·부수·총획 코칭 사전", before: "106자", after: "1,728자 (100% 적중)", status: "upgraded" },
    { item: "V2.8 tsc 타입 게이트 에러", before: "24건 (CI 미실행)", after: "0건 (BD_REQUIRE_TSC=1)", status: "cleared" },
    { item: "변이 테스트(Mutation Gate)", before: "12/12 (V2.0)", after: "15/15 (V2.8 핵심 포함)", status: "upgraded" },
  ]);

  const MUTANTS = Object.freeze([
    { id: "M1", group: "core", file: "rust-core/src/fsrs.rs", desc: "FSRS 난이도 상한 클램프 우회", runner: "cargo", status: "killed" },
    { id: "M2", group: "core", file: "rust-core/src/migration.rs", desc: "FSRS-5→6 가중치 append 대신 prepend", runner: "cargo", status: "killed" },
    { id: "M3", group: "core", file: "rust-core/src/migration.rs", desc: "저널 체크섬 검증 우회", runner: "cargo", status: "killed" },
    { id: "M4", group: "v2", file: "v2/domain/mini_session_fsm.js", desc: "미니세션 완료 경계 >= 를 > 로 반전", runner: "pytest", status: "killed" },
    { id: "M5", group: "v2", file: "v2/domain/parental_gate.js", desc: "보호자 게이트 60초 잠금 0초화", runner: "pytest", status: "killed" },
    { id: "M6", group: "v2", file: "v2/domain/route_guard.js", desc: "어린이 모드 외부 진입 격리 제거", runner: "pytest", status: "killed" },
    { id: "M7", group: "v2", file: "v2/domain/print_table_parser.js", desc: "CSV RFC-4180 인용 구분자 처리 제거", runner: "pytest", status: "killed" },
    { id: "M8", group: "v2", file: "v2/domain/image_occlusion.js", desc: "이미지 가림막 경계 초과 가드 제거", runner: "pytest", status: "killed" },
    { id: "M9", group: "security", file: "domain/ota_pack_verifier.py", desc: "OTA 팩 SHA-256 검증 스킵", runner: "pytest", status: "killed" },
    { id: "M10", group: "security", file: "domain/ota_pack_verifier.py", desc: "bdshare1 QR 체크섬 검증 제거", runner: "pytest", status: "killed" },
    { id: "M11", group: "security", file: "domain/ota_pack_verifier.py", desc: "OTA 스키마 버전 비교 방향 반전", runner: "pytest", status: "killed" },
    { id: "M12", group: "quality", file: "scripts/check_v2_static_gates.py", desc: "정적 게이트 450 LOC 제한 우회", runner: "pytest", status: "killed" },
    { id: "M13", group: "v28", file: "v2/domain/srs_scheduler.js", desc: "SRS-6 신규 카드 학습 스텝 진입 우회", runner: "pytest", status: "killed" },
    { id: "M14", group: "v28", file: "v2/domain/study_policy.js", desc: "v2→v3 오염 기본값(newCardsPerDay:20) 제거 우회", runner: "pytest", status: "killed" },
    { id: "M15", group: "v28", file: "v2/domain/day_outcome.js", desc: "INV-5 미졸업 학습 스텝 배지 필터 우회", runner: "pytest", status: "killed" },
  ]);

  const api = Object.freeze({
    META,
    KPI_SUMMARY,
    COMMIT_TIMELINE,
    AUDIT_ROUNDS,
    AUDIT_AXES,
    AUDIT_MODELS_FINAL,
    PHASES,
    TECH_STACK,
    CONTENT_QA_PROOF,
    MUTANTS,
  });

  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckEvolutionData = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
