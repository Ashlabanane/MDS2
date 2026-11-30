// Génère les icônes PWA (PNG) sans dépendance : carré arrondi bleu + colis blanc.
import fs from "node:fs";
import zlib from "node:zlib";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function png(size, { maskable = false } = {}) {
  const bg = [0x25, 0x63, 0xeb];
  const rows = [];
  const radius = maskable ? 0 : size * 0.22;
  const inset = maskable ? size * 0.2 : size * 0.12; // zone sûre pour les icônes masquables
  const box = { x0: inset + size * 0.12, x1: size - inset - size * 0.12, y0: inset + size * 0.18, y1: size - inset - size * 0.12 };
  const lid = box.y0 + (box.y1 - box.y0) * 0.28;
  const stroke = Math.max(2, size * 0.045);
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const inside = radius === 0 || dx * dx + dy * dy <= radius * radius;
      const inBox = x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
      const onEdge =
        inBox &&
        (x - box.x0 < stroke || box.x1 - x < stroke || y - box.y0 < stroke || box.y1 - y < stroke || Math.abs(y - lid) < stroke / 2 ||
          (Math.abs(x - (box.x0 + box.x1) / 2) < stroke / 2 && y < lid));
      const [r, g, b] = onEdge ? [255, 255, 255] : bg;
      row.push(r, g, b, inside ? 255 : 0);
    }
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

fs.mkdirSync("public/icons", { recursive: true });
fs.writeFileSync("public/icons/icon-192.png", png(192));
fs.writeFileSync("public/icons/icon-512.png", png(512));
fs.writeFileSync("public/icons/icon-maskable-512.png", png(512, { maskable: true }));
fs.writeFileSync("public/icons/apple-touch-icon.png", png(180, { maskable: true }));
console.log("Icônes générées dans public/icons");

