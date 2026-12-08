import { prisma } from "@/lib/prisma";
import { ADJUSTMENT_PART_NAME } from "@/lib/adjustment";
import type { Business } from "@/generated/prisma/enums";

export type Period = { from: Date; to: Date };

export const COMMISSION_RATE = 0.1; // 10% de lo vendido, pagado normalmente a fin de mes

export function currentMonthPeriod(): Period {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return { from, to };
}

const OPERATING_EXPENSE_CATEGORIES = ["WAREHOUSE", "UTILITIES", "TOOLS", "OTHER"] as const;
const DISMANTLING_COST_CATEGORIES = ["DISMANTLING_LABOR", "TRANSPORT"] as const;

export async function getFinancialSummary({ from, to }: Period, business: Business) {
  const dateFilter = { gte: from, lt: to };

  const [salesAgg, vehiclesAgg, dismantlingAgg, operatingAgg] = await Promise.all([
    prisma.sale.aggregate({ _sum: { totalAmount: true }, where: { business, saleDate: dateFilter } }),
    prisma.sourceVehicle.aggregate({ _sum: { purchaseCost: true }, where: { business, purchaseDate: dateFilter } }),
    prisma.expense.aggregate({
      _sum: { amount: true },
      where: { business, date: dateFilter, category: { in: [...DISMANTLING_COST_CATEGORIES] } },
    }),
    prisma.expense.aggregate({
      _sum: { amount: true },
      where: { business, date: dateFilter, category: { in: [...OPERATING_EXPENSE_CATEGORIES] } },
    }),
  ]);

  const income = Number(salesAgg._sum.totalAmount ?? 0);
  const vehicleCosts = Number(vehiclesAgg._sum.purchaseCost ?? 0);
  const dismantlingCosts = Number(dismantlingAgg._sum.amount ?? 0);
  const operatingExpenses = Number(operatingAgg._sum.amount ?? 0);
  const totalCosts = vehicleCosts + dismantlingCosts;
  const commission = income * COMMISSION_RATE;
  const profit = income - totalCosts - operatingExpenses - commission;

  return { income, vehicleCosts, dismantlingCosts, operatingExpenses, totalCosts, commission, profit };
}

// Ventas de todos los meses, desde la primera venta hasta hoy. Los ajustes de cuadre con Excel no
// entran: son de un año completo y no de un mes.
export async function getMonthlySales(business: Business) {
  const all = await prisma.sale.findMany({
    where: { business },
    select: { saleDate: true, totalAmount: true, notes: true },
    orderBy: { saleDate: "asc" },
  });
  const sales = all.filter((s) => !s.notes?.startsWith(ADJUSTMENT_PART_NAME));

  const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const now = monthIndex(new Date());
  const first = sales.length ? monthIndex(sales[0].saleDate) : now;
  const last = Math.max(now, sales.length ? monthIndex(sales[sales.length - 1].saleDate) : now);

  const months = Array.from({ length: last - first + 1 }, (_, i) => {
    const d = new Date(Math.floor((first + i) / 12), (first + i) % 12, 1);
    return { label: d.toLocaleDateString("es-EC", { month: "short", year: "2-digit" }), total: 0 };
  });
  for (const sale of sales) months[monthIndex(sale.saleDate) - first].total += Number(sale.totalAmount);

  return { months, hasAdjustments: sales.length < all.length };
}

