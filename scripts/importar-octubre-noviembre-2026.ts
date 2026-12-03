/**
 * Importa las ventas de octubre y noviembre de 2026 del chat de WhatsApp de MoneyCars.
 *
 *  - Rango: 1/10/2026 a 30/11/2026 (según la fecha de cada mensaje; el cierre de mes del chat coincide).
 *  - Cada línea "N#### ..." es una venta de MoneyCars. Lo que va entre "(inno ...)" es de Innomundo y se
 *    registra como venta de Innomundo (mismo número N).
 *  - Cuando una línea mezcla MoneyCars e Innomundo, el chat solo trae UN total: se reparte en partes iguales
 *    por pieza (se marca en las notas para poder corregirlo).
 *  - Cada pieza se asigna al vehículo que nombra el texto ("spark3" -> Spark 3). Las piezas sin vehículo
 *    toman el de la siguiente pieza de la línea.
 *
 *   npx tsx scripts/importar-octubre-noviembre-2026.ts           -> simulación
 *   npx tsx scripts/importar-octubre-noviembre-2026.ts --commit  -> aplica
 */
import "dotenv/config";
import fs from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { buildCatalog, matchPiece, type CatalogEntry } from "../src/lib/part-matcher";
import { categoryCode } from "../src/lib/sku";
import { inferCategory } from "../src/lib/categorize";

const COMMIT = process.argv.includes("--commit");
const CHAT = process.argv.find((a) => a.endsWith(".txt")) ?? "C:\\Users\\anghe\\AppData\\Local\\Temp\\Chat de WhatsApp con MoneyCars.txt";
const FROM = new Date(2026, 9, 1, 0, 0, 0); // 1/10/2026
const TO = new Date(2026, 11, 1, 0, 0, 0); // hasta el 30/11/2026 inclusive

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
type Business = "MONEYCARS" | "INNOMUNDO";
const SOLD_AS = "Vendida como: ";

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// ---------------------------------------------------------------------------
// 1) Leer el chat: mensajes (encabezado + líneas siguientes) -> registros "N####"
// ---------------------------------------------------------------------------
const HDR = /^(\d{1,2})\/(\d{1,2})\/(\d{4}), (\d{1,2}):(\d{2}) - ([^:]+): ?(.*)$/;
const ATTACH = /\u200e?\S+\.(?:jpg|jpeg|png|webp|opus|mp4|pdf)\s*\(archivo adjunto\)/gi;

type Raw = { n: string; date: Date; text: string; line: number };

function readRecords(): Raw[] {
  const lines = fs.readFileSync(CHAT, "utf8").split(/\r?\n/);
  const out: Raw[] = [];
  let date: Date | null = null;
  let msgLines: { text: string; line: number }[] = [];
  const flush = () => {
    if (!date) return;
    // dentro del mensaje, cada línea que empieza con N#### abre una venta
    let cur: Raw | null = null;
    for (const { text, line } of msgLines) {
      const t = text.replace(ATTACH, " ").trim();
      if (!t) continue;
      const m = /^N\s?(\d{3,4})\b(.*)$/i.exec(t);
      if (m) {
        if (cur) out.push(cur);
        cur = { n: m[1], date, text: m[2].trim(), line };
      } else if (cur) {
        cur.text += " " + t;
      } else if (/chatarra/i.test(t) && /\d\s*\$/.test(t)) {
        out.push({ n: "", date, text: t, line });
      }
    }
    if (cur) out.push(cur);
  };
  for (let i = 0; i < lines.length; i++) {
    const h = HDR.exec(lines[i]);
    if (h) {
      flush();
      date = new Date(Number(h[3]), Number(h[2]) - 1, Number(h[1]), Number(h[4]), Number(h[5]), 0);
      msgLines = [{ text: h[7], line: i + 1 }];
    } else {
      msgLines.push({ text: lines[i], line: i + 1 });
    }
  }
  flush();
  return out.filter((r) => r.date >= FROM && r.date < TO);
}

