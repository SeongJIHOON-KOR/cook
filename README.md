# 레시피 노트

주재료 무게만 바꾸면 오늘 쓸 양념 양을 바로 계산해 주는 개인용 레시피 사이트입니다.
조리할 때 실제로 넣은 양을 기록하고, 다음 조리 때 지난번과 나란히 비교합니다.

- 사이트 주소: https://seongjihoon-kor.github.io/cook/ (main 브랜치에 합치면 자동 배포)
- 명세: 레시피 노트 개발 명세 1.1 (A + B 범위). 레시피 등록은 Supabase에서만.

## 주요 기능

- **계산**: 오늘 무게(g/kg)를 입력하면 매번 즉시 재계산. 배율은 읽기 전용. 한 번 고친 무게를 통째로 되돌리기.
- **레시피**: 등록·편집·검색·보관. 주재료는 g/kg·비례·양수인 한 행. 같은 재료도 용도별로 따로.
- **조리 기록**: 조리 시작 / 넣었어요 / 다르게 넣음 / 넣지 않음 / 체크 취소. 새로고침해도 이어서. 완료 시 원본 사본과 함께 보존.
- **지난 조리 비교**: 재료 ID 기준으로 지난번 실제량 표시.
- **백업**: 버전이 있는 JSON 내보내기·복원(손상·충돌 시 기존 자료 유지).
- **레시피 공유**: Supabase에 등록한 레시피를 로그인 없이 어느 기기에서나 보기 전용으로 열람.
- **조리 기록**: 각 기기 브라우저에만 저장(파일 백업으로 옮기기).

## 레시피 등록 (Supabase)

1. Supabase **SQL Editor**에서 `supabase/schema.sql`을 한 번 실행합니다.
2. 레시피는 `public.recipes` 표에 넣습니다. `data`는 레시피 JSON(형식은 `src/lib/types.ts`의 `Recipe`, 예시는 `src/test/fixtures.ts`).
   ```sql
   insert into public.recipes (id, data) values ('recipe-xxx', '{...}'::jsonb)
   on conflict (id) do update set data = excluded.data, updated_at = now();
   ```
   주재료는 ‘비례’ 방식인 행 하나로, 단위는 g·kg(무게형) 또는 개·대·쪽·장(수량형: 가지 2개 → 3개면 1.5배)입니다.
   재료 단위는 밥숟가락처럼 원문 그대로 적으면 환산 없이 보존됩니다. 선택 재료는 `"optional": true`.
   조리 단계별 오늘 분량은 단계 문장 속 재료명으로 자동 연결되며, `stepIngredients`(단계별 재료 ID 배열)로 직접 지정할 수도 있습니다.
   형식이 틀린 레시피는 사이트에서 건너뜁니다.
   분류는 `data.category`(예: 한식, 중식, 일식, 양식, 분식, 디저트)에 넣으면 목록 위 분류 버튼으로 골라 볼 수 있습니다.
3. 사이트는 열 때마다, 그리고 5분마다 레시피를 새로 받아 옵니다. 로그인은 없습니다.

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
- `src/sync/` Supabase에서 레시피 읽어 오기
- `src/ui/` 화면