export async function getTopSellingParts(business: Business, limit = 5) {
  const items = await prisma.saleItem.findMany({
    where: { sale: { business }, part: { partType: { name: { not: ADJUSTMENT_PART_NAME } } } },
    include: { part: { include: { partType: true } } },
  });

  const totals = new Map<string, { id: string; name: string; count: number; revenue: number }>();
  for (const item of items) {
    const key = item.part.partType.id;
    const entry = totals.get(key) ?? { id: key, name: item.part.partType.name, count: 0, revenue: 0 };
    entry.count += 1;
    entry.revenue += Number(item.priceSold);
    totals.set(key, entry);
  }

  return Array.from(totals.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

export type VehicleRow = {
  id: string;
  name: string;
  year: number;
  pieces: number;
  revenue: number;
  cost: number; // inversión (compra) + gastos del vehículo
  commission: number;
  profit: number; // ventas - costo - comisión
};

// Ingresos por vehículo (suma de todo lo vendido de sus piezas) en un rango de fechas opcional.
export async function getVehicleProfitability(business: Business, range?: { from?: Date; to?: Date }) {
  const dateFilter =
    range?.from || range?.to ? { saleDate: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {};

  const [vehicles, items, expenses] = await Promise.all([
    prisma.sourceVehicle.findMany({ where: { business }, orderBy: [{ brand: "asc" }, { model: "asc" }] }),
    prisma.saleItem.findMany({
      where: { sale: { business, ...dateFilter } },
      select: { priceSold: true, part: { select: { sourceVehicleId: true, partType: { select: { name: true } } } } },
    }),
    prisma.expense.groupBy({ by: ["sourceVehicleId"], _sum: { amount: true }, where: { business } }),
  ]);

  const expenseByVehicle = new Map(expenses.map((e) => [e.sourceVehicleId, Number(e._sum.amount ?? 0)]));
  const agg = new Map<string, { pieces: number; revenue: number }>();
  let unassigned = { pieces: 0, revenue: 0 };
  for (const it of items) {
    const id = it.part.sourceVehicleId;
    const price = Number(it.priceSold);
    const piece = it.part.partType.name === ADJUSTMENT_PART_NAME ? 0 : 1; // un ajuste suma dinero, no piezas
    if (!id) {
      unassigned = { pieces: unassigned.pieces + piece, revenue: unassigned.revenue + price };
      continue;
    }
    const a = agg.get(id) ?? { pieces: 0, revenue: 0 };
    a.pieces += piece;
    a.revenue += price;
    agg.set(id, a);
  }

  const rows: VehicleRow[] = vehicles.map((v) => {
    const a = agg.get(v.id) ?? { pieces: 0, revenue: 0 };
    const cost = Number(v.purchaseCost) + (expenseByVehicle.get(v.id) ?? 0);
    const commission = a.revenue * COMMISSION_RATE;
    return {
      id: v.id,
      name: `${v.brand} ${v.model}`,
      year: v.year,
      pieces: a.pieces,
      revenue: a.revenue,
      cost,
      commission,
      profit: a.revenue - cost - commission,
    };
  });

  return { rows, unassigned };
}

export type EmployeeRow = {
  id: string;
  name: string;
  salesCount: number;
  revenue: number;
  commission: number;
};

// Cuánto vendió cada empleado (por venta, no por pieza) en un rango de fechas opcional, con su
// comisión del 10%. Las ventas sin empleado asignado se agrupan aparte.
export async function getEmployeeSales(business: Business, range?: { from?: Date; to?: Date }) {
  const dateFilter =
    range?.from || range?.to ? { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } : undefined;

  const sales = await prisma.sale.findMany({
    where: dateFilter ? { business, saleDate: dateFilter } : { business },
    select: { totalAmount: true, notes: true, employee: { select: { id: true, name: true } } },
  });

  const agg = new Map<string, EmployeeRow>();
  let unassigned = { salesCount: 0, revenue: 0 };
  let adjustments = 0; // ajustes de cuadre con Excel: no son ventas de nadie
  for (const s of sales) {
    const amount = Number(s.totalAmount);
    if (s.notes?.startsWith(ADJUSTMENT_PART_NAME)) {
      adjustments += amount;
      continue;
    }
    if (!s.employee) {
      unassigned = { salesCount: unassigned.salesCount + 1, revenue: unassigned.revenue + amount };
      continue;
    }
    const row = agg.get(s.employee.id) ?? { id: s.employee.id, name: s.employee.name, salesCount: 0, revenue: 0, commission: 0 };
    row.salesCount += 1;
    row.revenue += amount;
    agg.set(s.employee.id, row);
  }

  const rows = [...agg.values()]
    .map((r) => ({ ...r, commission: r.revenue * COMMISSION_RATE }))
    .sort((a, b) => b.revenue - a.revenue);

  return { rows, unassigned, adjustments };
}

export async function getVehicleSales(vehicleId: string, range?: { from?: Date; to?: Date }) {
  const dateFilter =
    range?.from || range?.to ? { saleDate: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } : {};
  const items = await prisma.saleItem.findMany({
    where: { part: { sourceVehicleId: vehicleId }, sale: dateFilter },
    include: { part: { include: { partType: true } }, sale: { include: { employee: true } } },
    orderBy: { sale: { saleDate: "desc" } },
  });
  return items.map((i) => ({
    id: i.id,
    date: i.sale.saleDate,
    name: i.part.partType.name,
    zone: i.part.partType.zone,
    employee: i.sale.employee?.name ?? null,
    price: Number(i.priceSold),
  }));
}
