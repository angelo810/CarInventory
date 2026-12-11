import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getActiveBusiness } from "@/lib/business";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";
import { expenseCategoryLabels } from "@/lib/labels";
import { ADJUSTMENT_PART_NAME } from "@/lib/adjustment";
import {
  COMMISSION_RATE,
  currentMonthPeriod,
  getEmployeeSales,
  getFinancialSummary,
  getMonthlySales,
  getTopSellingParts,
  getVehicleProfitability,
  getVehicleSales,
} from "@/lib/finance";
import { ExpenseForm } from "./expense-form";
import { MonthlySalesChart } from "./monthly-sales-chart";
import { BothBusinesses } from "./both-businesses";
import { BUSINESS_LABELS } from "@/lib/business-shared";

const ZONE_LABELS: Record<string, string> = {
  INTERIOR: "Interior",
  MECHANICAL: "Mecánico",
  EXTERIOR: "Exterior",
  DOCUMENTS: "Documentos",
  SCRAP: "Chatarra",
  COMPLETE: "Completo",
};

const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function parseDay(value?: string, endOfDay = false) {
  if (!value) return undefined;
  const d = new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) return undefined;
  d.setHours(0, 0, 0, 0);
  if (endOfDay) d.setDate(d.getDate() + 1);
  return d;
}

