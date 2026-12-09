import { open, unlink, type FileHandle } from "node:fs/promises";
import { deflateRaw, inflateRaw } from "node:zlib";
import { promisify } from "node:util";

/**
 * The zip support the backups need, working on a file so memory only ever holds one entry at a time:
 * ZipFileWriter appends entries to a new file, ZipFileReader reads named entries back. No dependency, no zip64
 * (so up to 65,534 entries and 4 GB in total, far beyond what this system holds).
 */
const deflate = promisify(deflateRaw);
const inflate = promisify(inflateRaw);
const MAX_ENTRIES = 65_534;
const MAX_TOTAL = 0xfff00000;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Zip stores time as MS-DOS fields. */
function dosStamp(d: Date): { time: number; date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

interface Entry { name: string; method: number; crc: number; packed: number; size: number; offset: number }

export class ZipFileWriter {
  private entries: Entry[] = [];
  private pos = 0;
  private constructor(private fh: FileHandle, private path: string, private stamp: { time: number; date: number }) {}

  /** Creates `path` (refuses to overwrite). */
  static async create(path: string, now = new Date()): Promise<ZipFileWriter> {
    return new ZipFileWriter(await open(path, "wx", 0o600), path, dosStamp(now));
  }

  /** Deflates the data; entries that do not shrink (photos, PDFs) are stored as they are. */
  async add(name: string, data: Buffer, level = 6): Promise<void> {
    if (this.entries.length >= MAX_ENTRIES) throw new Error("Too many files for one zip.");
    const nameBuf = Buffer.from(name, "utf8");
    const deflated = await deflate(data, { level });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const crc = crc32(data);
    const method = stored ? 0 : 8;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(this.stamp.time, 10);
    local.writeUInt16LE(this.stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const offset = this.pos;
    const all = Buffer.concat([local, nameBuf, body]);
    if (offset + all.length > MAX_TOTAL) throw new Error("The backup is too large for one zip file.");
    await this.fh.write(all, 0, all.length, offset);
    this.pos += all.length;
    this.entries.push({ name, method, crc, packed: body.length, size: data.length, offset });
  }

  /** Writes the directory and closes the file. */
  async finish(): Promise<number> {
    const parts: Buffer[] = [];
    for (const e of this.entries) {
      const nameBuf = Buffer.from(e.name, "utf8");
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(20, 4);
      c.writeUInt16LE(20, 6);
      c.writeUInt16LE(0x0800, 8);
      c.writeUInt16LE(e.method, 10);
      c.writeUInt16LE(this.stamp.time, 12);
      c.writeUInt16LE(this.stamp.date, 14);
      c.writeUInt32LE(e.crc, 16);
      c.writeUInt32LE(e.packed, 20);
      c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(nameBuf.length, 28);
      c.writeUInt32LE(e.offset, 42);
      parts.push(c, nameBuf);
    }
    const dir = Buffer.concat(parts);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(this.pos, 16);
    const tail = Buffer.concat([dir, end]);
    await this.fh.write(tail, 0, tail.length, this.pos);
    this.pos += tail.length;
    await this.fh.close();
    return this.pos;
  }

  /** Throws the half-written file away. */
  async abort(): Promise<void> {
    await this.fh.close().catch(() => undefined);
    await unlink(this.path).catch(() => undefined);
  }
}

export class ZipFileReader {
  private constructor(private fh: FileHandle, private entries: Map<string, Entry & { localAt: number }>) {}

  /** Throws Error("...") when the file is not a readable zip. */
  static async open(path: string): Promise<ZipFileReader> {
    const fh = await open(path, "r");
    try {
      const { size } = await fh.stat();
      const tailLen = Math.min(size, 22 + 65535);
      const tail = Buffer.alloc(tailLen);
      await fh.read(tail, 0, tailLen, size - tailLen);
      let eocd = -1;
      for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
      if (eocd < 0) throw new Error("not a zip");
      const count = tail.readUInt16LE(eocd + 10);
      const dirLen = tail.readUInt32LE(eocd + 12);
      const dirAt = tail.readUInt32LE(eocd + 16);
      if (dirAt + dirLen > size || dirLen > 64 * 1024 * 1024) throw new Error("broken zip directory");
      const dir = Buffer.alloc(dirLen);
      await fh.read(dir, 0, dirLen, dirAt);
      const entries = new Map<string, Entry & { localAt: number }>();
      let p = 0;
      for (let n = 0; n < count; n++) {
        if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) throw new Error("broken zip directory");
        if (dir.readUInt16LE(p + 8) & 1) throw new Error("encrypted zip");
        const nameLen = dir.readUInt16LE(p + 28);
        const name = dir.subarray(p + 46, p + 46 + nameLen).toString("utf8");
        entries.set(name, {
          name, method: dir.readUInt16LE(p + 10), crc: dir.readUInt32LE(p + 16), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24),
          offset: 0, localAt: dir.readUInt32LE(p + 42),
        });
        p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
      }
      return new ZipFileReader(fh, entries);
    } catch (e) {
      await fh.close();
      throw e;
    }
  }

  has(name: string) { return this.entries.has(name); }
  names() { return [...this.entries.keys()]; }

  /** One entry, checked against its stored size and CRC. `maxBytes` is checked before anything is inflated. */
  async read(name: string, maxBytes: number): Promise<Buffer> {
    const e = this.entries.get(name);
    if (!e) throw new Error(`${name} not in zip`);
    if (e.size > maxBytes) throw new Error("file too large");
    const head = Buffer.alloc(30);
    await this.fh.read(head, 0, 30, e.localAt);
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error("broken zip entry");
    const start = e.localAt + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
    const raw = Buffer.alloc(e.packed);
    const { bytesRead } = await this.fh.read(raw, 0, e.packed, start);
    if (bytesRead !== e.packed) throw new Error("truncated zip");
    const data = e.method === 0 ? raw : e.method === 8 ? await inflate(raw, { maxOutputLength: maxBytes }) : null;
    if (!data) throw new Error("unsupported zip method");
    if (data.length !== e.size || crc32(data) !== e.crc) throw new Error("zip checksum mismatch");
    return data;
  }

  async close() { await this.fh.close().catch(() => undefined); }
}

