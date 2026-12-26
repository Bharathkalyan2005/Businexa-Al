"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ColumnProfileV2 } from "@/lib/types/understanding";

const PAGE_SIZE = 25;

export function DataTableView({
  columns,
  rows,
  totalRows,
}: {
  columns: ColumnProfileV2[];
  rows: Record<string, unknown>[];
  totalRows: number;
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  const visibleColumns = useMemo(
    () => columns.filter((c) => c.role !== "ignore"),
    [columns],
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      visibleColumns.some((col) =>
        String(row[col.column_name] ?? "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }, [rows, visibleColumns, query]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const slice = filteredRows.slice(
    safePage * PAGE_SIZE,
    (safePage + 1) * PAGE_SIZE,
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">Data Preview</CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
            Showing {slice.length} of {filteredRows.length.toLocaleString("en-US")} previewed rows
            {totalRows > rows.length
              ? ` (first ${rows.length} of ${totalRows.toLocaleString("en-US")} total rows)`
              : ""}
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search rows..."
            className="h-8 pl-8 text-xs"
          />
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {slice.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            No matching rows found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-y border-border bg-muted/40 text-left font-medium text-muted-foreground">
                  {visibleColumns.map((col) => (
                    <th key={col.column_name} className="whitespace-nowrap px-4 py-2.5">
                      {col.display_label || col.column_name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {slice.map((row, idx) => (
                  <tr key={idx} className="hover:bg-muted/20">
                    {visibleColumns.map((col) => {
                      const raw = row[col.column_name];
                      const isNumeric =
                        col.unit === "currency" ||
                        col.unit === "count" ||
                        col.unit === "percent" ||
                        col.unit === "rating";
                      return (
                        <td
                          key={col.column_name}
                          className={`max-w-[240px] truncate px-4 py-2.5 ${
                            isNumeric ? "tabular-nums" : ""
                          }`}
                          title={raw === null || raw === undefined ? "" : String(raw)}
                        >
                          {raw === null || raw === undefined || raw === ""
                            ? "—"
                            : String(raw)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pageCount > 1 ? (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span className="tabular-nums">
              Page {safePage + 1} of {pageCount}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="xs"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={safePage === 0}
              >
                <ChevronLeft className="size-3.5" />
                Prev
              </Button>
              <Button
                variant="outline"
                size="xs"
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                disabled={safePage >= pageCount - 1}
              >
                Next
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
