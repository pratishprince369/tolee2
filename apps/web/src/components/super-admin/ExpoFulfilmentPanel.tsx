'use client';

import React, { useEffect, useState } from 'react';
import { Globe, Save, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function ExpoFulfilmentPanel() {
  const [tasks, setTasks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadTasks = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-admin/expo/fulfilment');
      const data = await res.json();
      if (data.success) setTasks(data.tasks || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTasks();
  }, []);

  const updateLocal = (id: string, field: string, value: any) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)));
  };

  const handleSave = async (task: any) => {
    setSavingId(task.id);
    try {
      const proofList = Array.isArray(task.proofUrls)
        ? task.proofUrls
        : String(task.proofUrls || '')
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean);
      const res = await fetch('/api/super-admin/expo/fulfilment', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: task.id,
          status: task.status,
          completedCount: Number(task.completedCount) || 0,
          proofUrls: proofList,
          adminNotes: task.adminNotes,
        }),
      });
      if (res.ok) loadTasks();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between bg-white dark:bg-zinc-900 p-5 rounded-3xl border border-slate-200 dark:border-zinc-800">
        <div>
          <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-600" />
            <span>External Services Fulfilment Queue (PR, YouTube, Meta, Google Bio, ChatGPT)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track off-platform package deliverables and publish live proof URLs directly to each retailer&rsquo;s dashboard.
          </p>
        </div>
        <Button variant="outline" onClick={loadTasks} className="text-xs rounded-xl">
          <RefreshCw className="w-3.5 h-3.5 mr-1" /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200">
          Loading fulfilment tasks...
        </div>
      ) : tasks.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200">
          No external service tasks queued yet. Assigning a package automatically creates its bundled service tasks.
        </div>
      ) : (
        <div className="space-y-3">
          {tasks.map((t) => (
            <div key={t.id} className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 mr-2">
                    {t.serviceType.replace(/_/g, ' ')}
                  </span>
                  <strong className="text-sm">{t.listing?.brandName}</strong>
                  <span className="text-xs text-slate-500 ml-2">({t.assignment?.packageNameSnapshot})</span>
                </div>
                <div className="text-xs font-bold text-slate-600">
                  Progress: {t.completedCount} / {t.quotaTarget}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Status</label>
                  <select
                    value={t.status}
                    onChange={(e) => updateLocal(t.id, 'status', e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="LIVE">LIVE</option>
                    <option value="COMPLETED">COMPLETED</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Completed Count / Days</label>
                  <input
                    type="number"
                    min={0}
                    max={t.quotaTarget}
                    value={t.completedCount}
                    onChange={(e) => updateLocal(t.id, 'completedCount', e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Admin Notes</label>
                  <input
                    type="text"
                    value={t.adminNotes || ''}
                    onChange={(e) => updateLocal(t.id, 'adminNotes', e.target.value)}
                    placeholder="Campaign notes..."
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800"
                  />
                </div>
              </div>

              <div className="text-xs">
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Proof / Published URLs (comma or newline separated)</label>
                <textarea
                  rows={2}
                  value={Array.isArray(t.proofUrls) ? t.proofUrls.join('\n') : String(t.proofUrls || '')}
                  onChange={(e) =>
                    updateLocal(
                      t.id,
                      'proofUrls',
                      e.target.value.split('\n')
                    )
                  }
                  placeholder="https://news-site.example.com/article..."
                  className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 font-mono text-[11px]"
                />
              </div>

              <div className="flex justify-end">
                <Button
                  onClick={() => handleSave(t)}
                  disabled={savingId === t.id}
                  className="bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl px-4 py-1.5"
                >
                  <Save className="w-3.5 h-3.5 mr-1" />
                  {savingId === t.id ? 'Saving...' : 'Update Fulfilment'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
