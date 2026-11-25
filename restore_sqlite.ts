// 2026.10.31 Ver. 2.4.13
/**
 * Copyright (c) 2026 Stevenkyjin. All rights reserved.
 *
 * [PROPRIETARY & CONFIDENTIAL]
 * 본 소스코드는 Stevenkyjin의 독점 자산입니다.
 * 저작권자의 명시적 서면 허가 없는 무단 복제, 수정, 배포, 2차적 저작물 작성을 엄격히 금지합니다.
 * Unauthorized copying, modification, or distribution is strictly prohibited.
 */

// restore_sqlite.ts — SQLite 표 교체를 분리해 실패 주입 테스트가 가능하도록 한다.

export type RestoreSqlite = {
  execute: (q: string | { sql: string; args?: unknown[] }) => Promise<{
    columns?: string[];
    rows?: unknown[][];
  }>;
  batch?: (
    qs: { sql: string; args?: unknown[] }[],
    mode?: string,
  ) => Promise<unknown>;
};

export async function assertExcelTablesExist(
  sqlite: RestoreSqlite,
  tables: readonly string[],
): Promise<void> {
  if (!tables.length || tables.some((table) => !/^[a-z_]+$/.test(table))) {
    throw new Error("SQLite 표 이름 목록이 올바르지 않습니다.");
  }
  const placeholders = tables.map(() => "?").join(", ");
  const result = await sqlite.execute({
    sql: `SELECT name FROM sqlite_master WHERE type = ? AND name IN (${placeholders})`,
    args: ["table", ...tables],
  });
  const found = new Set(
    (result.rows ?? []).flatMap((row) =>
      typeof row[0] === "string" ? [row[0]] : []
    ),
  );
  const missing = tables.filter((table) => !found.has(table));
  if (missing.length) {
    throw new Error(
      `복원 전에 필요한 SQLite 표가 없습니다: ${missing.join(", ")}. 스키마를 자동 생성하지 않고 중단했습니다.`,
    );
  }
}

export async function replaceExcelTable(
  sqlite: RestoreSqlite,
  table: string,
  columns: string[],
  rows: unknown[][],
): Promise<void> {
  // 호출자는 고정된 테이블 이름을 사용하지만, 이 경계에서도 SQL 식별자를 검증한다.
  if (!/^[a-z_]+$/.test(table) || !columns.length ||
    columns.some((column) => !/^[a-z_]+$/.test(column)) ||
    new Set(columns).size !== columns.length) {
    throw new Error("SQLite 표 또는 컬럼 이름이 올바르지 않습니다.");
  }
  if (rows.some((row) => !Array.isArray(row) || row.length !== columns.length)) {
    throw new Error(`${table} 표의 행 길이가 컬럼 수와 맞지 않습니다.`);
  }

  const statements: { sql: string; args: unknown[] }[] = [
    { sql: `DELETE FROM ${table}`, args: [] },
  ];
  const per = Math.max(1, Math.floor(500 / columns.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    statements.push({
      sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES ` +
        chunk.map(() => `(${columns.map(() => "?").join(", ")})`).join(", "),
      args: chunk.flatMap((row) => row),
    });
  }
  if (sqlite.batch) await sqlite.batch(statements, "write");
  else for (const statement of statements) await sqlite.execute(statement);
}
