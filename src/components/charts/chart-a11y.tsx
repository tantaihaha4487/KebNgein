import type { ReactNode } from "react";

export function ChartFigure({
  label,
  children,
  interactive = false,
}: {
  label: string;
  children: ReactNode;
  interactive?: boolean;
}) {
  return (
    <figure
      role={interactive ? "group" : "img"}
      aria-label={label}
      className="grid min-w-0 gap-3"
    >
      {children}
    </figure>
  );
}

export function ChartDataTable({
  caption,
  headers,
  rows,
}: {
  caption: string;
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {headers.map((header) => (
            <th key={header} scope="col">{header}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

