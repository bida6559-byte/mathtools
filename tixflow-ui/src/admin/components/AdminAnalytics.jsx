import { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Eye,
  MousePointerClick,
  TrendingUp,
  RefreshCw,
  RotateCcw,
  Activity,
} from 'lucide-react';
import { adminApi } from '../../lib/api';

const EMPTY = {
  totalVisits: 0,
  uniqueVisitors: 0,
  totalClicks: 0,
  stepViews: {},
  clickCounts: {},
  recentEvents: [],
};

const FUNNEL_STEPS = [
  { key: 'step1', label: 'Step 1 · Ticket Select' },
  { key: 'step2', label: 'Step 2 · Attendee Details' },
  { key: 'step3', label: 'Step 3 · Payment' },
  { key: 'step4', label: 'Step 4 · Digital Pass' },
];

export default function AdminAnalytics({ onNotify, onError }) {
  const [analytics, setAnalytics] = useState(EMPTY);

  const load = useCallback(async () => {
    try {
      setAnalytics(await adminApi.analytics());
      return true;
    } catch (err) {
      onError?.(err);
      return false;
    }
  }, [onError]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRefresh = async () => {
    if (await load()) onNotify?.('Analytics refreshed');
  };

  const handleReset = async () => {
    if (
      !window.confirm(
        'Clear all analytics? Page visits, clicks, the funnel and recent activity go back to zero. This cannot be undone.'
      )
    )
      return;
    try {
      await adminApi.resetAnalytics();
      setAnalytics(EMPTY);
      onNotify?.('All analytics cleared');
    } catch (err) {
      onError?.(err);
    }
  };

  const ctr = useMemo(() => {
    if (!analytics.totalVisits) return 0;
    return ((analytics.totalClicks / analytics.totalVisits) * 100).toFixed(0);
  }, [analytics]);

  const conversionRate = useMemo(() => {
    const s1 = analytics.stepViews?.step1 || 0;
    const s4 = analytics.stepViews?.step4 || 0;
    if (!s1) return '0.0';
    return ((s4 / s1) * 100).toFixed(1);
  }, [analytics]);

  const sortedClicks = useMemo(() => {
    const entries = Object.entries(analytics.clickCounts || {});
    return entries.sort((a, b) => b[1] - a[1]);
  }, [analytics]);

  const maxClickCount = sortedClicks[0]?.[1] || 1;
  const maxStepViews = analytics.stepViews?.step1 || 1;

  return (
    <div className="space-y-5">
      {/* Header Actions */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Traffic &amp; Click Analytics
          </h2>
          <p className="text-xs text-muted">
            Live page visits, funnel drop-off, and button clicks
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-rule text-xs font-medium text-ink hover:bg-mint transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Clear all</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-inner-panel bg-forest text-white p-4 space-y-1.5 shadow-culture-card">
          <div className="flex items-center justify-between text-mint/80">
            <span className="text-xs font-medium uppercase tracking-wide">
              Page Visits
            </span>
            <Eye className="w-4 h-4 text-neon" />
          </div>
          <p className="text-2xl font-bold tabular-nums">
            {analytics.totalVisits.toLocaleString()}
          </p>
          <p className="text-xs text-sage">
            {analytics.uniqueVisitors} unique visitors
          </p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-1.5 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Total Clicks
            </span>
            <MousePointerClick className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">
            {analytics.totalClicks.toLocaleString()}
          </p>
          <p className="text-xs text-muted">Tracked UI interactions</p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-1.5 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Clicks / Visit
            </span>
            <Activity className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">{ctr}%</p>
          <p className="text-xs text-muted">Engagement ratio</p>
        </div>

        <div className="rounded-inner-panel bg-white border border-rule p-4 space-y-1.5 shadow-culture-card">
          <div className="flex items-center justify-between text-muted">
            <span className="text-xs font-medium uppercase tracking-wide">
              Pass Conversion
            </span>
            <TrendingUp className="w-4 h-4 text-active-green" />
          </div>
          <p className="text-2xl font-bold text-ink tabular-nums">
            {conversionRate}%
          </p>
          <p className="text-xs text-active-green font-medium">
            Step 1 to Digital Pass
          </p>
        </div>
      </section>

      {/* Funnel Visits + Top Clicks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Funnel Visits */}
        <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-4 shadow-culture-card">
          <h3 className="text-base font-semibold text-ink">
            Page Visits by Step
          </h3>
          <div className="space-y-3">
            {FUNNEL_STEPS.map((step) => {
              const count = analytics.stepViews?.[step.key] || 0;
              const pct = Math.min(
                100,
                Math.round((count / maxStepViews) * 100)
              );
              return (
                <div key={step.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{step.label}</span>
                    <span className="font-semibold text-muted tabular-nums">
                      {count} views ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-paper overflow-hidden border border-rule">
                    <div
                      className="h-full rounded-full bg-neon transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Top Clicked Actions */}
        <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-4 shadow-culture-card">
          <h3 className="text-base font-semibold text-ink">
            Top Button &amp; UI Clicks
          </h3>
          <div className="space-y-3">
            {sortedClicks.map(([label, count]) => {
              const pct = Math.min(
                100,
                Math.round((count / maxClickCount) * 100)
              );
              return (
                <div key={label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{label}</span>
                    <span className="font-semibold text-muted tabular-nums">
                      {count} clicks
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-paper overflow-hidden border border-rule">
                    <div
                      className="h-full rounded-full bg-forest transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Live Activity Feed */}
      <section className="rounded-inner-panel bg-white border border-rule p-4 space-y-3 shadow-culture-card">
        <h3 className="text-base font-semibold text-ink">Recent Activity</h3>
        <div className="divide-y divide-rule">
          {(analytics.recentEvents || []).map((item) => (
            <div
              key={item.id}
              className="py-2.5 flex items-center justify-between gap-3 text-sm"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    item.type === 'visit' ? 'bg-neon' : 'bg-forest'
                  }`}
                />
                <span className="text-ink truncate">{item.label}</span>
              </div>
              <span className="text-xs text-muted shrink-0">{item.time}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

