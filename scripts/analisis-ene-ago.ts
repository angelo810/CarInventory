/**
 * Solo lectura: intenta calzar las ventas de MoneyCars (enero-agosto 2026) con el detalle por auto del Excel
 * y dice cuánto cuadra y qué queda fuera.
 *
 *   npx tsx scripts/analisis-ene-ago.ts <excel-moneycars.json>
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const round = (n: number) => Math.round(n * 100) / 100;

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
  const excel = JSON.parse(fs.readFileSync(process.argv[2], "utf8")) as Excel;
  const sales = await prisma.sale.findMany({
    where: { business: "MONEYCARS", saleDate: { gte: new Date(2026, 0, 1), lt: new Date(2026, 8, 1) } },
    include: { items: { include: { part: { include: { sourceVehicle: true, partType: true } } } } },
    orderBy: { saleDate: "asc" },
  });
  // una "línea del chat" = mismo número N en el mismo mes (la importación a veces la partió en varias ventas)
  type Line = { key: string; month: number; total: number; vehicles: Map<string, number>; inno: boolean };
  const lines = new Map<string, Line>();
  for (const s of sales) {
    const n = /N(\d{2,4})\b/.exec(s.notes ?? "")?.[1];
    const month = s.saleDate.getMonth() + 1;
    const key = n ? `N${n}-${month}` : s.id;
    const line = lines.get(key) ?? { key, month, total: 0, vehicles: new Map(), inno: false };
    for (const it of s.items) {
      const model = it.part.sourceVehicle?.model ?? "";
      line.vehicles.set(model, round((line.vehicles.get(model) ?? 0) + Number(it.priceSold)));
      line.total = round(line.total + Number(it.priceSold));
      if (/\binno/i.test(`${it.part.notes ?? ""} ${it.part.partType.name} ${it.part.partType.description ?? ""}`)) line.inno = true;
    }
    if (/\binno/i.test(s.notes ?? "")) line.inno = true;
    lines.set(key, line);
  }

  for (let month = 1; month <= 8; month++) {
    const pool = new Map<string, number[]>();
    for (const e of excel.detail.filter((d) => d.month === month)) pool.set(EXCEL_VEHICLE[e.vehicle] ?? `?${e.vehicle}`, [...e.amounts]);
    const excelTotal = [...pool.values()].flat().reduce((a, b) => a + b, 0);
    const ls = [...lines.values()].filter((l) => l.month === month);
    const done = new Set<string>();
    const consume = (model: string, amount: number) => {
      const list = pool.get(model)!;
      list.splice(list.findIndex((x) => Math.abs(x - amount) < 0.005), 1);
    };
    const has = (model: string, amount: number) => (pool.get(model) ?? []).some((x) => Math.abs(x - amount) < 0.005);
    let exactSame = 0;
    // 1) la venta ya está idéntica en el Excel (mismo reparto por vehículo)
    for (const l of ls) {
      const parts = [...l.vehicles];
      if (parts.every(([m, a]) => has(m, a))) {
        for (const [m, a] of parts) consume(m, a);
        done.add(l.key);
        exactSame++;
      }
    }
    // 2) mismo total, distinto reparto entre sus vehículos
    let resplit = 0;
    for (const l of ls.filter((x) => !done.has(x.key))) {
      const models = [...l.vehicles.keys()];
      const pick: number[] = [];
      const dfs = (k: number, sum: number): boolean => {
        if (k === models.length) return Math.abs(sum - l.total) < 0.005;
        for (const x of pool.get(models[k]) ?? []) {
          if (sum + x > l.total + 0.005) continue;
          pick[k] = x;
          if (dfs(k + 1, sum + x)) return true;
        }
        return false;
      };
      if (dfs(0, 0)) {
        models.forEach((m, k) => consume(m, pick[k]));
        done.add(l.key);
        resplit++;
      }
    }
    const rest = ls.filter((x) => !done.has(x.key));
    const left = [...pool].filter(([, v]) => v.length);
    console.log(
      `\nMes ${month}: Excel ${round(excelTotal)} | sistema ${round(ls.reduce((a, l) => a + l.total, 0))} | líneas ${ls.length}: iguales ${exactSame}, mismo total otro reparto ${resplit}, sin calzar ${rest.length}`,
    );
    console.log(
      "  sin calzar en el sistema: " +
        rest.map((l) => `${l.key.split("-")[0].slice(0, 8)}${l.inno ? "*" : ""} ${l.total} [${[...l.vehicles].map(([m, a]) => `${m || "sin"} ${a}`).join("; ")}]`).join(" | "),
    );
    console.log("  montos del Excel sin usar: " + left.map(([m, v]) => `${m}: ${v.join(",")}`).join(" | "));
  }
}

main().finally(() => prisma.$disconnect());
