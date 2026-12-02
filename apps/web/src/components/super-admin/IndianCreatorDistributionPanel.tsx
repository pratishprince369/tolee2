'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle,
  Clock,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';

interface ManagedCreator {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  bio: string | null;
  categories: string[];
  preferredLanguage: string;
  personaBadge?: string;
  creatorBadge?: string;
  isPaused: boolean;
  scheduleInterval: string;
  approvalMode: string;
  nextScheduledAt: string | null;
  lastPublishedAt: string | null;
  publishedCount: number;
}

interface PublishJob {
  id: string;
  creatorProfileId: string;
  postType: string;
  title: string;
  caption: string;
  mediaUrl: string;
  category: string;
  language: string;
  attributionText: string | null;
  status: string;
  scheduledFor: string | null;
  publishedPostId: string | null;
  publishedAt: string | null;
  errorMessage: string | null;
  creatorProfile?: { id: string; displayName: string; username: string };
  source?: { id: string; sourcePlatform: string; permissionStatus: string; attributionText: string | null } | null;
}

interface ContentSource {
  id: string;
  sourcePlatform: string;
  sourceUrl: string;
  originalCreatorHandle: string | null;
  title: string;
  category: string;
  language: string;
  permissionStatus: string;
  licenseType: string;
  attributionText: string | null;
  mediaUrl: string | null;
}

interface CreatorPerf {
  creatorProfileId: string;
  displayName: string;
  username: string;
  publishedPosts: number;
  views: number;
  likes: number;
  saves: number;
  shares: number;
  completionRatePct: number;
}

interface ApiAuditSummary {
  instagram?: {
    officialGraphApiConfigured: boolean;
    apifyScraperConfigured: boolean;
    apifyReachable: boolean;
    actor: string;
    redistributionPolicy: string;
  };
  tiktok?: {
    officialDeveloperApiConfigured: boolean;
    apifyScraperConfigured: boolean;
    apifyReachable: boolean;
    actor: string;
    redistributionPolicy: string;
  };
  youtube?: {
    apiKeyConfigured: boolean;
    supportedCapabilities: string[];
  };
}

