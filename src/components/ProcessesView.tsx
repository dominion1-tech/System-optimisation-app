import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import type { ProcessItem, SystemSnapshot } from '../types/telemetry';
import { formatBytes } from '../utils/format';

interface ProcessesViewProps {
  snapshot: SystemSnapshot;
}

type SortField = 'pid' | 'name' | 'user' | 'cpuPercent' | 'memoryBytes' | 'state';
type SortDirection = 'asc' | 'desc';
type StateFilter = 'all' | 'running' | 'sleeping';

export const ProcessesView: React.FC<ProcessesViewProps> = ({ snapshot }) => {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [sortField, setSortField] = useState<SortField>('cpuPercent');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [selectedPid, setSelectedPid] = useState<number | null>(null);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' || field === 'user' || field === 'state' ? 'asc' : 'desc');
    }
  };

  const filteredProcesses = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = snapshot.processes.filter((proc) => {
      if (stateFilter === 'running' && proc.state !== 'Running') return false;
      if (stateFilter === 'sleeping' && proc.state === 'Running') return false;
      if (!q) return true;
      return (
        proc.name.toLowerCase().includes(q) ||
        proc.command.toLowerCase().includes(q) ||
        proc.user.toLowerCase().includes(q) ||
        String(proc.pid).includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'name' || sortField === 'user' || sortField === 'state') {
        return a[sortField].localeCompare(b[sortField]) * mul;
      }
      return (a[sortField] - b[sortField]) * mul;
    });
  }, [snapshot.processes, query, stateFilter, sortField, sortDir]);

  const selectedProcess: ProcessItem | null = useMemo(
    () => snapshot.processes.find((p) => p.pid === selectedPid) ?? null,
    [snapshot.processes, selectedPid]
  );

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return null;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 inline ml-1" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 inline ml-1" />
    );
  };

  return (
    <div className="space-y-6">
      <section className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Process Explorer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {snapshot.processSummary.total} total · {snapshot.processSummary.running} running · {snapshot.processSummary.sleeping} sleeping
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by PID, name, or user"
                aria-label="Filter processes"
                className="w-64 pl-9 pr-8 py-1.5 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  aria-label="Clear filter"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80">
              {(['all', 'running', 'sleeping'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => setStateFilter(mode)}
                  className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 capitalize ${
                    stateFilter === mode
                      ? 'bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        {selectedProcess && (
          <div className="mt-4 p-4 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-3 text-sm">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedProcess.name}
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  PID {selectedProcess.pid} · PPID {selectedProcess.ppid} · {selectedProcess.state}
                </span>
              </div>
              <p className="mt-1 text-xs font-mono text-slate-600 dark:text-slate-300 break-all">
                {selectedProcess.command}
              </p>
            </div>
            <button
              onClick={() => setSelectedPid(null)}
              className="px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              Close Details
            </button>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-3 font-medium">
                  <button onClick={() => handleSort('pid')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    PID{renderSortIcon('pid')}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium">
                  <button onClick={() => handleSort('name')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    Name{renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium">
                  <button onClick={() => handleSort('user')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    User{renderSortIcon('user')}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium">
                  <button onClick={() => handleSort('state')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    State{renderSortIcon('state')}
                  </button>
                </th>
                <th className="py-2.5 px-3 font-medium text-right">
                  <button onClick={() => handleSort('cpuPercent')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    CPU %{renderSortIcon('cpuPercent')}
                  </button>
                </th>
                <th className="py-2.5 pl-3 font-medium text-right">
                  <button onClick={() => handleSort('memoryBytes')} className="hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap">
                    Memory{renderSortIcon('memoryBytes')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredProcesses.map((proc) => {
                const isSelected = proc.pid === selectedPid;
                return (
                  <tr
                    key={`${proc.pid}-${proc.name}`}
                    onClick={() => setSelectedPid(isSelected ? null : proc.pid)}
                    className={`h-10 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2 pr-3 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                      {proc.pid}
                    </td>
                    <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
                      {proc.name}
                    </td>
                    <td className="py-2 px-3 text-xs text-slate-600 dark:text-slate-400">
                      {proc.user}
                    </td>
                    <td
                      className={`py-2 px-3 text-xs font-medium ${
                        proc.state === 'Running'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {proc.state}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {proc.cpuPercent.toFixed(1)}%
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatBytes(proc.memoryBytes)}{' '}
                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        ({proc.memoryPercent.toFixed(1)}%)
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filteredProcesses.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No processes match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
