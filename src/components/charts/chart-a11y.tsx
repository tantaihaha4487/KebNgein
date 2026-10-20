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
  // A <table> ignores sr-only's 1px width and lays out at content width, so the wrapper clips it.
  return (
    <div className="sr-only">
      <table>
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
    </div>
  );
}

