/**
 * Fuerza el cuadre de 2022-2025 con los Excel: por cada vehículo y año registra una venta de ajuste
 * (positiva o negativa) fechada el 31/12 por la diferencia. Las ventas reales no se tocan.
 * La chatarra sin vehículo queda aparte, igual que en 2026.
 *
 *   npx tsx scripts/cuadrar-anios-anteriores.ts <excel-moneycars.json> <excel-innomundo.json>           -> simulación
 *   npx tsx scripts/cuadrar-anios-anteriores.ts <excel-moneycars.json> <excel-innomundo.json> --commit  -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { ADJUSTMENT_PART_NAME } from "../src/lib/adjustment";
import { categoryCode } from "../src/lib/sku";

const COMMIT = process.argv.includes("--commit");
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
const round = (n: number) => Math.round(n * 100) / 100;
const MARK = "Ajuste de cuadre con Excel";
// así, si se elimina la venta de ajuste desde la app, también se elimina su "pieza"
const FREE_SALE_NOTE = "Registrada al vender (sin inventario)";

const MODELS: Record<"MONEYCARS" | "INNOMUNDO", Record<string, string>> = {
  MONEYCARS: {
    "TOYOTA 1000": "1000", "NISSAN TIIDA": "Tiida", "RENAULT LOGAN": "Logan 1", "SPARK1 PLOMO": "Spark 1",
    "AVEO EMOTION1": "Aveo Emotion 1", "TOYOTA COROLLA 1": "Corolla 1", "SPARK 2 ROJO": "Spark 2", "OPTRA VERDE 1": "Optra 1",
    "TOYOTA YARIS": "Yaris", "OPTRA AZUL 2": "Optra 2", "TOYOTA COROLLA 2 BLANCO": "Corolla 2", "RENAULT SANDERO": "Sandero",
    "OPTRA ROJO": "Optra 3", "CORSA EVOLUCION1": "Corsa Evolution 1", "VOLKSVAGEN POLO": "Polo", "RENUALT LOGAN AZUL 2": "Logan 2",
    "COROLLA 2010": "Corolla 3", "MAZDA 5": "5", "CORSA EVOLUCION2": "Corsa Evolution 2", "RENAULT LOGAN 3 NEGRO": "Logan 3",
    "CORSA EVOLUTION3": "Corsa Evolution 3", "COROLLA 4 CIELO": "Corolla 4", "VITARA 3P": "Vitara 3P", "OPTRA 4 BLANCO": "Optra 4",
    "OPTRA 5 DORADO": "Optra 5", "CORSA EVO4": "Corsa Evolution 4", "CORSA EVO5": "Corsa Evolution 5", "SPARK R3": "Spark 3",
    "XTRAIL T30": "X-Trail T30", "SPARK R4": "Spark 4", "MAZDA ALLEGRO1": "Allegro 1", "MAZDA ALLEGRO2": "Allegro 2",
    OPTRA6: "Optra 6", LOGAN4: "Logan 4",
  },
  INNOMUNDO: {
    "CORSA WIN 1,6 VERDE": "Corsa Wind 1.6 Verde", "VOLKSWAGEN GOLF VINO": "Golf Vino", "HYUNDAI ELANTRA": "Elantra",
    "JEEP CHEROKEE 96": "Cherokee", "RENAULT LOGAN TAXI": "Logan Taxi", "NISSAN VERSA NEGRO": "Versa Negro",
    "CORSA WIND PICK UP": "Corsa Wind Pick Up", "OPTRA HATCHBACK": "Optra Hatchback", "TOYOTA COROLLA": "Corolla Dorado",
    "MAZDA ALLEGRO": "Allegro", "SPARK LT PLOMO": "Spark LT Plomo", "RENAULT CLIO": "Clio", "RENAULT LOGAN DORADO": "Logan Dorado",
    "CORSA WIND BLANCO": "Corsa Wind Blanco", "TOYOTA COROLLA ROJO": "Corolla Rojo", "SPARK LT NARANJA": "Spark LT Naranja",
    "CORSA WIND 3 PUERTAS": "Corsa Wind 3 Puertas", "RENAULT LOGAN AZUL": "Logan Azul", "AVEO ACTIVO": "Aveo Activo",
    "DMAX DIESEL": "D-Max Diésel", "RENAULT MEGANE": "Mégane", "VOLKSWAGEN GOL 3P": "Gol 3P", "XTRAIL - EXTREME": "X-Trail Extreme",
    ZOYTE: "Zoyte", "FORD FESTIVA / FORD F150": "Festiva / F150", "FORD EXPLORER": "Explorer", "CORSA WIN 1,6 SEDAN": "Corsa Wind 1.6 Sedán",
    VITARA: "Vitara", "FIAT 1": "Fiat 1", "RENAULT LOGAN": "Logan", "OPTRA AZUL": "Optra Azul", "LOGAN PLOMO": "Logan Plomo",
    ASTRA: "Astra", "LOGAN CREMA": "Logan Crema", "LOGAN CARROCERIA": "Logan Carrocería", "CORSA EVO BLANCO": "Corsa Evo Blanco",
    "AVEO EMTION ROJO": "Aveo Emotion Rojo", "CORSA EVO ROJO": "Corsa Evo Rojo", "SPARK LIFE": "Spark Life",
    "SPARK NEGRO": "Spark Negro", "OPTRA MONO": "Optra Mono",
    VOYAGE: "Gol 3P", // no es un vehículo aparte: su venta es del Gol (indicado por el usuario)
  },
};
const YEARS = { MONEYCARS: [2024, 2025], INNOMUNDO: [2022, 2023, 2024, 2025] };

type Row = { name: string; y2022?: number; y2023?: number; y2024: number; y2025: number };
type Adjustment = { year: number; vehicleId: string | null; label: string; amount: number; excel: number; system: number };

async function main() {
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  if (await prisma.sale.count({ where: { notes: { startsWith: MARK } } })) return console.log("Ya hay ajustes registrados; no se hace nada.");
  const other = await prisma.category.findFirstOrThrow({ where: { name: "Otro" } });

  for (const business of ["MONEYCARS", "INNOMUNDO"] as const) {
    const file = process.argv[business === "MONEYCARS" ? 2 : 3];
    const excel = (JSON.parse(fs.readFileSync(file, "utf8")) as { main: Row[] }).main;
    const vehicles = await prisma.sourceVehicle.findMany({ where: { business } });
    const items = await prisma.saleItem.findMany({
      where: { sale: { business, saleDate: { lt: new Date(2026, 0, 1) } } },
      include: { sale: true, part: { include: { partType: true } } },
    });

    const target = new Map<string, Row>();
    for (const r of excel) {
      const name = r.name.replace(/\s+/g, " ").trim().toUpperCase();
      const model = MODELS[business][name];
      const hasValues = YEARS[business].some((y) => Number(r[`y${y}` as keyof Row] ?? 0));
      if (!model) {
        if (hasValues) throw new Error(`${business}: la fila "${r.name}" tiene ventas y no tiene vehículo`);
        continue;
      }
      if (!vehicles.some((v) => v.model === model)) throw new Error(`${business}: no existe el vehículo ${model}`);
      // varias filas pueden ir al mismo vehículo: se suman
      const sum: Row = { ...(target.get(model) ?? { name: model, y2022: 0, y2023: 0, y2024: 0, y2025: 0 }) };
      for (const k of ["y2022", "y2023", "y2024", "y2025"] as const) sum[k] = Number(sum[k] ?? 0) + Number(r[k] ?? 0);
      target.set(model, sum);
    }

    const adjustments: Adjustment[] = [];
    console.log(`\n######## ${business}`);
    for (const year of YEARS[business]) {
      const inYear = items.filter((i) => i.sale.saleDate.getFullYear() === year);
      for (const v of vehicles) {
        const excelValue = round(Number(target.get(v.model)?.[`y${year}` as keyof Row] ?? 0));
        const system = round(inYear.filter((i) => i.part.sourceVehicleId === v.id).reduce((a, i) => a + Number(i.priceSold), 0));
        const amount = round(excelValue - system);
        if (amount) adjustments.push({ year, vehicleId: v.id, label: v.model, amount, excel: excelValue, system });
      }
      // piezas sin vehículo que no son chatarra: el Excel ya las cuenta dentro de algún auto
      const loose = round(
        inYear.filter((i) => !i.part.sourceVehicleId && !/chatarra/i.test(i.part.partType.name)).reduce((a, i) => a + Number(i.priceSold), 0),
      );
      if (loose) adjustments.push({ year, vehicleId: null, label: "(ventas sin vehículo)", amount: -loose, excel: 0, system: loose });

      const mine = adjustments.filter((a) => a.year === year);
      const up = round(mine.filter((a) => a.amount > 0).reduce((s, a) => s + a.amount, 0));
      const down = round(mine.filter((a) => a.amount < 0).reduce((s, a) => s + a.amount, 0));
      const scrap = round(inYear.filter((i) => !i.part.sourceVehicleId && /chatarra/i.test(i.part.partType.name)).reduce((a, i) => a + Number(i.priceSold), 0));
      const before = round(inYear.reduce((a, i) => a + Number(i.priceSold), 0));
      const excelTotal = round(excel.reduce((a, r) => a + Number(r[`y${year}` as keyof Row] ?? 0), 0));
      console.log(
        `\n${year}: sistema ${before} | Excel ${excelTotal} | ajustes ${mine.length} (+${up} / ${down}) | queda ${round(before + up + down)} (chatarra aparte ${scrap})`,
      );
      if (Math.abs(before + up + down - excelTotal - scrap) > 0.02) throw new Error(`${business} ${year}: no cierra`);
      for (const a of [...mine].sort((p, q) => Math.abs(q.amount) - Math.abs(p.amount)))
        console.log(`   ${a.label.padEnd(24)} sistema ${String(a.system).padStart(9)}  excel ${String(a.excel).padStart(9)}  ajuste ${a.amount > 0 ? "+" : ""}${a.amount}`);
    }

    if (!COMMIT || !adjustments.length) continue;
    const type =
      (await prisma.partType.findFirst({ where: { business, name: ADJUSTMENT_PART_NAME } })) ??
      (await prisma.partType.create({
        data: { business, name: ADJUSTMENT_PART_NAME, categoryId: other.id, description: "Diferencia entre las ventas registradas y el Excel (ventas sin detalle en los chats). No es una pieza." },
      }));
    for (const a of adjustments) {
      const [{ nextval }] = await prisma.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('part_sku_seq')`;
      await prisma.$transaction(async (tx) => {
        const part = await tx.part.create({
          data: {
            business, sku: `${categoryCode("Ajuste")}-${nextval.toString().padStart(6, "0")}`, partTypeId: type.id,
            sourceVehicleId: a.vehicleId, status: "SOLD", cost: 0, price: a.amount, notes: FREE_SALE_NOTE,
          },
        });
        await tx.sale.create({
          data: {
            business, saleDate: new Date(a.year, 11, 31, 12, 0), totalAmount: a.amount,
            notes: `${MARK} ${a.year} — ${a.label}: registrado ${a.system}, Excel ${a.excel}`,
            items: { create: { partId: part.id, priceSold: a.amount } },
          },
        });
      });
    }
    console.log(`\n${business}: ${adjustments.length} ajustes registrados.`);
  }
}

main().finally(() => prisma.$disconnect());
