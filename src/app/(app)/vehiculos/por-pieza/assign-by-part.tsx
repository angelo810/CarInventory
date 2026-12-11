"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImageOff, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { assignPartToVehicles } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PartTypePicker, type PartTypeOption } from "@/components/part-type-picker";
import { partImageSrc } from "@/lib/part-image";
import { needsSize } from "@/lib/part-size";

type Cond = "USED_GOOD" | "FOR_PARTS";
type Counts = { available: number; sold: number; other: number };
export type PartCounts = Record<string, Record<string, Counts>>;
type TypeWithImage = PartTypeOption & { imageUrl: string | null };
type Row = { qty: number; condition: Cond; size: string };

const COND_OPTIONS = [
  ["USED_GOOD", "Buen estado"],
  ["FOR_PARTS", "Rota"],
] as const;

const MAX_QTY = 50;
const clampQty = (n: number) => Math.max(0, Math.min(MAX_QTY, Math.floor(n) || 0));

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function AssignByPart({
  partTypes,
  vehicles,
  counts,
}: {
  partTypes: TypeWithImage[];
  vehicles: { id: string; label: string }[];
  counts: PartCounts;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [typeId, setTypeId] = useState("");
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [search, setSearch] = useState("");
  const [hideHave, setHideHave] = useState(true);

  const selected = partTypes.find((t) => t.id === typeId);

  const visible = useMemo(() => {
    const tokens = norm(search).split(/\s+/).filter(Boolean);
    const byVehicle = counts[typeId] ?? {};
    return vehicles
      .filter((v) => tokens.every((t) => norm(v.label).includes(t)))
      .filter((v) => {
        if (!hideHave || !typeId) return true;
        const c = byVehicle[v.id];
        const has = !!c && c.available + c.sold + c.other > 0;
        return !has || (rows[v.id]?.qty ?? 0) > 0;
      });
  }, [vehicles, search, hideHave, typeId, counts, rows]);

  const hiddenCount = useMemo(() => {
    const byVehicle = counts[typeId] ?? {};
    return vehicles.filter((v) => {
      const c = byVehicle[v.id];
      return !!c && c.available + c.sold + c.other > 0;
    }).length;
  }, [vehicles, typeId, counts]);

  const pending = Object.entries(rows).filter(([, r]) => r.qty > 0);
  const totalUnits = pending.reduce((sum, [, r]) => sum + r.qty, 0);

  function setRow(vehicleId: string, patch: Partial<Row>) {
    setRows((prev) => {
      const cur = prev[vehicleId] ?? { qty: 0, condition: "USED_GOOD" as Cond, size: "" };
      return { ...prev, [vehicleId]: { ...cur, ...patch } };
    });
  }

  function chooseType(id: string) {
    setTypeId(id);
    setRows({});
    setSearch("");
  }

  function save() {
    if (!selected || pending.length === 0) return;
    const payload = JSON.stringify(
      pending.map(([vehicleId, r]) => ({ vehicleId, qty: r.qty, condition: r.condition, size: r.size })),
    );
    startTransition(async () => {
      const result = await assignPartToVehicles(selected.id, payload);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      const n = result.created ?? 0;
      toast.success(`${n} unidad${n === 1 ? "" : "es"} de "${selected.name}" agregada${n === 1 ? "" : "s"}.`);
      setRows({});
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Elige la pieza</CardTitle>
        </CardHeader>
        <CardContent>
          <PartTypePicker
            partTypes={partTypes}
            value={typeId}
            onChange={chooseType}
            initialZone="ALL"
            label="Escribe para buscar y toca la pieza"
          />
        </CardContent>
      </Card>

      {selected && (
        <Card>
          <CardHeader>
            <CardTitle>2. ¿Cuántas trae cada vehículo?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3 rounded-lg border p-3">
              {selected.imageUrl ? (
                <div className="flex h-[min(60vh,30rem)] min-h-72 items-center justify-center overflow-hidden rounded-md border bg-muted/30">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={partImageSrc(selected.id, selected.imageUrl) ?? ""}
                    alt={selected.name}
                    className="size-full object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-24 items-center justify-center rounded-md border bg-muted/30 text-muted-foreground">
                  <ImageOff className="size-6" />
                </div>
              )}
              <div>
                <p className="text-xl font-semibold">{selected.name}</p>
                <p className="text-sm text-muted-foreground">
                  {selected.imageUrl
                    ? "Confirma con la foto que es esta pieza."
                    : "Esta pieza aún no tiene foto (se sube en Piezas → Organizar tipos)."}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar vehículo…"
                className="h-12 max-w-sm text-base md:text-base"
              />
              <label className="flex min-h-12 items-center gap-3 text-base text-muted-foreground">
                <input type="checkbox" className="size-6" checked={hideHave} onChange={(e) => setHideHave(e.target.checked)} />
                Ocultar los que ya la tienen ({hiddenCount})
              </label>
            </div>

            <div className="max-h-[min(70vh,44rem)] divide-y overflow-y-auto rounded-lg border">
              {visible.map((v) => {
                const c = counts[typeId]?.[v.id];
                const r = rows[v.id] ?? { qty: 0, condition: "USED_GOOD" as Cond, size: "" };
                return (
                  <div
                    key={v.id}
                    className={`flex flex-wrap items-center gap-3 px-3 py-3 text-base ${r.qty > 0 ? "bg-emerald-50 dark:bg-emerald-950/30" : ""}`}
                  >
                    <div className="min-w-48 flex-1">
                      <p>{v.label}</p>
                      {c && (
                        <p className="text-xs text-muted-foreground">
                          Ya tiene: {c.available} disponible{c.available === 1 ? "" : "s"}
                          {c.sold > 0 && ` · ${c.sold} vendida${c.sold === 1 ? "" : "s"}`}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-muted-foreground">Agregar</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-12"
                        disabled={r.qty === 0}
                        aria-label={`Quitar una en ${v.label}`}
                        onClick={() => setRow(v.id, { qty: clampQty(r.qty - 1) })}
                      >
                        <Minus className="size-6" />
                      </Button>
                      <Input
                        type="number"
                        min={0}
                        max={MAX_QTY}
                        value={r.qty}
                        aria-label={`Cantidad en ${v.label}`}
                        onChange={(e) => setRow(v.id, { qty: clampQty(Number(e.target.value)) })}
                        className="h-12 w-14 px-1 text-center text-lg md:text-lg"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-12"
                        disabled={r.qty >= MAX_QTY}
                        aria-label={`Agregar una en ${v.label}`}
                        onClick={() => setRow(v.id, { qty: clampQty(r.qty + 1) })}
                      >
                        <Plus className="size-6" />
                      </Button>
                    </div>
                    {selected && needsSize(selected.name) && (
                      <Input
                        value={r.size}
                        disabled={r.qty === 0}
                        onChange={(e) => setRow(v.id, { size: e.target.value })}
                        placeholder="Medida"
                        className="h-12 w-32 px-2 text-base md:text-base"
                        maxLength={60}
                      />
                    )}
                    <div className="flex gap-1">
                      {COND_OPTIONS.map(([value, label]) => (
                        <Button
                          key={value}
                          type="button"
                          className="h-12 px-4 text-base"
                          disabled={r.qty === 0}
                          variant={r.condition === value ? "default" : "outline"}
                          onClick={() => setRow(v.id, { condition: value })}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {visible.length === 0 && (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">No hay vehículos para mostrar.</p>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-muted-foreground">
                {totalUnits > 0
                  ? `${totalUnits} unidad${totalUnits === 1 ? "" : "es"} en ${pending.length} vehículo${pending.length === 1 ? "" : "s"}`
                  : "Toca + en los vehículos que la traen."}
              </p>
              <Button type="button" className="h-14 px-10 text-lg" disabled={isPending || totalUnits === 0} onClick={save}>
                {isPending ? "Guardando…" : "Guardar"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