export function IndianCreatorDistributionPanel() {
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [creators, setCreators] = useState<ManagedCreator[]>([]);
  const [jobs, setJobs] = useState<PublishJob[]>([]);
  const [sources, setSources] = useState<ContentSource[]>([]);
  const [performance, setPerformance] = useState<CreatorPerf[]>([]);
  const [apiAudit, setApiAudit] = useState<ApiAuditSummary | null>(null);

  // New Job Form
  const [jobCreatorId, setJobCreatorId] = useState('');
  const [jobSourceId, setJobSourceId] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [jobCaption, setJobCaption] = useState('');
  const [jobMediaUrl, setJobMediaUrl] = useState('');
  const [jobCategory, setJobCategory] = useState('Indian Culture');
  const [jobScheduledFor, setJobScheduledFor] = useState('');
  const [jobPublishNow, setJobPublishNow] = useState(false);

  // New Source Form
  const [srcPlatform, setSrcPlatform] = useState('TOL_ORIGINAL');
  const [srcUrl, setSrcUrl] = useState('');
  const [srcTitle, setSrcTitle] = useState('');
  const [srcMediaUrl, setSrcMediaUrl] = useState('');
  const [srcHandle, setSrcHandle] = useState('');
  const [srcPermission, setSrcPermission] = useState('PENDING');
  const [srcAttribution, setSrcAttribution] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/super-admin/creators/distribution', { cache: 'no-store' });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to load creator distribution');
      setCreators(data.creators || []);
      setJobs(data.jobs || []);
      setSources(data.sources || []);
      setPerformance(data.performance || []);
      setApiAudit(data.apiAudit || null);
      if (!jobCreatorId && data.creators?.length > 0) {
        setJobCreatorId(data.creators[0].id);
      }
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [jobCreatorId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const callAction = async (key: string, payload: Record<string, any>, successMsg?: string) => {
    setBusyKey(key);
    setBanner(null);
    try {
      const res = await fetch('/api/super-admin/creators/distribution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Action failed');
      if (successMsg) setBanner({ type: 'ok', text: successMsg });
      await loadData();
      return data;
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const handleSelectSourceForJob = (sourceId: string) => {
    setJobSourceId(sourceId);
    const src = sources.find((s) => s.id === sourceId);
    if (src) {
      if (!jobTitle) setJobTitle(src.title);
      if (!jobMediaUrl && (src.mediaUrl || src.sourceUrl)) setJobMediaUrl(src.mediaUrl || src.sourceUrl);
      if (src.category) setJobCategory(src.category);
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callAction(
      'CREATE_JOB',
      {
        action: 'CREATE_JOB',
        creatorProfileId: jobCreatorId,
        sourceId: jobSourceId || undefined,
        title: jobTitle,
        caption: jobCaption,
        mediaUrl: jobMediaUrl,
        category: jobCategory,
        scheduledFor: jobScheduledFor || undefined,
        approveNow: jobPublishNow,
        publishImmediately: jobPublishNow,
      },
      jobPublishNow ? 'Job created and published to Tolee Reels.' : 'Job queued cleanly.'
    );
    if (res) {
      setJobTitle('');
      setJobCaption('');
      setJobMediaUrl('');
      setJobSourceId('');
      setJobScheduledFor('');
    }
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callAction(
      'ADD_SOURCE',
      {
        action: 'ADD_SOURCE',
        sourcePlatform: srcPlatform,
        sourceUrl: srcUrl,
        title: srcTitle,
        mediaUrl: srcMediaUrl || undefined,
        originalCreatorHandle: srcHandle || undefined,
        permissionStatus: srcPermission,
        attributionText: srcAttribution || undefined,
        licenseType: srcPermission === 'AUTHORIZED' ? 'LICENSED_CATALOG' : srcPermission === 'ATTRIBUTION_ONLY' ? 'CC_ATTRIBUTION' : 'UNVERIFIED',
      },
      'Content source added to rights registry.'
    );
    if (res) {
      setSrcUrl('');
      setSrcTitle('');
      setSrcMediaUrl('');
      setSrcHandle('');
      setSrcAttribution('');
    }
  };

  const authorizedSources = sources.filter((s) => ['AUTHORIZED', 'ATTRIBUTION_ONLY'].includes(s.permissionStatus));

  return (
    <div className="space-y-6">
      {/* Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#121215] border border-[#1f1f23] rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-400" />
            5 Managed Indian Creator Accounts &amp; Rights-Verified Distribution
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Tolee-owned virtual Indian creator accounts, scheduling, admin approval, rights verification, and real metrics.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => callAction('RUN_DUE', { action: 'RUN_DUE_JOBS' }, 'Checked and ran due scheduled jobs.')}
            disabled={busyKey === 'RUN_DUE'}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {busyKey === 'RUN_DUE' ? 'Running...' : 'Run Due Scheduled Jobs'}
          </button>
          <button
            type="button"
            onClick={loadData}
            className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-semibold border ${
            banner.type === 'ok'
              ? 'bg-emerald-950/40 border-emerald-700/50 text-emerald-300'
              : 'bg-red-950/40 border-red-700/50 text-red-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Social API Audit */}
      {apiAudit && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-[#121215] border border-[#1f1f23] rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">Instagram</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  apiAudit.instagram?.officialGraphApiConfigured
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {apiAudit.instagram?.officialGraphApiConfigured ? 'OFFICIAL GRAPH API' : 'APIFY STAGING ONLY'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-2 leading-relaxed">
              {apiAudit.instagram?.redistributionPolicy}
            </p>
          </div>
          <div className="bg-[#121215] border border-[#1f1f23] rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">TikTok</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  apiAudit.tiktok?.officialDeveloperApiConfigured
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {apiAudit.tiktok?.officialDeveloperApiConfigured ? 'OFFICIAL API' : 'APIFY STAGING ONLY'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-2 leading-relaxed">
              {apiAudit.tiktok?.redistributionPolicy}
            </p>
          </div>
          <div className="bg-[#121215] border border-[#1f1f23] rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">YouTube</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  apiAudit.youtube?.apiKeyConfigured
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {apiAudit.youtube?.apiKeyConfigured ? 'DATA API V3 ACTIVE' : 'NOT CONFIGURED'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-2 leading-relaxed">
              Capabilities: {(apiAudit.youtube?.supportedCapabilities || []).join(', ') || 'None'}
            </p>
          </div>
        </div>
      )}

      {/* 5 Indian Creators Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {creators.map((c) => (
          <div key={c.id} className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-white">{c.displayName}</div>
                  <div className="text-xs text-zinc-400">@{c.username} • {c.preferredLanguage.toUpperCase()}</div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-bold">
                  {c.personaBadge || c.creatorBadge || 'Tolee Official Virtual Creator'}
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-2 line-clamp-2">{c.bio}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {c.categories.map((cat) => (
                  <span key={cat} className="text-[10px] px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300">
                    {cat}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-800/80 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Schedule:</span>
                <select
                  value={c.scheduleInterval}
                  onChange={(e) =>
                    callAction(`sched-${c.id}`, {
                      action: 'UPDATE_CREATOR',
                      creatorProfileId: c.id,
                      scheduleInterval: e.target.value,
                    })
                  }
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white text-xs"
                >
                  <option value="6H">Every 6h</option>
                  <option value="12H">Every 12h</option>
                  <option value="DAILY">Daily (24h)</option>
                  <option value="MANUAL">Manual Only</option>
                </select>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Approval:</span>
                <select
                  value={c.approvalMode}
                  onChange={(e) =>
                    callAction(`appr-${c.id}`, {
                      action: 'UPDATE_CREATOR',
                      creatorProfileId: c.id,
                      approvalMode: e.target.value,
                    })
                  }
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white text-xs"
                >
                  <option value="MANUAL_ADMIN_APPROVAL">Manual Admin Approval</option>
                  <option value="AUTO_APPROVED_SOURCES">Auto-Publish Approved Sources</option>
                </select>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-zinc-400">Published: <strong className="text-white">{c.publishedCount}</strong></span>
                <button
                  type="button"
                  onClick={() =>
                    callAction(`pause-${c.id}`, {
                      action: 'UPDATE_CREATOR',
                      creatorProfileId: c.id,
                      isPaused: !c.isPaused,
                    })
                  }
                  className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                    c.isPaused
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {c.isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  {c.isPaused ? 'Resume' : 'Pause'}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Create Job + Add Source Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateJob} className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">Schedule / Publish Reel for Managed Creator</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={jobCreatorId}
              onChange={(e) => setJobCreatorId(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
              required
            >
              {creators.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName} (@{c.username})
                </option>
              ))}
            </select>
            <select
              value={jobSourceId}
              onChange={(e) => handleSelectSourceForJob(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="">-- Optional Authorized Source --</option>
              {authorizedSources.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.permissionStatus}] {s.title}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            placeholder="Reel Title"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            required
          />
          <textarea
            placeholder="Caption (Hindi / Hinglish / English)"
            value={jobCaption}
            onChange={(e) => setJobCaption(e.target.value)}
            rows={2}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="url"
              placeholder="Authorized Video URL (mp4/m3u8)"
              value={jobMediaUrl}
              onChange={(e) => setJobMediaUrl(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
              required
            />
            <input
              type="text"
              placeholder="Category (e.g. Indian Food)"
              value={jobCategory}
              onChange={(e) => setJobCategory(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="datetime-local"
              value={jobScheduledFor}
              onChange={(e) => setJobScheduledFor(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-1.5 text-xs text-white"
            />
            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={jobPublishNow}
                onChange={(e) => setJobPublishNow(e.target.checked)}
              />
              Approve &amp; Publish Immediately
            </label>
            <button
              type="submit"
              disabled={busyKey === 'CREATE_JOB'}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {busyKey === 'CREATE_JOB' ? 'Saving...' : 'Submit Job'}
            </button>
          </div>
        </form>

        <form onSubmit={handleAddSource} className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">Register Content Source &amp; Rights Status</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={srcPlatform}
              onChange={(e) => setSrcPlatform(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="TOL_ORIGINAL">Tolee Original</option>
              <option value="LICENSED_CATALOG">Licensed Catalog</option>
              <option value="YOUTUBE_OFFICIAL">YouTube Official</option>
              <option value="INSTAGRAM_AUTHORIZED">Instagram (Authorized)</option>
              <option value="TIKTOK_AUTHORIZED">TikTok (Authorized)</option>
            </select>
            <select
              value={srcPermission}
              onChange={(e) => setSrcPermission(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            >
              <option value="PENDING">PENDING (Needs Review)</option>
              <option value="AUTHORIZED">AUTHORIZED (Licensed/Owned)</option>
              <option value="ATTRIBUTION_ONLY">ATTRIBUTION_ONLY</option>
            </select>
          </div>
          <input
            type="text"
            placeholder="Source Title"
            value={srcTitle}
            onChange={(e) => setSrcTitle(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            required
          />
          <input
            type="url"
            placeholder="Source URL"
            value={srcUrl}
            onChange={(e) => setSrcUrl(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            required
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="url"
              placeholder="Direct MP4/Video URL (optional)"
              value={srcMediaUrl}
              onChange={(e) => setSrcMediaUrl(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Original Creator @handle"
              value={srcHandle}
              onChange={(e) => setSrcHandle(e.target.value)}
              className="bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              placeholder="Attribution text (e.g. Source: @creator)"
              value={srcAttribution}
              onChange={(e) => setSrcAttribution(e.target.value)}
              className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busyKey === 'ADD_SOURCE'}
              className="px-4 py-2 rounded-xl bg-zinc-100 text-zinc-900 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {busyKey === 'ADD_SOURCE' ? 'Adding...' : 'Add Source'}
            </button>
          </div>
        </form>
      </div>

      {/* Publish Queue */}
      <div className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-5">
        <h3 className="text-sm font-bold text-white mb-3">Creator Publish Queue &amp; Approval</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400">
                <th className="py-2 pr-3">Creator</th>
                <th className="py-2 pr-3">Title &amp; Attribution</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Scheduled / Published</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((job) => (
                <tr key={job.id} className="border-b border-zinc-900/80">
                  <td className="py-2.5 pr-3 text-white font-semibold">
                    {job.creatorProfile?.displayName || 'Creator'}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="text-zinc-200 font-medium">{job.title}</div>
                    {job.attributionText && <div className="text-[11px] text-zinc-400">{job.attributionText}</div>}
                    {job.errorMessage && <div className="text-[11px] text-red-400">{job.errorMessage}</div>}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-800 text-zinc-200">
                      {job.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-zinc-400">
                    {job.publishedAt
                      ? `Published ${new Date(job.publishedAt).toLocaleString()}`
                      : job.scheduledFor
                        ? `Due ${new Date(job.scheduledFor).toLocaleString()}`
                        : 'Immediate'}
                  </td>
                  <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                    {job.status === 'PENDING_APPROVAL' && (
                      <button
                        type="button"
                        onClick={() => callAction(`appr-job-${job.id}`, { action: 'APPROVE_JOB', jobId: job.id })}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    {['PENDING_APPROVAL', 'APPROVED', 'SCHEDULED', 'FAILED'].includes(job.status) && (
                      <button
                        type="button"
                        onClick={() => callAction(`pub-job-${job.id}`, { action: 'PUBLISH_NOW', jobId: job.id })}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {job.status === 'FAILED' ? 'Retry' : 'Publish Now'}
                      </button>
                    )}
                    {job.status !== 'PUBLISHED' && job.status !== 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() => callAction(`rej-job-${job.id}`, { action: 'REJECT_JOB', jobId: job.id })}
                        className="px-2.5 py-1 rounded-lg bg-red-600/20 text-red-300 text-[11px] font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {jobs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    No publish jobs queued yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rights Registry + Real Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-5">
          <h3 className="text-sm font-bold text-white mb-3">Authorized &amp; Staged Content Sources</h3>
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {sources.map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{s.title}</div>
                  <div className="text-[11px] text-zinc-400">
                    {s.sourcePlatform} • {s.permissionStatus} {s.originalCreatorHandle ? `• @${s.originalCreatorHandle}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {s.permissionStatus === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          callAction(`src-ok-${s.id}`, {
                            action: 'REVIEW_SOURCE',
                            sourceId: s.id,
                            permissionStatus: 'AUTHORIZED',
                          })
                        }
                        title="Approve Rights"
                        className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          callAction(`src-no-${s.id}`, {
                            action: 'REVIEW_SOURCE',
                            sourceId: s.id,
                            permissionStatus: 'REJECTED',
                          })
                        }
                        title="Reject Unverified Source"
                        className="p-1.5 rounded-lg bg-red-500/20 text-red-300 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  {s.permissionStatus === 'AUTHORIZED' && <CheckCircle className="w-4 h-4 text-emerald-400" />}
                  {s.permissionStatus === 'ATTRIBUTION_ONLY' && <Clock className="w-4 h-4 text-indigo-400" />}
                  {s.permissionStatus === 'REJECTED' && <XCircle className="w-4 h-4 text-red-400" />}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#121215] border border-[#1f1f23] rounded-2xl p-5">
          <h3 className="text-sm font-bold text-white mb-3">Real Creator Performance Metrics</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-zinc-400">
                  <th className="py-2 pr-2">Creator</th>
                  <th className="py-2 pr-2">Posts</th>
                  <th className="py-2 pr-2">Views</th>
                  <th className="py-2 pr-2">Likes</th>
                  <th className="py-2 pr-2">Saves</th>
                  <th className="py-2">Comp. %</th>
                </tr>
              </thead>
              <tbody>
                {performance.map((p) => (
                  <tr key={p.creatorProfileId} className="border-b border-zinc-900/80 text-zinc-200">
                    <td className="py-2 pr-2 font-semibold">{p.displayName}</td>
                    <td className="py-2 pr-2">{p.publishedPosts}</td>
                    <td className="py-2 pr-2">{p.views}</td>
                    <td className="py-2 pr-2">{p.likes}</td>
                    <td className="py-2 pr-2">{p.saves}</td>
                    <td className="py-2">{p.completionRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
