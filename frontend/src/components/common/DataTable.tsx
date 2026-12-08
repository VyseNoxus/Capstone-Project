import React, { useState, useMemo, useEffect } from 'react';
import { Search, ChevronLeft, ChevronRight, ArrowUpDown, ArrowUp, ArrowDown, Inbox } from 'lucide-react';

export interface Column<T> {
  header: string;
  accessor?: keyof T | ((row: T) => React.ReactNode);
  /** Value to sort by when the accessor renders markup. Defaults to the text the accessor renders. */
  sortValue?: (row: T) => string | number | null | undefined;
  sortable?: boolean;
  className?: string;
}

/** Props that carry a cell's meaning when a badge component renders it (e.g. <StatusBadge status=...>). */
const MEANINGFUL_PROPS = ['value', 'status', 'label', 'rating', 'severity', 'title'];

/** Plain text of a rendered cell, so columns whose accessor returns JSX can still be sorted. */
const textOf = (node: React.ReactNode): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (React.isValidElement(node)) {
    const props = node.props as Record<string, unknown>;
    const childText = textOf(props.children as React.ReactNode).trim();
    if (childText) return childText;
    for (const key of MEANINGFUL_PROPS) {
      if (typeof props[key] === 'string' || typeof props[key] === 'number') return String(props[key]);
    }
  }
  return '';
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

const compareValues = (a: unknown, b: unknown): number => {
  const emptyA = a == null || a === '';
  const emptyB = b == null || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1; // blanks last
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const textA = String(a);
  const textB = String(b);
  if (ISO_DATE.test(textA) && ISO_DATE.test(textB)) return new Date(textA).getTime() - new Date(textB).getTime();
  return textA.localeCompare(textB, undefined, { numeric: true, sensitivity: 'base' });
};

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  searchPlaceholder?: string;
  searchKeys?: (keyof T)[];
  onRowClick?: (row: T) => void;
  actions?: React.ReactNode;
  filterComponent?: React.ReactNode;
  emptyMessage?: string;
  pageSize?: number;
}

export function DataTable<T extends { id?: string | number }>({
  columns,
  data,
  searchPlaceholder = 'Search records...',
  searchKeys = [],
  onRowClick,
  actions,
  filterComponent,
  emptyMessage = 'No records found',
  pageSize = 10,
}: DataTableProps<T>) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortColumnIndex, setSortColumnIndex] = useState<number | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState(1);

  // Search Filter
  const filteredData = useMemo(() => {
    if (!searchTerm.trim()) return data;
    const term = searchTerm.toLowerCase();

    return data.filter((item) => {
      if (searchKeys.length > 0) {
        return searchKeys.some((key) => {
          const val = item[key];
          return val != null && String(val).toLowerCase().includes(term);
        });
      }
      return Object.values(item).some((val) => val != null && String(val).toLowerCase().includes(term));
    });
  }, [data, searchTerm, searchKeys]);

  // Sorting
  const sortedData = useMemo(() => {
    if (sortColumnIndex === null) return filteredData;
    const col = columns[sortColumnIndex];
    if (!col || !col.accessor) return filteredData;

    const valueOf = (row: T): unknown => {
      if (col.sortValue) return col.sortValue(row);
      if (typeof col.accessor === 'function') return textOf(col.accessor(row)).trim();
      return row[col.accessor as keyof T];
    };
    const direction = sortDirection === 'asc' ? 1 : -1;

    return filteredData
      .map(row => ({ row, value: valueOf(row) }))
      .sort((a, b) => {
        const emptyA = a.value == null || a.value === '';
        const emptyB = b.value == null || b.value === '';
        if (emptyA !== emptyB) return emptyA ? 1 : -1; // blanks stay last in both directions
        return compareValues(a.value, b.value) * direction;
      })
      .map(entry => entry.row);
  }, [filteredData, sortColumnIndex, sortDirection, columns]);

  // Pagination
  const totalPages = Math.ceil(sortedData.length / pageSize) || 1;

  // When a page-level filter shrinks the data, don't stay on a page that no longer exists.
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);
  const paginatedData = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, currentPage, pageSize]);

  const handleSort = (index: number) => {
    if (sortColumnIndex === index) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumnIndex(index);
      setSortDirection('asc');
    }
  };

  return (
    <div className="data-table bg-grc-900/60 border border-grc-700/80 rounded-xl overflow-hidden backdrop-blur-sm shadow-sm flex flex-col">
      {/* Header Toolbar */}
      <div className="p-4 border-b border-grc-700/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-grc-950/40">
        <div className="flex items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-grc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={searchPlaceholder}
              className="w-full pl-10 pr-4 py-2 bg-grc-800/80 border border-grc-700 rounded-xl text-sm text-white placeholder-grc-400 focus:outline-none focus:border-brand-500 focus:ring-1 focus:ring-brand-500 transition-all"
            />
          </div>
          {filterComponent}
        </div>

        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-grc-950/60 border-b border-grc-700/80 text-[11px] font-semibold text-grc-400 uppercase tracking-wider select-none">
            <tr>
              {columns.map((col, idx) => (
                <th
                  key={idx}
                  onClick={() => col.sortable !== false && handleSort(idx)}
                  className={`px-5 py-3.5 ${col.className || ''} ${
                    col.sortable !== false ? 'cursor-pointer hover:text-white transition-colors' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable !== false && (sortColumnIndex === idx
                      ? (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-brand-400" /> : <ArrowDown className="w-3 h-3 text-brand-400" />)
                      : <ArrowUpDown className="w-3 h-3 opacity-60" />)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-grc-800">
            {paginatedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-14 text-center text-grc-400">
                  <Inbox className="w-8 h-8 text-grc-500 mx-auto mb-2 opacity-60" />
                  <p className="text-sm">{emptyMessage}</p>
                </td>
              </tr>
            ) : (
              paginatedData.map((row, rowIndex) => (
                <tr
                  key={row.id ? String(row.id) : rowIndex}
                  onClick={() => onRowClick && onRowClick(row)}
                  onKeyDown={(event) => {
                    if (onRowClick && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      onRowClick(row);
                    }
                  }}
                  tabIndex={onRowClick ? 0 : undefined}
                  role={onRowClick ? 'button' : undefined}
                  className={`data-table-row group transition-colors ${
                    onRowClick ? 'cursor-pointer hover:bg-grc-800/60 focus:outline-none focus:bg-grc-800/60' : 'hover:bg-grc-800/30'
                  }`}
                >
                  {columns.map((col, colIndex) => (
                    <td key={colIndex} className={`px-5 py-3.5 text-grc-200 ${col.className || ''}`}>
                      {typeof col.accessor === 'function'
                        ? col.accessor(row)
                        : (row[col.accessor as keyof T] as React.ReactNode) ?? '-'}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-5 py-3.5 border-t border-grc-700/80 bg-grc-950/40 flex items-center justify-between text-xs text-grc-400 select-none">
        <div>
          Showing <span className="font-semibold text-white">{sortedData.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}</span> to{' '}
          <span className="font-semibold text-white">{Math.min(currentPage * pageSize, sortedData.length)}</span> of{' '}
          <span className="font-semibold text-white">{sortedData.length}</span> records
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            aria-label="Previous page"
            title="Previous page"
            className="ui-button ui-button-icon ui-button-secondary"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 font-medium text-white">
            Page {currentPage} of {totalPages}
          </span>
          <button
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            aria-label="Next page"
            title="Next page"
            className="ui-button ui-button-icon ui-button-secondary"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
