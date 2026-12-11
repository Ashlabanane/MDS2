"use client";

import { useState } from "react";
import { formatEuro } from "@/lib/pricing";

const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const label = (key: string) => {
  const [y, m] = key.split("-");
  return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
};

/**
 * Histogramme mono-série du CA HT par mois (SVG, sans dépendance).
 * Colonnes ≤ 24 px, extrémité arrondie, info-bulle au survol, valeur max étiquetée.
 */
export default function MonthlyColumns({ data }: { data: { month: string; totalHT: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <p className="py-10 text-center text-sm text-muted-foreground">Aucune facture sur la période.</p>;

  const width = 640;
  const height = 220;
  const pad = { top: 24, right: 8, bottom: 28, left: 8 };
  const max = Math.max(...data.map((d) => d.totalHT), 0);
  const min = Math.min(...data.map((d) => d.totalHT), 0);
  const span = max - min || 1;
  const plotH = height - pad.top - pad.bottom;
  const y = (v: number) => pad.top + ((max - v) / span) * plotH;
  const band = (width - pad.left - pad.right) / data.length;
  const barW = Math.min(24, band * 0.6);
  const maxIndex = data.findIndex((d) => d.totalHT === max);

  return (
    <div className="relative" style={{ ["--chart-series" as string]: "#2a78d6" }}>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Chiffre d'affaires HT par mois">
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="currentColor" className="text-border" />
        {data.map((d, i) => {
          const cx = pad.left + band * i + band / 2;
          const top = y(Math.max(d.totalHT, 0));
          const h = Math.max(1, Math.abs(y(d.totalHT) - y(0)));
          const r = Math.min(4, h / 2, barW / 2);
          const x = cx - barW / 2;
          // Arrondi côté valeur, angles droits côté ligne de base.
          const path =
            d.totalHT >= 0
              ? `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`
              : `M${x},${y(0)} H${x + barW} V${y(0) + h - r} Q${x + barW},${y(0) + h} ${x + barW - r},${y(0) + h} H${x + r} Q${x},${y(0) + h} ${x},${y(0) + h - r} Z`;
          return (
            <g key={d.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={cx - band / 2} y={pad.top} width={band} height={plotH} fill="transparent" />
              <path d={path} fill="var(--chart-series)" opacity={hover === null || hover === i ? 1 : 0.55} />
              {i === maxIndex && max > 0 && (
                <text x={cx} y={top - 6} textAnchor="middle" className="fill-foreground text-[11px] tabular-nums">
                  {formatEuro(d.totalHT, 0)}
                </text>
              )}
              <text x={cx} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                {label(d.month)}
              </text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs shadow"
          style={{ left: `${((pad.left + band * hover + band / 2) / width) * 100}%` }}
        >
          <span className="font-medium">{label(data[hover].month)}</span> : <span className="tabular-nums">{formatEuro(data[hover].totalHT)}</span> HT
        </div>
      )}
    </div>
  );
}

