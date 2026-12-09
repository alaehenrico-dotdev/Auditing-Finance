import { Prisma } from "@prisma/client";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BackupError, decodeSnapshot, encodeSnapshot, insertOrder, reviveRow } from "./snapshot.js";
import { buildSql, quote, sqlValue } from "./sqlDump.js";
import { ZipFileReader, ZipFileWriter } from "./zip.js";

const tables = { User: [{ id: 1, createdAt: "2026-01-02T03:04:05.000Z" }], Report: [] };

describe("snapshot", () => {
  it("round-trips and keeps the counts", () => {
    const snap = decodeSnapshot(encodeSnapshot(tables, "m1"), ["User", "Report"], "m1");
    expect(snap.counts).toEqual({ User: 1, Report: 0 });
    expect(snap.tables.User[0]).toEqual(tables.User[0]);
  });

  it("refuses a backup from a NEWER database version", () => {
    expect(() => decodeSnapshot(encodeSnapshot(tables, "m2"), ["User", "Report"], "m1")).toThrow(/newer database version/);
  });

  it("accepts a backup from an OLDER version: new tables are empty, removed ones ignored", () => {
    const snap = decodeSnapshot(encodeSnapshot({ User: [{ id: 1 }], Old: [{ id: 5 }] }, "m1"), ["User", "Report"], "m2");
    expect(snap.olderVersion).toBe(true);
    expect(snap.tables).toEqual({ User: [{ id: 1 }], Report: [] });
    expect(snap.counts).toEqual({ User: 1, Report: 0 });
    expect(decodeSnapshot(encodeSnapshot(tables, "m1"), ["User", "Report"], "m1").olderVersion).toBe(false);
  });

  it("drops columns the system no longer has when reviving a row", () => {
    expect(reviveRow({ id: 1, gone: "x" }, [], ["id"])).toEqual({ id: 1 });
  });

  it("refuses an edited file (checksum)", () => {
    const edited = JSON.parse(encodeSnapshot(tables, "m1").toString());
    edited.tables.User[0].id = 99;
    expect(() => decodeSnapshot(Buffer.from(JSON.stringify(edited)), ["User", "Report"], "m1")).toThrow(/checksum/);
  });

  it("refuses files that are not backups", () => {
    expect(() => decodeSnapshot(Buffer.from("hello"), ["User"], "m1")).toThrow(BackupError);
    expect(() => decodeSnapshot(Buffer.from("{}"), ["User"], "m1")).toThrow(/not a backup/);
  });

  it("refuses a backup missing a table", () => {
    expect(() => decodeSnapshot(encodeSnapshot(tables, "m1"), ["User", "Report", "Slip"], "m1")).toThrow(/missing the Slip/);
  });

  it("revives dates", () => {
    expect(reviveRow({ a: "2026-01-02T03:04:05.000Z", b: "x" }, ["a"]).a).toBeInstanceOf(Date);
    expect(() => reviveRow({ a: "nope" }, ["a"])).toThrow(BackupError);
  });
});

describe("insertOrder", () => {
  it("puts parents before children", () => {
    const order = insertOrder([{ name: "B", dependsOn: ["A"], dateFields: [] }, { name: "A", dependsOn: [], dateFields: [] }, { name: "C", dependsOn: ["B", "A"], dateFields: [] }]);
    expect(order).toEqual(["A", "B", "C"]);
  });

  it("orders every real model (no cycles) with User first", () => {
    const models = Prisma.dmmf.datamodel.models.map((m) => ({
      name: m.name,
      dependsOn: m.fields.filter((f) => f.kind === "object" && (f.relationFromFields?.length ?? 0) > 0).map((f) => f.type),
      dateFields: [],
    }));
    const order = insertOrder(models);
    expect(order).toHaveLength(models.length);
    expect(order.indexOf("User")).toBeLessThan(order.indexOf("Report"));
    expect(order.indexOf("Report")).toBeLessThan(order.indexOf("ExpenseLine"));
  });
});

