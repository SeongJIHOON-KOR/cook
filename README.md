# 레시피 노트

주재료 무게만 바꾸면 오늘 쓸 양념 양을 바로 계산해 주는 개인용 레시피 사이트입니다.
조리할 때 실제로 넣은 양을 기록하고, 다음 조리 때 지난번과 나란히 비교합니다.

- 사이트 주소: https://seongjihoon-kor.github.io/cook/ (main 브랜치에 합치면 자동 배포)
- 명세: 레시피 노트 개발 명세 1.1 (A + B 범위, C 로그인 동기화 포함)

## 주요 기능

- **계산**: 오늘 무게(g/kg)를 입력하면 매번 즉시 재계산. 배율은 읽기 전용. 한 번 고친 무게를 통째로 되돌리기.
- **레시피**: 등록·편집·검색·보관. 주재료는 g/kg·비례·양수인 한 행. 같은 재료도 용도별로 따로.
- **조리 기록**: 조리 시작 / 넣었어요 / 다르게 넣음 / 넣지 않음 / 체크 취소. 새로고침해도 이어서. 완료 시 원본 사본과 함께 보존.
- **지난 조리 비교**: 재료 ID 기준으로 지난번 실제량 표시.
- **백업**: 버전이 있는 JSON 내보내기·복원(손상·충돌 시 기존 자료 유지).
- **공개 보기**: 관리자 레시피는 로그인 없이 어느 기기에서나 보기 전용으로 열림. 추가·수정은 관리자 로그인 후.
- **동기화**: 관리자 로그인 시 PC·휴대전화·태블릿에서 같은 레시피와 완료 기록 사용. 진행 중인 조리는 기기에만.

## 처음 한 번: Supabase 설정

1. Supabase 대시보드 → **SQL Editor** → `supabase/schema.sql`, 이어서 `supabase/public_read.sql` 실행.
   관리자 지정: `insert into public.app_admins (user_id) select id from auth.users where email = '관리자 이메일';`
2. **Authentication → URL Configuration**
   - Site URL: `https://seongjihoon-kor.github.io/cook/`
   - Redirect URLs에 같은 주소 추가
3. 연결 정보는 `src/config.ts`에 있습니다(공개 가능한 URL과 publishable key만).

## 개발

```bash
npm install
npm run dev      # 개발 서버
npm test         # 계산·기록·백업·동기화 자동 시험
npm run build    # dist/ 생성
```

구조

- `src/lib/` 화면·저장소와 분리된 계산(분수 기반 정확 계산), 입력 해석, 조리 기록 함수
- `src/db/` IndexedDB 저장소, 백업·복원
- `src/sync/` Supabase 동기화
- `src/ui/` 화면
