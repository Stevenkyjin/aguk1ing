// 2026.11.11 Ver. 2.4.23
// ban_matching_test.ts — YouTube 숨겨진 사용자 명단 매칭(A) 및 영구 숨김 DB 영구 보존(C) 테스트
import { assertEquals, assertMatch, assert } from "jsr:@std/assert@1";
import type { BlobStore } from "./core.ts";
import {
  deletePermanentBan,
  listPermanentBans,
  listSavedBans,
  matchBansWithStudio,
  parseStudioHiddenInput,
  savePermanentBan,
  unbanUser,
  YT_BAN_PREFIX,
  YT_PERM_BAN_PREFIX,
} from "./youtube_mod.ts";
import { kstFullNow } from "./notify.ts";

function createMockBlob(init: Record<string, unknown> = {}): BlobStore & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = { ...init };
  return {
    data,
    getJSON: async (key: string) => data[key],
    setJSON: async (key: string, value: unknown) => {
      data[key] = value;
    },
    delete: async (key: string) => {
      delete data[key];
    },
    list: async (prefix = "") => {
      return Object.keys(data)
        .filter((k) => k.startsWith(prefix))
        .map((key) => ({ key }));
    },
  } as unknown as BlobStore & { data: Record<string, unknown> };
}

Deno.test("parseStudioHiddenInput: 다양한 유튜브 스튜디오 입력 서식을 파싱한다", () => {
  const input = `
    @user-abc123
    홍길동 (@gildong)
    https://www.youtube.com/channel/UC1234567890123456789012
    https://www.youtube.com/@super_spammer
    ×
    이순신
    x
    UCabcdefabcdefabcdefabcd
  `;

  const parsed = parseStudioHiddenInput(input);
  assertEquals(parsed.length, 6);

  // 1. @user-abc123
  assertEquals(parsed[0].handle, "@user-abc123");
  assertEquals(parsed[0].displayName, "@user-abc123");

  // 2. 홍길동 (@gildong)
  assertEquals(parsed[1].displayName, "홍길동");
  assertEquals(parsed[1].handle, "@gildong");

  // 3. channel URL
  assertEquals(parsed[2].channelId, "UC1234567890123456789012");

  // 4. handle URL
  assertEquals(parsed[3].handle, "@super_spammer");

  // 5. 이순신
  assertEquals(parsed[4].displayName, "이순신");

  // 6. direct Channel ID
  assertEquals(parsed[5].channelId, "UCabcdefabcdefabcdefabcd");
});

Deno.test("savePermanentBan & listPermanentBans & deletePermanentBan: 영구 숨김 DB가 7일 TTL에 영향받지 않고 영구 보존된다", async () => {
  const blob = createMockBlob();

  const saved = await savePermanentBan(blob, {
    channelId: "UCtest_channel_00000001",
    displayName: "악성도배자",
    banId: "ban_id_123",
    reason: "단시간 동일/유사 문장 도배 3차 누적 (영구 숨김)",
    source: "spam",
    timestamp: Date.now() - 30 * 86400 * 1000, // 30일 전
  });

  assertEquals(saved.channelId, "UCtest_channel_00000001");
  assertEquals(saved.displayName, "악성도배자");
  assertMatch(saved.kstTime, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} KST$/);
  assertEquals(saved.reason, "단시간 동일/유사 문장 도배 3차 누적 (영구 숨김)");

  // 30일 전이어도 영구 목록에 유지됨
  const list = await listPermanentBans(blob);
  assertEquals(list.length, 1);
  assertEquals(list[0].channelId, "UCtest_channel_00000001");
  assertEquals(list[0].reason, "단시간 동일/유사 문장 도배 3차 누적 (영구 숨김)");

  // 삭제 테스트
  const ok = await deletePermanentBan(blob, "UCtest_channel_00000001");
  assertEquals(ok, true);
  const afterList = await listPermanentBans(blob);
  assertEquals(afterList.length, 0);
});

Deno.test("listPermanentBans: 과거 yt_ban_*에 저장된 permanent 레코드도 자동 마이그레이션하여 병합한다", async () => {
  const blob = createMockBlob();

  // 기존 레거시 yt_ban_ 레코드 시뮬레이션
  const legacyKey = YT_BAN_PREFIX + "video999_UClegacy_channel_00001";
  await blob.setJSON(legacyKey, {
    banId: "legacy_ban_1",
    kind: "permanent",
    seconds: 0,
    at: new Date(Date.now() - 10 * 86400 * 1000).toISOString(),
    displayName: "과거차단유저",
    reason: "시청자 신고 3차 누적",
  });

  const list = await listPermanentBans(blob);
  assertEquals(list.length, 1);
  assertEquals(list[0].channelId, "UClegacy_channel_00001");
  assertEquals(list[0].displayName, "과거차단유저");
  assertEquals(list[0].reason, "시청자 신고 3차 누적");

  // yt_perm_ban_ 키로 자동 저장(마이그레이션) 확인
  const migrated = await blob.getJSON(YT_PERM_BAN_PREFIX + "UClegacy_channel_00001");
  assert(migrated !== null);
});

