/**
 * Con los Excel del usuario:
 *  1. MoneyCars ene-ago 2026: en las ventas de varios autos cuyo TOTAL coincide, usa el reparto por auto del Excel
 *     (el total de la venta no cambia). Lo que no calza queda como está.
 *  2. MoneyCars: inversión (costo de compra), fecha de compra y placa de cada vehículo; crea el Logan 4.
 *  3. Innomundo: la "Caja Spark negro 450$" (3/3/2026) se cuenta en febrero, como en su Excel.
 *
 *   npx tsx scripts/cuadrar-ene-ago-y-vehiculos.ts <excel-moneycars.json> <carpeta-respaldo>           -> simulación
 *   npx tsx scripts/cuadrar-ene-ago-y-vehiculos.ts <excel-moneycars.json> <carpeta-respaldo> --commit  -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const round = (n: number) => Math.round(n * 100) / 100;

const DETAIL: Record<string, string> = {
  "SPARK1 PLOMO": "Spark 1", "AVEO EMOTION 1": "Aveo Emotion 1", "TOYOTA COROLLA1": "Corolla 1", "SPARK2 ROJO": "Spark 2",
  "OPTRA1 VERDE": "Optra 1", "TOYOTA YARIS": "Yaris", OPTRA2: "Optra 2", "TOYOTA COROLLA 2": "Corolla 2", SANDERO: "Sandero",
  "OPTRA 3": "Optra 3", "CORSA EVO 1": "Corsa Evolution 1", POLO: "Polo", "LOGAN2 AZUL": "Logan 2", "COROLLA 2010": "Corolla 3",
  "LOGAN3 NEGRO": "Logan 3", "CORSA EVO3": "Corsa Evolution 3", "COROLLA4 CIELO": "Corolla 4", "OPTRA B 4": "Optra 4",
  "MAZDA 5": "5", "CORSA EVO2": "Corsa Evolution 2", "OPTRA 5 DORA": "Optra 5", "CORSA EVO4": "Corsa Evolution 4",
  "CORSA EVO5": "Corsa Evolution 5", "RENAULT LOGAN": "Logan 1", "SPARK R3": "Spark 3", "XTRAIL T30": "X-Trail T30",
  "SPARK R4": "Spark 4", "MAZDA ALLEGRO1": "Allegro 1", "MAZDA ALLEGRO2": "Allegro 2", OPTRA6: "Optra 6",
};
const TABLE: Record<string, string> = {
  "TOYOTA 1000": "1000", "NISSAN TIIDA": "Tiida", "RENAULT LOGAN": "Logan 1", "SPARK1 PLOMO": "Spark 1",
  "AVEO EMOTION1": "Aveo Emotion 1", "TOYOTA COROLLA 1": "Corolla 1", "SPARK 2 ROJO": "Spark 2", "OPTRA VERDE 1": "Optra 1",
  "TOYOTA YARIS": "Yaris", "OPTRA AZUL 2": "Optra 2", "TOYOTA COROLLA 2 BLANCO": "Corolla 2", "RENAULT SANDERO": "Sandero",
  "OPTRA ROJO": "Optra 3", "CORSA EVOLUCION1": "Corsa Evolution 1", "VOLKSVAGEN POLO": "Polo", "RENUALT LOGAN AZUL 2": "Logan 2",
  "COROLLA 2010": "Corolla 3", "MAZDA 5": "5", "CORSA EVOLUCION2": "Corsa Evolution 2", "RENAULT LOGAN 3 NEGRO": "Logan 3",
  "CORSA EVOLUTION3": "Corsa Evolution 3", "COROLLA 4 CIELO": "Corolla 4", "VITARA 3P": "Vitara 3P", "OPTRA 4 BLANCO": "Optra 4",
  "OPTRA 5 DORADO": "Optra 5", "CORSA EVO4": "Corsa Evolution 4", "CORSA EVO5": "Corsa Evolution 5", "SPARK R3": "Spark 3",
  "XTRAIL T30": "X-Trail T30", "SPARK R4": "Spark 4", "MAZDA ALLEGRO1": "Allegro 1", "MAZDA ALLEGRO2": "Allegro 2",
  OPTRA6: "Optra 6", LOGAN4: "Logan 4",
};

type Excel = {
  main: { plate: string; name: string; invest: number; bought: string }[];
  detail: { month: number; vehicle: string; amounts: number[] }[];
};

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const excel = JSON.parse(fs.readFileSync(process.argv[2], "utf8")) as Excel;
  const backupDir = process.argv[3];

  const sales = await prisma.sale.findMany({
    where: { business: "MONEYCARS", saleDate: { gte: new Date(2026, 0, 1), lt: new Date(2026, 8, 1) } },
    include: { items: { include: { part: { include: { sourceVehicle: true } } }, orderBy: { id: "asc" } } },
    orderBy: { saleDate: "asc" },
  });
  const vehicles = await prisma.sourceVehicle.findMany({ where: { business: "MONEYCARS" } });

  if (COMMIT) {
    const file = path.join(backupDir, `respaldo-cuadre-${Date.now()}.json`);
    fs.writeFileSync(
      file,
      JSON.stringify({
        vehicles,
        sales: sales.map((s) => ({ id: s.id, totalAmount: s.totalAmount, items: s.items.map((i) => ({ id: i.id, partId: i.partId, priceSold: i.priceSold })) })),
      }),
    );
    console.log("Respaldo:", file);
  }

  // ---------- 1) reparto por auto en ventas cuyo total coincide
  type Item = (typeof sales)[number]["items"][number];
  type Line = { key: string; month: number; items: Item[] };
  const lines = new Map<string, Line>();
  for (const s of sales) {
    const n = /N(\d{2,4})\b/.exec(s.notes ?? "")?.[1];
    const month = s.saleDate.getMonth() + 1;
    const key = n ? `N${n}-${month}` : s.id;
    const line = lines.get(key) ?? { key, month, items: [] };
    line.items.push(...s.items);
    lines.set(key, line);
  }
  const byVehicle = (l: Line) => {
    const m = new Map<string, Item[]>();
    for (const it of l.items) {
      const model = it.part.sourceVehicle?.model ?? "";
      m.set(model, [...(m.get(model) ?? []), it]);
    }
    return m;
  };
  const sum = (items: Item[]) => round(items.reduce((a, i) => a + Number(i.priceSold), 0));
  const newPrice = new Map<string, number>(); // saleItem id -> precio
  let resplit = 0;
  for (let month = 1; month <= 8; month++) {
    const pool = new Map<string, number[]>();
    for (const e of excel.detail.filter((d) => d.month === month)) pool.set(DETAIL[e.vehicle], [...e.amounts]);
    const has = (m: string, a: number) => (pool.get(m) ?? []).some((x) => Math.abs(x - a) < 0.005);
    const consume = (m: string, a: number) => {
      const list = pool.get(m)!;
      list.splice(list.findIndex((x) => Math.abs(x - a) < 0.005), 1);
    };
    const done = new Set<string>();
    const monthLines = [...lines.values()].filter((l) => l.month === month);
    for (const l of monthLines) {
      const parts = [...byVehicle(l)];
      if (parts.every(([m, items]) => has(m, sum(items)))) {
        for (const [m, items] of parts) consume(m, sum(items));
        done.add(l.key);
      }
    }
    for (const l of monthLines.filter((x) => !done.has(x.key))) {
      const groups = [...byVehicle(l)];
      if (groups.length < 2) continue;
      const total = sum(l.items);
      const pick: number[] = [];
      const dfs = (k: number, acc: number): boolean => {
        if (k === groups.length) return Math.abs(acc - total) < 0.005;
        for (const x of pool.get(groups[k][0]) ?? []) {
          if (acc + x > total + 0.005) continue;
          pick[k] = x;
          if (dfs(k + 1, acc + x)) return true;
        }
        return false;
      };
      if (!dfs(0, 0)) continue;
      groups.forEach(([m, items], k) => {
        consume(m, pick[k]);
        const each = Math.floor((pick[k] / items.length) * 100) / 100;
        items.forEach((it, i) => newPrice.set(it.id, i === items.length - 1 ? round(pick[k] - each * (items.length - 1)) : each));
      });
      done.add(l.key);
      resplit++;
    }
  }
  console.log(`\n1) Ventas ene-ago con reparto corregido: ${resplit} (${newPrice.size} piezas); los totales no cambian.`);
  if (COMMIT) {
    for (const s of sales) {
      const touched = s.items.filter((i) => newPrice.has(i.id));
      if (!touched.length) continue;
      for (const it of touched) {
        const price = newPrice.get(it.id)!;
        await prisma.saleItem.update({ where: { id: it.id }, data: { priceSold: price } });
        await prisma.part.update({ where: { id: it.partId }, data: { price } });
      }
      const total = round(s.items.reduce((a, i) => a + (newPrice.get(i.id) ?? Number(i.priceSold)), 0));
      if (Math.abs(total - Number(s.totalAmount)) > 0.005) await prisma.sale.update({ where: { id: s.id }, data: { totalAmount: total } });
    }
  }

  // ---------- 2) datos de los vehículos
  console.log("\n2) Vehículos (inversión, fecha de compra, placa):");
  const key = (x: string) => x.replace(/\s+/g, " ").trim().toUpperCase();
  for (const row of excel.main) {
    const model = TABLE[key(row.name)];
    if (!model) throw new Error(`Sin mapeo: ${row.name}`);
    // el Excel trae "2525" por error de tipeo en dos fechas
    const bought = new Date(`${row.bought.replace(/^2525/, "2025")}T12:00:00`);
    const plate = row.plate && row.plate.toUpperCase() !== "NA" ? row.plate.replace(/\s+/g, "").replace(/^([A-Z]{3})(\d)/, "$1-$2") : null;
    const v = vehicles.find((x) => x.model === model);
    if (!v) {
      console.log(`  + NUEVO ${model}: inversión ${row.invest}, compra ${bought.toISOString().slice(0, 10)}, placa ${plate ?? "-"}`);
      if (COMMIT) {
        await prisma.sourceVehicle.create({
          data: { business: "MONEYCARS", brand: "Renault", model, year: 2010, purchaseDate: bought, purchaseCost: row.invest, plate, notes: "Creado desde el Excel de ventas; el año es estimado, verificar." },
        });
      }
      continue;
    }
    // los vehículos que el usuario creó a mano en la app conservan su fecha y placa
    const manual = ["Allegro 1", "Allegro 2", "Optra 6"].includes(model);
    const data = {
      purchaseCost: row.invest,
      ...(manual ? {} : { purchaseDate: bought }),
      ...(v.plate || !plate ? {} : { plate }),
    };
    console.log(`  ${model.padEnd(18)} inversión ${String(v.purchaseCost).padStart(5)} -> ${row.invest}${manual ? "" : `  compra -> ${bought.toISOString().slice(0, 10)}`}${data.plate ? `  placa ${data.plate}` : ""}`);
    if (COMMIT) await prisma.sourceVehicle.update({ where: { id: v.id }, data });
  }

  // ---------- 3) Innomundo: caja Spark negro 450 a febrero
  const caja = await prisma.sale.findMany({
    where: { business: "INNOMUNDO", totalAmount: 450, saleDate: { gte: new Date(2026, 2, 1), lt: new Date(2026, 2, 6) } },
    include: { items: { include: { part: { include: { partType: true, sourceVehicle: true } } } } },
  });
  if (caja.length === 1) {
    console.log(`\n3) Innomundo: ${caja[0].saleDate.toLocaleDateString("es-EC")} $450 ${caja[0].items.map((i) => i.part.partType.name).join(", ")} -> 28/02/2026`);
    if (COMMIT) {
      await prisma.sale.update({
        where: { id: caja[0].id },
        data: { saleDate: new Date(2026, 1, 28, 18, 0), notes: `${caja[0].notes} — contada en febrero según Excel (chat: 3/3/2026)` },
      });
    }
  } else console.log(`\n3) Innomundo: se encontraron ${caja.length} ventas de $450 a inicios de marzo; no se cambia.`);
}

main().finally(() => prisma.$disconnect());
