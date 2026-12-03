/**
 * Cuadra Innomundo 2026 por vehículo y mes con el chat y el Excel:
 *  - quita el cobro duplicado de $95 del 7/1 (el N1968 estaba contado dos veces)
 *  - la bomba (Logan crema $45) y el reloj (Aveo $20) publicados el 4/5 antes de "Fin mes de abril" van a abril
 *  - agrega N1212 ($60, junio) y la chapa de Logan del N1374 ($50, agosto), que no estaban
 *  - asigna cada pieza de las ventas mixtas al vehículo correcto
 *
 *   npx tsx scripts/cuadrar-innomundo-2026.ts <carpeta-respaldo>           -> simulación
 *   npx tsx scripts/cuadrar-innomundo-2026.ts <carpeta-respaldo> --commit  -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { categoryCode } from "../src/lib/sku";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const MARK = "cuadrada con Excel Innomundo 2026";
const round = (n: number) => Math.round(n * 100) / 100;

// [día, mes, [texto de la pieza, vehículo actual, vehículo correcto, precio]]
type Row = [RegExp, string, string, number];
const GROUPS: { day: number; month: number; rows: Row[] }[] = [
  { day: 5, month: 1, rows: [[/cauchos? de carrocer/i, "Spark LT Plomo", "Spark Life", 50], [/lamevidrios/i, "Spark LT Plomo", "Spark LT Plomo", 30]] },
  { day: 7, month: 1, rows: [[/tapiceria delantera/i, "Logan Dorado", "Logan Crema", 23.34], [/tanque agua/i, "Logan Dorado", "Logan Crema", 23.33], [/llorones/i, "Logan Dorado", "Logan Crema", 23.33], [/tapa gasolina/i, "Logan Dorado", "Logan Dorado", 25]] },
  { day: 9, month: 1, rows: [[/base termostato/i, "Spark Negro", "Spark Life", 20], [/sensor spark life/i, "Spark Negro", "Spark Life", 20], [/cmp/i, "Spark Negro", "Spark Negro", 20]] },
  { day: 12, month: 1, rows: [[/mandos del aire/i, "Corolla Rojo", "Logan", 50]] },
  { day: 16, month: 1, rows: [[/posterior LH Corolla rojo/i, "Corolla Dorado", "Corolla Rojo", 20]] },
  { day: 19, month: 1, rows: [[/ara.a manzana/i, "Optra Azul", "Optra Mono", 125], [/link/i, "Optra Azul", "Optra Mono", 125]] },
  { day: 26, month: 2, rows: [[/calefactor cuerpo/i, "Optra Hatchback", "Optra Azul", 40], [/tapas distribucion/i, "Optra Hatchback", "Optra Hatchback", 20], [/l.neas hidr/i, "Optra Hatchback", "Optra Hatchback", 10]] },
  { day: 2, month: 3, rows: [[/^dorado/i, "Corolla Rojo", "Corolla Dorado", 5]] },
  { day: 5, month: 3, rows: [[/chapa macho/i, "Spark Negro", "Spark Life", 20]] },
  { day: 13, month: 3, rows: [[/retrovisor/i, "Spark LT Plomo", "Spark Negro", 17.5], [/triangulo/i, "Spark LT Plomo", "Spark Negro", 17.5], [/portagafas/i, "Spark LT Plomo", "Spark LT Plomo", 35]] },
  { day: 14, month: 3, rows: [[/cable de acelerador/i, "Logan Plomo", "Logan Plomo", 10], [/base caja/i, "Logan Plomo", "Logan Azul", 30]] },
  { day: 21, month: 3, rows: [[/base de palancas/i, "Corolla Dorado", "Logan", 21.68], [/pa?dales/i, "Corolla Dorado", "Logan", 21.66], [/embrague/i, "Corolla Dorado", "Logan", 21.66]] },
  { day: 10, month: 4, rows: [[/superior spark plomo/i, "Spark LT Naranja", "Spark LT Plomo", 40], [/inferior spark naranja/i, "Spark LT Naranja", "Spark LT Naranja", 40], [/compresor/i, "Spark LT Naranja", "Spark Negro", 66.25], [/ca.erias/i, "Spark LT Naranja", "Spark Negro", 66.25], [/soporte compacto/i, "Spark LT Naranja", "Spark Negro", 66.25], [/multiple/i, "Spark LT Naranja", "Spark Negro", 66.25]] },
  { day: 11, month: 4, rows: [[/visera/i, "Optra Azul", "Optra Azul", 20], [/moldura de techo/i, "Optra Azul", "Optra Mono", 20], [/tri.ngulo/i, "Optra Azul", "Optra Mono", 20]] },
  { day: 13, month: 4, rows: [[/eje RH/i, "Logan Dorado", "Logan Plomo", 50], [/cilindro freno/i, "Logan Dorado", "Logan Dorado", 5]] },
  { day: 27, month: 4, rows: [[/mordaza/i, "Optra Hatchback", "Optra Mono", 100], [/disco posterior/i, "Optra Hatchback", "Optra Hatchback", 20]] },
  { day: 25, month: 5, rows: [[/medidor de luz/i, "Logan Dorado", "Optra Mono", 15], [/rejillas de ac/i, "Logan Dorado", "Logan Dorado", 10]] },
  { day: 13, month: 6, rows: [[/RH Corolla rojo/i, "Corolla Dorado", "Corolla Rojo", 40]] },
  { day: 10, month: 7, rows: [[/varilla/i, "Spark Life", "X-Trail Extreme", 35]] },
  { day: 14, month: 7, rows: [[/molduras puertas posteriores/i, "Spark Negro", "Spark Life", 30], [/rejillas de ac/i, "Spark Negro", "Spark Negro", 7.5], [/retrovisor/i, "Spark Negro", "Spark Negro", 7.5]] },
  { day: 30, month: 7, rows: [[/monedero/i, "Spark LT Naranja", "Spark Negro", 20], [/tapa cinturon/i, "Spark LT Naranja", "Spark LT Naranja", 10]] },
  { day: 4, month: 8, rows: [[/LH Corolla rojo/i, "Corolla Dorado", "Corolla Rojo", 35]] },
  { day: 7, month: 8, rows: [[/3 aros/i, "Logan Dorado", "Logan Dorado", 45], [/aro lata Logan az/i, "Logan Dorado", "Logan Azul", 15]] },
  { day: 18, month: 8, rows: [[/base termostato/i, "Spark LT Plomo", "Spark Negro", 40], [/toma del termostato/i, "Spark LT Plomo", "Spark LT Plomo", 5]] },
  { day: 11, month: 9, rows: [] },
];

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const sales = await prisma.sale.findMany({
    where: { business: "INNOMUNDO", saleDate: { gte: new Date(2026, 0, 1), lt: new Date(2026, 11, 1) } },
    include: { items: { include: { part: { include: { partType: true, sourceVehicle: true } } }, orderBy: { id: "asc" } } },
  });
  if (sales.some((s) => s.notes?.includes(MARK))) return console.log("Ya está cuadrado.");
  const vehicles = await prisma.sourceVehicle.findMany({ where: { business: "INNOMUNDO" } });
  const vid = (m: string) => {
    const v = vehicles.find((x) => x.model === m);
    if (!v) throw new Error(`No existe el vehículo Innomundo ${m}`);
    return v.id;
  };
  const on = (day: number, month: number) => sales.filter((s) => s.saleDate.getDate() === day && s.saleDate.getMonth() === month - 1);

  // ---- piezas a mover / repreciar
  const changes: { itemId: string; partId: string; saleId: string; price: number; model: string }[] = [];
  const problems: string[] = [];
  for (const g of GROUPS) {
    const items = on(g.day, g.month).flatMap((s) => s.items.map((i) => ({ ...i, sale: s })));
    const used = new Set<string>();
    let before = 0;
    let after = 0;
    for (const [re, from, to, price] of g.rows) {
      const matches = items.filter((i) => !used.has(i.id) && i.part.sourceVehicle?.model === from && re.test(i.part.partType.name));
      if (!matches.length) {
        problems.push(`${g.day}/${g.month}: no encontré ${re} en ${from}`);
        continue;
      }
      const each = Math.floor((price / matches.length) * 100) / 100;
      matches.forEach((i, k) => {
        used.add(i.id);
        const p = k === matches.length - 1 ? round(price - each * (matches.length - 1)) : each;
        before += Number(i.priceSold);
        after += p;
        changes.push({ itemId: i.id, partId: i.partId, saleId: i.saleId, price: p, model: to });
      });
    }
    if (Math.abs(before - after) > 0.011) problems.push(`${g.day}/${g.month}: el total cambiaría ${round(before)} -> ${round(after)}`);
  }

  // 11/9: dos rejillas, una es del Logan crema
  const rejillas = on(11, 9).flatMap((s) => s.items).filter((i) => i.part.sourceVehicle?.model === "Logan Dorado" && /rejillas/i.test(i.part.partType.name));
  if (rejillas.length === 2) changes.push({ itemId: rejillas[1].id, partId: rejillas[1].partId, saleId: rejillas[1].saleId, price: Number(rejillas[1].priceSold), model: "Logan Crema" });
  else problems.push(`11/9: encontré ${rejillas.length} rejillas`);

  const duplicate = on(7, 1).filter((s) => Number(s.totalAmount) === 95 && s.items.length === 1 && /sin descripci/i.test(s.items[0].part.partType.name));
  if (duplicate.length !== 1) problems.push(`7/1: venta duplicada de $95 encontrada ${duplicate.length} veces`);
  const april = on(4, 5).filter((s) => [45, 20, 65].includes(Number(s.totalAmount)));
  if (Math.abs(april.reduce((a, s) => a + Number(s.totalAmount), 0) - 65) > 0.005) problems.push(`4/5: ventas a pasar a abril suman ${april.reduce((a, s) => a + Number(s.totalAmount), 0)}`);

  console.log(`Piezas a reasignar: ${changes.length}`);
  console.log(`Duplicado de $95 (7/1): ${duplicate.length} | ventas del 4/5 que pasan a abril: ${april.length}`);
  console.log("Ventas nuevas: N1212 $60 (13/6) y chapa Logan del N1374 $50 (20/8)");
  if (problems.length) {
    console.log("PROBLEMAS:\n  " + problems.join("\n  "));
    if (COMMIT) return console.log("No se aplicó nada.");
  }
  if (!COMMIT) return;

  const backup = path.join(process.argv[2], `respaldo-inno-2026-${Date.now()}.json`);
  fs.writeFileSync(backup, JSON.stringify(sales));
  console.log("Respaldo:", backup);

  const touched = new Set<string>();
  for (const c of changes) {
    await prisma.saleItem.update({ where: { id: c.itemId }, data: { priceSold: c.price } });
    await prisma.part.update({ where: { id: c.partId }, data: { price: c.price, sourceVehicleId: vid(c.model) } });
    touched.add(c.saleId);
  }
  // el duplicado queda en $0 (no se borra, para que quede el rastro)
  const d = duplicate[0];
  await prisma.saleItem.update({ where: { id: d.items[0].id }, data: { priceSold: 0 } });
  await prisma.part.update({ where: { id: d.items[0].partId }, data: { price: 0 } });
  await prisma.sale.update({ where: { id: d.id }, data: { totalAmount: 0, notes: `${d.notes ?? ""} — ${MARK}: duplicado del N1968, puesto en $0 (se puede eliminar)` } });
  for (const s of april) await prisma.sale.update({ where: { id: s.id }, data: { saleDate: new Date(2026, 3, 30, 18, 0), notes: `${s.notes ?? ""} — ${MARK}: contada en abril (chat: 4/5)` } });

  const other = await prisma.category.findFirstOrThrow({ where: { name: "Otro" } });
  const employee = sales.find((s) => s.employeeId)?.employeeId;
  const create = async (n: string, date: Date, parts: [string, string, number][]) => {
    const total = round(parts.reduce((a, p) => a + p[2], 0));
    const sale = await prisma.sale.create({ data: { business: "INNOMUNDO", employeeId: employee, saleDate: date, totalAmount: total, notes: `Migrado de WhatsApp Innomundo ${n} — ${MARK}: no estaba registrada` } });
    for (const [text, model, price] of parts) {
      const type = await prisma.partType.create({ data: { business: "INNOMUNDO", name: text, categoryId: other.id, description: "Migrado de WhatsApp Innomundo (2026)" } });
      const [{ nextval }] = await prisma.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('part_sku_seq')`;
      const part = await prisma.part.create({
        data: { business: "INNOMUNDO", sku: `${categoryCode("Otro")}-${nextval.toString().padStart(6, "0")}`, partTypeId: type.id, sourceVehicleId: vid(model), condition: "USED_GOOD", status: "SOLD", cost: 0, price, notes: `Vendida como: ${text}` },
      });
      await prisma.saleItem.create({ data: { saleId: sale.id, partId: part.id, priceSold: price } });
    }
  };
  await create("N1212", new Date(2026, 5, 13, 13, 14), [["Mangueras de agua y aire (Spark plomo)", "Spark LT Plomo", 10], ["Mangueras de agua y aire (Spark naranja)", "Spark LT Naranja", 20], ["Manguera depurador (Spark negro)", "Spark Negro", 30]]);
  await create("N1374", new Date(2026, 7, 20, 14, 11), [["Chapa delantera RH (Logan)", "Logan", 50]]);

  for (const id of touched) {
    const s = await prisma.sale.findUniqueOrThrow({ where: { id }, include: { items: true } });
    await prisma.sale.update({ where: { id }, data: { totalAmount: round(s.items.reduce((a, i) => a + Number(i.priceSold), 0)), notes: `${s.notes ?? ""} — ${MARK}` } });
  }
  console.log("Aplicado.");
}

main().finally(() => prisma.$disconnect());