Deno.test("matchBansWithStudio: 유튜브 스튜디오 명단과 봇 DB 대조 시 일치, 스튜디오 단독, 봇 단독으로 정확히 분류하고 사유/시간을 제공한다", async () => {
  const blob = createMockBlob();

  // 1. 봇 DB에 영구 차단 등록
  await savePermanentBan(blob, {
    channelId: "UCmatched_channel_0001",
    displayName: "도배범",
    reason: "단시간 동일/유사 문장 도배 3차 누적",
    source: "spam",
    timestamp: Date.now() - 3600 * 1000,
  });

  await savePermanentBan(blob, {
    channelId: "UCbot_only_channel_002",
    displayName: "신고누적자",
    reason: "시청자 신고 누적 영구 숨김",
    source: "report",
    timestamp: Date.now() - 7200 * 1000,
  });

  // 2. 유튜브 스튜디오 입력값 (1명 일치, 1명 스튜디오 단독)
  const studioInput = `
    UCmatched_channel_0001
    @studio_only_user (유튜브직접차단)
  `;

  const result = await matchBansWithStudio(blob, studioInput);
  assertEquals(result.ok, true);
  assertEquals(result.summary.totalStudio, 2);
  assertEquals(result.summary.totalBot, 2);
  assertEquals(result.summary.matchedCount, 1);
  assertEquals(result.summary.studioOnlyCount, 1);
  assertEquals(result.summary.botOnlyCount, 1);

  // 일치 항목 검증: 사유 및 시간 필수 확인
  const matched = result.items.find((x) => x.status === "matched");
  assert(matched !== undefined);
  assertEquals(matched.channelId, "UCmatched_channel_0001");
  assertEquals(matched.reason, "단시간 동일/유사 문장 도배 3차 누적");
  assertMatch(matched.bannedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} KST$/);

  // 유튜브 단독 항목 검증
  const studioOnly = result.items.find((x) => x.status === "studio_only");
  assert(studioOnly !== undefined);
  assertEquals(studioOnly.reason, "유튜브 스튜디오 직접 등록 (봇 기록 없음 - 스트리머/매니저 수동 차단)");
  assertEquals(studioOnly.bannedAt, "-");

  // 봇 단독 항목 검증
  const botOnly = result.items.find((x) => x.status === "bot_only");
  assert(botOnly !== undefined);
  assertEquals(botOnly.channelId, "UCbot_only_channel_002");
  assertEquals(botOnly.reason, "시청자 신고 누적 영구 숨김");
  assertMatch(botOnly.bannedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} KST$/);
});

Deno.test("API: /admin/youtube-permanent-bans 및 /admin/youtube-match-bans 엔드포인트 동작 검증", async () => {
  const blob = createMockBlob();
  await savePermanentBan(blob, {
    channelId: "UCadmin_test_ch000000001",
    displayName: "테스트도배범",
    reason: "단시간 5회 도배 3차 제재",
    source: "spam",
    timestamp: Date.now() - 1000,
  });

  const pw = "test-secret-password-123";
  const s = crypto.getRandomValues(new Uint8Array(16));
  const it = 100000;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pw),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const h = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: s, iterations: it },
      key,
      256,
    ),
  );
  const b = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  const pbkdf2Str = `pbkdf2$${it}$${b(s)}$${b(h)}`;

  Deno.env.set("ADMIN_ACCOUNTS", `admin:${pbkdf2Str}`);
  try {
    const authHeader = "Basic " + btoa(`admin:${pw}`);
    const origin = "https://aguking.val.run";

    // 1. GET /admin/youtube-permanent-bans
    const { handleYoutubePermanentBans, handleYoutubeMatchBans, handleYoutubePermanentBanSave } = await import("./youtube_mod.ts");
    const getReq = new Request(`${origin}/admin/youtube-permanent-bans`, {
      headers: {
        authorization: authHeader,
        "cf-connecting-ip": "1.2.3.4",
      },
    });
    const getRes = await handleYoutubePermanentBans(getReq, new URL(getReq.url), blob);
    assertEquals(getRes.status, 200);
    const getData = await getRes.json();
    assertEquals(getData.ok, true);
    assertEquals(getData.total, 1);
    assertEquals(getData.bans[0].channelId, "UCadmin_test_ch000000001");
    assertEquals(getData.bans[0].reason, "단시간 5회 도배 3차 제재");

    // 2. POST /admin/youtube-match-bans
    const matchReq = new Request(`${origin}/admin/youtube-match-bans`, {
      method: "POST",
      headers: {
        authorization: authHeader,
        "content-type": "application/json",
        "cf-connecting-ip": "1.2.3.4",
        origin: origin,
      },
      body: JSON.stringify({
        input: "UCadmin_test_ch000000001\n@new_studio_user",
      }),
    });
    const matchRes = await handleYoutubeMatchBans(matchReq, new URL(matchReq.url), blob);
    assertEquals(matchRes.status, 200);
    const matchData = await matchRes.json();
    assertEquals(matchData.ok, true);
    assertEquals(matchData.summary.matchedCount, 1);
    assertEquals(matchData.summary.studioOnlyCount, 1);
    assertEquals(matchData.summary.botOnlyCount, 0);

    // 3. POST /admin/youtube-permanent-ban-save
    const saveReq = new Request(`${origin}/admin/youtube-permanent-ban-save`, {
      method: "POST",
      headers: {
        authorization: authHeader,
        "content-type": "application/json",
        "cf-connecting-ip": "1.2.3.4",
        origin: origin,
      },
      body: JSON.stringify({
        channelId: "UCsynced_user_000000001",
        displayName: "스튜디오동기화유저",
        reason: "유튜브 스튜디오 숨김 사용자 동기화",
      }),
    });
    const saveRes = await handleYoutubePermanentBanSave(saveReq, new URL(saveReq.url), blob);
    assertEquals(saveRes.status, 200);
    const saveData = await saveRes.json();
    assertEquals(saveData.ok, true);
    assertEquals(saveData.saved.channelId, "UCsynced_user_000000001");
    assertEquals(saveData.saved.reason, "유튜브 스튜디오 숨김 사용자 동기화");
  } finally {
    Deno.env.delete("ADMIN_ACCOUNTS");
  }
});

