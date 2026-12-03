/**
 * Solo lectura: compara, por vehículo y mes, las ventas de MoneyCars del sistema con el detalle del Excel.
 *
 *   npx tsx scripts/analisis-excel-moneycars.ts <excel.json> "<nombre en Excel>|<modelo>|<mes>" ...
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

type Excel = { detail: { month: number; vehicle: string; amounts: number[] }[] };

async function show(x: Excel, excelName: string, model: string, month: number) {
  const e = x.detail.find((d) => d.vehicle === excelName && d.month === month)?.amounts ?? [];
  const sales = await prisma.sale.findMany({
    where: {
      business: "MONEYCARS",
      saleDate: { gte: new Date(2026, month - 1, 1), lt: new Date(2026, month, 1) },
      items: { some: { part: { sourceVehicle: { model } } } },
    },
    include: { items: { include: { part: { include: { partType: true, sourceVehicle: true } } } } },
    orderBy: { saleDate: "asc" },
  });
  console.log(`\n== ${model} mes ${month} | excel [${e.join(", ")}]`);
  for (const s of sales) {
    const mine = s.items.filter((i) => i.part.sourceVehicle?.model === model);
    const others = s.items.filter((i) => i.part.sourceVehicle?.model !== model).map((i) => i.part.sourceVehicle?.model ?? "sin");
    const sum = mine.reduce((a, i) => a + Number(i.priceSold), 0);
    const n = /N(\d+)/.exec(s.notes ?? "")?.[1];
    console.log(
      `  N${n} ${s.saleDate.toISOString().slice(5, 10)} grupo ${sum.toFixed(2)} (venta ${s.totalAmount}) ` +
        `${mine.map((i) => i.part.partType.name).join(" / ").slice(0, 70)}` +
        (others.length ? `  [otros: ${[...new Set(others)].join(",")}]` : ""),
    );
  }
}

async function main() {
  const x = JSON.parse(fs.readFileSync(process.argv[2], "utf8")) as Excel;
  for (const spec of process.argv.slice(3)) {
    const [excelName, model, month] = spec.split("|");
    await show(x, excelName, model, Number(month));
  }
}

main().finally(() => prisma.$disconnect());
