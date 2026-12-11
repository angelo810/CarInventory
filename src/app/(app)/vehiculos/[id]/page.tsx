import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCurrency, formatDate } from "@/lib/format";
import { COMMISSION_RATE } from "@/lib/finance";
import { ADJUSTMENT_PART_NAME } from "@/lib/adjustment";
import { StatusSelect } from "./status-select";
import { VehicleInventory, type InventoryRow } from "./vehicle-inventory";

export default async function VehiculoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nuevo?: string }>;
}) {
  const { id } = await params;
  const { nuevo } = await searchParams;

  const vehicle = await prisma.sourceVehicle.findUnique({
    where: { id },
    include: {
      parts: { include: { partType: true, saleItems: true } },
      expenses: { orderBy: { date: "desc" } },
    },
  });

  if (!vehicle) notFound();

  const exclusions = await prisma.vehiclePartExclusion.findMany({
    where: { vehicleId: vehicle.id },
    select: { partTypeId: true },
  });

  const catalog = await prisma.partType.findMany({
    where: { business: vehicle.business, catalog: true, zone: { not: null } },
    orderBy: [{ zone: "asc" }, { sortOrder: "asc" }],
  });

  const additionalExpenses = vehicle.expenses.reduce((sum, e) => sum + Number(e.amount), 0);
  const totalCost = Number(vehicle.purchaseCost) + additionalExpenses;
  const recovered = vehicle.parts.reduce(
    (sum, p) => sum + p.saleItems.reduce((s, si) => s + Number(si.priceSold), 0),
    0,
  );
  const commission = recovered * COMMISSION_RATE;
  const netProfit = recovered - totalCost - commission;
  // los ajustes de cuadre suman en lo vendido, pero no son piezas
  const pieces = vehicle.parts.filter((p) => p.partType.name !== ADJUSTMENT_PART_NAME);
  const soldCount = pieces.filter((p) => p.status === "SOLD").length;
  const availableCount = pieces.filter((p) => p.status === "AVAILABLE").length;

  // Una fila por tipo de pieza: las del catálogo (traiga o no el auto) + las propias de este vehículo
  const rows = new Map<string, InventoryRow>();
  for (const t of catalog) {
    rows.set(t.id, {
      partTypeId: t.id,
      name: t.name,
      zone: t.zone as InventoryRow["zone"],
      kept: t.kept,
      imageUrl: t.imageUrl,
      available: 0,
      sold: 0,
      other: 0,
      price: 0,
    });
  }
  for (const p of pieces) {
    let row = rows.get(p.partTypeId);
    if (!row) {
      row = {
        partTypeId: p.partTypeId,
        name: p.partType.name,
        zone: (p.partType.zone as InventoryRow["zone"]) ?? "OTHER",
        kept: true,
        imageUrl: p.partType.imageUrl,
        available: 0,
        sold: 0,
        other: 0,
        price: 0,
      };
      rows.set(p.partTypeId, row);
    }
    if (p.status === "AVAILABLE") {
      row.available += 1;
      row.price = Number(p.price);
    } else if (p.status === "SOLD") row.sold += 1;
    else row.other += 1;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {vehicle.brand} {vehicle.model} ({vehicle.year})
          </h1>
          <p className="text-sm text-muted-foreground">
            Comprado el {formatDate(vehicle.purchaseDate)}
            {vehicle.plate && ` · Placa: ${vehicle.plate}`}
            {vehicle.color && ` · Color: ${vehicle.color}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" render={<Link href={`/vehiculos/${vehicle.id}/editar`} />} nativeButton={false}>
            <Pencil className="size-4" />
            Editar
          </Button>
          <StatusSelect vehicleId={vehicle.id} status={vehicle.status} />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Kpi label={additionalExpenses > 0 ? "Inversión + gastos" : "Inversión"} value={formatCurrency(totalCost)} />
        <Kpi label="Vendido" value={formatCurrency(recovered)} />
        <Kpi label={`Comisión ${COMMISSION_RATE * 100}%`} value={formatCurrency(commission)} />
        <Kpi
          label="Utilidad neta"
          value={formatCurrency(netProfit)}
          tone={netProfit >= 0 ? "positive" : "negative"}
        />
        <Kpi label="Disponibles" value={String(availableCount)} />
        <Kpi label="Vendidas" value={`${soldCount} / ${pieces.length}`} />
      </div>

      {nuevo && (
        <div className="rounded-lg border border-emerald-600/40 bg-emerald-50 px-4 py-3 text-sm dark:bg-emerald-950/30">
          <b>Vehículo guardado.</b> Paso 2: en &quot;Inventario de piezas&quot; (abajo) toca cada pieza que trae el auto,
          confirma que es esa y la cantidad. Las que ya asignas salen de la lista &quot;Por asignar&quot;.
        </div>
      )}

      <div id="inventario" className="scroll-mt-4">
        <VehicleInventory
          vehicleName={`${vehicle.brand} ${vehicle.model}`}
          excludedIds={exclusions.map((x) => x.partTypeId)}
          key={[...rows.values()].map((r) => `${r.partTypeId}:${r.available}:${r.sold}:${r.price}`).join("|")}
          vehicleId={vehicle.id}
          rows={[...rows.values()]}
        />
      </div>

      {vehicle.expenses.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Gastos asociados</CardTitle>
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
                {vehicle.expenses.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{formatDate(e.date)}</TableCell>
                    <TableCell>{e.description}</TableCell>
                    <TableCell>{formatCurrency(e.amount.toString())}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "positive" | "negative" }) {
  return (
    <Card>
      <CardContent className="pt-6">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p
          className={`text-2xl font-semibold ${
            tone === "positive" ? "text-emerald-600" : tone === "negative" ? "text-destructive" : ""
          }`}
        >
          {value}
        </p>
      </CardContent>
    </Card>
  );
}
