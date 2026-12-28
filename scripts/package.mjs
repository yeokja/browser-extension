import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const run = process.argv[2];
const manifest = JSON.parse(readFileSync("dist/manifest.json", "utf8"));
if (run !== undefined) {
  if (
    !/^[1-9]\d*$/.test(run) ||
    Number(run) > 65535 ||
    manifest.version.split(".").length !== 3
  )
    throw new Error(
      "Expected a three-part base version and a Chrome build number from 1 to 65535",
    );
  manifest.version += "." + run;
  writeFileSync("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
}
const files = [
  "manifest.json",
  "popup.html",
  "popup.js",
  "options.html",
  "options.js",
  "background.js",
  "ui.css",
  "lucide-LICENSE.txt",
  "shadcn-LICENSE.txt",
];
const name = "yeokja-extension.zip";
// Write a new archive so obsolete files from older builds cannot survive.
const archive = execFileSync("zip", ["-q", "-X", "-9", "-", ...files], {
  cwd: "dist",
});
writeFileSync(name, archive);
execFileSync("unzip", ["-t", name]);
writeFileSync(
  name + ".sha256",
  createHash("sha256").update(archive).digest("hex") + "  " + name + "\n",
);
console.log(manifest.version);
