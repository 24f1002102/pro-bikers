/**
 * Canvas-drawn textures for the ride: the sign/text atlas, the cloud sprite and the ground mask
 * (R = urban, G = sea, B = sand). Everything is original artwork drawn at runtime: no image downloads.
 */
import { ATLAS_H, ATLAS_W, SLOTS, gantrySlot, yearSlot, type Slot } from "./atlas";
import { rng } from "./geometry";
import type { World } from "./world";

const HEAD = `"Overpass", Arial, Helvetica, sans-serif`;

export async function fontsReady(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`900 120px ${HEAD}`), document.fonts.load(`800 60px ${HEAD}`), document.fonts.load(`600 40px ${HEAD}`)]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  } catch {
    /* fall back to system fonts */
  }
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "center" | "left" = "center") {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let cx = align === "center" ? x - total / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = "left";
  chars.forEach((c, i) => {
    ctx.fillText(c, cx, y);
    cx += widths[i] + spacing;
  });
  ctx.textAlign = prev;
  return total;
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, max: number, width: number, spacing = 0) {
  let size = max;
  for (; size > 10; size -= 2) {
    ctx.font = `${weight} ${size}px ${HEAD}`;
    if (ctx.measureText(text).width + spacing * text.length < width) break;
  }
  return size;
}

function bikeIcon(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: string, lw: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const r = 0.34 * s;
  const rear = [x - 0.5 * s, y];
  const front = [x + 0.5 * s, y];
  const bb = [x - 0.06 * s, y + 0.05 * s];
  const seat = [x - 0.2 * s, y - 0.48 * s];
  const head = [x + 0.38 * s, y - 0.52 * s];
  ctx.beginPath();
  ctx.arc(rear[0], rear[1], r, 0, Math.PI * 2);
  ctx.moveTo(front[0] + r, front[1]);
  ctx.arc(front[0], front[1], r, 0, Math.PI * 2);
  ctx.moveTo(rear[0], rear[1]);
  ctx.lineTo(bb[0], bb[1]);
  ctx.lineTo(seat[0], seat[1]);
  ctx.lineTo(rear[0], rear[1]);
  ctx.moveTo(bb[0], bb[1]);
  ctx.lineTo(head[0], head[1] + 0.12 * s);
  ctx.lineTo(front[0], front[1]);
  ctx.moveTo(seat[0], seat[1]);
  ctx.lineTo(head[0], head[1]);
  ctx.lineTo(head[0] + 0.1 * s, head[1] - 0.06 * s);
  ctx.moveTo(seat[0] - 0.12 * s, seat[1] - 0.06 * s);
  ctx.lineTo(seat[0] + 0.1 * s, seat[1] - 0.06 * s);
  ctx.stroke();
  ctx.restore();
}

export function drawAtlas(years: string[], gantries: { title: string; place: string }[]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  const ctx = c.getContext("2d")!;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const rand = rng(42);

  /* painted road years: white thermoplastic paint, slightly worn */
  years.forEach((y, i) => {
    const s = yearSlot(i);
    ctx.save();
    ctx.beginPath();
    ctx.rect(s.x, s.y, s.w, s.h);
    ctx.clip();
    ctx.fillStyle = "rgba(250,250,246,0.96)";
    const size = fitFont(ctx, y, 900, 176, s.w - 40, 10);
    ctx.font = `900 ${size}px ${HEAD}`;
    spaced(ctx, y, s.x + s.w / 2, s.y + s.h / 2 + size * 0.06, 10);
    ctx.globalCompositeOperation = "destination-out";
    for (let k = 0; k < 260; k++) {
      ctx.fillStyle = `rgba(0,0,0,${0.15 + rand() * 0.5})`;
      ctx.fillRect(s.x + rand() * s.w, s.y + rand() * s.h, 1 + rand() * 4, 1 + rand() * 3);
    }
    ctx.restore();
  });

  /* gantry signs: navy panel, cyan rule, the real road name above the chapter title */
  gantries.forEach(({ title: text, place }, i) => {
    const s = gantrySlot(i);
    ctx.save();
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(s.x, s.y, s.w, s.h);
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 5;
    ctx.strokeRect(s.x + 14, s.y + 14, s.w - 28, s.h - 28);
    ctx.fillStyle = "#00c2f2";
    ctx.fillRect(s.x + 14, s.y + 14, s.w - 28, 12);
    ctx.fillStyle = "#5fd8f7";
    const pl = place.toUpperCase();
    const ps = fitFont(ctx, pl, 700, 34, s.w - 120, 4);
    ctx.font = `700 ${ps}px ${HEAD}`;
    spaced(ctx, pl, s.x + s.w / 2, s.y + 72, 4);
    ctx.fillStyle = "#ffffff";
    const size = fitFont(ctx, text, 800, 76, s.w - 120, 6);
    ctx.font = `800 ${size}px ${HEAD}`;
    spaced(ctx, text, s.x + s.w / 2, s.y + 150, 6);
    ctx.restore();
  });

  drawShopFacade(ctx, SLOTS.shopFacade);
  drawShopSign(ctx, SLOTS.shopSign);
  drawBalajiFront(ctx, SLOTS.balajiFront, rand);
  drawBalajiSign(ctx, SLOTS.balajiSign);
  return c;
}

