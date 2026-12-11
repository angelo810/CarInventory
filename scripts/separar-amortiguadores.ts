/**
 * Pedido por el usuario: "amortiguadores posteriores con bases y espirales" son dos repuestos.
 * Se separa en "Amortiguadores posteriores" y "Bases y espirales"; la venta (N1537) conserva su total
 * y el valor se reparte en partes iguales.
 *
 *   npx tsx scripts/separar-amortiguadores.ts           -> simulación
 *   npx tsx scripts/separar-amortiguadores.ts --commit  -> aplica
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const OLD = "amortiguadores posteriores con bases y espirales";
const FIRST = "Amortiguadores posteriores";
const SECOND = "Bases y espirales";

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  const type = await prisma.partType.findFirst({
    where: { business: "MONEYCARS", name: OLD },
    include: { parts: { include: { saleItems: true } } },
  });
  if (!type) return console.log("Ya no existe esa pieza combinada; no se hace nada.");
  const [part] = type.parts;
  if (type.parts.length !== 1 || part.saleItems.length !== 1) throw new Error("Esperaba 1 unidad con 1 venta");
  const [item] = part.saleItems;
  const total = Number(item.priceSold);
  const half = Math.round(total * 50) / 100;
  const rest = Math.round((total - half) * 100) / 100;
  console.log(`$${total} -> "${FIRST}" $${half} + "${SECOND}" $${rest}`);
  if (!COMMIT) return;

  const [{ nextval }] = await prisma.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('part_sku_seq')`;
  await prisma.$transaction(async (tx) => {
    await tx.partType.update({ where: { id: type.id }, data: { name: FIRST } });
    await tx.part.update({ where: { id: part.id }, data: { price: half, notes: `Vendida como: ${FIRST}` } });
    await tx.saleItem.update({ where: { id: item.id }, data: { priceSold: half } });

    const second =
      (await tx.partType.findFirst({ where: { business: "MONEYCARS", name: { equals: SECOND, mode: "insensitive" } } })) ??
      (await tx.partType.create({
        data: { business: "MONEYCARS", name: SECOND, categoryId: type.categoryId, description: type.description },
      }));
    const added = await tx.part.create({
      data: {
        business: part.business,
        sku: `${part.sku.split("-")[0]}-${nextval.toString().padStart(6, "0")}`,
        partTypeId: second.id,
        sourceVehicleId: part.sourceVehicleId,
        condition: part.condition,
        status: part.status,
        cost: 0,
        price: rest,
        notes: `Vendida como: ${SECOND}`,
        createdAt: part.createdAt,
      },
    });
    await tx.saleItem.create({ data: { saleId: item.saleId, partId: added.id, priceSold: rest } });
  });

  const sale = await prisma.sale.findUniqueOrThrow({
    where: { id: item.saleId },
    include: { items: { include: { part: { include: { partType: true, sourceVehicle: true } } } } },
  });
  console.log(`Venta total $${sale.totalAmount}:`);
  for (const i of sale.items) console.log(`  ${i.part.sku} ${i.part.partType.name} (${i.part.sourceVehicle?.model}) $${i.priceSold}`);
}

main().finally(() => prisma.$disconnect());
