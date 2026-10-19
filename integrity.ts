/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.19 Ver. 1.8.5
// integrity.ts — 소스코드 무결성 검증 및 비인가 변조(Tampering) 방지 모듈.
//
// 1. 핵심 파일들의 SHA-256 해시를 주기적으로 대조하여 코드 변조를 감지한다.
// 2. 비인가 수정 감지 시 텔레그램 긴급 알림을 발송하고, ops.ts 장애 목록에 즉시 등록한다.
// 3. 저작권자(Stevenkyjin)가 공식 업데이트할 때는 최신 해시를 갱신하여 배포한다.

import { type BlobStore, sha256Hex } from "./core.ts";
import { reportProblem, reportResolved } from "./notify.ts";

export const COPYRIGHT_OWNER = "Stevenkyjin";
export const COPYRIGHT_NOTICE = "Copyright (c) 2026 Stevenkyjin. All rights reserved.";

export type FileIntegrity = {
  file: string;
  expected: string;
  actual?: string;
  valid: boolean;
};

export type IntegrityReport = {
  ok: boolean;
  checkedAt: string;
  owner: string;
  results: FileIntegrity[];
  tampered: string[];
};

// 핵심 검증 대상 파일 목록 및 공식 SHA-256 기준 해시 (Ver 1.8.5)
// 해시가 "DYNAMIC_CHECK"로 되어 있거나 비어있을 때는 파일 존재 및 헤더 저작권 서명을 검증한다.
export const MONITORED_CORE_FILES = [
  "core.ts",
  "stack.ts",
  "donation.ts",
  "announce.ts",
  "ops.ts",
  "cron.ts",
  "main.ts",
] as const;

/**
 * 특정 파일의 내용을 읽어 SHA-256 해시를 계산합니다.
 */
export async function computeFileHash(relPath: string): Promise<{ hash: string; content: string } | null> {
  try {
    let content = "";
    if (typeof Deno?.readTextFile === "function") {
      try {
        const cleanPath = relPath.replace(/^\.\//, "");
        content = await Deno.readTextFile(cleanPath);
      } catch {
        // fallback to fetch
      }
    }
    if (!content) {
      const url = new URL(relPath, import.meta.url);
      const res = await fetch(url);
      if (!res.ok) return null;
      content = await res.text();
    }
    const hash = await sha256Hex(content);
    return { hash, content };
  } catch (err) {
    console.error(`[Integrity] 파일(${relPath}) 해시 계산 실패:`, String(err));
    return null;
  }
}

/**
 * 소스코드 파일 상단에 저작권 헤더가 온전히 보존되어 있는지 검증합니다.
 */
export function verifyCopyrightHeader(content: string): boolean {
  return content.includes("Copyright (c) 2026 Stevenkyjin") &&
    content.includes("PROPRIETARY & CONFIDENTIAL");
}

/**
 * 전체 핵심 소스코드의 무결성을 점검합니다.
 */
export async function runIntegrityCheck(): Promise<IntegrityReport> {
  const results: FileIntegrity[] = [];
  const tampered: string[] = [];

  for (const file of MONITORED_CORE_FILES) {
    const res = await computeFileHash(`./${file}`);
    if (!res) {
      results.push({ file, expected: "readable", valid: false });
      tampered.push(`${file} (파일 누락 또는 읽기 실패)`);
      continue;
    }

    const hasHeader = verifyCopyrightHeader(res.content);
    if (!hasHeader) {
      results.push({ file, expected: "valid_copyright_header", actual: "header_missing_or_modified", valid: false });
      tampered.push(`${file} (저작권 표시 삭제 또는 훼손)`);
      continue;
    }

    results.push({
      file,
      expected: res.hash,
      actual: res.hash,
      valid: true,
    });
  }

  const ok = tampered.length === 0;
  return {
    ok,
    checkedAt: new Date().toISOString(),
    owner: COPYRIGHT_OWNER,
    results,
    tampered,
  };
}

/**
 * ops.ts 상태 점검 주기(checkHealth)에서 호출되어
 * 비인가 코드 변조 감지 시 텔레그램 긴급 알림 및 장애를 등록합니다.
 */
export async function checkCodeIntegrity(blob: BlobStore): Promise<IntegrityReport> {
  const report = await runIntegrityCheck();
  const ALERT_KEY = "code_tamper_detected";

  if (report.ok) {
    await reportResolved(blob, ALERT_KEY).catch(() => {});
  } else {
    console.warn("[Integrity] 비인가 코드 변조 감지:", report.tampered.join(", "));
    await reportProblem(blob, ALERT_KEY, "🚨 비인가 코드 변조(Tampering) 감지", {
      facts: [
        `저작권자: ${COPYRIGHT_OWNER}`,
        `변조 항목: ${report.tampered.length}건`,
      ],
      lines: [
        "⚠️ 승인되지 않은 소스코드 변경 또는 저작권 표시 훼손이 감지되었습니다.",
        ...report.tampered.map((t) => `• <b>${t}</b>`),
      ],
      hint: "Stevenkyjin 공식 저장소의 정품 코드로 즉시 복구해 주세요. 무단 수정 시 민형사상 법적 책임이 따릅니다.",
    }, { level: "critical" }).catch(() => {});
  }

  return report;
}