describe("zip files", () => {
  let dir = "";
  beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), "zip-test-")); });
  afterAll(async () => { await rm(dir, { recursive: true, force: true }); });

  it("writes a real zip (PK header) that reads back; incompressible data is stored", async () => {
    const path = join(dir, "a.zip");
    const text = Buffer.from("x".repeat(5000));
    const noise = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919 + (i >> 3) * 104729) & 0xff));
    const w = await ZipFileWriter.create(path);
    await w.add("a.txt", text);
    await w.add("uploads/b.jpg", noise, 1);
    const size = await w.finish();
    const r = await ZipFileReader.open(path);
    expect(r.names()).toEqual(["a.txt", "uploads/b.jpg"]);
    expect((await r.read("a.txt", 1e6)).equals(text)).toBe(true);
    expect((await r.read("uploads/b.jpg", 1e6)).equals(noise)).toBe(true);
    await expect(r.read("c.txt", 1e6)).rejects.toThrow();
    await expect(r.read("a.txt", 100)).rejects.toThrow(/too large/);
    await r.close();
    expect(size).toBeLessThan(text.length + noise.length);
  });

  it("refuses damaged or non-zip files", async () => {
    const path = join(dir, "b.zip");
    const w = await ZipFileWriter.create(path);
    await w.add("a.txt", Buffer.from("hello hello hello hello"));
    await w.finish();
    const bad = join(dir, "c.zip");
    const raw = Buffer.from(await (await import("node:fs/promises")).readFile(path));
    raw[35] ^= 0xff; // inside the entry's data
    await writeFile(bad, raw);
    const r = await ZipFileReader.open(bad);
    await expect(r.read("a.txt", 1e6)).rejects.toThrow();
    await r.close();
    await writeFile(join(dir, "d.zip"), "not a zip at all");
    await expect(ZipFileReader.open(join(dir, "d.zip"))).rejects.toThrow();
  });
});

describe("sql copy", () => {
  it("escapes text and formats each type", () => {
    // input: O'Neil, a backslash, a space, a newline  ->  output: 'O\'Neil\\ \n'
    expect(quote("O'Neil\\ \n")).toBe("'O\\'Neil\\\\ \\n'");
    expect(sqlValue(null, "string")).toBe("NULL");
    expect(sqlValue(true, "boolean")).toBe("1");
    expect(sqlValue("1234.50", "decimal")).toBe("1234.50");
    expect(sqlValue("2026-01-02T03:04:05.678Z", "date")).toBe("'2026-01-02 03:04:05.678'");
    expect(() => sqlValue("1; DROP TABLE x", "decimal")).toThrow();
  });

  it("builds a transaction of INSERTs, parents first", () => {
    const sql = buildSql({ A: [{ id: 1, n: "x'y" }], B: [] }, [{ name: "A", columns: [{ name: "id", type: "number" }, { name: "n", type: "string" }] }, { name: "B", columns: [{ name: "id", type: "number" }] }], { createdAt: "now", migration: "m1", counts: {} });
    expect(sql).toContain("START TRANSACTION;");
    expect(sql).toContain("INSERT INTO `A` (`id`, `n`) VALUES\n(1, 'x\\'y');");
    expect(sql).not.toContain("INSERT INTO `B`");
    expect(sql.trimEnd().endsWith("COMMIT;")).toBe(true);
  });
});

describe("backup scope", () => {
  it("a no-accounts backup carries its scope and refuses to hold accounts", () => {
    const ok = decodeSnapshot(encodeSnapshot({ User: [], Report: [] }, "m1", "no-accounts"), ["User", "Report"], "m1");
    expect(ok.scope).toBe("no-accounts");
    expect(() => decodeSnapshot(encodeSnapshot(tables, "m1", "no-accounts"), ["User", "Report"], "m1")).toThrow(/no accounts/);
  });

  it("refuses a backup with no scope", () => {
    const raw = JSON.parse(encodeSnapshot(tables, "m1").toString());
    delete raw.scope;
    expect(() => decodeSnapshot(Buffer.from(JSON.stringify(raw)), ["User", "Report"], "m1")).toThrow(/does not say/);
  });
});
