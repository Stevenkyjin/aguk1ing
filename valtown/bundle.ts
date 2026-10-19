// bundle.ts — 배포할 때 GitHub Actions(deploy-valtown.yml)가 이 파일을 새로 만든다. 직접 고치지 말 것.
// 저장소에 있는 이 값은 자리표시용이다. (files 가 비어 있으면 로더는 실행을 거부한다)
import type { BundleManifest } from "./loader.ts";

export const BUNDLE: BundleManifest = {
  repo: "Stevenkyjin/aguk1ing",
  ref: "",
  source: "",
  files: {},
};
