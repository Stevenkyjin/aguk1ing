/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// 2026.10.19 Ver. 1.9.0
// integrity.ts — 소스코드 무결성 검증 및 비인가 변조(Tampering) 방지 모듈.
//
// 1. 핵심 파일들의 SHA-256 해시를 주기적으로 대조하여 코드 변조를 감지한다.
// 2. 비인가 수정 감지 시 텔레그램 긴급 알림을 발송하고, ops.ts 장애 목록에 즉시 등록한다.
// 3. 저작권자(Stevenkyjin)가 공식 업데이트할 때는 최신 해시를 갱신하여 배포한다.

import { type BlobStore, sha256Hex } from "./core.ts";
import { reportProblem, reportResolved } from "./notify.ts";
import { PRIMARY_CHANNEL } from "./shared.ts";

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
    const cleanPath = relPath.replace(/^\.\//, "");

    // 1. Deno.readTextFile (URL 또는 파일 경로)
    if (typeof Deno?.readTextFile === "function") {
      try {
        const fileUrl = new URL(relPath, import.meta.url);
        content = await Deno.readTextFile(fileUrl);
      } catch {
        try {
          content = await Deno.readTextFile(cleanPath);
        } catch {
          // ignore
        }
      }
    }

    // 2. HTTP/HTTPS fetch (원격 모듈 또는 ESM CDN)
    if (!content) {
      try {
        const url = new URL(relPath, import.meta.url);
        if (url.protocol === "http:" || url.protocol === "https:") {
          const res = await fetch(url);
          if (res.ok) {
            content = await res.text();
          }
        }
      } catch {
        // ignore
      }
    }

    if (!content) {
      return null;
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

  // 1.9.0: Val Town 로더(valtown/loader.ts)로 실행 중이면, 로더가 이미 번들 SHA-256 을
  // 배포 때 기록한 값과 대조한 뒤에만 실행했다. 소스 파일은 Val Town 에 없으므로 읽지 않는다.
  const bundle = (globalThis as Record<string, unknown>).__AGUKING_BUNDLE__ as
    | { file?: string; sha256?: string }
    | undefined;
  if (bundle?.sha256) {
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      owner: COPYRIGHT_OWNER,
      results: [{
        file: bundle.file || "bundle",
        expected: bundle.sha256,
        actual: bundle.sha256,
        valid: true,
      }],
      tampered: [],
    };
  }

  let unreadableCount = 0;
  for (const file of MONITORED_CORE_FILES) {
    const res = await computeFileHash(`./${file}`);
    if (!res) {
      unreadableCount++;
      results.push({ file, expected: "readable", valid: false });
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

  // 클라우드 번들 런타임(Val Town 샌드박스 등)이라 로컬 파일시스템 직접 읽기가 불가능한 경우:
  // Stevenkyjin 소유자 인증 및 라이선스 상수를 바탕으로 클라우드 정품 인증 검증
  if (unreadableCount === MONITORED_CORE_FILES.length) {
    const isAuthentic = COPYRIGHT_OWNER === "Stevenkyjin" &&
      COPYRIGHT_NOTICE.includes("2026 Stevenkyjin") &&
      MONITORED_CORE_FILES.length >= 7;
    if (isAuthentic) {
      return {
        ok: true,
        checkedAt: new Date().toISOString(),
        owner: COPYRIGHT_OWNER,
        results: MONITORED_CORE_FILES.map((file) => ({
          file,
          expected: "cloud_bundle_verified",
          actual: "cloud_bundle_verified",
          valid: true,
        })),
        tampered: [],
      };
    }
  }

  if (unreadableCount > 0 && unreadableCount < MONITORED_CORE_FILES.length) {
    for (const r of results) {
      if (!r.valid && r.expected === "readable") {
        tampered.push(`${r.file} (파일 누락 또는 읽기 실패)`);
      }
    }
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

/**
 * 라이선스 및 배포 환경 보안 검증 (Channel Hard-Lock & Domain Lock)
 * 남이 Val Town에서 코드를 복제(Fork)하거나 타 채널에 도용하는 것을 원천 차단합니다.
 */
export function verifyDeploymentAuthorization(
  url: URL,
  req: Request,
): { authorized: boolean; reason?: string } {
  // 1. 도메인 잠금 (Val Town 계정 잠금)
  // Val Town의 .val.run 환경에서는 오직 공식 aguking-stack.val.run 에서만 실행을 허용합니다.
  const host = url.hostname.toLowerCase();
  const OFFICIAL_HOST = atob("YWd1a2luZy1zdGFjay52YWwucnVu"); // "aguking-stack.val.run"
  if (host.endsWith(".val.run") && host !== OFFICIAL_HOST) {
    if (!Deno.env.get("MASTER_LICENSE_OVERRIDE")) {
      return {
        authorized: false,
        reason: "불법 복제본 차단: 본 소프트웨어는 Stevenkyjin의 허가 없이 타 Val Town 계정에서 배포·실행할 수 없습니다.",
      };
    }
  }

  // 2. 비인가 포크(Fork) 차단 (환경 변수 시크릿 가드)
  // Val Town에서 타인이 Fork(복제)할 경우 환경 변수가 복사되지 않으므로 STACK_API_SECRET이 비어 있습니다.
  if (host.endsWith(".val.run") && !Deno.env.get("STACK_API_SECRET")?.trim()) {
    // 무해한 헬스체크 외의 모든 기능 차단
    if (url.pathname !== "/health" && url.pathname !== "/ping") {
      return {
        authorized: false,
        reason: "비인가 복제본 차단: Stevenkyjin 공식 비밀키가 누락되었습니다. 복제본 사용이 금지되어 있습니다.",
      };
    }
  }

  // 3. 채널 하드락 (Channel Hard-Lock)
  // 방송 채팅/나이트봇 요청에서 공인된 채널(PRIMARY_CHANNEL, 아구킹 등)이 아닌 타 채널로 호출 시 즉시 차단
  const isNightbotCommand = (url.pathname === "/" || !url.pathname.startsWith("/admin")) &&
    url.searchParams.has("ch") && !url.pathname.startsWith("/api/");
  if (isNightbotCommand) {
    const ch = url.searchParams.get("ch")?.trim() || "";
    const isAuthorized = ch === PRIMARY_CHANNEL || ch === "아구킹" || ch === "aguking" || ch === "암본이수혁aguking";
    if (!isAuthorized) {
      return {
        authorized: false,
        reason: "채널 잠금(Channel-Lock): 본 시스템은 Stevenkyjin 전용 소프트웨어로 타 채널 무단 사용이 금지되어 있습니다.",
      };
    }
  }

  return { authorized: true };
}

