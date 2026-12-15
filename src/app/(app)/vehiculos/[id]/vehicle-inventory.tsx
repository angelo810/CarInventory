"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, Combine, ImageOff, Minus, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveVehicleInventory, setPartExcluded } from "../actions";
import { deletePartType, mergePartTypes } from "@/app/(app)/piezas/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { RenamePartDialog } from "@/components/rename-part-dialog";
import { partImageSrc } from "@/lib/part-image";
import { needsSize } from "@/lib/part-size";
import { matchesSearch, searchTokens } from "@/lib/text";
import { AddPartTypesDialog } from "@/components/add-part-types-dialog";

type Zone = "INTERIOR" | "MECHANICAL" | "EXTERIOR" | "DOCUMENTS" | "SCRAP" | "COMPLETE" | "OTHER";
// pestaña de zona: una zona concreta o "ALL" = todas juntas
type ZoneTab = Zone | "ALL";

export type InventoryRow = {
  partTypeId: string;
  name: string;
  zone: Zone;
  kept: boolean;
  imageUrl: string | null;
  available: number;
  sold: number;
  other: number;
  price: number;
};

type Extra = { key: number; name: string; zone: Exclude<Zone, "OTHER">; qty: string; price: string };
type Filter = "all" | "available" | "sold" | "missing" | "excluded";
type ConfirmStep = "photo" | "qty";
type Cond = "USED_GOOD" | "FOR_PARTS";

const ZONES: { value: Zone; label: string }[] = [
  { value: "INTERIOR", label: "Interior" },
  { value: "MECHANICAL", label: "Mecánico" },
  { value: "EXTERIOR", label: "Exterior" },
  { value: "DOCUMENTS", label: "Documentos" },
  { value: "SCRAP", label: "Chatarra" },
  { value: "COMPLETE", label: "Completo" },
  { value: "OTHER", label: "Otras" },
];

const ZONE_TABS: { value: ZoneTab; label: string }[] = [{ value: "ALL", label: "Todas las zonas" }];

const FILTERS: { value: Filter; label: string }[] = [
  { value: "missing", label: "Por asignar" },
  { value: "available", label: "Disponibles" },
  { value: "sold", label: "Vendidas" },
  { value: "excluded", label: "No están" },
  { value: "all", label: "Todas" },
];

// Orden alfabético en español, sin distinguir tildes ni mayúsculas.
const nameCollator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