function drawShopFacade(ctx: CanvasRenderingContext2D, s: Slot) {
  ctx.save();
  ctx.translate(s.x, s.y);
  const { w, h } = s;
  ctx.fillStyle = "#15191e";
  ctx.fillRect(0, 0, w, h);
  // three glass bays + a door, warm interior light
  const bays = [
    [60, 40, 600, 400],
    [700, 40, 260, 400],
    [1088, 40, 260, 400],
    [1388, 40, 600, 400],
  ];
  bays.forEach(([x, y, bw, bh], i) => {
    const g = ctx.createLinearGradient(0, y, 0, y + bh);
    g.addColorStop(0, "#fff1d6");
    g.addColorStop(0.55, "#f5d7a4");
    g.addColorStop(1, "#b98957");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, bw, bh);
    // shelving + floor line
    ctx.fillStyle = "rgba(60,40,25,0.25)";
    ctx.fillRect(x, y + bh * 0.82, bw, 4);
    if (i === 0 || i === 3) {
      for (let k = 0; k < 3; k++) bikeIcon(ctx, x + 110 + k * 190, y + bh * 0.66, 150, "#1b1f24", 9);
      ctx.fillStyle = "rgba(0,168,214,0.9)";
      ctx.fillRect(x + 20, y + 26, bw - 40, 10);
      // wall of helmets / wheels at the back
      ctx.strokeStyle = "rgba(40,30,20,0.35)";
      ctx.lineWidth = 6;
      for (let k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.arc(x + 70 + k * 115, y + 110, 34, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      // door glass: a person-height silhouette of a mechanic stand
      ctx.strokeStyle = "rgba(30,24,18,0.55)";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(x + bw / 2, y + bh * 0.9);
      ctx.lineTo(x + bw / 2, y + bh * 0.45);
      ctx.lineTo(x + bw / 2 + 60, y + bh * 0.4);
      ctx.stroke();
    }
    // reflection streaks
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, bw, bh);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    for (let k = -1; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(x + k * 260 + 80, y);
      ctx.lineTo(x + k * 260 + 190, y);
      ctx.lineTo(x + k * 260 + 30, y + bh);
      ctx.lineTo(x + k * 260 - 80, y + bh);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = "#0b0d10";
    ctx.lineWidth = 14;
    ctx.strokeRect(x, y, bw, bh);
  });
  // door handles
  ctx.fillStyle = "#c9d1d8";
  ctx.fillRect(950, 220, 8, 90);
  ctx.fillRect(1090, 220, 8, 90);
  ctx.fillStyle = "#0b0d10";
  ctx.fillRect(0, h - 40, w, 40);
  ctx.restore();
}

function drawShopSign(ctx: CanvasRenderingContext2D, s: Slot) {
  ctx.save();
  ctx.translate(s.x, s.y);
  const { w, h } = s;
  ctx.fillStyle = "#07090c";
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = "middle";
  // logo mark: a wheel with a cyan arc
  ctx.lineWidth = 14;
  ctx.strokeStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(220, h / 2, 82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#00c2f2";
  ctx.beginPath();
  ctx.arc(220, h / 2, 82, -Math.PI * 0.9, -Math.PI * 0.1);
  ctx.stroke();
  ctx.fillStyle = "#00c2f2";
  ctx.beginPath();
  ctx.arc(220, h / 2, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "rgba(0,194,242,0.65)";
  ctx.shadowBlur = 26;
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 158px ${HEAD}`;
  ctx.textAlign = "left";
  const wide = spaced(ctx, "PRO-BIKERS", 360, h / 2 + 12, 14, "left");
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#00c2f2";
  ctx.font = `700 46px ${HEAD}`;
  spaced(ctx, "SINCE 1975 · CHENNAI", 360 + wide + 70, h / 2 + 8, 8, "left");
  ctx.restore();
}

function drawBalajiFront(ctx: CanvasRenderingContext2D, s: Slot, rand: () => number) {
  ctx.save();
  ctx.translate(s.x, s.y);
  const { w, h } = s;
  ctx.fillStyle = "#3b3128";
  ctx.fillRect(0, 0, w, h);
  // open front: warm interior with hanging tyres and a counter
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#f0d9a8");
  g.addColorStop(1, "#a9784a");
  ctx.fillStyle = g;
  ctx.fillRect(40, 30, 640, h - 40);
  ctx.strokeStyle = "#2a2018";
  for (let k = 0; k < 7; k++) {
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(90 + k * 88, 92 + (k % 2) * 14, 36, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(90 + k * 88, 30);
    ctx.lineTo(90 + k * 88, 56 + (k % 2) * 14);
    ctx.stroke();
  }
  ctx.fillStyle = "#6b4a2c";
  ctx.fillRect(60, 190, 600, 70);
  ctx.fillStyle = "#4f3520";
  ctx.fillRect(60, 190, 600, 10);
  bikeIcon(ctx, 560, 160, 110, "#2a2018", 7);
  // half-closed rolling shutter on the right
  ctx.fillStyle = "#7f8f86";
  ctx.fillRect(720, 30, 264, h - 40);
  ctx.strokeStyle = "rgba(30,40,35,0.45)";
  ctx.lineWidth = 3;
  for (let y = 36; y < h - 12; y += 10) {
    ctx.beginPath();
    ctx.moveTo(720, y);
    ctx.lineTo(984, y);
    ctx.stroke();
  }
  // weathering
  for (let k = 0; k < 400; k++) {
    ctx.fillStyle = `rgba(40,30,20,${rand() * 0.12})`;
    ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 2 + rand() * 6);
  }
  ctx.restore();
}

function drawBalajiSign(ctx: CanvasRenderingContext2D, s: Slot) {
  ctx.save();
  ctx.translate(s.x, s.y);
  const { w, h } = s;
  ctx.fillStyle = "#7c2d1c";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#f1d48a";
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fbf0d4";
  ctx.font = `900 72px ${HEAD}`;
  const tw = spaced(ctx, "BALAJI CYCLES", 60, h / 2 + 6, 8, "left");
  ctx.fillStyle = "#f1d48a";
  ctx.font = `800 34px ${HEAD}`;
  spaced(ctx, "EST. 1975", 60 + tw + 50, h / 2 + 4, 4, "left");
  ctx.restore();
}

export function drawCloud(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d")!;
  const rand = rng(11);
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.7) * 150;
    const x = 256 + Math.cos(a) * r;
    const y = 256 + Math.sin(a) * r * 0.8;
    const rad = 50 + rand() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const tone = 235 + Math.floor(rand() * 20);
    g.addColorStop(0, `rgba(${tone},${tone},${Math.min(255, tone + 4)},0.34)`);
    g.addColorStop(0.6, `rgba(${tone},${tone},${tone},0.12)`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

/** Ground mask over the world bounds: R urban density, G sea, B sand. */
export function drawGroundMask(world: World, size = 1024): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const { minX, maxX, minZ, maxZ } = world.bounds;
  const sx = size / (maxX - minX);
  const sz = size / (maxZ - minZ);
  const X = (x: number) => (x - minX) * sx;
  const Z = (z: number) => (z - minZ) * sz;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = "lighter";
  // urban: building footprints, blurred into a density field
  ctx.save();
  ctx.filter = `blur(${Math.round(size / 90)}px)`;
  ctx.fillStyle = "rgba(255,0,0,0.55)";
  for (const f of world.footprints) {
    const r = Math.max(f.w, f.d) * 1.1;
    ctx.beginPath();
    ctx.arc(X(f.x), Z(f.z), r * sx, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  const poly = (pts: { x: number; z: number }[], color: string, blur: number) => {
    if (pts.length < 3) return;
    ctx.save();
    ctx.filter = blur ? `blur(${blur}px)` : "none";
    ctx.fillStyle = color;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z))));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  poly(world.sand, "rgb(0,0,255)", 1);
  poly(world.sea, "rgb(0,255,0)", 2);
  for (const r of world.rivers) poly(r, "rgb(0,255,0)", 1);
  return c;
}
