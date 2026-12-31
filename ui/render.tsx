import { writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { ArrowRight, Download, Upload, Settings2 } from "lucide-react";
import { Button } from "./button";
import { Input } from "./input";
import { NativeSelect } from "./native-select";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "./card";
import { Label } from "./label";
import { Separator } from "./separator";
import { Badge } from "./badge";
import { Switch } from "./switch";
import { Checkbox } from "./checkbox";

function Languages({ popup = false }: { popup?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <NativeSelect id={popup ? "source" : "from"} aria-label="원문 언어" />
      <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
      <NativeSelect id={popup ? "target" : "to"} aria-label="번역 언어" />
    </div>
  );
}
function Popup() {
  return (
    <main className="w-[320px] space-y-4 p-5">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight">역자</h1>
        <Badge variant="secondary">Chrome 내장 번역</Badge>
      </div>
      <Languages popup />
      <p className="text-sm text-muted-foreground break-words" role="status">
        코드와 단축키는 원문으로 유지합니다. 번역이 끝날 때까지 이 창을 열어
        두세요.
      </p>
      <div className="flex gap-2">
        <Button id="translate" className="grow">
          페이지 번역
        </Button>
        <Button id="restore" variant="outline">
          원문 복원
        </Button>
      </div>
      <Separator />
      <div className="flex items-center gap-2">
        <Switch id="study" disabled />
        <Label htmlFor="study">학습 모드</Label>
        <div className="ml-auto">
          <NativeSelect
            id="mode"
            aria-label="원문 표시 위치"
            size="sm"
            disabled
          >
            <option value="inline">문장 아래</option>
            <option value="side">옆에 보기</option>
          </NativeSelect>
        </div>
      </div>
      <div className="text-xs text-muted-foreground" id="hint" hidden>
        번역된 문장을 클릭하면 원문을 볼 수 있습니다.
      </div>
      <Button variant="ghost" className="w-full" id="options">
        <Settings2 />
        용어집 관리
      </Button>
    </main>
  );
}
function Options() {
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">용어집 관리</h1>
        <p className="text-sm text-muted-foreground">
          변경 사항은 다음 번역부터 적용됩니다. 번역한 페이지는 원문을 복원한 뒤
          다시 번역하세요.
        </p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>기본 용어집</CardTitle>
          <CardDescription>
            영어에서 한국어로 번역할 때 사용할 용어집을 선택하세요.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div id="packs" className="divide-y" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              내 용어집 <Badge variant="secondary" id="count" />
            </CardTitle>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" id="import">
                <Upload />
                JSON 가져오기
              </Button>
              <input type="file" accept=".json" id="file" hidden />
              <Button variant="outline" size="sm" id="export">
                <Download />
                내보내기
              </Button>
            </div>
          </div>
          <CardDescription>
            같은 원문에는 내 용어가 우선합니다. 도메인을 비우면 모든 사이트에
            적용됩니다.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <form>
            <fieldset className="space-y-5" disabled>
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="source">원문</Label>
                  <Input
                    id="source"
                    required
                    maxLength={200}
                    placeholder="Portability"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="target">번역어</Label>
                  <Input
                    id="target"
                    required
                    maxLength={200}
                    placeholder="이식성"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="domain">도메인 (선택)</Label>
                  <Input id="domain" placeholder="nix.dev" />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <Languages />
                <div className="flex items-center gap-2">
                  <Checkbox id="preserve" />
                  <Label htmlFor="preserve">원문 유지</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="sensitive" />
                  <Label htmlFor="sensitive">대소문자 구분</Label>
                </div>
                <div className="ml-auto flex gap-2">
                  <Button type="button" variant="outline" id="cancel" hidden>
                    취소
                  </Button>
                  <Button id="save">용어 추가</Button>
                </div>
              </div>
            </fieldset>
          </form>
          <div role="status" id="notice" className="text-sm empty:hidden" />
          <Separator />
          <Input
            type="search"
            id="search"
            aria-label="내 용어 검색"
            placeholder="원문, 번역어, 도메인 검색"
          />
          <div id="list" className="divide-y" />
        </CardContent>
      </Card>
      <footer className="text-sm text-muted-foreground">
        설정은 이 브라우저에만 저장됩니다. JSON 파일에는 개인 용어와 기본 용어집
        설정이 포함됩니다.
      </footer>
      <template id="action">
        <Button variant="outline" size="sm" type="button" />
      </template>
      <template id="toggle">
        <Switch />
      </template>
      <template id="indicator">
        <Checkbox defaultChecked />
      </template>
    </main>
  );
}
for (const name of ["popup", "options"] as const) {
  const markup = renderToStaticMarkup(
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>{name === "options" ? "용어집 관리 · 역자" : "역자"}</title>
        <link rel="stylesheet" href="ui.css" />
      </head>
      <body className={name}>
        {name === "options" ? <Options /> : <Popup />}
        <script src={name + ".js"}></script>
      </body>
    </html>,
  );
  writeFileSync("dist/" + name + ".html", "<!doctype html>" + markup);
}