const selectClass =
  "h-8 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function VehicleInventory({
  vehicleId,
  vehicleName,
  excludedIds,
  rows,
}: {
  vehicleId: string;
  vehicleName: string;
  excludedIds: string[];
  rows: InventoryRow[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [edits, setEdits] = useState<Record<string, { qty: number; price: string }>>(() =>
    Object.fromEntries(rows.map((r) => [r.partTypeId, { qty: r.available, price: r.price ? String(r.price) : "" }])),
  );
  const [zone, setZone] = useState<ZoneTab>("INTERIOR");
  const [filter, setFilter] = useState<Filter>("missing");
  const [search, setSearch] = useState("");
  const [showAllExterior, setShowAllExterior] = useState(true);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<InventoryRow | null>(null);
  const [isDeleting, startDelete] = useTransition();
  const [mergeTarget, setMergeTarget] = useState<InventoryRow | null>(null);
  const [mergeQuery, setMergeQuery] = useState("");
  const [isMerging, startMerge] = useTransition();
  const [renameTarget, setRenameTarget] = useState<InventoryRow | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<InventoryRow | null>(null);
  const [confirmQty, setConfirmQty] = useState(1);
  const [confirmStep, setConfirmStep] = useState<ConfirmStep>("photo");
  const [confirmCond, setConfirmCond] = useState<Cond>("USED_GOOD");
  const [confirmSize, setConfirmSize] = useState("");
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [addedRows, setAddedRows] = useState<InventoryRow[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set(excludedIds));
  const allRows = useMemo(
    () => [...rows, ...addedRows.filter((a) => !rows.some((r) => r.partTypeId === a.partTypeId))],
    [rows, addedRows],
  );

  const activeRows = useMemo(
    () =>
      allRows
        .filter((r) => !deletedIds.has(r.partTypeId))
        .map((r) => (renames[r.partTypeId] ? { ...r, name: renames[r.partTypeId] } : r)),
    [allRows, deletedIds, renames],
  );

  function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    startDelete(async () => {
      const result = await deletePartType(target.partTypeId);
      if (result.error) {
        toast.error(result.error);
        setDeleteTarget(null);
        return;
      }
      setDeletedIds((prev) => new Set(prev).add(target.partTypeId));
      toast.success(`"${target.name}" se quitó del catálogo.`);
      setDeleteTarget(null);
    });
  }

  const mergeOptions = useMemo(() => {
    if (!mergeTarget) return [];
    const q = searchTokens(mergeQuery);
    return activeRows
      .filter((r) => r.partTypeId !== mergeTarget.partTypeId)
      .filter((r) => matchesSearch(r.name, q))
      .sort((a, b) => nameCollator.compare(a.name, b.name))
      .slice(0, 30);
  }, [activeRows, mergeTarget, mergeQuery]);

  function confirmMerge(target: InventoryRow) {
    if (!mergeTarget) return;
    const source = mergeTarget;
    startMerge(async () => {
      const result = await mergePartTypes(source.partTypeId, target.partTypeId);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      setDeletedIds((prev) => new Set(prev).add(source.partTypeId));
      toast.success(`"${source.name}" se fusionó con "${target.name}".`);
      setMergeTarget(null);
      setMergeQuery("");
    });
  }

  const dirty = useMemo(
    () =>
      allRows.filter((r) => {
        const e = edits[r.partTypeId];
        return e.qty !== r.available || (e.qty > 0 && Number(e.price || 0) !== r.price);
      }),
    [allRows, edits],
  );
  const validExtras = extras.filter((e) => e.name.trim());
  const pendingChanges = dirty.length + validExtras.length;

  // En "Vendidas" no tiene sentido separar por zona (interior/mecánico/...): se busca la pieza
  // vendida directamente, así que se muestran todas juntas con el buscador.
  const groupBySold = filter === "sold";

  // ¿Cumple la pieza el filtro de estado elegido (Por asignar, Disponibles, Vendidas...)?
  const passesFilter = (r: InventoryRow, qty: number) => {
    if (filter === "available") return qty > 0;
    if (filter === "sold") return r.sold > 0;
    if (filter === "missing") return qty === 0 && r.sold === 0 && r.other === 0 && !excluded.has(r.partTypeId);
    if (filter === "excluded") return excluded.has(r.partTypeId) && qty === 0 && r.sold === 0 && r.other === 0;
    return true;
  };

  const visible = useMemo(() => {
    const q = searchTokens(search);
    return activeRows
      .filter((r) => {
        if (!groupBySold && zone !== "ALL" && r.zone !== zone) return false;
        const e = edits[r.partTypeId];
        if (!groupBySold && zone === "EXTERIOR" && !showAllExterior && !r.kept && e.qty === 0 && r.sold === 0) return false;
        if (!matchesSearch(r.name, q)) return false;
        return passesFilter(r, e.qty);
      })
      .sort((a, b) => nameCollator.compare(a.name, b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRows, edits, zone, search, filter, showAllExterior, groupBySold, excluded]);

  // Coincidencias de la búsqueda que están en OTRA zona (no se ven en la pestaña actual)
  const inOtherZones = useMemo(() => {
    const q = searchTokens(search);
    if (zone === "ALL" || groupBySold || q.length === 0) return [];
    return activeRows
      .filter((r) => r.zone !== zone && matchesSearch(r.name, q) && passesFilter(r, edits[r.partTypeId]?.qty ?? 0))
      .sort((a, b) => nameCollator.compare(a.name, b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRows, edits, zone, search, filter, groupBySold, excluded]);

  const hiddenAssigned = useMemo(() => {
    const q = searchTokens(search);
    if (filter !== "missing" || q.length === 0) return [];
    return activeRows.filter((r) => {
      if (!matchesSearch(r.name, q)) return false;
      const e = edits[r.partTypeId];
      return (e?.qty ?? 0) > 0 || r.sold > 0 || r.other > 0 || excluded.has(r.partTypeId);
    });
  }, [activeRows, edits, search, filter, excluded]);

  const zoneCounts = useMemo(() => {
    const c: Record<ZoneTab, number> = {
      ALL: 0,
      INTERIOR: 0,
      MECHANICAL: 0,
      EXTERIOR: 0,
      DOCUMENTS: 0,
      SCRAP: 0,
      COMPLETE: 0,
      OTHER: 0,
    };
    for (const r of activeRows) {
      c[r.zone] += edits[r.partTypeId].qty;
      c.ALL += edits[r.partTypeId].qty;
    }
    return c;
  }, [activeRows, edits]);

  const hiddenExterior = activeRows.filter((r) => r.zone === "EXTERIOR" && !r.kept).length;

  // Marca que este vehículo NO trae la pieza (sale de "Por asignar"); se puede deshacer.
  function markExcluded(row: { partTypeId: string; name: string }, value: boolean) {
    const apply = (v: boolean) =>
      setExcluded((prev) => {
        const next = new Set(prev);
        if (v) next.add(row.partTypeId);
        else next.delete(row.partTypeId);
        return next;
      });
    apply(value);
    setConfirmTarget(null);
    void (async () => {
      const result = await setPartExcluded(vehicleId, row.partTypeId, value);
      if (result.error) {
        apply(!value);
        toast.error(result.error);
        return;
      }
      if (value) {
        toast.success(`"${row.name}" no está en este vehículo: salió de la lista.`, {
          action: { label: "Deshacer", onClick: () => markExcluded(row, false) },
        });
      }
    })();
  }

  function setQty(id: string, value: number) {
    const qty = Math.max(0, Math.min(200, Math.floor(value) || 0));
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], qty } }));
  }

  function setPrice(id: string, price: string) {
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], price } }));
  }

  function save(also?: { partTypeId: string; qty: number; condition: Cond; size?: string }) {
    const payload = JSON.stringify({
      changes: [
        ...dirty
          .filter((r) => r.partTypeId !== also?.partTypeId)
          .map((r) => ({
            partTypeId: r.partTypeId,
            qty: edits[r.partTypeId].qty,
            price: Number(edits[r.partTypeId].price || 0),
          })),
        ...(also
          ? [
              {
                partTypeId: also.partTypeId,
                qty: also.qty,
                condition: also.condition,
                size: also.size,
                price: Number(edits[also.partTypeId]?.price || 0),
              },
            ]
          : []),
      ],
      extras: validExtras.map((e) => ({
        name: e.name,
        zone: e.zone,
        qty: Math.max(1, Number(e.qty) || 1),
        price: Number(e.price || 0),
      })),
    });

    startTransition(async () => {
      const result = await saveVehicleInventory(vehicleId, payload);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(`Guardado: ${result.created ?? 0} agregadas, ${result.removed ?? 0} quitadas`);
      setExtras([]);
      setConfirmTarget(null);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inventario de piezas</CardTitle>
        <p className="text-sm text-muted-foreground">
          Toca una pieza para marcar que el auto la tiene, o <b>No está</b> si no la trae (sale de la lista). El número
          son las unidades <b>disponibles</b>; las vendidas se muestran aparte y no se pueden quitar.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {!groupBySold && (
          <Tabs value={zone} onValueChange={(v) => setZone(v as ZoneTab)}>
            <TabsList>
              {[...ZONE_TABS, ...ZONES].map((z) => (
                <TabsTrigger key={z.value} value={z.value}>
                  {z.label}
                  <span className="ml-1.5 text-xs text-muted-foreground">{zoneCounts[z.value]}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-60">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar en esta lista…"
              className="pl-8"
            />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" />
            Añadir pieza
          </Button>
          {FILTERS.map((f) => (
            <Button
              key={f.value}
              type="button"
              size="sm"
              variant={filter === f.value ? "default" : "outline"}
              onClick={() => setFilter(f.value)}
            >
              {f.label}
            </Button>
          ))}
          {!groupBySold && zone === "EXTERIOR" && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground ml-auto">
              <input type="checkbox" checked={showAllExterior} onChange={(e) => setShowAllExterior(e.target.checked)} />
              Ver también las que normalmente no se guardan ({hiddenExterior})
            </label>
          )}
        </div>

        <div className="max-h-[32rem] overflow-y-auto rounded-lg border divide-y">
          {visible.map((r) => {
            const e = edits[r.partTypeId];
            const has = e.qty > 0;
            return (
              <div
                key={r.partTypeId}
                className={cn("flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm", has && "bg-emerald-50 dark:bg-emerald-950/30")}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (has) {
                      setQty(r.partTypeId, 0);
                    } else {
                      setConfirmQty(1);
                      setConfirmStep("photo");
                      setConfirmCond("USED_GOOD");
                      setConfirmSize("");
                      setConfirmTarget(r);
                    }
                  }}
                  className="flex flex-1 min-w-48 items-center gap-2 text-left"
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded border",
                      has ? "border-emerald-600 bg-emerald-600 text-white" : "border-input",
                    )}
                  >
                    {has && <Check className="size-3.5" />}
                  </span>
                  <span className={cn(!has && r.sold === 0 && "text-muted-foreground")}>{r.name}</span>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  title="Cambiar el nombre de esta pieza"
                  onClick={() => setRenameTarget(r)}
                >
                  <Pencil className="size-3.5" />
                </Button>
                {zone === "ALL" && (
                  <Badge variant="outline" className="text-xs text-muted-foreground">
                    {ZONES.find((z) => z.value === r.zone)?.label}
                  </Badge>
                )}
                {r.sold > 0 && <Badge variant="destructive">{r.sold} vendida{r.sold > 1 ? "s" : ""}</Badge>}
                {r.other > 0 && <Badge variant="secondary">{r.other} reservada{r.other > 1 ? "s" : ""}</Badge>}
                {!has && r.sold === 0 && r.other === 0 && (
                  <>
                    {excluded.has(r.partTypeId) ? (
                      <>
                        <Badge variant="outline" className="h-7 px-3 text-sm">
                          No está
                        </Badge>
                        <Button type="button" variant="outline" size="sm" onClick={() => markExcluded(r, false)}>
                          <RotateCcw className="size-4" />
                          Volver a la lista
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-9 gap-1.5 border-destructive/40 px-4 text-base font-semibold text-destructive hover:bg-destructive/10"
                        title="Este vehículo no trae esta pieza: sale de la lista"
                        onClick={() => markExcluded(r, true)}
                      >
                        <Ban className="size-4" />
                        No está
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Fusionar con otra pieza del catálogo (estandarizar nombre)"
                      onClick={() => {
                        setMergeTarget(r);
                        setMergeQuery("");
                      }}
                    >
                      <Combine className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Quitar del catálogo (es duplicada o ya no se usa)"
                      onClick={() => setDeleteTarget(r)}
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </>
                )}
                {has && (
                  <>
                    <div className="flex items-center gap-1">
                      <Button type="button" variant="outline" size="icon-xs" onClick={() => setQty(r.partTypeId, e.qty - 1)}>
                        <Minus />
                      </Button>
                      <Input
                        type="number"
                        min={0}
                        value={e.qty}
                        onChange={(ev) => setQty(r.partTypeId, Number(ev.target.value))}
                        className="h-6 w-12 px-1 text-center"
                        title="Unidades disponibles"
                      />
                      <Button type="button" variant="outline" size="icon-xs" onClick={() => setQty(r.partTypeId, e.qty + 1)}>
                        <Plus />
                      </Button>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground">$</span>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={e.price}
                        placeholder="Precio"
                        onChange={(ev) => setPrice(r.partTypeId, ev.target.value)}
                        className="h-6 w-20 px-1.5"
                        title="Precio de venta"
                      />
                    </div>
                  </>
                )}
              </div>
            );
          })}
          {visible.length === 0 && (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">No hay piezas que coincidan.</p>
          )}
        </div>
        {inOtherZones.length > 0 && (
          <p className="rounded-md border border-sky-500/40 bg-sky-50 px-3 py-2 text-sm dark:bg-sky-950/30">
            {inOtherZones.length === 1 ? (
              <>
                &quot;{inOtherZones[0].name}&quot; está en la zona{" "}
                <b>{ZONES.find((z) => z.value === inOtherZones[0].zone)?.label}</b>, no en esta pestaña.{" "}
              </>
            ) : (
              <>
                Hay {inOtherZones.length} piezas con ese nombre en otras zonas (
                {[...new Set(inOtherZones.map((r) => ZONES.find((z) => z.value === r.zone)?.label))].join(", ")}
                ).{" "}
              </>
            )}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => setZone(inOtherZones.length === 1 ? inOtherZones[0].zone : "ALL")}
            >
              {inOtherZones.length === 1
                ? `Verla en ${ZONES.find((z) => z.value === inOtherZones[0].zone)?.label}`
                : 'Verlas en "Todas las zonas"'}
            </button>
          </p>
        )}
        {hiddenAssigned.length > 0 && (
          <p className="rounded-md border border-amber-500/40 bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/30">
            {hiddenAssigned.length === 1
              ? `"${hiddenAssigned[0].name}" ya está asignada a este vehículo o marcada como "No está"`
              : `${hiddenAssigned.length} piezas con ese nombre ya están asignadas o marcadas como "No está"`}
            , por eso no sale en &quot;Por asignar&quot;.{" "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => {
                setFilter("all");
                setZone(hiddenAssigned[0].zone);
              }}
            >
              Verla en &quot;Todas&quot;
            </button>
          </p>
        )}

        <div className="space-y-3 border-t pt-4">
          <p className="text-sm font-medium">Agregar una pieza que no está en la lista</p>
          {extras.map((x) => (
            <div key={x.key} className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Nombre de la pieza"
                value={x.name}
                onChange={(ev) => setExtras((p) => p.map((i) => (i.key === x.key ? { ...i, name: ev.target.value } : i)))}
                className="flex-1 min-w-48"
              />
              <select
                value={x.zone}
                onChange={(ev) =>
                  setExtras((p) => p.map((i) => (i.key === x.key ? { ...i, zone: ev.target.value as Extra["zone"] } : i)))
                }
                className={selectClass}
              >
                {ZONES.filter((z) => z.value !== "OTHER").map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </select>
              <Input
                type="number"
                min={1}
                value={x.qty}
                onChange={(ev) => setExtras((p) => p.map((i) => (i.key === x.key ? { ...i, qty: ev.target.value } : i)))}
                className="w-16"
                title="Cantidad"
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                placeholder="Precio"
                value={x.price}
                onChange={(ev) => setExtras((p) => p.map((i) => (i.key === x.key ? { ...i, price: ev.target.value } : i)))}
                className="w-24"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Quitar"
                onClick={() => setExtras((p) => p.filter((i) => i.key !== x.key))}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setExtras((p) => [
                ...p,
                { key: nextKey, name: "", zone: zone === "OTHER" || zone === "ALL" ? "INTERIOR" : zone, qty: "1", price: "" },
              ]);
              setNextKey((k) => k + 1);
            }}
          >
            <Plus className="size-4" />
            Agregar pieza extra
          </Button>
        </div>

        {pendingChanges > 0 && (
          <div className="sticky bottom-0 -mx-6 -mb-6 flex items-center justify-between gap-4 border-t bg-background/95 px-6 py-3 backdrop-blur">
            <p className="text-sm">
              <span className="font-semibold">{pendingChanges}</span> cambio{pendingChanges > 1 ? "s" : ""} sin guardar
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={isPending}
                onClick={() => {
                  setEdits(
                    Object.fromEntries(
                      allRows.map((r) => [r.partTypeId, { qty: r.available, price: r.price ? String(r.price) : "" }]),
                    ),
                  );
                  setExtras([]);
                }}
              >
                Descartar
              </Button>
              <Button type="button" disabled={isPending} onClick={() => save()}>
                {isPending ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar &quot;{deleteTarget?.name}&quot; del catálogo?</AlertDialogTitle>
            <AlertDialogDescription>
              Deja de aparecer al registrar vehículos y piezas nuevas. Solo se puede quitar si nunca se usó en
              ninguna pieza física; si ya se usó en algún vehículo, no se podrá borrar y hay que fusionarla con el
              botón &quot;Fusionar&quot; en su lugar. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancelar</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={isDeleting} onClick={confirmDelete}>
              {isDeleting ? "Quitando…" : "Sí, quitar"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!mergeTarget} onOpenChange={(open) => !open && setMergeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Fusionar &quot;{mergeTarget?.name}&quot; con…</DialogTitle>
            <DialogDescription>
              Elige la pieza que quieres conservar. Todas las piezas ya vendidas o registradas como &quot;
              {mergeTarget?.name}&quot; (en este y otros vehículos) pasan a llamarse así, y &quot;{mergeTarget?.name}
              &quot; desaparece del catálogo. No se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={mergeQuery}
            onChange={(e) => setMergeQuery(e.target.value)}
            placeholder="Buscar pieza…"
            className="mt-1"
          />
          <div className="max-h-64 overflow-y-auto rounded-md border divide-y">
            {mergeOptions.map((o) => (
              <button
                key={o.partTypeId}
                type="button"
                disabled={isMerging}
                onClick={() => confirmMerge(o)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
              >
                <span>{o.name}</span>
                <span className="text-xs text-muted-foreground">{ZONES.find((z) => z.value === o.zone)?.label}</span>
              </button>
            ))}
            {mergeOptions.length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">Sin resultados.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!confirmTarget} onOpenChange={(open) => !open && !isPending && setConfirmTarget(null)}>
        <DialogContent className="sm:max-w-[min(64rem,94vw)]">
          {confirmTarget && confirmStep === "photo" && (
            <>
              <DialogHeader>
                <DialogTitle>¿Esta es la pieza que quieres agregar?</DialogTitle>
                <DialogDescription>Revisa la foto para confirmar que es esa. Se agrega a {vehicleName}.</DialogDescription>
              </DialogHeader>
              <div className="flex h-[min(42dvh,30rem)] min-h-40 items-center justify-center overflow-hidden rounded-lg border bg-muted/30">
                {confirmTarget.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={partImageSrc(confirmTarget.partTypeId, confirmTarget.imageUrl) ?? ""} alt={confirmTarget.name} className="h-full w-full object-contain" />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                    <ImageOff className="size-8" />
                    Esta pieza aún no tiene foto
                    <span className="text-xs">Súbela en Piezas → Organizar tipos de pieza</span>
                  </div>
                )}
              </div>
              <p className="text-xl font-semibold md:text-2xl">{confirmTarget.name}</p>
              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-16 text-lg font-medium"
                  onClick={() => setConfirmTarget(null)}
                >
                  No es esta
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-16 gap-2 border-2 border-destructive/50 text-lg font-semibold text-destructive hover:bg-destructive/10"
                  onClick={() => markExcluded(confirmTarget, true)}
                >
                  <Ban className="size-5" />
                  No está en este auto
                </Button>
                <Button type="button" className="h-16 text-lg font-semibold" onClick={() => setConfirmStep("qty")}>
                  Sí, es esta
                </Button>
              </div>
            </>
          )}
          {confirmTarget && confirmStep === "qty" && (
            <>
              <DialogHeader>
                <DialogTitle>¿Cuántas trae y en qué estado?</DialogTitle>
                <DialogDescription>
                  Se guarda en {vehicleName} al aceptar (junto con cualquier otro cambio que tengas pendiente).
                </DialogDescription>
              </DialogHeader>
              <p className="text-base font-medium">{confirmTarget.name}</p>
              <div className="flex items-center gap-2 text-sm">
                Cantidad
                <Button
                  type="button"
                  variant="outline"
                  className="size-11"
                  disabled={confirmQty <= 1}
                  aria-label="Quitar una"
                  onClick={() => setConfirmQty((q) => Math.max(1, q - 1))}
                >
                  <Minus className="size-5" />
                </Button>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={confirmQty}
                  aria-label="Cantidad"
                  onChange={(e) => setConfirmQty(Math.max(1, Math.min(200, Math.floor(Number(e.target.value)) || 1)))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      save({ partTypeId: confirmTarget.partTypeId, qty: confirmQty, condition: confirmCond, size: confirmSize });
                    }
                  }}
                  className="h-11 w-16 text-center text-lg [appearance:textfield] md:text-lg [&::-webkit-inner-spin-button]:appearance-none"
                />
                <Button
                  type="button"
                  variant="outline"
                  className="size-11"
                  disabled={confirmQty >= 200}
                  aria-label="Agregar una"
                  onClick={() => setConfirmQty((q) => Math.min(200, q + 1))}
                >
                  <Plus className="size-5" />
                </Button>
              </div>
              {needsSize(confirmTarget.name) && (
                <label className="flex items-center gap-2 text-sm">
                  Medida
                  <Input
                    value={confirmSize}
                    onChange={(e) => setConfirmSize(e.target.value)}
                    placeholder="Ej: rin 15 · 175/65 R14"
                    className="w-56"
                    maxLength={60}
                  />
                </label>
              )}
              <div className="flex items-center gap-2 text-sm">
                Estado
                <div className="flex gap-1">
                  {(
                    [
                      ["USED_GOOD", "Buen estado"],
                      ["FOR_PARTS", "Rota"],
                    ] as const
                  ).map(([value, label]) => (
                    <Button
                      key={value}
                      type="button"
                      className="h-11 px-6 text-base"
                      variant={confirmCond === value ? "default" : "outline"}
                      onClick={() => setConfirmCond(value)}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-14 text-lg"
                  disabled={isPending}
                  onClick={() => setConfirmStep("photo")}
                >
                  Atrás
                </Button>
                <Button
                  type="button"
                  className="h-14 text-lg font-semibold"
                  disabled={isPending}
                  autoFocus
                  onClick={() => save({ partTypeId: confirmTarget.partTypeId, qty: confirmQty, condition: confirmCond, size: confirmSize })}
                >
                  {isPending ? "Guardando…" : "Guardar"}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <AddPartTypesDialog
        open={addOpen}
        defaultZone={zone === "OTHER" || zone === "ALL" ? "INTERIOR" : zone}
        onClose={() => setAddOpen(false)}
        onAdded={(items) => {
          setAddedRows((prev) => [
            ...prev,
            ...items.map((i) => ({ partTypeId: i.id, name: i.name, zone: i.zone, kept: i.kept, imageUrl: null, available: 0, sold: 0, other: 0, price: 0 })),
          ]);
          setEdits((prev) => ({
            ...prev,
            ...Object.fromEntries(items.map((i) => [i.id, { qty: 0, price: "" }])),
          }));
          setSearch("");
          setFilter("all");
          setZone(items[0].zone);
        }}
      />
      <RenamePartDialog
        target={renameTarget ? { id: renameTarget.partTypeId, name: renameTarget.name } : null}
        onClose={() => setRenameTarget(null)}
        onRenamed={(id, name) => setRenames((prev) => ({ ...prev, [id]: name }))}
        onMerged={(id) => setDeletedIds((prev) => new Set(prev).add(id))}
      />
    </Card>
  );
}
