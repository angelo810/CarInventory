"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/format";

const HEIGHT = 256;
const TOP = 8; // margen superior del gráfico
const X_AXIS = 30; // alto de la fila de meses
const MONTH_WIDTH = 56;

// tope "redondo" del eje, dividido en 4 tramos
function axisTicks(max: number) {
  const raw = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw)!;
  return [0, 1, 2, 3, 4].map((i) => i * step);
}

export function MonthlySalesChart({ data }: { data: { label: string; total: number }[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const ticks = axisTicks(Math.max(...data.map((d) => d.total)));
  const top = ticks[ticks.length - 1];

  // se abre mostrando los meses más recientes
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [data]);

  const move = (direction: 1 | -1) => {
    const el = scroller.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    <div>
      <div className="mb-2 flex justify-end gap-1">
        <Button variant="outline" size="icon-sm" onClick={() => move(-1)} title="Meses anteriores" aria-label="Meses anteriores">
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="outline" size="icon-sm" onClick={() => move(1)} title="Meses siguientes" aria-label="Meses siguientes">
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div className="flex gap-1">
        {/* el eje de valores queda fijo mientras se desplazan los meses */}
        <div className="relative w-11 shrink-0 text-xs text-muted-foreground" style={{ height: HEIGHT }}>
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: HEIGHT - X_AXIS - (t / top) * (HEIGHT - X_AXIS - TOP) }}
            >
              {t}
            </span>
          ))}
        </div>
        <div ref={scroller} className="min-w-0 flex-1 overflow-x-auto pb-2">
          <div style={{ height: HEIGHT, minWidth: data.length * MONTH_WIDTH }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: TOP, right: 0, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                <XAxis dataKey="label" fontSize={12} tickLine={false} axisLine={false} height={X_AXIS} interval={0} />
                <YAxis hide domain={[0, top]} ticks={ticks} />
                <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                <Bar dataKey="total" name="Ventas" fill="var(--color-chart-2)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
