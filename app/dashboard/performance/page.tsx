'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import {
  ArrowLeft,
  BarChart3,
  PhoneCall,
  Mail,
  Clock,
  Users,
  Search,
  CheckCircle2,
  FileText,
  ShieldAlert,
  Activity,
} from 'lucide-react';

type TimeRange = 'today' | '7d' | '30d' | 'all';

type DeepActionItem = {
  id: string;
  timestamp: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  category: 'call' | 'email' | 'note';
  actionLabel: string;
  targetContact: string;
  claimSummary: string;
  detailText: string;
  statusBadge: string;
};

function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m 0s';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${secs}s`;
}

export default function PerformanceRecordPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [companyName, setCompanyName] = useState('');
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [claims, setClaims] = useState<any[]>([]);
  const [callLogs, setCallLogs] = useState<any[]>([]);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [notes, setNotes] = useState<any[]>([]);

  const [timeRange, setTimeRange] = useState<TimeRange>('all');

  // Admin-only Deep Analysis filters
  const [actorFilter, setActorFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'call' | 'email' | 'note'>('all');
  const [deepSearch, setDeepSearch] = useState<string>('');

  useEffect(() => {
    const loadPerformanceData = async () => {
      try {
        const { data: { session }, error: authErr } = await supabase.auth.getSession();
        if (authErr || !session) {
          router.push('/login');
          return;
        }

        const { data: profileData, error: profErr } = await supabase
          .from('profiles')
          .select('id, full_name, role, company_id, companies (company_name)')
          .eq('id', session.user.id)
          .single();

        if (profErr || !profileData) throw profErr;

        setProfile(profileData);
        // @ts-ignore
        setCompanyName(profileData.companies?.company_name || 'Workspace');

        const role = (profileData.role || '').trim().toLowerCase();
        const isStrictAdmin = role === 'admin' || role === 'owner';
        const isAgent = role === 'agent';

        // 1. Fetch Team Members
        const { data: membersData } = await supabase
          .from('profiles')
          .select('id, full_name, role')
          .eq('company_id', profileData.company_id);

        if (membersData) setTeamMembers(membersData);

        // 2. Fetch Claims (RLS enforces Agent sees only assigned leads)
        let claimsQuery = supabase
          .from('claims')
          .select('id, assigned_to, lead_status, o1_fname, o1_lname, o1_phones, o1_emails, o2_phones, o2_emails, r1_phones, r2_phones, r3_phones, r4_phones, r5_phones, prop_address, county, created_at')
          .eq('company_id', profileData.company_id);

        if (isAgent) {
          claimsQuery = claimsQuery.eq('assigned_to', session.user.id);
        }

        const { data: claimsData } = await claimsQuery;
        if (claimsData) setClaims(claimsData);

        // 3. Fetch Company Call Logs (needed for company-wide attempt totals + team metrics)
        const { data: callsData } = await supabase
          .from('call_logs')
          .select('*')
          .eq('company_id', profileData.company_id)
          .order('created_at', { ascending: false })
          .limit(2000);

        if (callsData) setCallLogs(callsData);

        // 4. Fetch Company Email Logs
        const { data: emailsData } = await supabase
          .from('email_logs')
          .select('*')
          .eq('company_id', profileData.company_id)
          .order('sent_at', { ascending: false })
          .limit(2000);

        if (emailsData) setEmailLogs(emailsData);

        // 5. Fetch Notes (Admins only for Deep Analysis)
        if (isStrictAdmin) {
          const { data: notesData } = await supabase
            .from('notes')
            .select('*')
            .eq('company_id', profileData.company_id)
            .order('created_at', { ascending: false })
            .limit(1000);

          if (notesData) setNotes(notesData);
        }
      } catch (err: any) {
        console.error('Performance Record Error:', err?.message || err);
      } finally {
        setLoading(false);
      }
    };

    loadPerformanceData();
  }, [router]);

  const normalizedRole = (profile?.role || '').trim().toLowerCase();
  const isStrictAdmin = normalizedRole === 'admin' || normalizedRole === 'owner';
  const isAgent = normalizedRole === 'agent';

  const cutoffTimestamp = useMemo(() => {
    const now = new Date();
    if (timeRange === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return startOfDay.getTime();
    }
    if (timeRange === '7d') return now.getTime() - 7 * 24 * 60 * 60 * 1000;
    if (timeRange === '30d') return now.getTime() - 30 * 24 * 60 * 60 * 1000;
    return 0;
  }, [timeRange]);

  const isWithinRange = (isoDate?: string | null) => {
    if (timeRange === 'all') return true;
    if (!isoDate) return false;
    return new Date(isoDate).getTime() >= cutoffTimestamp;
  };

  // Lookup maps for claims & team members
  const claimLookup = useMemo(() => {
    const byId = new Map<string, any>();
    const byPhone = new Map<string, any>();
    const byEmail = new Map<string, any>();

    for (const c of claims) {
      byId.set(c.id, c);
      const phoneFields = [c.o1_phones, c.o2_phones, c.r1_phones, c.r2_phones, c.r3_phones, c.r4_phones, c.r5_phones];
      phoneFields.forEach((field) => {
        if (!field) return;
        String(field).split(',').forEach((p) => {
          const norm = normalizePhoneDigits(p);
          if (norm.length >= 7 && !byPhone.has(norm)) byPhone.set(norm, c);
        });
      });
      [c.o1_emails, c.o2_emails].forEach((field) => {
        if (!field) return;
        String(field).split(',').forEach((em) => {
          const clean = em.trim().toLowerCase();
          if (clean.includes('@') && !byEmail.has(clean)) byEmail.set(clean, c);
        });
      });
    }

    return { byId, byPhone, byEmail };
  }, [claims]);

  const memberLookup = useMemo(() => {
    const map = new Map<string, { full_name: string; role: string }>();
    for (const m of teamMembers) {
      map.set(m.id, {
        full_name: m.full_name || 'Unnamed Member',
        role: m.role || 'agent',
      });
    }
    if (profile?.id && !map.has(profile.id)) {
      map.set(profile.id, {
        full_name: profile.full_name || 'Current User',
        role: profile.role || 'agent',
      });
    }
    return map;
  }, [teamMembers, profile]);

  // Filtered logs for selected timeframe
  const rangedCalls = useMemo(() => {
    return callLogs.filter((c) => {
      if (!isWithinRange(c.created_at)) return false;
      if (isAgent) return c.agent_id === profile?.id;
      return true;
    });
  }, [callLogs, isAgent, profile, timeRange, cutoffTimestamp]);

  const rangedEmails = useMemo(() => {
    return emailLogs.filter((e) => {
      if (!isWithinRange(e.sent_at)) return false;
      if (isAgent) return e.sent_by === profile?.id;
      return true;
    });
  }, [emailLogs, isAgent, profile, timeRange, cutoffTimestamp]);

  // Top KPI totals
  const kpiStats = useMemo(() => {
    const totalDials = rangedCalls.length;
    const connectedCalls = rangedCalls.filter((c) => (Number(c.duration_seconds) || 0) > 0 || c.call_status === 'Completed').length;
    const connectRate = totalDials > 0 ? Math.round((connectedCalls / totalDials) * 100) : 0;
    const totalTalkSeconds = rangedCalls.reduce((sum, c) => sum + (Number(c.duration_seconds) || 0), 0);
    const totalEmails = rangedEmails.length;

    const untouchedLeads = claims.filter((c) => (c.lead_status || 'New Lead') === 'New Lead').length;
    const workedLeads = claims.length - untouchedLeads;

    return {
      totalDials,
      connectedCalls,
      connectRate,
      totalTalkSeconds,
      totalEmails,
      workedLeads,
      totalLeads: claims.length,
    };
  }, [rangedCalls, rangedEmails, claims]);

  // Team Member Performance Breakdown (Admin & Manager)
  const teamPerformanceRows = useMemo(() => {
    if (isAgent) return [];

    return teamMembers.map((member) => {
      const memberCalls = rangedCalls.filter((c) => c.agent_id === member.id);
      const memberEmails = rangedEmails.filter((e) => e.sent_by === member.id);
      const assignedLeads = claims.filter((c) => c.assigned_to === member.id);
      const closedWonCount = assignedLeads.filter((c) => c.lead_status === 'Closed Won').length;

      const dials = memberCalls.length;
      const connected = memberCalls.filter((c) => (Number(c.duration_seconds) || 0) > 0 || c.call_status === 'Completed').length;
      const connectRate = dials > 0 ? Math.round((connected / dials) * 100) : 0;
      const talkSeconds = memberCalls.reduce((sum, c) => sum + (Number(c.duration_seconds) || 0), 0);
      const emailsSent = memberEmails.length;

      const latestCallTime = memberCalls[0]?.created_at ? new Date(memberCalls[0].created_at).getTime() : 0;
      const latestEmailTime = memberEmails[0]?.sent_at ? new Date(memberEmails[0].sent_at).getTime() : 0;
      const lastActiveMs = Math.max(latestCallTime, latestEmailTime);

      return {
        id: member.id,
        fullName: member.full_name || 'Unnamed Member',
        role: member.role || 'agent',
        assignedCount: assignedLeads.length,
        dials,
        connected,
        connectRate,
        talkSeconds,
        emailsSent,
        totalTouches: dials + emailsSent,
        closedWonCount,
        lastActive: lastActiveMs > 0 ? new Date(lastActiveMs).toLocaleString() : 'No activity in range',
      };
    }).sort((a, b) => b.totalTouches - a.totalTouches);
  }, [isAgent, teamMembers, rangedCalls, rangedEmails, claims]);

  // Agent Personal Contact Attempt Log (shows Company Total Attempts vs Agent's Own Attempts per contact)
  const agentContactTracker = useMemo(() => {
    if (!isAgent || !profile?.id) return [];

    const companyPhoneCounts = new Map<string, number>();
    for (const c of callLogs) {
      const norm = normalizePhoneDigits(c.phone_number_dialed);
      if (norm) companyPhoneCounts.set(norm, (companyPhoneCounts.get(norm) || 0) + 1);
    }

    const companyEmailCounts = new Map<string, number>();
    for (const e of emailLogs) {
      const clean = String(e.recipient_email || '').trim().toLowerCase();
      if (clean) companyEmailCounts.set(clean, (companyEmailCounts.get(clean) || 0) + 1);
    }

    type ContactAttemptRow = {
      key: string;
      channel: 'Phone' | 'Email';
      contactValue: string;
      ownerLabel: string;
      myAttempts: number;
      companyAttempts: number;
      lastAttemptAt: string;
    };

    const rowsMap = new Map<string, ContactAttemptRow>();

    for (const c of rangedCalls) {
      const norm = normalizePhoneDigits(c.phone_number_dialed);
      if (!norm) continue;
      const key = `phone:${norm}`;
      const matchedClaim = (c.claim_id && claimLookup.byId.get(c.claim_id)) || claimLookup.byPhone.get(norm);
      const ownerLabel = matchedClaim
        ? `${matchedClaim.o1_fname || ''} ${matchedClaim.o1_lname || ''}`.trim() || matchedClaim.prop_address || 'Lead'
        : 'Outbound Contact';

      const existing = rowsMap.get(key);
      if (!existing) {
        rowsMap.set(key, {
          key,
          channel: 'Phone',
          contactValue: c.phone_number_dialed,
          ownerLabel,
          myAttempts: 1,
          companyAttempts: companyPhoneCounts.get(norm) || 1,
          lastAttemptAt: c.created_at || '',
        });
      } else {
        existing.myAttempts += 1;
      }
    }

    for (const e of rangedEmails) {
      const clean = String(e.recipient_email || '').trim().toLowerCase();
      if (!clean) continue;
      const key = `email:${clean}`;
      const matchedClaim = (e.claim_id && claimLookup.byId.get(e.claim_id)) || claimLookup.byEmail.get(clean);
      const ownerLabel = matchedClaim
        ? `${matchedClaim.o1_fname || ''} ${matchedClaim.o1_lname || ''}`.trim() || e.recipient_name || 'Lead'
        : e.recipient_name || 'Email Recipient';

      const existing = rowsMap.get(key);
      if (!existing) {
        rowsMap.set(key, {
          key,
          channel: 'Email',
          contactValue: e.recipient_email,
          ownerLabel,
          myAttempts: 1,
          companyAttempts: companyEmailCounts.get(clean) || 1,
          lastAttemptAt: e.sent_at || '',
        });
      } else {
        existing.myAttempts += 1;
      }
    }

    return Array.from(rowsMap.values()).sort(
      (a, b) => new Date(b.lastAttemptAt).getTime() - new Date(a.lastAttemptAt).getTime()
    );
  }, [isAgent, profile, callLogs, emailLogs, rangedCalls, rangedEmails, claimLookup]);

  // ADMIN ONLY: Deep Analysis Master Audit Feed (Every action + who took it)
  const deepAnalysisFeed = useMemo(() => {
    if (!isStrictAdmin) return [];

    const items: DeepActionItem[] = [];

    const formatClaimTitle = (claim: any) => {
      if (!claim) return 'Unlinked Record';
      const owner = `${claim.o1_fname || ''} ${claim.o1_lname || ''}`.trim();
      const loc = claim.county || claim.prop_address || '';
      return [owner, loc].filter(Boolean).join(' • ') || 'Claim Record';
    };

    // 1. Call actions
    for (const c of callLogs) {
      if (!isWithinRange(c.created_at)) continue;
      const actor = c.agent_id ? memberLookup.get(c.agent_id) : null;
      const normPhone = normalizePhoneDigits(c.phone_number_dialed);
      const matchedClaim = (c.claim_id && claimLookup.byId.get(c.claim_id)) || claimLookup.byPhone.get(normPhone);
      const connected = (Number(c.duration_seconds) || 0) > 0 || c.call_status === 'Completed';

      items.push({
        id: `call-${c.id}`,
        timestamp: c.created_at,
        actorId: c.agent_id || null,
        actorName: actor?.full_name || 'Unknown User',
        actorRole: actor?.role || 'user',
        category: 'call',
        actionLabel: `${c.call_direction || 'Outbound'} Call`,
        targetContact: c.phone_number_dialed || '—',
        claimSummary: formatClaimTitle(matchedClaim),
        detailText: c.agent_notes
          ? `${formatDuration(Number(c.duration_seconds) || 0)} — "${c.agent_notes}"`
          : `Duration: ${formatDuration(Number(c.duration_seconds) || 0)}`,
        statusBadge: connected ? 'Connected' : (c.call_status || 'No Answer'),
      });
    }

    // 2. Email actions
    for (const e of emailLogs) {
      if (!isWithinRange(e.sent_at)) continue;
      const actor = e.sent_by ? memberLookup.get(e.sent_by) : null;
      const cleanEmail = String(e.recipient_email || '').trim().toLowerCase();
      const matchedClaim = (e.claim_id && claimLookup.byId.get(e.claim_id)) || claimLookup.byEmail.get(cleanEmail);

      items.push({
        id: `email-${e.id}`,
        timestamp: e.sent_at,
        actorId: e.sent_by || null,
        actorName: actor?.full_name || 'System / Unknown',
        actorRole: actor?.role || 'user',
        category: 'email',
        actionLabel: `Email (${e.email_type === 'relative' ? 'Relative/Assoc' : 'Owner'})`,
        targetContact: e.recipient_email || '—',
        claimSummary: formatClaimTitle(matchedClaim),
        detailText: e.subject_line || 'No subject',
        statusBadge: e.email_status || 'Sent',
      });
    }

    // 3. Note / Activity logs
    for (const n of notes) {
      if (!isWithinRange(n.created_at)) continue;
      const actor = n.author_id ? memberLookup.get(n.author_id) : null;
      const matchedClaim = n.claim_id ? claimLookup.byId.get(n.claim_id) : null;

      items.push({
        id: `note-${n.note_id || n.id}`,
        timestamp: n.created_at,
        actorId: n.author_id || null,
        actorName: actor?.full_name || 'Team Member',
        actorRole: actor?.role || 'user',
        category: 'note',
        actionLabel: 'Note Logged',
        targetContact: matchedClaim
          ? `${matchedClaim.o1_fname || ''} ${matchedClaim.o1_lname || ''}`.trim() || 'Lead'
          : 'Lead Note',
        claimSummary: formatClaimTitle(matchedClaim),
        detailText: n.note_text || '',
        statusBadge: 'Logged',
      });
    }

    return items
      .filter((item) => {
        if (actorFilter !== 'all' && item.actorId !== actorFilter) return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (deepSearch.trim()) {
          const q = deepSearch.toLowerCase();
          const haystack = `${item.actorName} ${item.actionLabel} ${item.targetContact} ${item.claimSummary} ${item.detailText}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [isStrictAdmin, callLogs, emailLogs, notes, memberLookup, claimLookup, timeRange, cutoffTimestamp, actorFilter, categoryFilter, deepSearch]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        Loading Performance Record...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* TOP HEADER & TIMEFRAME FILTER */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 transition"
              title="Back to Dashboard"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2.5 text-white">
                <BarChart3 className="w-6 h-6 text-indigo-400" />
                {isAgent ? 'My Performance Record' : 'Performance Record'}
              </h1>
              <p className="text-sm text-slate-400">
                {isAgent
                  ? `${companyName} • Track your outbound dials, emails sent, and contact attempt counts`
                  : `${companyName} • Team outreach tracking & contact attempt accountability`}
              </p>
            </div>
          </div>

          {/* Timeframe Switcher */}
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 p-1.5 rounded-xl self-start">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'all', label: 'All Time' },
              ] as { id: TimeRange; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setTimeRange(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  timeRange === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* TOP OUTREACH KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-center gap-4">
            <div className="p-3 rounded-xl border bg-indigo-900/40 text-indigo-400 border-indigo-500/20">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400 font-medium">
                {isAgent ? 'My Outbound Dials' : 'Total Outbound Dials'}
              </p>
              <p className="text-2xl font-bold text-white">{kpiStats.totalDials}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {kpiStats.connectedCalls} connected ({kpiStats.connectRate}%)
              </p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-center gap-4">
            <div className="p-3 rounded-xl border bg-emerald-900/40 text-emerald-400 border-emerald-500/20">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400 font-medium">
                {isAgent ? 'My Emails Sent' : 'Total Emails Sent'}
              </p>
              <p className="text-2xl font-bold text-white">{kpiStats.totalEmails}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Owner & relative outreach
              </p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-center gap-4">
            <div className="p-3 rounded-xl border bg-amber-900/40 text-amber-400 border-amber-500/20">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400 font-medium">
                {isAgent ? 'My Talk Time' : 'Total Talk Time'}
              </p>
              <p className="text-2xl font-bold text-white">
                {formatDuration(kpiStats.totalTalkSeconds)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Connected voice duration
              </p>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-center gap-4">
            <div className="p-3 rounded-xl border bg-purple-900/40 text-purple-400 border-purple-500/20">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs text-slate-400 font-medium">
                {isAgent ? 'My Leads Worked' : 'Leads Worked'}
              </p>
              <p className="text-2xl font-bold text-white">
                {kpiStats.workedLeads} <span className="text-sm font-normal text-slate-400">/ {kpiStats.totalLeads}</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {kpiStats.totalLeads - kpiStats.workedLeads} still in New Lead
              </p>
            </div>
          </div>
        </div>

        {/* SECTION 1: TEAM SCORECARD (Admin & Manager) OR CONTACT ATTEMPT TRACKER (Agent) */}
        {!isAgent ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-indigo-400" />
                <div>
                  <h2 className="text-base font-bold text-white">Team Outreach Performance</h2>
                  <p className="text-xs text-slate-400">
                    Calls dialed, emails sent, talk time, and conversion progress by team member
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-950 text-slate-400">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Team Member</th>
                    <th className="px-4 py-3.5 font-medium text-center">Assigned Leads</th>
                    <th className="px-4 py-3.5 font-medium text-center">Dials</th>
                    <th className="px-4 py-3.5 font-medium text-center">Connected</th>
                    <th className="px-4 py-3.5 font-medium text-center">Talk Time</th>
                    <th className="px-4 py-3.5 font-medium text-center">Emails Sent</th>
                    <th className="px-4 py-3.5 font-medium text-center">Total Attempts</th>
                    <th className="px-4 py-3.5 font-medium text-center">Closed Won</th>
                    <th className="px-5 py-3.5 font-medium text-right">Last Active</th>
                  </tr>
                </thead>
                <tbody>
                  {teamPerformanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-10 text-center text-slate-500">
                        No team members found.
                      </td>
                    </tr>
                  ) : (
                    teamPerformanceRows.map((row) => (
                      <tr key={row.id} className="border-t border-slate-800 hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <div className="font-semibold text-white">{row.fullName}</div>
                          <div className="text-xs text-slate-400 capitalize">{row.role}</div>
                        </td>
                        <td className="px-4 py-3.5 text-center text-slate-300 font-medium">
                          {row.assignedCount}
                        </td>
                        <td className="px-4 py-3.5 text-center font-bold text-indigo-300">
                          {row.dials}
                        </td>
                        <td className="px-4 py-3.5 text-center text-slate-300">
                          {row.connected} <span className="text-xs text-slate-500">({row.connectRate}%)</span>
                        </td>
                        <td className="px-4 py-3.5 text-center text-slate-300">
                          {formatDuration(row.talkSeconds)}
                        </td>
                        <td className="px-4 py-3.5 text-center font-bold text-emerald-300">
                          {row.emailsSent}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className="px-2.5 py-1 rounded-md text-xs font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                            {row.totalTouches}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-center font-semibold text-emerald-400">
                          {row.closedWonCount}
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs text-slate-400 whitespace-nowrap">
                          {row.lastActive}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* AGENT VIEW: Contact Attempt History */
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">My Contact Attempt Log</h2>
                <p className="text-xs text-slate-400">
                  Numbers and emails you have reached out to, showing your attempts vs. total company attempts
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-950 text-slate-400">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Channel</th>
                    <th className="px-5 py-3.5 font-medium">Phone / Email</th>
                    <th className="px-5 py-3.5 font-medium">Lead / Owner</th>
                    <th className="px-4 py-3.5 font-medium text-center">My Attempts</th>
                    <th className="px-4 py-3.5 font-medium text-center">Company Total Attempts</th>
                    <th className="px-5 py-3.5 font-medium text-right">Last Attempt</th>
                  </tr>
                </thead>
                <tbody>
                  {agentContactTracker.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-5 py-10 text-center text-slate-500">
                        No calls or emails recorded in this timeframe yet.
                      </td>
                    </tr>
                  ) : (
                    agentContactTracker.map((row) => (
                      <tr key={row.key} className="border-t border-slate-800 hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                            row.channel === 'Phone'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                          }`}>
                            {row.channel === 'Phone' ? <PhoneCall className="w-3 h-3" /> : <Mail className="w-3 h-3" />}
                            {row.channel}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-medium text-white">{row.contactValue}</td>
                        <td className="px-5 py-3.5 text-slate-300">{row.ownerLabel}</td>
                        <td className="px-4 py-3.5 text-center font-bold text-indigo-300">
                          {row.myAttempts}
                        </td>
                        <td className="px-4 py-3.5 text-center">
                          <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                            row.companyAttempts >= 3
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {row.companyAttempts} {row.companyAttempts === 1 ? 'Attempt' : 'Attempts'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs text-slate-400 whitespace-nowrap">
                          {row.lastAttemptAt ? new Date(row.lastAttemptAt).toLocaleString() : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SECTION 2 (ADMIN ONLY): DEEP ANALYSIS — FULL CHRONOLOGICAL ACTION AUDIT */}
        {isStrictAdmin && (
          <div className="bg-slate-900 border-2 border-indigo-500/30 rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-5 border-b border-slate-800 bg-slate-950/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-white">Deep Analysis</h2>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      <ShieldAlert className="w-3 h-3" /> Admin Only
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Complete chronological audit trail of every call dialed, email sent, and note logged along with who performed each action
                  </p>
                </div>
              </div>

              {/* Deep Analysis Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Action Type Pills */}
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-1">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'call', label: 'Calls' },
                      { id: 'email', label: 'Emails' },
                      { id: 'note', label: 'Notes' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                        categoryFilter === cat.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Filter by Team Member */}
                <select
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 focus:outline-none focus:border-indigo-500"
                >
                  <option value="all">All Team Members</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name || 'Unnamed'} ({m.role})
                    </option>
                  ))}
                </select>

                {/* Search Audit Trail */}
                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search member, phone, email, owner..."
                    value={deepSearch}
                    onChange={(e) => setDeepSearch(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-950 text-slate-400 sticky top-0 z-10">
                  <tr>
                    <th className="px-5 py-3.5 font-medium">Timestamp</th>
                    <th className="px-4 py-3.5 font-medium">Action Taken By</th>
                    <th className="px-4 py-3.5 font-medium">Action Type</th>
                    <th className="px-4 py-3.5 font-medium">Contact Target</th>
                    <th className="px-4 py-3.5 font-medium">Related Lead</th>
                    <th className="px-4 py-3.5 font-medium">Details / Notes</th>
                    <th className="px-5 py-3.5 font-medium text-right">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {deepAnalysisFeed.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-12 text-center text-slate-500">
                        No recorded actions match the current filters.
                      </td>
                    </tr>
                  ) : (
                    deepAnalysisFeed.map((item) => (
                      <tr key={item.id} className="border-t border-slate-800 hover:bg-slate-800/40">
                        <td className="px-5 py-3.5 text-xs text-slate-400 whitespace-nowrap">
                          {item.timestamp ? new Date(item.timestamp).toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <div className="font-semibold text-white text-xs">{item.actorName}</div>
                          <div className="text-[11px] text-slate-500 capitalize">{item.actorRole}</div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border ${
                            item.category === 'call'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : item.category === 'email'
                              ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}>
                            {item.category === 'call' && <PhoneCall className="w-3 h-3" />}
                            {item.category === 'email' && <Mail className="w-3 h-3" />}
                            {item.category === 'note' && <FileText className="w-3 h-3" />}
                            {item.actionLabel}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-200 text-xs whitespace-nowrap">
                          {item.targetContact}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-300 max-w-[190px] truncate">
                          {item.claimSummary}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-400 max-w-xs truncate" title={item.detailText}>
                          {item.detailText}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            item.statusBadge === 'Connected' || item.statusBadge === 'Sent' || item.statusBadge === 'Delivered'
                              ? 'bg-emerald-900/40 text-emerald-400'
                              : 'bg-slate-800 text-slate-300'
                          }`}>
                            {item.statusBadge}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}