// ---------------------------------------------------------------------------
// 2) Interpretar cada línea
// ---------------------------------------------------------------------------
const EMPLOYEES: Record<string, string> = {
  ale: "Ale", martin: "Martin", stiven: "Stiven", melissa: "Melissa", sofia: "Sofia", evo: "Evo",
  esteban: "Esteban", daniela: "Daniela", mateo: "Mateo", karina: "Karina", jose: "José", keila: "Keila",
};

// vehículo de MoneyCars nombrado en un texto -> model de SourceVehicle
const MC_VEHICLE_RE = /\b(corsa\s*evo\s*\d|spark\s*\d|optra\s*\d|corolla\s*\d|logan\s*\d|aveo\s*emotion\s*\d|allegro\s*\d|mazda\s*allegro\s*\d|(?:xtrail|xtrial|x-trail)(?:\s*t30)?|polo|sandero|yaris|tiida)\b/gi;

function mcModel(token: string): string | null {
  const t = strip(token.toLowerCase()).replace(/\s+/g, "");
  let m: RegExpExecArray | null;
  if ((m = /^corsaevo(\d)$/.exec(t))) return `Corsa Evolution ${m[1]}`;
  if ((m = /^(spark|optra|corolla|logan)(\d)$/.exec(t))) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}`;
  if ((m = /^aveoemotion(\d)$/.exec(t))) return `Aveo Emotion ${m[1]}`;
  if ((m = /^(?:mazda)?allegro(\d)$/.exec(t))) return `Allegro ${m[1]}`;
  if (/^(xtrail|xtrial|x-trail)(t30)?$/.test(t)) return "X-Trail T30";
  if (t === "polo") return "Polo";
  if (t === "sandero") return "Sandero";
  if (t === "yaris") return "Yaris";
  if (t === "tiida") return "Tiida";
  return null;
}

// vehículos de Innomundo nombrados en el chat de MoneyCars -> model de SourceVehicle de Innomundo
const INNO_VEHICLES: [RegExp, string][] = [
  [/optra\s+hatchback/i, "Optra Hatchback"],
  [/optra\s+azul/i, "Optra Azul"],
  [/optra\s+mono/i, "Optra Mono"],
  [/logan\s+plomo/i, "Logan Plomo"],
  [/logan\s+azul/i, "Logan Azul"],
  [/logan\s+crema/i, "Logan Crema"],
  [/spark\s+naranja/i, "Spark LT Naranja"],
  [/spark\s+plomo/i, "Spark LT Plomo"],
  [/spark\s+negro/i, "Spark Negro"],
  [/spark\s+life/i, "Spark Life"],
  [/corolla\s+rojo/i, "Corolla Rojo"],
  [/xtrail\s+xtreme/i, "X-Trail Extreme"],
];

type Item = { text: string; vehicleModel: string | null; business: Business; price: number };
type Sale = {
  n: string;
  date: Date;
  employee: string;
  total: number;
  items: Item[];
  line: number;
  mixed: boolean;
  warnings: string[];
};

function splitSegments(s: string): string[] {
  return s
    .split(/\s*\+\s*/)
    .map((x) => x.replace(/^[\s,;.]+|[\s,;.]+$/g, "").replace(/\s+/g, " "))
    .filter(Boolean);
}

// asigna a cada segmento el vehículo que nombra; los que no nombran ninguno toman el de la SIGUIENTE pieza
function assignVehicles(
  segments: string[],
  detect: (seg: string) => { model: string | null; cleaned: string },
): { text: string; model: string | null }[] {
  const det = segments.map(detect);
  const res = det.map((d) => ({ text: d.cleaned, model: d.model }));
  let next: string | null = null;
  for (let i = res.length - 1; i >= 0; i--) {
    if (res[i].model) next = res[i].model;
    else res[i].model = next;
  }
  // las que quedaron sin vehículo (ninguna posterior lo nombra) toman el de la anterior
  let prev: string | null = null;
  for (let i = 0; i < res.length; i++) {
    if (res[i].model) prev = res[i].model;
    else res[i].model = prev;
  }
  return res;
}

function parseSale(r: Raw): Sale | null {
  let s = r.text.replace(/\s+/g, " ").trim();
  if (/pendiente/i.test(s) && !/\d\s*\$/.test(s)) return null;

  // empleado: "recibe Esteban (Martin)" -> manda el nombre entre paréntesis
  let employee = "Esteban";
  const em = /recibe\s+([A-Za-zÁÉÍÓÚáéíóúñÑ]+)(?:\s*\(([^)]+)\))?/i.exec(s);
  if (em) {
    const key = (x: string) => strip(x.trim().toLowerCase());
    employee = (em[2] && EMPLOYEES[key(em[2])]) || EMPLOYEES[key(em[1])] || employee;
    s = s.slice(0, em.index) + " " + s.slice(em.index + em[0].length);
  }

  // precio: "NN$" (o "NN" pegado a "recibe")
  let price = 0;
  const pm = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*\$/g)].pop();
  if (pm) {
    price = parseFloat(pm[1].replace(",", "."));
    s = s.slice(0, pm.index) + " " + s.slice((pm.index ?? 0) + pm[0].length);
  } else {
    const bare = /(\d{2,5})\s*$/.exec(s.trim());
    if (bare) {
      price = Number(bare[1]);
      s = s.trim().slice(0, s.trim().length - bare[0].length);
    }
  }
  s = s.replace(/\s+/g, " ").trim();
  if (!price) return null;

  // parte de Innomundo: desde "(inno" hasta el final (a veces sin cerrar el paréntesis)
  let mcText = s;
  let innoText = "";
  const im = /\(\s*inno\b/i.exec(s);
  if (im) {
    mcText = s.slice(0, im.index);
    innoText = s.slice(im.index).replace(/^\(\s*inno\b\s*/i, "").replace(/\)\s*$/, "");
  }

  const items: Item[] = [];

  const mcSegs = splitSegments(mcText);
  const mcAssigned = assignVehicles(mcSegs, (seg) => {
    const found = [...seg.matchAll(MC_VEHICLE_RE)];
    const last = found[found.length - 1];
    if (!last) return { model: null, cleaned: seg };
    const model = mcModel(last[0]);
    const cleaned = (seg.slice(0, last.index) + " " + seg.slice((last.index ?? 0) + last[0].length)).replace(/\s+/g, " ").trim();
    return { model, cleaned: cleaned || seg };
  });
  for (const a of mcAssigned) items.push({ text: a.text, vehicleModel: a.model, business: "MONEYCARS", price: 0 });

  if (innoText) {
    const innoSegs = splitSegments(innoText);
    const innoAssigned = assignVehicles(innoSegs, (seg) => {
      for (const [re, model] of INNO_VEHICLES) {
        const m = re.exec(seg);
        if (m) {
          const cleaned = (seg.slice(0, m.index) + " " + seg.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
          return { model, cleaned: cleaned || seg };
        }
      }
      return { model: null, cleaned: seg };
    });
    for (const a of innoAssigned) items.push({ text: a.text, vehicleModel: a.model, business: "INNOMUNDO", price: 0 });
  }
  if (items.length === 0) return null;

  // total repartido en partes iguales (el último ajusta los centavos)
  const each = Math.floor((price / items.length) * 100) / 100;
  items.forEach((it, i) => (it.price = i === items.length - 1 ? Math.round((price - each * (items.length - 1)) * 100) / 100 : each));

  const warnings: string[] = [];
  const hasMc = items.some((i) => i.business === "MONEYCARS");
  const hasInno = items.some((i) => i.business === "INNOMUNDO");
  if (hasMc && hasInno) warnings.push("mezcla MoneyCars + Innomundo: total repartido en partes iguales");
  for (const it of items) if (!it.vehicleModel) warnings.push(`sin vehículo: "${it.text}"`);

  return { n: r.n, date: r.date, employee, total: price, items, line: r.line, mixed: hasMc && hasInno, warnings };
}

// ---------------------------------------------------------------------------
// 3) Base de datos
// ---------------------------------------------------------------------------
type Ctx = {
  catalog: Record<Business, CatalogEntry[]>;
  catalogCategory: Map<string, string>;
  categoryNameById: Map<string, string>;
  categoryIdByName: Map<string, string>;
  employeeId: Map<string, string>;
  vehicleId: Record<Business, Map<string, string>>;
};

async function loadCtx(): Promise<Ctx> {
  const categories = await prisma.category.findMany();
  const catalogRows = await prisma.partType.findMany({
    where: { catalog: true, zone: { not: null } },
    select: { id: true, business: true, name: true, zone: true, categoryId: true },
  });
  const vehicles = await prisma.sourceVehicle.findMany({ select: { id: true, business: true, model: true } });
  const vehicleId: Ctx["vehicleId"] = { MONEYCARS: new Map(), INNOMUNDO: new Map() };
  for (const v of vehicles) vehicleId[v.business].set(v.model, v.id);
  const employees = await prisma.employee.findMany();
  return {
    catalog: {
      MONEYCARS: buildCatalog(catalogRows.filter((c) => c.business === "MONEYCARS").map((c) => ({ id: c.id, name: c.name, zone: c.zone! }))),
      INNOMUNDO: buildCatalog(catalogRows.filter((c) => c.business === "INNOMUNDO").map((c) => ({ id: c.id, name: c.name, zone: c.zone! }))),
    },
    catalogCategory: new Map(catalogRows.map((c) => [c.id, c.categoryId])),
    categoryNameById: new Map(categories.map((c) => [c.id, c.name])),
    categoryIdByName: new Map(categories.map((c) => [c.name, c.id])),
    employeeId: new Map(employees.map((e) => [e.name, e.id])),
    vehicleId,
  };
}

// piezas con tratamiento especial
function special(text: string): string | null {
  const t = strip(text.toLowerCase());
  if (/^completo$/.test(t)) return "Completo";
  if (/^chatarra\b/.test(t)) return "Chatarra taller";
  return null;
}

function resolve(item: Item, ctx: Ctx) {
  const sp = special(item.text);
  if (sp) {
    const entry = ctx.catalog[item.business].find((c) => c.name.toLowerCase() === sp.toLowerCase());
    if (entry) return { entry, score: 2, sideAssumed: false };
  }
  // excepciones: el matcher confunde "tacómetro" con "tablero"
  if (/^tacometro$/.test(strip(item.text.toLowerCase()).trim())) {
    const entry = ctx.catalog[item.business].find((c) => strip(c.name.toLowerCase()) === "tacometro");
    if (entry) return { entry, score: 2, sideAssumed: false };
  }
  // solo coincidencias claras; el resto queda como texto libre para revisar en "Revisar coincidencias"
  const m = matchPiece(item.text, ctx.catalog[item.business]);
  return m && m.score >= 0.9 ? m : null;
}

async function nextSkus(names: string[]): Promise<string[]> {
  if (names.length === 0) return [];
  const seq = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('part_sku_seq') AS n FROM generate_series(1, ${names.length})`;
  return names.map((c, i) => `${categoryCode(c)}-${seq[i].n.toString().padStart(6, "0")}`);
}

