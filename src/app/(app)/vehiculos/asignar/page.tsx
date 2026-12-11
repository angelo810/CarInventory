import { prisma } from "@/lib/prisma";
import { getActiveBusiness } from "@/lib/business";
import { ADJUSTMENT_PART_NAME } from "@/lib/adjustment";
import { VehiclePicker } from "./vehicle-picker";

export default async function AsignarPiezasPage() {
  const business = await getActiveBusiness();
  const vehicles = await prisma.sourceVehicle.findMany({
    where: { business },
    orderBy: { purchaseDate: "desc" },
    include: { _count: { select: { parts: { where: { partType: { name: { not: ADJUSTMENT_PART_NAME } } } } } } },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Asignar piezas de vehículo</h1>
        <p className="text-sm text-muted-foreground">Elige el auto y marca las piezas que trae.</p>
      </div>
      <VehiclePicker
        vehicles={vehicles.map((v) => ({
          id: v.id,
          label: `${v.brand} ${v.model}${v.year ? ` (${v.year})` : ""}`,
          plate: v.plate,
          pieces: v._count.parts,
        }))}
      />
    </div>
  );
}
