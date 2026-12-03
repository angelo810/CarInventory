/**
 * Cuadra octubre y noviembre de 2026 con el chat de Innomundo y con el Excel de MoneyCars.
 *
 *  1. Innomundo: las ventas "(inno ...)" registradas desde el chat de MoneyCars toman el precio y la fecha
 *     exactos del chat de Innomundo; se agrega la venta nueva de diciembre.
 *  2. MoneyCars: la parte de MoneyCars de cada venta mezclada = total del chat - precio de Innomundo.
 *  3. MoneyCars: el reparto entre vehículos de cada venta se toma del detalle por auto del Excel.
 *
 *   npx tsx scripts/cuadrar-oct-nov-excel.ts <excel.json>            -> simulación
 *   npx tsx scripts/cuadrar-oct-nov-excel.ts <excel.json> --commit   -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { buildCatalog, matchPiece } from "../src/lib/part-matcher";
import { categoryCode } from "../src/lib/sku";
import { inferCategory } from "../src/lib/categorize";

const COMMIT = process.argv.includes("--commit");
const EXCEL = process.argv.find((a) => a.endsWith(".json"))!;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

const round = (n: number) => Math.round(n * 100) / 100;

// Precios y fechas de Innomundo, copiados de su chat (octubre y noviembre 2026)
const d = (month: number, day: number, h: number, m: number) => new Date(2026, month - 1, day, h, m, 0);
const INNO: Record<string, { amount: number; date: Date }> = {
  "1454": { amount: 5, date: d(10, 6, 17, 58) },
  "1470": { amount: 30, date: d(10, 14, 18, 42) },
  "1474": { amount: 40, date: d(10, 14, 18, 43) },
  "1478": { amount: 65, date: d(10, 17, 14, 40) },
  "1482": { amount: 10, date: d(10, 17, 14, 41) },
  "1497": { amount: 170, date: d(10, 26, 17, 29) },
  "1499": { amount: 200, date: d(10, 26, 17, 48) },
  "1504": { amount: 30, date: d(10, 29, 17, 41) },
  "1503": { amount: 300, date: d(10, 30, 16, 52) },
  "1508": { amount: 25, date: d(11, 5, 17, 50) },
  "1514": { amount: 30, date: d(11, 10, 17, 53) },
  "1519": { amount: 65, date: d(11, 10, 17, 54) },
  "1520": { amount: 10, date: d(11, 11, 17, 59) },
  "1521": { amount: 20, date: d(11, 11, 18, 0) },
  "1533": { amount: 45, date: d(11, 20, 12, 19) },
  "1540": { amount: 30, date: d(11, 23, 17, 52) },
  "1541": { amount: 35, date: d(11, 23, 17, 52) },
  "1543": { amount: 50, date: d(11, 27, 18, 36) },
  "1548": { amount: 25, date: d(11, 27, 18, 38) },
  "1550": { amount: 40, date: d(11, 27, 18, 39) },
};
// venta nueva en el chat de Innomundo (diciembre)
const NEW_INNO = { date: d(12, 2, 19, 0), text: "Cilindro", vehicle: "Logan Crema", amount: 5 };

// encabezados del detalle del Excel -> modelo del vehículo en el sistema
const EXCEL_VEHICLE: Record<string, string> = {
  "SPARK1 PLOMO": "Spark 1", "AVEO EMOTION 1": "Aveo Emotion 1", "TOYOTA COROLLA1": "Corolla 1", "SPARK2 ROJO": "Spark 2",
  "OPTRA1 VERDE": "Optra 1", "TOYOTA YARIS": "Yaris", OPTRA2: "Optra 2", "TOYOTA COROLLA 2": "Corolla 2", SANDERO: "Sandero",
  "OPTRA 3": "Optra 3", "CORSA EVO 1": "Corsa Evolution 1", POLO: "Polo", "LOGAN2 AZUL": "Logan 2", "COROLLA 2010": "Corolla 3",
  "LOGAN3 NEGRO": "Logan 3", "CORSA EVO3": "Corsa Evolution 3", "COROLLA4 CIELO": "Corolla 4", "OPTRA B 4": "Optra 4",
  "MAZDA 5": "5", "CORSA EVO2": "Corsa Evolution 2", "OPTRA 5 DORA": "Optra 5", "CORSA EVO4": "Corsa Evolution 4",
  "CORSA EVO5": "Corsa Evolution 5", "RENAULT LOGAN": "Logan 1", "SPARK R3": "Spark 3", "XTRAIL T30": "X-Trail T30",
  "SPARK R4": "Spark 4", "MAZDA ALLEGRO1": "Allegro 1", "MAZDA ALLEGRO2": "Allegro 2", OPTRA6: "Optra 6",
};

type Excel = { detail: { month: number; vehicle: string; amounts: number[] }[] };

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const excel = JSON.parse(fs.readFileSync(EXCEL, "utf8")) as Excel;
  const vehicles = await prisma.sourceVehicle.findMany({ select: { id: true, business: true, model: true } });
  const mcVehicle = new Map(vehicles.filter((v) => v.business === "MONEYCARS").map((v) => [v.model, v.id]));
  const modelOf = new Map(vehicles.map((v) => [v.id, v.model]));

  const load = (business: "MONEYCARS" | "INNOMUNDO") =>
    prisma.sale.findMany({
      where: { business, notes: { contains: "2026, chat)" } },
      include: { items: { include: { part: { include: { partType: true } } }, orderBy: { id: "asc" } } },
      orderBy: { saleDate: "asc" },
    });
  const mc = await load("MONEYCARS");
  const inno = await load("INNOMUNDO");
  const numberOf = (notes: string | null) => /N(\d{4})\b/.exec(notes ?? "")?.[1] ?? "";

  // --- total del chat por número N (antes de cuadrar = parte MoneyCars + parte Innomundo)
  const target = new Map<string, number>(); // N -> total que corresponde a MoneyCars
  for (const s of mc) {
    const n = numberOf(s.notes);
    const i = inno.find((x) => numberOf(x.notes) === n && n);
    const chatTotal = Number(s.totalAmount) + (i ? Number(i.totalAmount) : 0);
    target.set(s.id, i ? round(chatTotal - INNO[n].amount) : Number(s.totalAmount));
  }
  // una venta que ya se cuadró antes no debe volver a recalcularse con valores nuevos
  if (mc.some((s) => (s.notes ?? "").includes("cuadrada con Excel"))) throw new Error("Ya está cuadrado.");

  // --- N1496 "mazda6" es el Mazda 5 en el Excel
  const n1496 = mc.find((s) => numberOf(s.notes) === "1496");

  // --- grupos (venta, vehículo) y reparto según el Excel
  type Group = { saleId: string; n: string; month: number; model: string; items: (typeof mc)[number]["items"]; amount?: number };
  const groups: Group[] = [];
  for (const s of mc) {
    const by = new Map<string, (typeof mc)[number]["items"]>();
    for (const it of s.items) {
      let model = it.part.sourceVehicleId ? modelOf.get(it.part.sourceVehicleId)! : "";
      if (s.id === n1496?.id) model = "5";
      by.set(model, [...(by.get(model) ?? []), it]);
    }
    for (const [model, items] of by) groups.push({ saleId: s.id, n: numberOf(s.notes), month: s.saleDate.getMonth() + 1, model, items });
  }

  const pool = new Map<string, number[]>(); // `${model}|${month}` -> montos del Excel sin usar
  for (const e of excel.detail) {
    if (e.month !== 10 && e.month !== 11) continue;
    const model = EXCEL_VEHICLE[e.vehicle];
    if (!model) throw new Error(`Encabezado del Excel sin vehículo: ${e.vehicle}`);
    pool.set(`${model}|${e.month}`, [...e.amounts]);
  }
  const available = (g: Group) => pool.get(`${g.model}|${g.month}`) ?? [];
  const take = (g: Group, amount: number) => {
    const list = available(g);
    const i = list.findIndex((x) => Math.abs(x - amount) < 0.005);
    if (i < 0) throw new Error("monto no disponible");
    list.splice(i, 1);
    g.amount = amount;
  };

  const bySale = new Map<string, Group[]>();
  for (const g of groups) bySale.set(g.saleId, [...(bySale.get(g.saleId) ?? []), g]);

  // pasada 1: ventas de un solo vehículo cuyo total está tal cual en el Excel
  for (const [saleId, gs] of bySale) {
    const t = target.get(saleId)!;
    if (gs.length === 1 && available(gs[0]).some((x) => Math.abs(x - t) < 0.005)) take(gs[0], t);
  }
  // pasada 2: ventas de varios vehículos: una combinación de montos del Excel que sume el total
  for (const [saleId, gs] of bySale) {
    if (gs.length < 2) continue;
    const t = target.get(saleId)!;
    const pick: number[] = [];
    const dfs = (k: number, sum: number): boolean => {
      if (k === gs.length) return Math.abs(sum - t) < 0.005;
      for (const x of available(gs[k])) {
        if (sum + x > t + 0.005) continue;
        pick[k] = x;
        if (dfs(k + 1, sum + x)) return true;
      }
      return false;
    };
    if (dfs(0, 0)) gs.forEach((g, k) => take(g, pick[k]));
  }

  // --- reporte
  const solved = [...bySale.values()].filter((gs) => gs.every((g) => g.amount !== undefined));
  const unsolved = [...bySale.entries()].filter(([, gs]) => !gs.every((g) => g.amount !== undefined));
  console.log(`MoneyCars: ${bySale.size} ventas | cuadran exacto con el Excel: ${solved.length} | sin cuadrar: ${unsolved.length}`);
  console.log("\nCambios de reparto:");
  for (const gs of bySale.values()) {
    const changes = gs.filter((g) => g.amount !== undefined && Math.abs(g.amount - g.items.reduce((a, i) => a + Number(i.priceSold), 0)) > 0.02);
    if (changes.length) console.log(`  N${gs[0].n}: ` + gs.map((g) => `${g.model || "sin vehículo"} ${round(g.items.reduce((a, i) => a + Number(i.priceSold), 0))} -> ${g.amount ?? "?"}`).join(" | "));
  }
  console.log("\nSin cuadrar (total del chat que corresponde a MoneyCars y vehículos):");
  for (const [saleId, gs] of unsolved) console.log(`  N${gs[0].n || "(sin N)"} mes ${gs[0].month} total ${target.get(saleId)} : ${gs.map((g) => `${g.model || "sin vehículo"}`).join(" + ")}`);
  console.log("\nMontos del Excel que no se usaron:");
  for (const [k, list] of pool) if (list.length) console.log(`  ${k}: ${list.join(", ")}`);

  const innoTotals = Object.values(INNO).reduce((a, x) => a + x.amount, 0) + NEW_INNO.amount;
  console.log(`\nInnomundo oct-nov (chat): ${innoTotals - NEW_INNO.amount} | nueva de diciembre: ${NEW_INNO.amount}`);

  if (!COMMIT) return;

  // --- aplicar MoneyCars
  const spread = (total: number, count: number) => {
    const each = Math.floor((total / count) * 100) / 100;
    return Array.from({ length: count }, (_, i) => (i === count - 1 ? round(total - each * (count - 1)) : each));
  };
  for (const [saleId, gs] of bySale) {
    const sale = mc.find((s) => s.id === saleId)!;
    const t = target.get(saleId)!;
    const exact = gs.every((g) => g.amount !== undefined);
    if (!exact) {
      // sin detalle en el Excel: solo se ajusta el total (ventas mezcladas), repartido entre sus piezas
      if (Math.abs(t - Number(sale.totalAmount)) < 0.005) continue;
      const prices = spread(t, sale.items.length);
      for (let i = 0; i < sale.items.length; i++) {
        await prisma.saleItem.update({ where: { id: sale.items[i].id }, data: { priceSold: prices[i] } });
        await prisma.part.update({ where: { id: sale.items[i].partId }, data: { price: prices[i] } });
      }
    } else {
      for (const g of gs) {
        const prices = spread(g.amount!, g.items.length);
        for (let i = 0; i < g.items.length; i++) {
          await prisma.saleItem.update({ where: { id: g.items[i].id }, data: { priceSold: prices[i] } });
          const vehicle = saleId === n1496?.id ? { sourceVehicleId: mcVehicle.get("5")! } : {};
          await prisma.part.update({ where: { id: g.items[i].partId }, data: { price: prices[i], ...vehicle } });
        }
      }
    }
    const base = (sale.notes ?? "").replace(/ — total repartido en partes iguales con \w+, revisar/, "");
    await prisma.sale.update({ where: { id: saleId }, data: { totalAmount: t, notes: exact ? `${base} — cuadrada con Excel` : base } });
  }

  // --- aplicar Innomundo
  for (const s of inno) {
    const n = numberOf(s.notes);
    const x = INNO[n];
    if (!x) throw new Error(`Venta de Innomundo N${n} sin precio en la lista`);
    let prices = spread(x.amount, s.items.length);
    // N1497: el Excel de Innomundo separa el Spark plomo ($50) del Spark naranja ($120)
    if (n === "1497") {
      const model = (it: (typeof s.items)[number]) => modelOf.get(it.part.sourceVehicleId ?? "") ?? "";
      const naranja = s.items.filter((it) => model(it) === "Spark LT Naranja").length;
      const parts = spread(120, naranja);
      let k = 0;
      prices = s.items.map((it) => (model(it) === "Spark LT Naranja" ? parts[k++] : 50));
    }
    for (let i = 0; i < s.items.length; i++) {
      await prisma.saleItem.update({ where: { id: s.items[i].id }, data: { priceSold: prices[i] } });
      await prisma.part.update({ where: { id: s.items[i].partId }, data: { price: prices[i] } });
    }
    const month = x.date.getMonth() === 9 ? "octubre" : "noviembre";
    await prisma.sale.update({
      where: { id: s.id },
      data: { totalAmount: x.amount, saleDate: x.date, notes: `Migrado de WhatsApp Innomundo N${n} (${month} 2026, chat) — cuadrada con chat de Innomundo` },
    });
  }

  // --- venta nueva de diciembre (Innomundo)
  const marker = "Migrado de WhatsApp Innomundo (diciembre 2026, chat) cilindro Logan crema";
  if (!(await prisma.sale.findFirst({ where: { business: "INNOMUNDO", notes: marker } }))) {
    const catalogRows = await prisma.partType.findMany({ where: { business: "INNOMUNDO", catalog: true, zone: { not: null } }, select: { id: true, name: true, zone: true, categoryId: true } });
    const match = matchPiece(NEW_INNO.text, buildCatalog(catalogRows.map((c) => ({ id: c.id, name: c.name, zone: c.zone! }))));
    const categories = await prisma.category.findMany();
    let partTypeId: string;
    let categoryName: string;
    if (match && match.score >= 0.99) {
      partTypeId = match.entry.id;
      categoryName = categories.find((c) => c.id === catalogRows.find((r) => r.id === match.entry.id)!.categoryId)!.name;
    } else {
      categoryName = inferCategory(NEW_INNO.text);
      const type = await prisma.partType.create({
        data: { business: "INNOMUNDO", name: NEW_INNO.text, categoryId: (categories.find((c) => c.name === categoryName) ?? categories.find((c) => c.name === "Otro")!).id, description: `Migrado de WhatsApp (diciembre 2026, chat): "Cilindro Logan crema 5$"` },
      });
      partTypeId = type.id;
    }
    const seq = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('part_sku_seq') AS n`;
    const vehicle = vehicles.find((v) => v.business === "INNOMUNDO" && v.model === NEW_INNO.vehicle);
    const esteban = await prisma.employee.findFirst({ where: { name: "Esteban" } });
    const part = await prisma.part.create({
      data: { business: "INNOMUNDO", sku: `${categoryCode(categoryName)}-${seq[0].n.toString().padStart(6, "0")}`, partTypeId, sourceVehicleId: vehicle?.id ?? null, condition: "USED_GOOD", status: "SOLD", cost: 0, price: NEW_INNO.amount, notes: "Vendida como: Cilindro" },
    });
    await prisma.sale.create({
      data: { business: "INNOMUNDO", employeeId: esteban?.id, saleDate: NEW_INNO.date, totalAmount: NEW_INNO.amount, notes: marker, items: { create: [{ partId: part.id, priceSold: NEW_INNO.amount }] } },
    });
  }
  console.log("\nAplicado.");
}

main().finally(() => prisma.$disconnect());