const money = (n: number) => n.toFixed(2);

async function main() {
  const records = readRecords();
  const sales = records.map((r) => (r.n || /chatarra/i.test(r.text) ? parseSale({ ...r, n: r.n }) : null)).filter((x): x is Sale => !!x);
  sales.sort((a, b) => a.date.getTime() - b.date.getTime());

  const ctx = await loadCtx();
  console.log(COMMIT ? "== APLICANDO ==" : "== SIMULACIÓN ==");
  console.log(`Líneas del chat: ${records.length} | ventas interpretadas: ${sales.length}\n`);

  let created = 0;
  const totals: Record<Business, number> = { MONEYCARS: 0, INNOMUNDO: 0 };
  const warnings: string[] = [];
  for (const s of sales) {
    const ds = s.date.toLocaleString("es-EC");
    console.log(`${s.n ? "N" + s.n : "(sin N)"}  ${ds}  ${s.employee}  $${money(s.total)}${s.mixed ? "  [MIXTA]" : ""}`);
    for (const it of s.items) {
      const m = resolve(it, ctx);
      const vehOk = it.vehicleModel ? ctx.vehicleId[it.business].has(it.vehicleModel) : true;
      console.log(
        `   ${it.business === "INNOMUNDO" ? "INNO" : "MC  "} $${money(it.price).padStart(7)}  ${it.text.slice(0, 48).padEnd(48)} | ${(it.vehicleModel ?? "—").padEnd(18)}${vehOk ? "" : " (NO EXISTE)"} | ${m ? `${m.entry.name} (${m.score.toFixed(2)})` : "texto libre"}`,
      );
      if (!vehOk) warnings.push(`N${s.n}: vehículo "${it.vehicleModel}" no existe en ${it.business}`);
    }
    for (const w of s.warnings) warnings.push(`N${s.n}: ${w}`);

    for (const business of ["MONEYCARS", "INNOMUNDO"] as Business[]) {
      const its = s.items.filter((i) => i.business === business);
      if (its.length === 0) continue;
      const amount = Math.round(its.reduce((a, i) => a + i.price, 0) * 100) / 100;
      totals[business] += amount;
      const label = s.n ? `N${s.n}` : "Chatarra";
      const note = `Migrado de WhatsApp ${business === "INNOMUNDO" ? "Innomundo " : ""}${label} (${s.date.getMonth() === 9 ? "octubre" : "noviembre"} 2026, chat)${s.mixed ? " — total repartido en partes iguales con " + (business === "MONEYCARS" ? "Innomundo" : "MoneyCars") + ", revisar" : ""}`;
      const marker = `Migrado de WhatsApp ${business === "INNOMUNDO" ? "Innomundo " : ""}${label} (${s.date.getMonth() === 9 ? "octubre" : "noviembre"} 2026, chat)`;
      const exists = await prisma.sale.findFirst({ where: { business, notes: { startsWith: marker }, saleDate: s.date } });
      if (exists) { console.log(`   (${business}: ya registrada, se omite)`); continue; }
      if (!COMMIT) continue;

      const sale = await prisma.sale.create({
        data: { business, employeeId: ctx.employeeId.get(s.employee), saleDate: s.date, totalAmount: amount, notes: note },
      });
      const resolved = its.map((it) => ({ it, m: resolve(it, ctx) }));
      const catNames = resolved.map(({ it, m }) => (m ? ctx.categoryNameById.get(ctx.catalogCategory.get(m.entry.id)!) ?? "Otro" : inferCategory(it.text)));
      const skus = await nextSkus(catNames);
      for (let i = 0; i < resolved.length; i++) {
        const { it, m } = resolved[i];
        let partTypeId: string;
        let notes: string;
        if (m) {
          partTypeId = m.entry.id;
          notes = `${SOLD_AS}${it.text}${m.sideAssumed ? " (lado no especificado)" : ""}${m.score < 0.75 ? " (revisar)" : ""}`;
        } else {
          const catName = catNames[i];
          const type = await prisma.partType.create({
            data: {
              business,
              name: it.text.slice(0, 250),
              categoryId: ctx.categoryIdByName.get(catName) ?? ctx.categoryIdByName.get("Otro")!,
              description: `Migrado de WhatsApp (${s.date.getMonth() === 9 ? "octubre" : "noviembre"} 2026, chat): "${it.text}"`,
            },
          });
          partTypeId = type.id;
          notes = `${SOLD_AS}${it.text}`;
        }
        const part = await prisma.part.create({
          data: {
            business,
            sku: skus[i],
            partTypeId,
            sourceVehicleId: it.vehicleModel ? ctx.vehicleId[business].get(it.vehicleModel) ?? null : null,
            condition: "USED_GOOD",
            status: "SOLD",
            cost: 0,
            price: it.price,
            notes,
          },
        });
        await prisma.saleItem.create({ data: { saleId: sale.id, partId: part.id, priceSold: it.price } });
      }
      created++;
    }
    console.log("");
  }

  console.log(`Total MoneyCars: $${money(totals.MONEYCARS)} | Total Innomundo: $${money(totals.INNOMUNDO)}`);
  console.log(`Ventas creadas: ${created}`);
  if (warnings.length) {
    console.log("\nAVISOS:");
    for (const w of warnings) console.log(" - " + w);
  }
}

main().finally(() => prisma.$disconnect());
