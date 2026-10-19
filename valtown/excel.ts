/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// excel.ts — HTTP 진입점 로더. 실제 코드는 비공개 저장소의 excel.js 번들이다.
import { load, loadFailed } from "./app.ts";

export default async function (req: Request): Promise<Response> {
  let handler: (req: Request) => Promise<Response>;
  try {
    handler = (await load("excel.js")).default as typeof handler;
  } catch (err) {
    return loadFailed("excel.js", err);
  }
  return handler(req);
}
