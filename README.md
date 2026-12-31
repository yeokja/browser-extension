# 역자 · Yeokja

데스크톱 Chrome 138 이상에서 [Translator API](https://developer.chrome.com/docs/ai/translator-api)를 사용하는 Manifest V3 확장 프로그램입니다. 기본값은 영어 → 한국어이며 팝업에서 언어를 선택할 수 있습니다. 별도 API 키가 필요하지 않습니다.

## GitHub에서 설치하기

[최신 설치 ZIP 다운로드](https://github.com/yeokja/browser-extension/releases/latest/download/yeokja-extension.zip) · [릴리스 목록](https://github.com/yeokja/browser-extension/releases) · [빌드 기록](https://github.com/yeokja/browser-extension/actions/workflows/release.yml)

1. `yeokja-extension.zip`을 내려받아 보관할 폴더에 압축을 풉니다.
2. Chrome의 `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 눌러 `manifest.json`이 있는 폴더를 선택합니다.
3. 업데이트하려면 같은 폴더에 새 버전을 풀고 확장 프로그램 카드에서 새로고침을 누릅니다. GitHub 릴리스는 브라우저에 자동 설치되지 않습니다.

## 학습 모드

팝업에서 **학습 모드**를 켜고 번역된 문장을 클릭하세요. 번역이 끝난 뒤에도 켜거나 표시 위치를 바꿀 수 있습니다. 처음에는 학습 모드가 꺼져 있고, 켜면 **문장 아래**로 시작합니다.

- **문장 아래**에서는 선택한 문장 바로 다음에 원문이 펼쳐집니다.
- **옆에 보기**에서는 오른쪽 패널에 원문과 번역을 함께 표시합니다. 좁은 창에서는 아래에 표시합니다. **번역 가리기**로 선택한 번역을 가리고 원문을 먼저 읽어 볼 수 있습니다.
- 이전·다음 버튼이나 좌우 방향키로 문장을 이동합니다. 같은 문장을 다시 클릭하거나 `Esc`를 누르면 닫힙니다. 링크와 각주는 원래대로 클릭할 수 있습니다.

문장 구분은 번역 전 원문을 따릅니다. 한국어로 두 문장으로 나뉜 경우에도 원문 한 문장을 함께 확인할 수 있습니다. 브라우저에는 학습 모드 설정과 표시 위치만 저장합니다. 학습에 쓰는 문장 쌍은 번역한 탭에서만 유지하며 원문 복원 시 해제합니다.

## 자동 빌드와 릴리스

GitHub Actions는 PR과 `main` 푸시에서 타입 검사, 정적 빌드, 회귀 테스트와 Chrome 영한 번역 E2E를 실행합니다. 실제 번역에 필요한 언어 팩은 러너에서 내려받고 배포 파일에는 포함하지 않습니다. 러너에서 번역기를 두 번 시도해도 준비할 수 없거나 시간이 초과되면 실행 요약에 경고를 남기고 네이티브 E2E만 건너뜁니다. 실행된 테스트가 실패하면 릴리스를 게시하지 않습니다.

`main`의 최신 커밋이 검증을 통과하면 설치 ZIP과 SHA-256 체크섬을 GitHub Releases에 게시합니다. 버전은 `public/manifest.json`의 세 자리 버전에 워크플로 실행 번호를 붙입니다. 예를 들어 첫 빌드는 `0.1.0.1`입니다. Actions의 **Build and release → Run workflow**에서 수동 실행할 수도 있습니다.

## UI 빌드

- [shadcn/ui](https://ui.shadcn.com)의 new-york-v4 레지스트리에서 Button, Input, NativeSelect, Card, Label, Badge, Separator, Switch, Checkbox를 가져와 로컬 경로와 Radix Slot import를 조정했습니다. [Neutral 기본 테마](https://ui.shadcn.com/r/colors/neutral.json)의 라이트 모드 값을 사용합니다.
- `ui/render.tsx`가 빌드 시 React의 renderToStaticMarkup으로 화면을 만듭니다. Tailwind는 생성된 HTML에서 쓰인 유틸리티를 수집합니다. 동적 버튼은 미리 렌더링한 template을 복제합니다.
- 브라우저에는 React, Radix, Tailwind 실행 코드가 포함되지 않습니다. 체크박스와 스위치는 빌드 시 생성한 shadcn/ui 마크업을 사용하고 브라우저에서는 TypeScript로 상태를 갱신합니다. React 상태에 의존하는 대화상자나 메뉴는 이 방식으로만 작동하지 않습니다.

## 설치와 수동 테스트

Node.js 24와 npm을 사용합니다. 예제 서버에는 Python 3이 필요합니다.

```sh
npm ci
npm run build
npm run demo
```

1. Chrome의 `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램을 로드합니다**를 눌러 `dist/`를 선택합니다.
2. [예제 페이지](http://127.0.0.1:4173/)를 엽니다. Chrome 자체 페이지 자동 번역은 꺼 둡니다.
3. 역자 아이콘에서 **페이지 번역**을 누르고 완료될 때까지 팝업을 열어 둡니다. 처음에는 Chrome에서 언어 팩을 다운로드할 수 있습니다. 언어 조합과 브라우저 정책에 따라 사용이 제한될 수 있습니다.
4. 제목과 설명이 번역되고 두 명령어가 번역 어순에 맞게 배치되는지 확인합니다. 코드 들여쓰기와 색상, Enter 키, 편집 영역이 유지되는지 확인합니다. **원문 복원**을 눌러 원래 문장과 명령어 순서, 공백을 확인합니다.

## 용어집 관리

팝업의 **용어집 관리** 또는 Chrome 확장 프로그램 세부정보의 **확장 프로그램 옵션**을 엽니다. 각 기본 용어집을 독립적으로 켜거나 끌 수 있습니다.

| 기본 용어집        | 적용 범위             | 초기 상태 |
| ------------------ | --------------------- | --------- |
| Nix 문서           | nix.dev와 하위 도메인 | 켜짐      |
| 소프트웨어 개발    | 전체 사이트           | 꺼짐      |
| 제품명과 언어 이름 | 전체 사이트           | 켜짐      |

- **용어 보기 → 내 용어로 복사**를 선택해 원하는 번역어로 바꾸고 저장하세요. 예를 들어 Nix 문서의 Portability를 ‘이식성’에서 ‘이식 가능성’으로 바꿀 수 있습니다. 개인 항목을 삭제하면 활성화된 기본 용어가 다시 적용됩니다.
- 직접 원문과 번역어, 언어 쌍을 입력하거나 웹페이지에서 텍스트를 선택한 뒤 우클릭해 **역자 용어집에 추가**를 선택합니다. 도메인은 비우면 전체 사이트, 입력하면 해당 도메인과 하위 도메인에 적용됩니다. **원문 유지**는 원래 철자와 대소문자를 보존합니다.
- 긴 구절을 먼저 찾습니다. 같은 원문은 개인 용어가 기본 용어보다 우선하며 같은 종류에서는 더 구체적인 도메인을 우선합니다. 기본 용어집은 영어 → 한국어에 적용됩니다.
- 설정은 브라우저 로컬 저장소에 보관합니다. JSON 가져오기는 기본 용어집 사용 설정과 중복된 개인 항목을 덮어쓰며 나머지 개인 항목은 유지합니다. 변경한 설정은 다음 번역에 적용됩니다.
- 단독 용어는 바로 치환합니다. 문장 속 용어는 고유 표시로 보호한 뒤 번역 결과에 복원합니다. 한글 받침에 따라 일부 조사를 보정합니다. 표시가 누락되거나 중복되면 해당 문장에 용어집을 적용하지 않고 다시 번역합니다.

## Chrome E2E 테스트

먼저 실제 영어 → 한국어 번역을 검증합니다. Playwright가 설치한 Chrome for Testing에서 확장을 실행합니다. Linux에서 시스템 라이브러리가 필요하면 설치 명령에 `--with-deps`를 추가합니다.

```sh
npx playwright install chromium --no-shell
npm run test:chrome
```

이 테스트는 내장 Translator를 직접 호출한 결과와 확장이 표시한 문장을 비교하고 강조 범위, 인라인 코드 위치, 원문 복원을 확인합니다. 브라우저의 번역 라이브러리나 언어 팩을 설치할 수 없으면 실패합니다. 모의 응답으로 대체하지 않습니다.

첫 실행에는 네트워크 연결이 필요할 수 있습니다. 전용 테스트 프로필을 재사용하려면 `YEOKJA_CHROME_PROFILE`에 절대 경로를 지정하세요. Chrome for Testing에서 언어 팩 설치가 실패하면 같은 운영체제의 정식 Chrome에서 영한 번역을 실행한 뒤 브라우저를 닫고, 해당 사용자 데이터 디렉터리의 `TranslateKit` 폴더만 별도 테스트 프로필의 루트에 복사할 수 있습니다. 개인 프로필 자체를 테스트에 사용하지 마세요.

## 회귀 테스트와 번역 엔진

`npm test`는 TypeScript 검사, 빌드, 응답을 고정한 브라우저 테스트와 번역 세션 테스트를 실행합니다. 두 브라우저 테스트 환경 모두 팝업을 별도 탭으로 열기 때문에 테스트용 복사본에만 localhost, nix.dev, foal.neocities.org 접근 권한을 줍니다.

- `src/provider.ts`의 `TranslationProvider`는 언어 쌍 하나에 대한 `translate(text)`와 `destroy()`를 정의합니다.
- `BrowserTranslationProvider.create()`가 지원 여부를 확인하고 내장 번역기를 생성합니다. `translatePage`가 요청을 캐싱하고 성공과 실패 모두에서 세션을 종료합니다.
- `tests/mock-provider.ts`의 `MockTranslationProvider`는 응답 함수를 주입받고 요청과 종료 상태를 기록합니다. 배포 번들에는 포함되지 않습니다.

## Foal 각주 회귀 테스트

`npm run test:chrome`은 [Foal 원문](https://foal.neocities.org/post/llm_programming)의 문제 문장을 고정한 예제로 실행합니다. 각주가 ‘개발자’ 뒤에 남고 클릭 시 `#fn1`로 이동하는지, 훈련 기간과 독립적으로 일한다는 내용까지 번역되는지 확인합니다. 원문 복원 후에는 문단 HTML도 비교합니다. 최신 페이지에서 해당 문단 전체를 가져와 테스트하려면 다음 명령을 실행하세요.

```sh
curl -fsSL https://foal.neocities.org/post/llm_programming -o /tmp/foal.html
FOAL_HTML=/tmp/foal.html npm run test:chrome
```

## Nix 문서 회귀 테스트

기본 예제 대신 [Nix 2.24 소개](https://nix.dev/manual/nix/2.24/introduction)의 전체 본문을 사용하려면 다음과 같이 실행합니다.

```sh
curl -fsSL https://nix.dev/manual/nix/2.24/introduction -o /tmp/nix-introduction.html
NIX_HTML=/tmp/nix-introduction.html npm run test:chrome
NIX_HTML=/tmp/nix-introduction.html npm test
```

`test:chrome`은 Nix 문장의 원본 줄바꿈을 유지한 입력과 공백으로 바꾼 입력의 API 응답을 확장 출력과 함께 Playwright 결과에 첨부합니다. 용어집이 적용되지 않는 localhost에서 API 원본 응답과 대조하고, nix.dev 주소에 같은 본문을 제공해 Nix 표기와 이식성 번역을 검증합니다. 모델 버전에 따라 번역 표현이 달라질 수 있습니다.

## 동작 범위

- 사용자가 실행한 탭의 최상위 문서에서 단순한 인라인 서식(`em`, `strong`, `b`, `i`, `mark`, `a`)과 앞뒤 본문을 문장 단위로 함께 번역합니다. 같은 문자열은 한 번만 요청합니다. 복잡하게 중첩된 서식은 번역 구간을 나눌 수 있습니다.
- 인라인 `<code>`를 고유 표시로 바꿔 문장 전체를 번역합니다. 예를 들어 `Install Nix using <code>nix-env</code>.`는 `Install Nix using ZXQ1QXZ.`로 전달합니다. 번역 결과가 `ZXQ1QXZ를 사용하여 Nix를 설치하세요.`라면 기존 코드 요소를 문장 맨 앞으로 옮깁니다. 각주 링크와 각주를 감싸는 위첨자도 기존 노드를 유지합니다. 표시가 단어에 붙어 있으면 번역 요청에서 공백으로 분리합니다.
- 표시가 누락되거나 중복되면 본문의 쉼표 또는 세미콜론에서 한 번 나눠 다시 번역합니다. 영어 → 한국어에서는 180자 이상인 문장의 번역이 원문 길이의 40% 미만일 때도 같은 방식으로 재시도합니다. 길이로 누락을 추정하므로 짧고 정확한 번역도 영향을 받을 수 있습니다. 안전하게 나누지 못하거나 재시도 후에도 검사를 통과하지 못하면 해당 문장 전체를 원문으로 유지합니다.
- 번역된 문장에서 서식 구절의 위치를 찾습니다. 한 구절의 위치가 불명확하면 인용 부호로 감싸 다시 번역합니다. 위치를 확정하지 못하면 해당 문장은 원문으로 유지합니다.
- 코드 블록, 편집기, 입력 필드, 번역 제외 영역 등을 건너뜁니다. 기존 요소를 이동하므로 코드 내부의 구문 강조와 이벤트 리스너가 유지됩니다. 번역 길이에 따라 줄바꿈과 화면 좌표는 달라질 수 있습니다.
- 모든 응답이 성공한 후 원문이 유지된 노드에 적용합니다. 복원하면 원래 노드 순서와 공백이 돌아옵니다. 번역 후 페이지가 수정한 구간은 복원에서 제외합니다. 새로 추가되는 콘텐츠, iframe과 Shadow DOM은 자동으로 번역하지 않습니다.
