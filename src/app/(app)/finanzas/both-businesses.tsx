import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BUSINESS_LABELS } from "@/lib/business-shared";
import { COMMISSION_RATE, currentMonthPeriod, getFinancialSummary, type Period } from "@/lib/finance";
import { formatCurrency } from "@/lib/format";
import type { Business } from "@/generated/prisma/enums";

export type SummaryView = "todo" | "anio" | "mes";

const VIEWS: { value: SummaryView; label: string }[] = [
  { value: "todo", label: "Desde el inicio" },
  { value: "anio", label: "Este año" },
  { value: "mes", label: "Este mes" },
];

function periodFor(view: SummaryView): Period {
  if (view === "mes") return currentMonthPeriod();
  const year = new Date().getFullYear();
  if (view === "anio") return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1) };
  return { from: new Date(2000, 0, 1), to: new Date(2100, 0, 1) };
}

// Resumen de los dos negocios y su suma, sin importar cuál esté elegido en el menú.
export async function BothBusinesses({ view }: { view: SummaryView }) {
  const period = periodFor(view);
  const businesses = Object.keys(BUSINESS_LABELS) as Business[];
  const rows = await Promise.all(
    businesses.map(async (business) => {
      const s = await getFinancialSummary(period, business);
      return {
        name: BUSINESS_LABELS[business],
        income: s.income,
        costs: s.totalCosts + s.operatingExpenses,
        commission: s.commission,
        profit: s.profit,
      };
    }),
  );
  const total = rows.reduce(
    (t, r) => ({
      name: t.name,
      income: t.income + r.income,
      costs: t.costs + r.costs,
      commission: t.commission + r.commission,
      profit: t.profit + r.profit,
    }),
    { name: "Total de los dos", income: 0, costs: 0, commission: 0, profit: 0 },
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Mis dos negocios</h2>
        <div className="flex flex-wrap gap-2">
          {VIEWS.map((v) => (
            <Button
              key={v.value}
              variant={view === v.value ? "default" : "outline"}
              className="h-10 px-4"
              render={<Link href={`/finanzas?resumen=${v.value}`} scroll={false} />}
              nativeButton={false}
            >
              {v.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[...rows, total].map((r) => {
          const isTotal = r.name === total.name;
          return (
            <div
              key={r.name}
              className={`rounded-xl p-5 ring-1 ring-foreground/10 ${isTotal ? "bg-primary text-primary-foreground" : "bg-card"}`}
            >
              <p className="text-lg font-semibold">{r.name}</p>
              <p className="mt-3 text-sm opacity-70">Utilidad</p>
              <p
                className={`text-3xl font-bold ${
                  r.profit < 0 ? "text-red-500" : isTotal ? "text-emerald-400 dark:text-emerald-700" : "text-emerald-600"
                }`}
              >
                {formatCurrency(r.profit)}
              </p>
              <dl className="mt-4 space-y-1 border-t border-current/15 pt-3 text-sm">
                <Line label="Ventas" value={r.income} />
                <Line label="Inversión y gastos" value={-r.costs} />
                <Line label={`Comisión ${COMMISSION_RATE * 100}%`} value={-r.commission} />
              </dl>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="opacity-70">{label}</dt>
      <dd className="font-medium">
        {value < 0 ? "− " : ""}
        {formatCurrency(Math.abs(value))}
      </dd>
    </div>
  );
}
