/**
 * Cuadre línea por línea de MoneyCars (enero-agosto 2026) con el chat y el detalle por auto del Excel:
 *  - ventas mixtas "(inno …)": se quita de MoneyCars la parte de Innomundo (ya está registrada en Innomundo)
 *  - devoluciones/anulaciones del chat (N967 catalizador, N980, N1109): la pieza vuelve al inventario
 *  - N1192 (sin "$" en el chat) y la mitad Optra5 de N1032 que faltaban
 *  - reparto por auto según el Excel
 *
 *   npx tsx scripts/cuadrar-ene-ago-detalle.ts <excel-moneycars.json> <carpeta-respaldo>           -> simulación
 *   npx tsx scripts/cuadrar-ene-ago-detalle.ts <excel-moneycars.json> <carpeta-respaldo> --commit  -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { categoryCode } from "../src/lib/sku";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const round = (n: number) => Math.round(n * 100) / 100;
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
const MARK = "cuadrada con chat y Excel (ene-ago)";

const DETAIL: Record<string, string> = {
  "SPARK1 PLOMO": "Spark 1", "AVEO EMOTION 1": "Aveo Emotion 1", "TOYOTA COROLLA1": "Corolla 1", "SPARK2 ROJO": "Spark 2",
  "OPTRA1 VERDE": "Optra 1", "TOYOTA YARIS": "Yaris", OPTRA2: "Optra 2", "TOYOTA COROLLA 2": "Corolla 2", SANDERO: "Sandero",
  "OPTRA 3": "Optra 3", "CORSA EVO 1": "Corsa Evolution 1", POLO: "Polo", "LOGAN2 AZUL": "Logan 2", "COROLLA 2010": "Corolla 3",
  "LOGAN3 NEGRO": "Logan 3", "CORSA EVO3": "Corsa Evolution 3", "COROLLA4 CIELO": "Corolla 4", "OPTRA B 4": "Optra 4",
  "MAZDA 5": "5", "CORSA EVO2": "Corsa Evolution 2", "OPTRA 5 DORA": "Optra 5", "CORSA EVO4": "Corsa Evolution 4",
  "CORSA EVO5": "Corsa Evolution 5", "RENAULT LOGAN": "Logan 1", "SPARK R3": "Spark 3", "XTRAIL T30": "X-Trail T30",
  "SPARK R4": "Spark 4", "MAZDA ALLEGRO1": "Allegro 1", "MAZDA ALLEGRO2": "Allegro 2", OPTRA6: "Optra 6",
};

type Fix = {
  total?: number; // total que corresponde a MoneyCars
  amounts?: Record<string, number>; // reparto por auto confirmado
  moves?: [RegExp | null, string, string?][]; // [texto de la pieza, auto destino, auto origen]
  why: string;
};
const inno = (x: number) => `sin la parte de Innomundo ($${x})`;
// clave: "N-mes"
const FIXES: Record<string, Fix> = {
  "908-1": { total: 130, amounts: { Yaris: 20, "Corolla 3": 20, "Corolla 4": 90 }, why: "total del chat $130" },
  "949-2": { amounts: { "Optra 3": 35, "Optra 5": 513 }, moves: [[/^(?!.*pisadera)/i, "Optra 5"]], why: "solo la pisadera es de Optra3" },
  "967-2": { total: 145, why: "se devolvió el catalizador ($60)" },
  "975-2": { amounts: { "Logan 3": 20, "Logan 2": 200 }, moves: [[/cig/i, "Logan 2"]], why: "reparto del Excel" },
  "980-2": { total: 0, why: "regresó al inventario; se cambió por chapa de Innomundo" },
  "982-2": { total: 40, why: inno(5) },
  "966-2": { total: 330, why: inno(70) },
  "1002-3": { total: 70, why: inno(30) },
  "1003-3": { total: 30, amounts: { "Corolla 2": 10, "Corolla 4": 20 }, why: inno(10) },
  "1011-3": { amounts: { "Corsa Evolution 2": 40, "Corsa Evolution 4": 25 }, why: "reparto del Excel" },
  "1012-3": { total: 95, amounts: { "Optra 1": 5, "Optra 4": 90 }, why: inno(5) },
  "1024-3": { total: 85, amounts: { "Spark 1": 40, "Spark 2": 45 }, why: inno(35) },
  "1025-3": { total: 45, amounts: { "Logan 3": 25, Sandero: 20 }, why: inno(5) },
  "1032-3": { total: 100, why: "faltaba la mitad de Optra5" },
  "1037-3": { total: 70, amounts: { Sandero: 40, "Logan 2": 30 }, why: inno(40) },
  "1038-3": { total: 20, why: inno(140) },
  "1049-3": { total: 15, why: inno(15) },
  "1062-3": { total: 20, moves: [[null, "Corsa Evolution 4", "Corsa Evolution 2"]], why: `${inno(20)}; en el Excel es Corsa Evo4` },
  "1067-3": { total: 20, why: inno(70) },
  "1076-4": { total: 30, why: inno(5) },
  "1079-4": { total: 140, why: inno(40) },
  "1083-4": { amounts: { "Corsa Evolution 2": 30, "Corsa Evolution 3": 160 }, moves: [[/Evo2|tri.ngulo/i, "Corsa Evolution 2"]], why: "reparto del Excel" },
  "1089-4": { total: 70, why: inno(60) },
  "1104-4": { total: 30, why: inno(35) },
  "1109-4": { total: 0, why: "anulada, se devolvió $60 al cliente (21/4)" },
  "1115-4": { total: 85, why: inno(30) },
  "1118-4": { total: 35, why: inno(20) },
  "1120-4": { total: 80, why: inno(120) },
  "1142-5": { total: 20, why: inno(70) },
  "1150-5": { total: 45, why: inno(5) },
  "1152-5": { total: 35, why: inno(40) },
  "1155-5": { amounts: { "Corolla 2": 30, "Corolla 4": 370 }, moves: [[null, "Corolla 4", "Aveo Emotion 1"]], why: "la columna de dirección es de Corolla4" },
  "1161-5": { total: 20, why: inno(20) },
  "1168-5": { total: 80, amounts: { "Logan 3": 30, "Optra 4": 50 }, why: inno(25) },
  "1130-6": { total: 23, amounts: { "Logan 2": 20, "Logan 3": 3 }, why: inno(2) },
  "1183-6": { total: 270, why: inno(50) },
  "1189-6": { total: 60, amounts: { "Optra 4": 20, "Optra 5": 40 }, why: inno(10) },
  "1190-6": { total: 15, why: inno(10) },
  "1193-6": { amounts: { "Optra 1": 15, "Optra 5": 50 }, why: "reparto del Excel" },
  "1201-6": { total: 5, why: inno(100) },
  "1210-6": { total: 100, why: inno(50) },
  "1214-6": { total: 80, amounts: { "Corolla 1": 40, "Corolla 4": 40 }, why: inno(80) },
  "1215-6": { total: 60, why: inno(30) },
  "1218-6": { total: 95, why: inno(5) },
  "1234-6": { total: 60, why: inno(20) },
  "1240-6": { total: 370, why: inno(10) },
  "1247-6": { total: 50, why: inno(20) },
  "1252-6": { amounts: { "Logan 3": 80, Sandero: 5 }, why: "reparto del Excel" },
  "1268-7": { total: 110, amounts: { "Optra 4": 60, "Optra 5": 50 }, why: inno(20) },
  "1273-7": { total: 60, amounts: { "Optra 1": 30, "Optra 3": 30 }, why: inno(10) },
  "1274-7": { total: 280, amounts: { "Optra 2": 40, "Optra 4": 240 }, why: inno(20) },
  "1275-7": { total: 185, why: inno(35) },
  "1285-7": { total: 205, amounts: { "Spark 3": 10, "Spark 4": 195 }, why: inno(45) },
  "1290-7": { total: 250, why: inno(15) },
  "1292-7": { total: 14, why: inno(10) },
  "1300-7": { amounts: { "Spark 2": 35, "Spark 3": 40 }, why: "reparto del Excel" },
  "1320-7": { amounts: { "Spark 1": 50, "Spark 4": 40 }, why: "reparto del Excel" },
  "1324-7": { total: 90, why: inno(30) },
  "1325-7": { amounts: { "Spark 3": 3, "Spark 4": 45 }, why: "reparto del Excel" },
  "1335-7": { total: 90, why: inno(30) },
  "1341-8": { total: 210, why: inno(20) },
  "1342-8": { total: 80, why: inno(60) },
  "1344-8": { total: 55, why: inno(5) },
  "1372-8": { total: 1250, amounts: { "Optra 2": 640, "Optra 3": 20, "Optra 4": 360, "Optra 5": 230 }, why: inno(50) },
  "1374-8": { total: 2, why: inno(50) },
  "1379-8": { total: 20, why: inno(10) },
  "1386-8": { total: 180, amounts: { "Spark 4": 130, "Spark 2": 50 }, why: inno(20) },
};

type It = { id: string | null; partId: string | null; saleId: string | null; model: string; text: string; price: number; remove?: boolean; moved?: boolean };
type Line = { key: string; month: number; items: It[]; saleIds: string[]; current: Map<string, number>; total: number; result?: Map<string, number>; fix?: Fix; created?: { n: string; date: Date; why: string } };

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const excel = JSON.parse(fs.readFileSync(process.argv[2], "utf8")) as { detail: { month: number; vehicle: string; amounts: number[] }[] };
  const sales = await prisma.sale.findMany({
    where: { business: "MONEYCARS", saleDate: { gte: new Date(2026, 0, 1), lt: new Date(2026, 8, 1) } },
    include: { items: { include: { part: { include: { sourceVehicle: true, partType: { include: { category: true } } } } }, orderBy: { id: "asc" } } },
    orderBy: { saleDate: "asc" },
  });
  if (sales.some((s) => s.notes?.includes(MARK))) return console.log("Ya está cuadrado.");
  const vehicles = await prisma.sourceVehicle.findMany({ where: { business: "MONEYCARS" } });
  const vid = new Map(vehicles.map((v) => [v.model, v.id]));

  const lines = new Map<string, Line>();
  for (const s of sales) {
    if (Number(s.totalAmount) === 0) continue; // registros en $0
    const n = /N(\d{2,4})\b/.exec(s.notes ?? "")?.[1];
    const month = s.saleDate.getMonth() + 1;
    const key = n ? `${n}-${month}` : s.id;
    const line: Line = lines.get(key) ?? { key, month, items: [], saleIds: [], current: new Map(), total: 0, fix: FIXES[key] };
    line.saleIds.push(s.id);
    for (const i of s.items)
      line.items.push({ id: i.id, partId: i.partId, saleId: s.id, model: i.part.sourceVehicle?.model ?? "", text: `${i.part.notes ?? ""} ${i.part.partType.name}`, price: Number(i.priceSold) });
    lines.set(key, line);
  }
  const missing = Object.keys(FIXES).filter((k) => !lines.has(k));
  if (missing.length) throw new Error(`No encontré las líneas: ${missing.join(", ")}`);

  // ventas que no estaban registradas
  const nueva = (n: string, date: Date, model: string, parts: [string, number][], why: string) => {
    const key = `${n}-${date.getMonth() + 1}`;
    if (lines.has(key)) throw new Error(`N${n} ya existe`);
    const total = round(parts.reduce((a, p) => a + p[1], 0));
    lines.set(key, {
      key, month: date.getMonth() + 1, saleIds: [], current: new Map(), total, created: { n, date, why },
      items: parts.map(([text, price]) => ({ id: null, partId: null, saleId: null, model, text, price })),
    });
  };
  nueva("1192", new Date(2026, 5, 8, 17, 27), "Optra 5", [["Vidrio Puerta delantera RH", 97.5], ["Puerta delantera RH", 97.5]], "no tenía $ en el chat");
  nueva("1106", new Date(2026, 3, 17, 17, 58), "Corolla 4", [["Foco de guardafango", 20]], "tu Excel la cuenta en MoneyCars Corolla4 (el chat dice inno Corolla rojo)");

  for (const l of lines.values()) {
    const f = l.fix;
    if (f?.moves) {
      for (const [re, to, from] of f.moves)
        for (const it of l.items) {
          if (from ? it.model !== from : !re!.test(it.text)) continue;
          if (it.model !== to) Object.assign(it, { model: to, moved: true });
        }
    }
    if (l.key === "967-2") {
      const cat = l.items.find((i) => /Vendida como: catalizador/i.test(i.text))!;
      cat.remove = true;
    }
    if (f?.total === 0) l.items.forEach((i) => (i.remove = true));
    if (l.key === "1032-3") l.items.push({ id: null, partId: null, saleId: l.saleIds[0], model: "Optra 5", text: "Catalizador", price: 50 });
    const cur = new Map<string, number>();
    for (const i of l.items) if (!i.remove) cur.set(i.model, round((cur.get(i.model) ?? 0) + i.price));
    l.current = cur;
    l.total = f?.total ?? (f?.amounts ? round(Object.values(f.amounts).reduce((a, b) => a + b, 0)) : round([...cur.values()].reduce((a, b) => a + b, 0)));
  }

  // ---------- reparto por auto
  const summary: string[] = [];
  for (let month = 1; month <= 8; month++) {
    const pool = new Map<string, number[]>();
    let excelTotal = 0;
    for (const e of excel.detail.filter((d) => d.month === month)) {
      pool.set(DETAIL[e.vehicle], [...e.amounts]);
      excelTotal += e.amounts.reduce((a, b) => a + b, 0);
    }
    const take = (m: string, a: number) => {
      const list = pool.get(m) ?? [];
      const k = list.findIndex((x) => same(x, a));
      if (k < 0) return false;
      list.splice(k, 1);
      return true;
    };
    const ls = [...lines.values()].filter((l) => l.month === month && l.total > 0 && ![...l.current.keys()].includes(""));
    const warn: string[] = [];
    for (const l of ls.filter((x) => x.fix?.amounts)) {
      l.result = new Map(Object.entries(l.fix!.amounts!));
      for (const [m, a] of l.result) if (!take(m, a)) warn.push(`N${l.key}: ${m} ${a} no está en el Excel`);
    }
    const free = ls.filter((x) => !x.fix?.amounts);
    for (const l of free.filter((x) => x.current.size === 1)) {
      const m = [...l.current.keys()][0];
      l.result = new Map([[m, l.total]]);
      if (!take(m, l.total)) warn.push(`N${l.key.split("-")[0].slice(0, 8)}: ${m} ${l.total} no está en el Excel`);
    }
    // ventas de varios autos: búsqueda del reparto que calce el mayor número de ventas
    const multi = free.filter((x) => x.current.size > 1);
    let best: (number[] | null)[] = [];
    let bestScore = -1;
    let nodes = 0;
    const chosen: (number[] | null)[] = [];
    const options = (l: Line) => {
      const models = [...l.current.keys()];
      const out: number[][] = [];
      const pick: number[] = [];
      const rec = (k: number, acc: number) => {
        if (k === models.length) {
          if (same(acc, l.total)) out.push([...pick]);
          return;
        }
        for (const x of new Set(pool.get(models[k]) ?? [])) {
          if (acc + x > l.total + 0.005) continue;
          pick[k] = x;
          rec(k + 1, acc + x);
        }
      };
      rec(0, 0);
      const dist = (o: number[]) => o.reduce((a, x, k) => a + Math.abs(x - l.current.get(models[k])!), 0);
      return out.sort((a, b) => dist(a) - dist(b));
    };
    multi.sort((a, b) => options(a).length - options(b).length);
    const dfs = (i: number, score: number) => {
      if (++nodes > 400000 || score + (multi.length - i) <= bestScore) return;
      if (i === multi.length) {
        bestScore = score;
        best = [...chosen];
        return;
      }
      const models = [...multi[i].current.keys()];
      for (const o of options(multi[i])) {
        const used: [string, number][] = [];
        let ok = true;
        for (let k = 0; k < models.length; k++) {
          if (take(models[k], o[k])) used.push([models[k], o[k]]);
          else {
            ok = false;
            break;
          }
        }
        if (ok) {
          chosen[i] = o;
          dfs(i + 1, score + 1);
        }
        for (const [m, a] of used) pool.get(m)!.push(a);
        if (bestScore === multi.length) return;
      }
      chosen[i] = null;
      dfs(i + 1, score);
    };
    dfs(0, 0);
    multi.forEach((l, i) => {
      const models = [...l.current.keys()];
      const o = best[i];
      if (o) {
        l.result = new Map(models.map((m, k) => [m, o[k]]));
        models.forEach((m, k) => take(m, o[k]));
      } else {
        // sin calce: se mantiene la proporción actual
        const sum = [...l.current.values()].reduce((a, b) => a + b, 0);
        let acc = 0;
        l.result = new Map(
          models.map((m, k) => {
            const v = k === models.length - 1 ? round(l.total - acc) : round((l.current.get(m)! * l.total) / sum);
            acc += v;
            return [m, v];
          }),
        );
        warn.push(`N${l.key}: sin calce exacto [${models.map((m) => `${m} ${l.result!.get(m)}`).join("; ")}]`);
      }
    });
    const noVehicle = [...lines.values()].filter((l) => l.month === month && l.current.has(""));
    const sys = ls.reduce((a, l) => a + l.total, 0);
    const scrap = noVehicle.reduce((a, l) => a + l.total, 0);
    summary.push(
      `\nMes ${month}: Excel (detalle) ${round(excelTotal)} | sistema por vehículo ${round(sys)} | chatarra aparte ${round(scrap)} | diferencia ${round(sys - excelTotal)}`,
    );
    if (warn.length) summary.push("  " + warn.join("\n  "));
    const left = [...pool].filter(([, v]) => v.length);
    if (left.length) summary.push("  del Excel sin usar: " + left.map(([m, v]) => `${m}: ${v.join(",")}`).join(" | "));
  }
  console.log(summary.join("\n"));
  if (!COMMIT) return;

  // ---------- aplicar
  const backup = path.join(process.argv[3], `respaldo-ene-ago-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(sales));
  console.log("\nRespaldo:", backup);

  const catalog = await prisma.partType.findMany({ where: { business: "MONEYCARS", catalog: true }, include: { category: true } });
  const employees = await prisma.employee.findMany();
  const createPart = async (text: string, model: string, price: number) => {
    const type = catalog.find((t) => t.name.toLowerCase() === text.toLowerCase());
    const categoryName = type?.category.name ?? "Otro";
    const [{ nextval }] = await prisma.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('part_sku_seq')`;
    const typeId =
      type?.id ??
      (
        await prisma.partType.create({
          data: {
            business: "MONEYCARS",
            name: text,
            categoryId: (await prisma.category.findFirstOrThrow({ where: { name: "Otro" } })).id,
            description: "Migrado de WhatsApp (ene-ago 2026)",
          },
        })
      ).id;
    return prisma.part.create({
      data: {
        business: "MONEYCARS", sku: `${categoryCode(categoryName)}-${nextval.toString().padStart(6, "0")}`, partTypeId: typeId,
        sourceVehicleId: vid.get(model)!, condition: "USED_GOOD", status: "SOLD", cost: 0, price, notes: `Vendida como: ${text}`,
      },
    });
  };

  const touched = new Set<string>();
  const reasons = new Map<string, string>();
  for (const l of lines.values()) {
    // precios por pieza según el reparto
    const newPrices = new Map<It, number>();
    if (l.result) {
      for (const [m, amount] of l.result) {
        const its = l.items.filter((i) => !i.remove && i.model === m);
        const cur = round(its.reduce((a, i) => a + i.price, 0));
        if (same(cur, amount)) its.forEach((i) => newPrices.set(i, i.price));
        else {
          const each = Math.floor((amount / its.length) * 100) / 100;
          its.forEach((i, k) => newPrices.set(i, k === its.length - 1 ? round(amount - each * (its.length - 1)) : each));
        }
      }
    }
    if (l.created) {
      const { n, date, why } = l.created;
      const employee = employees.find((e) => e.name === (n === "1192" ? "Martin" : "Ale"));
      const sale = await prisma.sale.create({
        data: { business: "MONEYCARS", employeeId: employee?.id, saleDate: date, totalAmount: l.total, notes: `Migrado de WhatsApp N${n} — ${MARK}: ${why}` },
      });
      for (const it of l.items) {
        const part = await createPart(it.text, it.model, it.price);
        await prisma.saleItem.create({ data: { saleId: sale.id, partId: part.id, priceSold: it.price } });
      }
      continue;
    }
    for (const it of l.items) {
      if (it.remove) {
        await prisma.saleItem.delete({ where: { id: it.id! } });
        await prisma.part.update({ where: { id: it.partId! }, data: { status: "AVAILABLE" } });
        touched.add(it.saleId!);
        continue;
      }
      const price = newPrices.get(it) ?? it.price;
      if (!it.id) {
        const part = await createPart(it.text, it.model, price);
        await prisma.saleItem.create({ data: { saleId: it.saleId!, partId: part.id, priceSold: price } });
        touched.add(it.saleId!);
        continue;
      }
      if (!it.moved && same(price, it.price)) continue;
      await prisma.saleItem.update({ where: { id: it.id }, data: { priceSold: price } });
      await prisma.part.update({ where: { id: it.partId! }, data: { price, ...(it.moved ? { sourceVehicleId: vid.get(it.model)! } : {}) } });
      touched.add(it.saleId!);
    }
    if (l.fix) for (const id of l.saleIds) {
      touched.add(id);
      reasons.set(id, l.fix.why);
    }
  }
  for (const id of touched) {
    const s = await prisma.sale.findUniqueOrThrow({ where: { id }, include: { items: true } });
    const total = round(s.items.reduce((a, i) => a + Number(i.priceSold), 0));
    const why = reasons.get(id);
    await prisma.sale.update({ where: { id }, data: { totalAmount: total, ...(why ? { notes: `${s.notes ?? ""} — ${MARK}: ${why}` } : {}) } });
  }
  console.log(`Aplicado. Ventas modificadas: ${touched.size}`);
}

main().finally(() => prisma.$disconnect());
