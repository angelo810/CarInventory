/**
 * Confirmado por el usuario: el cigüeñal del N975 ($200) es del Logan crema de Innomundo y el N1106 ($20) es del
 * Corolla rojo de Innomundo. Se pasan de MoneyCars a Innomundo (no se borra nada).
 *
 *   npx tsx scripts/mover-n975-n1106-innomundo.ts           -> simulación
 *   npx tsx scripts/mover-n975-n1106-innomundo.ts --commit  -> aplica
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const MARK = "pasada a Innomundo (confirmado por el usuario)";

const include = { items: { include: { part: { include: { partType: true, sourceVehicle: true } } } }, employee: true } as const;

async function sale(n: string) {
  const found = await prisma.sale.findMany({
    where: { business: "MONEYCARS", saleDate: { gte: new Date(2026, 0, 1) }, notes: { contains: `N${n} ` } },
    include,
  });
  if (found.length !== 1) throw new Error(`N${n}: esperaba 1 venta en MoneyCars y hay ${found.length}`);
  return found[0];
}

async function vehicle(model: string) {
  return prisma.sourceVehicle.findFirstOrThrow({ where: { business: "INNOMUNDO", model } });
}

// el mismo tipo de pieza, pero en Innomundo
async function innoType(type: { name: string; categoryId: string }) {
  const existing = await prisma.partType.findFirst({ where: { business: "INNOMUNDO", name: { equals: type.name, mode: "insensitive" } } });
  if (existing) return existing.id;
  const created = await prisma.partType.create({
    data: { business: "INNOMUNDO", name: type.name, categoryId: type.categoryId, description: "Migrado de WhatsApp Innomundo (2026)" },
  });
  return created.id;
}

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const n975 = await sale("975");
  const n1106 = await sale("1106");
  const crema = await vehicle("Logan Crema");
  const rojo = await vehicle("Corolla Rojo");

  for (const s of [n975, n1106])
    console.log(
      `${s.saleDate.toLocaleDateString("es-EC")} $${Number(s.totalAmount)} ${s.employee?.name} :: ` +
        s.items.map((i) => `${i.part.partType.name} @${i.part.sourceVehicle?.model} $${Number(i.priceSold)} [${i.part.partType.business}${i.part.partType.catalog ? ", catálogo" : ""}]`).join(" + "),
    );

  const crank = n975.items.filter((i) => /cig/i.test(`${i.part.partType.name} ${i.part.notes}`));
  if (crank.length !== 1 || Number(crank[0].priceSold) !== 200 || n975.items.length !== 2) throw new Error("N975 no tiene el cigüeñal de $200 esperado");
  if (n1106.items.length !== 1 || Number(n1106.totalAmount) !== 20) throw new Error("N1106 no es la venta de $20 esperada");
  const already = await prisma.sale.findMany({
    where: { business: "INNOMUNDO", saleDate: { gte: new Date(2026, 0, 1) }, OR: [{ notes: { contains: "N975 " } }, { notes: { contains: "N1106 " } }] },
  });
  if (already.length) throw new Error("Ya existe una venta N975 o N1106 en Innomundo");

  console.log(`\nN975: el cigüeñal ($200) pasa a Innomundo ${crema.model}; en MoneyCars queda la biela ($20)`);
  console.log(`N1106: $20 pasa a Innomundo ${rojo.model}`);
  if (!COMMIT) return;

  const move = async (item: (typeof crank)[number], vehicleId: string) => {
    const partTypeId = await innoType(item.part.partType);
    await prisma.part.update({ where: { id: item.partId }, data: { business: "INNOMUNDO", sourceVehicleId: vehicleId, partTypeId } });
    // el tipo creado en MoneyCars solo para esta pieza queda sin uso
    const old = item.part.partType;
    if (!old.catalog && (await prisma.part.count({ where: { partTypeId: old.id } })) === 0) console.log(`  (tipo sin uso en MoneyCars: ${old.name})`);
  };

  await move(crank[0], crema.id);
  const created = await prisma.sale.create({
    data: {
      business: "INNOMUNDO", employeeId: n975.employeeId, customerId: null, saleDate: n975.saleDate, paymentMethod: n975.paymentMethod,
      totalAmount: 200, notes: `Migrado de WhatsApp Innomundo N975 — cigüeñal Logan crema, ${MARK}`,
    },
  });
  await prisma.saleItem.update({ where: { id: crank[0].id }, data: { saleId: created.id } });
  await prisma.sale.update({ where: { id: n975.id }, data: { totalAmount: 20, notes: `${n975.notes} — el cigüeñal ($200) ${MARK}` } });

  await move(n1106.items[0], rojo.id);
  await prisma.sale.update({
    where: { id: n1106.id },
    data: { business: "INNOMUNDO", notes: `Migrado de WhatsApp Innomundo N1106 — foco de guardafango Corolla rojo, ${MARK}` },
  });
  console.log("Aplicado.");
}

main().finally(() => prisma.$disconnect());