export default async function FinanzasPage({
  searchParams,
}: {
  searchParams: Promise<{ vehicleId?: string; from?: string; to?: string; year?: string; resumen?: string }>;
}) {
  const { vehicleId, from, to, year, resumen } = await searchParams;
  const summaryView = resumen === "anio" || resumen === "mes" ? resumen : "todo";
  const period = currentMonthPeriod();
  const yearNum = year && /^\d{4}$/.test(year) ? Number(year) : undefined;
  // Con un año elegido, el rango es todo ese año; Desde/Hasta (si se llenan) lo acotan.
  const range = {
    from: parseDay(from) ?? (yearNum ? new Date(yearNum, 0, 1) : undefined),
    to: parseDay(to, true) ?? (yearNum ? new Date(yearNum + 1, 0, 1) : undefined),
  };
  const business = await getActiveBusiness();

  const salesBounds = await prisma.sale.aggregate({ where: { business }, _min: { saleDate: true }, _max: { saleDate: true } });
  const firstYear = salesBounds._min.saleDate?.getFullYear();
  const lastYear = Math.max(salesBounds._max.saleDate?.getFullYear() ?? 0, new Date().getFullYear());
  const years = firstYear ? Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i) : [];

  const [summary, monthlySales, topParts, expenses, vehicles, profitability, vehicleSales, employeeSales] = await Promise.all([
    getFinancialSummary(period, business),
    getMonthlySales(business, new Date().getFullYear()),
    getTopSellingParts(business, 5),
    prisma.expense.findMany({ where: { business }, orderBy: { date: "desc" }, take: 20, include: { sourceVehicle: true } }),
    prisma.sourceVehicle.findMany({ where: { business }, orderBy: { purchaseDate: "desc" } }),
    getVehicleProfitability(business, range),
    vehicleId ? getVehicleSales(vehicleId, range) : Promise.resolve([]),
    getEmployeeSales(business, range),
  ]);

  const shownRows = (vehicleId ? profitability.rows.filter((r) => r.id === vehicleId) : profitability.rows)
    .filter((r) => r.pieces > 0 || r.revenue !== 0 || vehicleId)
    .sort((a, b) => b.revenue - a.revenue);
  const totals = shownRows.reduce(
    (t, r) => ({
      pieces: t.pieces + r.pieces,
      revenue: t.revenue + r.revenue,
      cost: t.cost + r.cost,
      commission: t.commission + r.commission,
      profit: t.profit + r.profit,
    }),
    { pieces: 0, revenue: 0, cost: 0, commission: 0, profit: 0 },
  );
  const selected = vehicleId ? profitability.rows.find((r) => r.id === vehicleId) : undefined;
  const byZone = new Map<string, { count: number; revenue: number }>();
  for (const s of vehicleSales) {
    if (s.name === ADJUSTMENT_PART_NAME) continue;
    const key = s.zone ? ZONE_LABELS[s.zone] : "Otras";
    const z = byZone.get(key) ?? { count: 0, revenue: 0 };
    z.count += 1;
    z.revenue += s.price;
    byZone.set(key, z);
  }

  const filtersOn = Boolean(vehicleId || from || to || yearNum);
  const rangeQuery = `${yearNum ? `&year=${yearNum}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Finanzas</h1>
        <p className="text-sm text-muted-foreground">Resumen de tus negocios, rentabilidad por vehículo y gastos.</p>
      </div>

      <BothBusinesses view={summaryView} />

      <h2 className="border-t pt-6 text-xl font-semibold">{BUSINESS_LABELS[business]}: mes actual</h2>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <Kpi
          label="Ingresos (mes)"
          value={formatCurrency(summary.income)}
          href={`/ventas?vista=ventas&from=${dayParam(period.from)}&to=${dayParam(new Date(period.to.getTime() - 86400000))}`}
          hint="Ver las ventas del mes →"
        />
        <Kpi label="Costos (vehículos + desmantelaje)" value={formatCurrency(summary.totalCosts)} />
        <Kpi label="Gastos operativos" value={formatCurrency(summary.operatingExpenses)} />
        <Kpi label={`Comisión ${COMMISSION_RATE * 100}% (mes)`} value={formatCurrency(summary.commission)} />
        <Kpi
          label="Utilidad neta"
          value={formatCurrency(summary.profit)}
          tone={summary.profit >= 0 ? "positive" : "negative"}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Rentabilidad por vehículo</CardTitle>
          <p className="text-sm text-muted-foreground">
            Ganancia = lo vendido de las piezas de cada auto, menos la inversión (compra más gastos del vehículo, que no
            depende del rango de fechas), menos el {COMMISSION_RATE * 100}% de comisión sobre lo vendido.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <form method="GET" action="/finanzas" className="flex flex-wrap items-end gap-2">
            <select name="vehicleId" defaultValue={vehicleId ?? ""} className={selectClass}>
              <option value="">Todos los vehículos</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.brand} {v.model}
                </option>
              ))}
            </select>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Año
              <select name="year" defaultValue={yearNum ? String(yearNum) : ""} className={selectClass}>
                <option value="">Todos los años</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Desde
              <Input key={from ?? ""} type="date" name="from" defaultValue={from ?? ""} className="h-8 w-40" />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Hasta
              <Input key={to ?? ""} type="date" name="to" defaultValue={to ?? ""} className="h-8 w-40" />
            </label>
            <Button type="submit">Filtrar</Button>
            {filtersOn && (
              <Button variant="ghost" render={<Link href="/finanzas" />} nativeButton={false}>
                Limpiar
              </Button>
            )}
          </form>

          {selected && (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <Kpi label={`Generó ${selected.name}`} value={formatCurrency(selected.revenue)} />
              <Kpi label="Piezas vendidas" value={String(selected.pieces)} />
              <Kpi label="Inversión + gastos" value={formatCurrency(selected.cost)} />
              <Kpi label={`Comisión ${COMMISSION_RATE * 100}%`} value={formatCurrency(selected.commission)} />
              <Kpi
                label="Ganancia"
                value={formatCurrency(selected.profit)}
                tone={selected.profit >= 0 ? "positive" : "negative"}
              />
              <Kpi
                label="Precio promedio"
                value={formatCurrency(selected.pieces ? selected.revenue / selected.pieces : 0)}
              />
            </div>
          )}

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vehículo</TableHead>
                  <TableHead className="text-right">Piezas vendidas</TableHead>
                  <TableHead className="text-right">Generó</TableHead>
                  <TableHead className="text-right">Inversión + gastos</TableHead>
                  <TableHead className="text-right">Comisión ({COMMISSION_RATE * 100}%)</TableHead>
                  <TableHead className="text-right">Ganancia</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shownRows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/finanzas?vehicleId=${r.id}${rangeQuery}`} className="hover:underline">
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right">{r.pieces}</TableCell>
                    <TableCell className="text-right font-medium">{formatCurrency(r.revenue)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(r.cost)}</TableCell>
                    <TableCell className="text-right">{formatCurrency(r.commission)}</TableCell>
                    <TableCell className={`text-right ${r.profit < 0 ? "text-destructive" : "text-emerald-600"}`}>
                      {formatCurrency(r.profit)}
                    </TableCell>
                  </TableRow>
                ))}
                {shownRows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      No hay ventas en ese filtro.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell className="text-right font-semibold">{totals.pieces}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(totals.revenue)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(totals.cost)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(totals.commission)}</TableCell>
                  <TableCell className="text-right font-semibold">{formatCurrency(totals.profit)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
          {!vehicleId && profitability.unassigned.pieces > 0 && (
            <p className="text-xs text-muted-foreground">
              Además hay {profitability.unassigned.pieces} piezas vendidas sin auto asignado por{" "}
              {formatCurrency(profitability.unassigned.revenue)} (chatarra y ventas sin vehículo), que no entran en la
              tabla.
            </p>
          )}

          {selected && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-sm">
                {[...byZone.entries()].map(([zone, z]) => (
                  <span key={zone} className="rounded-md border px-2.5 py-1">
                    {zone}: <b>{z.count}</b> piezas · {formatCurrency(z.revenue)}
                  </span>
                ))}
              </div>
              <div className="max-h-96 overflow-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Fecha</TableHead>
                      <TableHead>Pieza</TableHead>
                      <TableHead>Zona</TableHead>
                      <TableHead>Empleado</TableHead>
                      <TableHead className="text-right">Precio</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {vehicleSales.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="whitespace-nowrap">{formatDate(s.date)}</TableCell>
                        <TableCell>{s.name}</TableCell>
                        <TableCell>{s.zone ? ZONE_LABELS[s.zone] : "—"}</TableCell>
                        <TableCell>{s.employee ?? "—"}</TableCell>
                        <TableCell className="text-right">{formatCurrency(s.price)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ventas y comisión por empleado</CardTitle>
          <p className="text-sm text-muted-foreground">
            Cuánto vendió cada empleado y su comisión del {COMMISSION_RATE * 100}%. Usa el mismo rango del filtro de
            arriba (Año o Desde/Hasta).
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empleado</TableHead>
                <TableHead className="text-right">Ventas</TableHead>
                <TableHead className="text-right">Vendió</TableHead>
                <TableHead className="text-right">Comisión ({COMMISSION_RATE * 100}%)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employeeSales.rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">{e.name}</TableCell>
                  <TableCell className="text-right">{e.salesCount}</TableCell>
                  <TableCell className="text-right">{formatCurrency(e.revenue)}</TableCell>
                  <TableCell className="text-right font-semibold text-emerald-600">
                    {formatCurrency(e.commission)}
                  </TableCell>
                </TableRow>
              ))}
              {employeeSales.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                    No hay ventas con empleado asignado en ese rango.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
            {employeeSales.rows.length > 0 && (
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell className="text-right font-semibold">
                    {employeeSales.rows.reduce((s, e) => s + e.salesCount, 0)}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(employeeSales.rows.reduce((s, e) => s + e.revenue, 0))}
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    {formatCurrency(employeeSales.rows.reduce((s, e) => s + e.commission, 0))}
                  </TableCell>
                </TableRow>
              </TableFooter>
            )}
          </Table>
          {Math.abs(employeeSales.adjustments) > 0.005 && (
            <p className="px-6 py-3 text-xs text-muted-foreground">
              Los ajustes de cuadre con Excel suman {formatCurrency(employeeSales.adjustments)} y no se atribuyen a ningún
              empleado.
            </p>
          )}
          {employeeSales.unassigned.salesCount > 0 && (
            <p className="px-6 py-3 text-xs text-muted-foreground">
              Además hay {employeeSales.unassigned.salesCount} ventas sin empleado asignado por{" "}
              {formatCurrency(employeeSales.unassigned.revenue)}, que no entran en esta tabla.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ventas por mes ({new Date().getFullYear()})</CardTitle>
          </CardHeader>
          <CardContent>
            <MonthlySalesChart data={monthlySales} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Piezas más vendidas</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {topParts.map((p, i) => (
                <div key={p.id} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <span className="text-muted-foreground w-4">{i + 1}.</span>
                    {p.name}
                    <span className="text-muted-foreground">({p.count} vendidas)</span>
                  </span>
                  <span className="font-medium">{formatCurrency(p.revenue)}</span>
                </div>
              ))}
              {topParts.length === 0 && (
                <p className="text-sm text-muted-foreground">Aún no hay ventas registradas.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Registrar gasto</CardTitle>
          </CardHeader>
          <CardContent>
            <ExpenseForm
              vehicles={vehicles.map((v) => ({ id: v.id, brand: v.brand, model: v.model, year: v.year }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Últimos gastos</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead>Monto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{formatDate(e.date)}</TableCell>
                    <TableCell>
                      {e.description}
                      <div className="text-xs text-muted-foreground">
                        {expenseCategoryLabels[e.category]}
                        {e.sourceVehicle && ` · ${e.sourceVehicle.brand} ${e.sourceVehicle.model}`}
                      </div>
                    </TableCell>
                    <TableCell>{formatCurrency(e.amount.toString())}</TableCell>
                  </TableRow>
                ))}
                {expenses.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground py-10">
                      No hay gastos registrados.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// fecha en formato AAAA-MM-DD, como la esperan los filtros de Ventas
function dayParam(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function Kpi({
  label,
  value,
  tone,
  href,
  hint,
}: {
  label: string;
  value: string;
  tone?: "positive" | "negative";
  href?: string; // si lo tiene, todo el cuadro se puede tocar
  hint?: string;
}) {
  const card = (
    <Card className={href ? "h-full transition group-hover:bg-muted/50 group-hover:ring-foreground/30" : undefined}>
      <CardContent className="pt-6">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={`text-2xl font-semibold ${
            tone === "positive" ? "text-emerald-600" : tone === "negative" ? "text-destructive" : ""
          }`}
        >
          {value}
        </p>
        {hint && <p className="mt-1 text-sm font-medium text-sky-700 dark:text-sky-300">{hint}</p>}
      </CardContent>
    </Card>
  );
  if (!href) return card;
  return (
    <Link href={href} className="group rounded-xl">
      {card}
    </Link>
  );
}
