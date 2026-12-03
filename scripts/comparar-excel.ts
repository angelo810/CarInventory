/**
 * Solo lectura: compara las ventas del sistema con los Excel de cada empresa (por mes y por año).
 *
 *   npx tsx scripts/comparar-excel.ts <excel-moneycars.json> <excel-innomundo.json>
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

type Row = { months: number[]; y2022?: number; y2023?: number; y2024: number; y2025: number };

async function compare(business: "MONEYCARS" | "INNOMUNDO", file: string) {
  const x = JSON.parse(fs.readFileSync(file, "utf8")) as { main: Row[] };
  const rows = await prisma.$queryRaw<{ y: number; m: number; s: number }[]>`
    select extract(year from ("saleDate" at time zone 'UTC' at time zone 'America/Guayaquil'))::int y,
           extract(month from ("saleDate" at time zone 'UTC' at time zone 'America/Guayaquil'))::int m,
           sum("totalAmount")::float s
    from "Sale" where business::text = ${business} group by 1,2`;
  console.log(`\n=== ${business}`);
  console.log("mes 2026   Excel     Sistema   diferencia");
  for (let m = 1; m <= 12; m++) {
    const e = x.main.reduce((a, v) => a + v.months[m - 1], 0);
    const s = rows.filter((r) => r.y === 2026 && r.m === m).reduce((a, r) => a + r.s, 0);
    if (e || s) console.log(`  ${String(m).padStart(2)}  ${e.toFixed(2).padStart(9)} ${s.toFixed(2).padStart(10)} ${(s - e).toFixed(2).padStart(10)}`);
  }
  const years = business === "INNOMUNDO" ? [2022, 2023, 2024, 2025, 2026] : [2024, 2025, 2026];
  console.log("año        Excel     Sistema   diferencia");
  let te = 0;
  let ts = 0;
  for (const y of years) {
    const e = x.main.reduce((a, v) => a + (y === 2026 ? v.months.reduce((p, q) => p + q, 0) : Number(v[`y${y}` as keyof Row] ?? 0)), 0);
    const s = rows.filter((r) => r.y === y).reduce((a, r) => a + r.s, 0);
    te += e;
    ts += s;
    console.log(`  ${y} ${e.toFixed(2).padStart(9)} ${s.toFixed(2).padStart(10)} ${(s - e).toFixed(2).padStart(10)}`);
  }
  console.log(`  TOTAL ${te.toFixed(2).padStart(9)} ${ts.toFixed(2).padStart(10)} ${(ts - te).toFixed(2).padStart(10)}`);
}

async function main() {
  await compare("MONEYCARS", process.argv[2]);
  await compare("INNOMUNDO", process.argv[3]);
}

main().finally(() => prisma.$disconnect());
