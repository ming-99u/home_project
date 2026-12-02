// lib/*.ts 를 CJS 로 읽는 테스트 공용 로더 (tests/*.test.cjs 에서만 쓴다)
// — lib 파일끼리 상대 import 로 이어지거나 data/*.json 을 읽는 코드를 그대로 불러오기 위한 것.
//   "@/…" 는 web 루트로, "./…" · "../…" 는 .ts/.json 까지 따라가고, 그 밖의 import 는 실제 require 로 넘긴다.
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const cache = new Map();

function resolveFile(file) {
  const candidates = [file, `${file}.ts`, `${file}.tsx`, `${file}.json`, path.join(file, "index.ts")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`파일을 찾지 못했습니다: ${file}`);
}

function loadFile(file) {
  const target = resolveFile(file);
  if (cache.has(target)) return cache.get(target);
  if (target.endsWith(".json")) {
    const value = JSON.parse(fs.readFileSync(target, "utf8"));
    cache.set(target, value);
    return value;
  }
  const code = ts.transpileModule(fs.readFileSync(target, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  cache.set(target, mod.exports); // 순환 import 대비 — 평가 중에도 부분 exports 를 돌려준다
  const localRequire = (id) => {
    if (id.startsWith("@/")) return loadFile(path.join(ROOT, id.slice(2)));
    if (id.startsWith(".")) return loadFile(path.resolve(path.dirname(target), id));
    return require(id);
  };
  new Function("exports", "require", "module", code)(mod.exports, localRequire, mod);
  cache.set(target, mod.exports);
  return mod.exports;
}

module.exports = {
  loadFile,
  /** lib/<name> 을 읽는다 (name 에 .ts 를 붙여도 된다) */
  lib: (name) => loadFile(path.join(ROOT, "lib", name)),
  /** web/data/<name>.json 을 읽는다 */
  data: (name) => loadFile(path.join(ROOT, "data", name)),
};
