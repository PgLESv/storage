import { crc32 } from 'node:zlib';
/** Minimal ZIP, no compression, able to build archives a regular program would not. */
export function zip(entries: { name: string | Buffer; data?: Buffer | string; mode?: number }[]) {
	const parts: Buffer[] = [], central: Buffer[] = []; let at = 0;
	for (const e of entries) {
		const name = Buffer.from(e.name as string), data = Buffer.from((e.data ?? '') as string), utf8 = typeof e.name === 'string' ? 0x800 : 0;
		const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(utf8, 6); h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
		const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(0x031e, 4); c.writeUInt16LE(20, 6); h.copy(c, 8, 6, 30); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38); c.writeUInt32LE(at, 42);
		parts.push(h, name, data); central.push(c, name); at += 30 + name.length + data.length;
	}
	const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
	return Buffer.concat([...parts, cd, end]);
}
