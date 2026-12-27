# 역자 · Yeokja

데스크톱 Chrome 138 이상에서 [Translator API](https://developer.chrome.com/docs/ai/translator-api)를 사용하는 Manifest V3 확장 프로그램입니다. 기본값은 영어 → 한국어이며 팝업에서 언어를 선택할 수 있습니다. 별도 API 키가 필요하지 않습니다.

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

## Chrome E2E 테스트

먼저 실제 영어 → 한국어 번역을 검증합니다. Playwright가 설치한 Chrome for Testing에서 확장을 실행합니다. Linux에서 시스템 라이브러리가 필요하면 설치 명령에 `--with-deps`를 추가합니다.

```sh
npx playwright install chromium --no-shell
npm run test:chrome
```

이 테스트는 내장 Translator를 직접 호출한 결과와 확장이 표시한 문장을 비교하고 강조 범위, 인라인 코드 위치, 원문 복원을 확인합니다. 브라우저의 번역 라이브러리나 언어 팩을 설치할 수 없으면 실패합니다. 모의 응답으로 대체하지 않습니다.

첫 실행에는 네트워크 연결이 필요할 수 있습니다. 전용 테스트 프로필을 재사용하려면 `YEOKJA_CHROME_PROFILE`에 절대 경로를 지정하세요. Chrome for Testing에서 언어 팩 설치가 실패하면 같은 운영체제의 정식 Chrome에서 영한 번역을 실행한 뒤 브라우저를 닫고, 해당 사용자 데이터 디렉터리의 `TranslateKit` 폴더만 별도 테스트 프로필의 루트에 복사할 수 있습니다. 개인 프로필 자체를 테스트에 사용하지 마세요.

## 회귀 테스트와 번역 엔진

`npm test`는 TypeScript 검사, 빌드, 응답을 고정한 브라우저 테스트와 번역 세션 테스트를 실행합니다. 두 브라우저 테스트 환경 모두 팝업을 별도 탭으로 열기 때문에 테스트용 복사본에만 localhost 접근 권한을 줍니다.

- `src/provider.ts`의 `TranslationProvider`는 언어 쌍 하나에 대한 `translate(text)`와 `destroy()`를 정의합니다.
- `BrowserTranslationProvider.create()`가 지원 여부를 확인하고 내장 번역기를 생성합니다. `translatePage`가 요청을 캐싱하고 성공과 실패 모두에서 세션을 종료합니다.
- `tests/mock-provider.ts`의 `MockTranslationProvider`는 응답 함수를 주입받고 요청과 종료 상태를 기록합니다. 배포 번들에는 포함되지 않습니다.

## Nix 문서 회귀 테스트

기본 예제 대신 [Nix 2.24 소개](https://nix.dev/manual/nix/2.24/introduction)의 전체 본문을 사용하려면 다음과 같이 실행합니다.

```sh
curl -fsSL https://nix.dev/manual/nix/2.24/introduction -o /tmp/nix-introduction.html
NIX_HTML=/tmp/nix-introduction.html npm run test:chrome
NIX_HTML=/tmp/nix-introduction.html npm test
```

`test:chrome`은 Nix 문장의 원본 줄바꿈을 유지한 입력과 공백으로 바꾼 입력의 API 응답을 확장 출력과 함께 Playwright 결과에 첨부합니다. 확장은 번역기가 반환한 고유명사의 대소문자를 유지합니다. 모델 버전에 따라 번역 표현이 달라질 수 있습니다.

## 동작 범위

- 사용자가 실행한 탭의 최상위 문서에서 단순한 인라인 서식(`em`, `strong`, `b`, `i`, `mark`, `a`)과 앞뒤 본문을 문장 단위로 함께 번역합니다. 같은 문자열은 한 번만 요청합니다. 복잡하게 중첩된 서식은 번역 구간을 나눌 수 있습니다.
- 인라인 `<code>`를 고유 표시로 바꿔 문장 전체를 번역합니다. 예를 들어 `Install Nix using <code>nix-env</code>.`는 `Install Nix using ZXQ1QXZ.`로 전달합니다. 번역 결과가 `ZXQ1QXZ를 사용하여 Nix를 설치하세요.`라면 기존 코드 요소를 문장 맨 앞으로 옮깁니다. 표시가 누락되거나 중복되면 해당 문장을 원문으로 유지합니다.
- 번역된 문장에서 서식 구절의 위치를 찾습니다. 한 구절의 위치가 불명확하면 인용 부호로 감싸 다시 번역합니다. 위치를 확정하지 못하면 해당 문장은 원문으로 유지합니다.
- 코드 블록, 편집기, 입력 필드, 번역 제외 영역 등을 건너뜁니다. 기존 요소를 이동하므로 코드 내부의 구문 강조와 이벤트 리스너가 유지됩니다. 번역 길이에 따라 줄바꿈과 화면 좌표는 달라질 수 있습니다.
- 모든 응답이 성공한 후 원문이 유지된 노드에 적용합니다. 복원하면 원래 노드 순서와 공백이 돌아옵니다. 번역 후 페이지가 수정한 구간은 복원에서 제외합니다. 새로 추가되는 콘텐츠, iframe과 Shadow DOM은 자동으로 번역하지 않습니다.
