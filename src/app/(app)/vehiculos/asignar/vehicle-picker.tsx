"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { matchesSearch, searchTokens } from "@/lib/text";

type Vehicle = { id: string; label: string; plate: string | null; pieces: number };

export function VehiclePicker({ vehicles }: { vehicles: Vehicle[] }) {
  const [search, setSearch] = useState("");
  const tokens = searchTokens(search);
  const visible = vehicles.filter((v) => matchesSearch(`${v.label} ${v.plate ?? ""}`, tokens));

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por auto o placa…"
          className="h-11 pl-9 text-base"
        />
      </div>
      <div className="divide-y overflow-hidden rounded-lg border">
        {visible.map((v) => (
          <Link
            key={v.id}
            href={`/vehiculos/${v.id}#inventario`}
            className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted"
          >
            <span>
              <span className="block font-medium">{v.label}</span>
              <span className="block text-sm text-muted-foreground">
                {v.plate && `Placa: ${v.plate} · `}
                {v.pieces === 0 ? "Sin piezas todavía" : `${v.pieces} pieza${v.pieces === 1 ? "" : "s"}`}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
          </Link>
        ))}
        {visible.length === 0 && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">No hay vehículos para mostrar.</p>
        )}
      </div>
    </div>
  );
}
