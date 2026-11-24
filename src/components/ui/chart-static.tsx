import { Children, isValidElement, type ReactNode } from "react";
import { Area, Bar, Pie, ReferenceLine, XAxis } from "recharts";
import { formatBahtTick } from "../charts/chart-formatters";

type PlotProps = {
  children?: ReactNode;
  data?: Record<string, unknown>[];
  dataKey?: string;
  fill?: string;
  stroke?: string;
  y?: number;
  type?: string;
  tickFormatter?: (value: string | number) => ReactNode;
};

function elements(children: ReactNode) {
  return Children.toArray(children).filter(isValidElement<PlotProps>);
}

function number(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** First-paint SVG for the chart types used by the app. Interactive Recharts
 * takes over after hydration; delayed scripts must not leave an empty figure. */
export function StaticChart({ chart }: { chart: ReactNode }) {
  if (!isValidElement<PlotProps>(chart)) return null;
  const children = elements(chart.props.children);
  const pie = children.find((child) => child.type === Pie);
  if (pie) {
    const dataKey = pie.props.dataKey ?? "value";
    const segments = (pie.props.data ?? [])
      .map((row) => ({ value: number(row[dataKey]), fill: row.fill }))
      .filter(({ value }) => value > 0);
    const total = segments.reduce((sum, { value }) => sum + value, 0);
    let offset = 0;
    const arcs = [];
    for (const { value, fill } of segments) {
      const share = value / total * 100;
      const gap = segments.length > 1 ? Math.min(0.6, share / 2) : 0;
      arcs.push({ fill, length: share - gap, offset });
      offset += share;
    }
    return (
      <svg data-chart-static="pie" viewBox="0 0 256 256" className="block size-full min-w-0" aria-hidden="true">
        {arcs.map(({ fill, length, offset: start }, index) => {
          return <circle key={index} cx="128" cy="128" r="74" fill="none"
            stroke={String(fill ?? "var(--chart-1)")} strokeWidth="24" pathLength="100"
            strokeDasharray={`${length} 100`}
            strokeDashoffset={-start} transform="rotate(-90 128 128)" />;
        })}
      </svg>
    );
  }

  const data = chart.props.data ?? [];
  const series = children.filter((child) => child.type === Area || child.type === Bar);
  if (!data.length || !series.length) return null;
  const references = children.filter((child) => child.type === ReferenceLine && typeof child.props.y === "number");
  const values = data.flatMap((row) => series.map((s) => number(row[s.props.dataKey ?? ""])));
  const low = Math.min(0, ...values, ...references.map((r) => number(r.props.y)));
  const high = Math.max(1, ...values, ...references.map((r) => number(r.props.y)));
  const y = (value: number) => 202 - (value - low) / (high - low) * 182;
  const x = (index: number) => 56 + (index + 0.5) / data.length * 328;
  const axis = children.find((child) => child.type === XAxis);
  return (
    <svg data-chart-static="cartesian" viewBox="0 0 400 240" className="block size-full min-w-0" aria-hidden="true">
      {[0, 0.5, 1].map((ratio) => {
        const value = low + (high - low) * ratio;
        return <g key={ratio}>
          <line x1="54" x2="390" y1={y(value)} y2={y(value)} stroke="var(--border)" />
          <text x="48" y={y(value) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">{formatBahtTick(value)}</text>
        </g>;
      })}
      {series.map((s, seriesIndex) => {
        const points = data.map((row, index) => [x(index), y(number(row[s.props.dataKey ?? ""]))]);
        const color = s.props.stroke ?? s.props.fill ?? "var(--chart-1)";
        if (s.type === Bar) {
          const width = Math.min(26, 328 / data.length / (series.length + 1));
          return <g key={seriesIndex}>{data.map((row, index) => {
            const value = number(row[s.props.dataKey ?? ""]);
            return <rect key={index} x={x(index) + (seriesIndex - series.length / 2) * width}
              y={Math.min(y(value), y(0))} width={width - 1} height={Math.abs(y(value) - y(0))}
              rx="2" fill={s.props.fill ?? color} />;
          })}</g>;
        }
        const line = points.map(([px, py], index) => index === 0 ? `M${px},${py}`
          : s.props.type === "stepAfter" ? `H${px}V${py}` : `L${px},${py}`).join(" ");
        return <g key={seriesIndex}>
          <path d={`${line} L${points.at(-1)![0]},${y(0)} L${points[0][0]},${y(0)} Z`} fill={s.props.fill ?? color} fillOpacity="0.12" />
          <path d={line} fill="none" stroke={color} strokeWidth="2" />
          {points.length === 1 && <circle cx={points[0][0]} cy={points[0][1]} r="3" fill={color} />}
        </g>;
      })}
      {references.map((r, i) => <line key={i} x1="54" x2="390" y1={y(number(r.props.y))} y2={y(number(r.props.y))} stroke={r.props.stroke ?? "var(--border)"} strokeDasharray="5 5" />)}
      {data.map((row, index) => {
        if (index !== 0 && index !== data.length - 1 && index % Math.ceil(data.length / 4) !== 0) return null;
        const value = row[axis?.props.dataKey ?? ""];
        const label = typeof value === "string" || typeof value === "number" ? value : "";
        return <text key={index} x={x(index)} y="224" fontSize="11" textAnchor="middle" fill="var(--muted-foreground)">{axis?.props.tickFormatter ? axis.props.tickFormatter(label) : label}</text>;
      })}
    </svg>
  );
}
