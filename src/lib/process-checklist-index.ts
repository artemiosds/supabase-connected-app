type ChecklistItem = {
  process_id: string;
  is_done: boolean;
};

type ChecklistSummary<T> = {
  items: T[];
  completed: number;
  progress: number;
};

export function indexProcessChecklist<T extends ChecklistItem>(
  items: readonly T[],
): Map<string, ChecklistSummary<T>> {
  const index = new Map<string, ChecklistSummary<T>>();
  for (const item of items) {
    let summary = index.get(item.process_id);
    if (!summary) {
      summary = { items: [], completed: 0, progress: 0 };
      index.set(item.process_id, summary);
    }
    summary.items.push(item);
    if (item.is_done) summary.completed++;
  }
  for (const summary of index.values()) {
    summary.progress = Math.round((summary.completed / summary.items.length) * 100);
  }
  return index;
}
