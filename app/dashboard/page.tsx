'use client';

import WalletModal from './WalletModal';
import TeamChatDrawer from './TeamChatDrawer';
import AddClaimModal from './AddClaimModal';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../lib/supabase';
import {
  LogOut, ShieldCheck, Search, Database, FileSpreadsheet, Building2,
  CircleDollarSign, X, Phone, PhoneCall, Mail, User, MapPin, MessageSquare,
  Send, Clock, Tag, Users, Menu, LayoutDashboard, PhoneCall as PhoneIcon,
  Mail as MailIcon, Settings, Wallet, ChevronLeft, ChevronRight, Trash2, PenTool,
  ArrowLeft, BarChart3, Plus, Pencil, Check, UserPlus, Save
} from 'lucide-react';
import { Device } from '@twilio/voice-sdk';

const STATUS_OPTIONS = [
  { label: 'New Lead', color: 'bg-indigo-900/40 text-indigo-400 border-indigo-500/30' },
  { label: 'Contacted', color: 'bg-blue-900/40 text-blue-400 border-blue-500/30' },
  { label: 'In Negotiation', color: 'bg-amber-900/40 text-amber-400 border-amber-500/30' },
  { label: 'Under Contract', color: 'bg-purple-900/40 text-purple-400 border-purple-500/30' },
  { label: 'Closed Won', color: 'bg-emerald-900/40 text-emerald-400 border-emerald-500/30' },
  { label: 'Closed Lost', color: 'bg-red-900/40 text-red-400 border-red-500/30' }
];

const FILTER_TABS = ['All', 'New Lead', 'Contacted', 'In Negotiation', 'Under Contract', 'Closed Won', 'Closed Lost'];

type AttemptSummary = {
  count: number;
  lastBy: string;
  lastAt: string;
};

type ContactTarget = {
  kind: 'owner' | 'dynamic';
  ownerPrefix?: 'o1' | 'o2';
  role?: 'Relative' | 'Associate';
  index?: number;
  fname?: string;
  lname?: string;
};

function normalizePhoneDigits(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return digits;
}

function sortClaimsForRole(list: any[], isAgentView: boolean): any[] {
  return [...list].sort((a, b) => {
    const aCreated = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bCreated = b.created_at ? new Date(b.created_at).getTime() : 0;

    if (isAgentView) {
      const aAssignedRaw = a.custom_fields?._assigned_at;
      const bAssignedRaw = b.custom_fields?._assigned_at;
      const aAssigned = aAssignedRaw ? new Date(aAssignedRaw).getTime() : aCreated;
      const bAssigned = bAssignedRaw ? new Date(bAssignedRaw).getTime() : bCreated;

      if (bAssigned !== aAssigned) return bAssigned - aAssigned;
    }

    if (bCreated !== aCreated) return bCreated - aCreated;

    const aOrder = typeof a.custom_fields?._import_order === 'number' ? a.custom_fields._import_order : Number.MAX_SAFE_INTEGER;
    const bOrder = typeof b.custom_fields?._import_order === 'number' ? b.custom_fields._import_order : Number.MAX_SAFE_INTEGER;
    if (aOrder !== bOrder) return aOrder - bOrder;

    return String(b.id || '').localeCompare(String(a.id || ''));
  });
}

export default function Dashboard() {
  const router = useRouter();

  const [profile, setProfile] = useState<any>(null);
  const [companyName, setCompanyName] = useState<string>('');
  const [claims, setClaims] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');

  const [selectedClaim, setSelectedClaim] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [newNoteText, setNewNoteText] = useState('');
  const [isFetchingNotes, setIsFetchingNotes] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);

  // Manual Add Auction Modal
  const [isAddClaimOpen, setIsAddClaimOpen] = useState(false);

  // Inline Edit Auction & Property Details State
  const [isEditingAuctionInfo, setIsEditingAuctionInfo] = useState(false);
  const [isSavingAuctionInfo, setIsSavingAuctionInfo] = useState(false);
  const [editAuctionDraft, setEditAuctionDraft] = useState({
    deal_type: '',
    county: '',
    case_number: '',
    auction_date: '',
    excess_funds: '',
    prop_address: '',
    prop_city: '',
    prop_state: '',
    prop_zip: '',
    o1_fname: '',
    o1_lname: '',
    o2_fname: '',
    o2_lname: '',
  });

  // Inline Contact Add / Edit / Delete State
  const [addingContactChannel, setAddingContactChannel] = useState<{
    cardKey: string;
    channel: 'phone' | 'email';
  } | null>(null);
  const [newContactValue, setNewContactValue] = useState('');

  const [editingContactItem, setEditingContactItem] = useState<{
    cardKey: string;
    channel: 'phone' | 'email';
    itemIndex: number;
    value: string;
  } | null>(null);

  const [confirmDeleteContactItem, setConfirmDeleteContactItem] = useState<{
    cardKey: string;
    channel: 'phone' | 'email';
    itemIndex: number;
  } | null>(null);

  const [isSavingContactMutation, setIsSavingContactMutation] = useState(false);

  // Add New Relative / Associate inside Claim Details
  const [newPersonForm, setNewPersonForm] = useState<{
    role: 'Relative' | 'Associate';
    fname: string;
    lname: string;
    phone: string;
    email: string;
  } | null>(null);

  // Company-wide outreach attempt counters for selectedClaim
  const [phoneAttempts, setPhoneAttempts] = useState<Record<string, AttemptSummary>>({});
  const [emailAttempts, setEmailAttempts] = useState<Record<string, AttemptSummary>>({});
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [walletBalance, setWalletBalance] = useState(0.00);
  const [companyId, setCompanyId] = useState('');
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  // Team Chat Drawer
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  // Selection & Delete
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [idsToDelete, setIdsToDelete] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assignAgentId, setAssignAgentId] = useState('');
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  // Call Modal
  const [isCallModalOpen, setIsCallModalOpen] = useState(false);
  const [callPhone, setCallPhone] = useState('');
  const [callStatus, setCallStatus] = useState<'Idle' | 'Connecting' | 'In Call' | 'Ended'>('Idle');
  const [activeCall, setActiveCall] = useState<any>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [callScript, setCallScript] = useState(`...`);
  const [callNote, setCallNote] = useState('');
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Email States
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailType, setEmailType] = useState<'owner' | 'relative'>('owner');
  const [emailRecipientName, setEmailRecipientName] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [callContactName, setCallContactName] = useState('');
  const [callContactRole, setCallContactRole] = useState('');

  useEffect(() => {
    async function loadCompanyData() {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('company_id')
          .eq('id', user.id)
          .single();

        if (userProfile?.company_id) {
          setCompanyId(userProfile.company_id);
          const { data: company } = await supabase
            .from('companies')
            .select('wallet_balance')
            .eq('id', userProfile.company_id)
            .single();

          if (company) setWalletBalance(Number(company.wallet_balance) || 0);
        }
      }
    }
    loadCompanyData();
  }, []);

  useEffect(() => {
    const authenticateAndFetchData = async () => {
      try {
        const { data: { session }, error: authError } = await supabase.auth.getSession();
        if (authError || !session) return router.push('/login');

        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select(`id, full_name, role, company_id, companies (company_name)`)
          .eq('id', session.user.id)
          .single();

        if (profileError) throw profileError;

        setProfile(profileData);
        if (profileData.companies) {
          // @ts-ignore
          setCompanyName(profileData.companies.company_name || 'Unknown Company');
        }

        const isAgentUser = (profileData.role || '').trim().toLowerCase() === 'agent';

        let claimsQuery = supabase
          .from('claims')
          .select('*')
          .eq('company_id', profileData.company_id)
          .order('created_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: false });

        if (isAgentUser) {
          claimsQuery = claimsQuery.eq('assigned_to', session.user.id);
        }

        const { data: claimsData, error: claimsError } = await claimsQuery;
        if (claimsError) throw claimsError;
        if (claimsData) {
          setClaims(sortClaimsForRole(claimsData, isAgentUser));
        }

        const { data: teamData } = await supabase
          .from('profiles')
          .select('id, full_name, role')
          .eq('company_id', profileData.company_id);

        if (teamData) setTeamMembers(teamData);
      } catch (error: any) {
        console.error('Dashboard Error:', error.message);
      } finally {
        setLoading(false);
      }
    };
    authenticateAndFetchData();
  }, [router]);

  const fetchNotesForClaim = useCallback(async (claimId: string) => {
    setIsFetchingNotes(true);
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .eq('claim_id', claimId)
      .order('created_at', { ascending: false });
    if (!error && data) setNotes(data);
    setIsFetchingNotes(false);
  }, []);

  const fetchAttemptsForClaim = useCallback(async (claim: any) => {
    if (!claim || !profile?.company_id) {
      setPhoneAttempts({});
      setEmailAttempts({});
      return;
    }

    setLoadingAttempts(true);
    try {
      const normalizedPhones = new Set<string>();
      const normalizedEmails = new Set<string>();

      const addPhones = (raw: any) => {
        if (!raw) return;
        String(raw).split(',').forEach((p) => {
          const norm = normalizePhoneDigits(p);
          if (norm.length >= 7) normalizedPhones.add(norm);
        });
      };

      const addEmails = (raw: any) => {
        if (!raw) return;
        String(raw).split(',').forEach((e) => {
          const clean = e.trim().toLowerCase();
          if (clean.includes('@')) normalizedEmails.add(clean);
        });
      };

      addPhones(claim.o1_phones);
      addPhones(claim.o2_phones);
      addEmails(claim.o1_emails);
      addEmails(claim.o2_emails);

      for (let i = 1; i <= 5; i++) {
        addPhones(claim[`r${i}_phones`]);
        addEmails(claim[`r${i}_emails`]);
      }

      if (claim.custom_fields && typeof claim.custom_fields === 'object') {
        Object.entries(claim.custom_fields).forEach(([key, val]) => {
          if (!val) return;
          const str = String(val);
          if (/phone|mobile|cell|tel/i.test(key)) addPhones(str);
          if (/email|mail/i.test(key) && str.includes('@')) addEmails(str);
        });
      }

      const resolveMemberName = (userId: string | null) => {
        if (!userId) return 'Team Member';
        const found = teamMembers.find((m) => m.id === userId);
        if (found?.full_name) return found.full_name;
        if (userId === profile?.id && profile?.full_name) return profile.full_name;
        return 'Team Member';
      };

      const nextPhoneMap: Record<string, AttemptSummary> = {};
      if (normalizedPhones.size > 0) {
        const tailFilters = Array.from(normalizedPhones)
          .map((p) => `phone_number_dialed.ilike.%${p.slice(-4)}%`)
          .join(',');

        const { data: callRows } = await supabase
          .from('call_logs')
          .select('phone_number_dialed, agent_id, created_at')
          .eq('company_id', profile.company_id)
          .or(tailFilters)
          .order('created_at', { ascending: false });

        if (callRows) {
          for (const row of callRows) {
            const norm = normalizePhoneDigits(row.phone_number_dialed);
            if (!normalizedPhones.has(norm)) continue;
            if (!nextPhoneMap[norm]) {
              nextPhoneMap[norm] = {
                count: 1,
                lastBy: resolveMemberName(row.agent_id),
                lastAt: row.created_at || '',
              };
            } else {
              nextPhoneMap[norm].count += 1;
            }
          }
        }
      }

      const nextEmailMap: Record<string, AttemptSummary> = {};
      if (normalizedEmails.size > 0) {
        const emailFilters = Array.from(normalizedEmails)
          .map((em) => `recipient_email.ilike.${em}`)
          .join(',');

        const { data: emailRows } = await supabase
          .from('email_logs')
          .select('recipient_email, sent_by, sent_at')
          .eq('company_id', profile.company_id)
          .or(emailFilters)
          .order('sent_at', { ascending: false });

        if (emailRows) {
          for (const row of emailRows) {
            const clean = String(row.recipient_email || '').trim().toLowerCase();
            if (!normalizedEmails.has(clean)) continue;
            if (!nextEmailMap[clean]) {
              nextEmailMap[clean] = {
                count: 1,
                lastBy: resolveMemberName(row.sent_by),
                lastAt: row.sent_at || '',
              };
            } else {
              nextEmailMap[clean].count += 1;
            }
          }
        }
      }

      setPhoneAttempts(nextPhoneMap);
      setEmailAttempts(nextEmailMap);
    } catch (err) {
      console.error('Failed to load contact attempts:', err);
    } finally {
      setLoadingAttempts(false);
    }
  }, [profile, teamMembers]);

  useEffect(() => {
    if (selectedClaim?.id) {
      fetchNotesForClaim(selectedClaim.id);
      fetchAttemptsForClaim(selectedClaim);
    } else {
      setNotes([]);
      setPhoneAttempts({});
      setEmailAttempts({});
      setIsEditingAuctionInfo(false);
      setAddingContactChannel(null);
      setEditingContactItem(null);
      setConfirmDeleteContactItem(null);
      setNewPersonForm(null);
    }
  }, [selectedClaim?.id, fetchNotesForClaim, fetchAttemptsForClaim]);

  // Call timer
  useEffect(() => {
    if (callStatus === 'In Call') {
      timerRef.current = setInterval(() => {
        setCallSeconds(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [callStatus]);

  // Helper to sync updated claim across state + attempt badges
  const applyUpdatedClaim = (updatedClaim: any) => {
    const isAgentView = (profile?.role || '').trim().toLowerCase() === 'agent';
    setSelectedClaim(updatedClaim);
    setClaims((prev) =>
      sortClaimsForRole(
        prev.map((c) => (c.id === updatedClaim.id ? updatedClaim : c)),
        isAgentView
      )
    );
    fetchAttemptsForClaim(updatedClaim);
  };

  // Start editing auction & property metadata
  const startEditingAuctionInfo = () => {
    if (!selectedClaim) return;
    const rawDate = selectedClaim.auction_date
      ? String(selectedClaim.auction_date).slice(0, 10)
      : '';
    setEditAuctionDraft({
      deal_type: getDealType(selectedClaim),
      county: selectedClaim.county || '',
      case_number: selectedClaim.case_number || '',
      auction_date: rawDate,
      excess_funds: selectedClaim.excess_funds !== null && selectedClaim.excess_funds !== undefined
        ? String(selectedClaim.excess_funds)
        : '',
      prop_address: selectedClaim.prop_address || '',
      prop_city: selectedClaim.prop_city || '',
      prop_state: selectedClaim.prop_state || '',
      prop_zip: selectedClaim.prop_zip || '',
      o1_fname: selectedClaim.o1_fname || '',
      o1_lname: selectedClaim.o1_lname || '',
      o2_fname: selectedClaim.o2_fname || '',
      o2_lname: selectedClaim.o2_lname || '',
    });
    setIsEditingAuctionInfo(true);
  };

  const handleSaveAuctionInfo = async () => {
    if (!selectedClaim?.id) return;
    setIsSavingAuctionInfo(true);
    try {
      const parsedSurplus = editAuctionDraft.excess_funds.trim()
        ? Number(editAuctionDraft.excess_funds.replace(/[^0-9.-]/g, ''))
        : null;

      const nextCustomFields = { ...(selectedClaim.custom_fields || {}) };
      if (editAuctionDraft.deal_type.trim()) {
        nextCustomFields.deal_type = editAuctionDraft.deal_type.trim();
      } else {
        delete nextCustomFields.deal_type;
      }

      const updates: Record<string, any> = {
        county: editAuctionDraft.county.trim() || null,
        case_number: editAuctionDraft.case_number.trim() || null,
        auction_date: editAuctionDraft.auction_date || null,
        excess_funds: parsedSurplus !== null && !Number.isNaN(parsedSurplus) ? parsedSurplus : null,
        prop_address: editAuctionDraft.prop_address.trim() || null,
        prop_city: editAuctionDraft.prop_city.trim() || null,
        prop_state: editAuctionDraft.prop_state.trim() || null,
        prop_zip: editAuctionDraft.prop_zip.trim() || null,
        o1_fname: editAuctionDraft.o1_fname.trim() || null,
        o1_lname: editAuctionDraft.o1_lname.trim() || null,
        o2_fname: editAuctionDraft.o2_fname.trim() || null,
        o2_lname: editAuctionDraft.o2_lname.trim() || null,
        custom_fields: nextCustomFields,
      };

      const { data, error } = await supabase
        .from('claims')
        .update(updates)
        .eq('id', selectedClaim.id)
        .select('*')
        .single();

      if (error) throw error;

      applyUpdatedClaim(data);
      setIsEditingAuctionInfo(false);
    } catch (err: any) {
      alert('Failed to update auction details: ' + err.message);
    } finally {
      setIsSavingAuctionInfo(false);
    }
  };

  // Persist an updated phone or email list for any Owner, Relative, or Associate
  const persistContactChannelList = async (
    target: ContactTarget,
    channel: 'phone' | 'email',
    nextList: string[]
  ) => {
    if (!selectedClaim?.id) return;
    setIsSavingContactMutation(true);
    try {
      const cleanedList = nextList.map((s) => s.trim()).filter(Boolean);
      const joinedValue = cleanedList.length > 0 ? cleanedList.join(', ') : null;
      const updates: Record<string, any> = {};

      if (target.kind === 'owner' && target.ownerPrefix) {
        const col = channel === 'phone' ? `${target.ownerPrefix}_phones` : `${target.ownerPrefix}_emails`;
        updates[col] = joinedValue;
      } else if (target.kind === 'dynamic' && target.role && typeof target.index === 'number') {
        const nextCustomFields = { ...(selectedClaim.custom_fields || {}) };
        const role = target.role;
        const idx = target.index;

        // Clean any old matching keys in custom_fields so deleted items never ghost back
        const prefixRegex =
          role === 'Relative'
            ? new RegExp(`^(?:custom\\s+)?(?:relative|rel|r)\\s*${idx}(?:\\s+(.*))?$`, 'i')
            : new RegExp(`^(?:custom\\s+)?(?:associate|assoc|a)\\s*${idx}(?:\\s+(.*))?$`, 'i');

        for (const key of Object.keys(nextCustomFields)) {
          const normKey = key.replace(/[^a-zA-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
          const m = normKey.match(prefixRegex);
          if (!m) continue;
          const rem = (m[1] || '').trim();
          if (channel === 'phone' && /\b(?:phone|phones|mobile|mobiles|cell|cells|tel|telephone)\b/i.test(rem)) {
            delete nextCustomFields[key];
          }
          if (channel === 'email' && /\b(?:email|emails|e\s*mail)\b/i.test(rem)) {
            delete nextCustomFields[key];
          }
        }

        if (role === 'Relative' && idx >= 1 && idx <= 5) {
          const col = channel === 'phone' ? `r${idx}_phones` : `r${idx}_emails`;
          updates[col] = joinedValue;
          updates.custom_fields = nextCustomFields;
        } else {
          if (target.fname) nextCustomFields[`${role} ${idx} First Name`] = target.fname;
          if (target.lname) nextCustomFields[`${role} ${idx} Last Name`] = target.lname;
          const canonicalKey = channel === 'phone' ? `${role} ${idx} Phones` : `${role} ${idx} Emails`;
          if (joinedValue) {
            nextCustomFields[canonicalKey] = joinedValue;
          }
          updates.custom_fields = nextCustomFields;
        }
      }

      const { data, error } = await supabase
        .from('claims')
        .update(updates)
        .eq('id', selectedClaim.id)
        .select('*')
        .single();

      if (error) throw error;

      applyUpdatedClaim(data);
    } catch (err: any) {
      alert('Failed to update contact: ' + err.message);
    } finally {
      setIsSavingContactMutation(false);
    }
  };

  // Add a brand-new Relative or Associate directly inside Claim Details
  const handleSaveNewPersonToClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClaim?.id || !newPersonForm) return;

    const { role, fname, lname, phone, email } = newPersonForm;
    if (!fname.trim() && !lname.trim() && !phone.trim() && !email.trim()) return;

    setIsSavingContactMutation(true);
    try {
      const updates: Record<string, any> = {};
      const nextCustomFields = { ...(selectedClaim.custom_fields || {}) };

      if (role === 'Relative') {
        // Find first empty native slot r1..r5, otherwise place in custom_fields Relative 6+
        let targetSlot = 0;
        for (let i = 1; i <= 5; i++) {
          const hasNative =
            selectedClaim[`r${i}_fname`] ||
            selectedClaim[`r${i}_lname`] ||
            selectedClaim[`r${i}_phones`] ||
            selectedClaim[`r${i}_emails`];
          if (!hasNative) {
            targetSlot = i;
            break;
          }
        }

        if (targetSlot >= 1 && targetSlot <= 5) {
          updates[`r${targetSlot}_fname`] = fname.trim() || null;
          updates[`r${targetSlot}_lname`] = lname.trim() || null;
          updates[`r${targetSlot}_phones`] = phone.trim() || null;
          updates[`r${targetSlot}_emails`] = email.trim() || null;
        } else {
          let maxRelIdx = 5;
          for (const key of Object.keys(nextCustomFields)) {
            const norm = key.replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
            const m = norm.match(/^(?:custom\s+)?(?:relative|rel|r)\s*(\d+)/i);
            if (m) maxRelIdx = Math.max(maxRelIdx, parseInt(m[1], 10));
          }
          const nextIdx = maxRelIdx + 1;
          if (fname.trim()) nextCustomFields[`Relative ${nextIdx} First Name`] = fname.trim();
          if (lname.trim()) nextCustomFields[`Relative ${nextIdx} Last Name`] = lname.trim();
          if (phone.trim()) nextCustomFields[`Relative ${nextIdx} Phones`] = phone.trim();
          if (email.trim()) nextCustomFields[`Relative ${nextIdx} Emails`] = email.trim();
          updates.custom_fields = nextCustomFields;
        }
      } else {
        let maxAssocIdx = 0;
        for (const key of Object.keys(nextCustomFields)) {
          const norm = key.replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
          const m = norm.match(/^(?:custom\s+)?(?:associate|assoc|a)\s*(\d+)/i);
          if (m) maxAssocIdx = Math.max(maxAssocIdx, parseInt(m[1], 10));
        }
        const nextIdx = maxAssocIdx + 1;
        if (fname.trim()) nextCustomFields[`Associate ${nextIdx} First Name`] = fname.trim();
        if (lname.trim()) nextCustomFields[`Associate ${nextIdx} Last Name`] = lname.trim();
        if (phone.trim()) nextCustomFields[`Associate ${nextIdx} Phones`] = phone.trim();
        if (email.trim()) nextCustomFields[`Associate ${nextIdx} Emails`] = email.trim();
        updates.custom_fields = nextCustomFields;
      }

      const { data, error } = await supabase
        .from('claims')
        .update(updates)
        .eq('id', selectedClaim.id)
        .select('*')
        .single();

      if (error) throw error;

      applyUpdatedClaim(data);
      setNewPersonForm(null);
    } catch (err: any) {
      alert('Failed to add contact: ' + err.message);
    } finally {
      setIsSavingContactMutation(false);
    }
  };

  const handleBulkAssign = async () => {
    if (!assignAgentId || selectedIds.length === 0) return;
    setIsBulkAssigning(true);

    try {
      const value = assignAgentId === 'unassigned' ? null : assignAgentId;
      const baseAssignTime = Date.now();

      await Promise.all(
        selectedIds.map(async (id, idx) => {
          const existing = claims.find((c) => c.id === id);
          const nextCustomFields = { ...(existing?.custom_fields || {}) };
          if (value) {
            nextCustomFields._assigned_at = new Date(baseAssignTime - idx * 10).toISOString();
          } else {
            delete nextCustomFields._assigned_at;
          }

          const { error } = await supabase
            .from('claims')
            .update({ assigned_to: value, custom_fields: nextCustomFields })
            .eq('id', id);

          if (error) throw error;
        })
      );

      setClaims((prev) =>
        sortClaimsForRole(
          prev.map((c, idx) => {
            if (!selectedIds.includes(c.id)) return c;
            const nextCustomFields = { ...(c.custom_fields || {}) };
            if (value) {
              nextCustomFields._assigned_at = new Date(baseAssignTime - idx * 10).toISOString();
            } else {
              delete nextCustomFields._assigned_at;
            }
            return { ...c, assigned_to: value, custom_fields: nextCustomFields };
          }),
          (profile?.role || '').trim().toLowerCase() === 'agent'
        )
      );

      setSelectedIds([]);
      setIsAssignModalOpen(false);
      setAssignAgentId('');
    } catch (err: any) {
      alert('Failed to assign: ' + err.message);
    } finally {
      setIsBulkAssigning(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim() || !selectedClaim?.id) return;
    setIsSavingNote(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const { error } = await supabase.from('notes').insert({
        claim_id: selectedClaim.id,
        company_id: profile.company_id,
        author_id: session?.user?.id,
        note_text: newNoteText.trim()
      });
      if (error) throw error;
      setNewNoteText('');
      fetchNotesForClaim(selectedClaim.id);
    } catch (err: any) {
      console.error('Failed to add note:', err.message);
    } finally {
      setIsSavingNote(false);
    }
  };

  const handleStatusChange = async (newStatus: string) => {
    if (!selectedClaim?.id) return;
    setIsUpdatingStatus(true);
    try {
      const { error } = await supabase.from('claims').update({ lead_status: newStatus }).eq('id', selectedClaim.id);
      if (error) throw error;
      setSelectedClaim({ ...selectedClaim, lead_status: newStatus });
      setClaims(claims.map(c => c.id === selectedClaim.id ? { ...c, lead_status: newStatus } : c));
    } catch (err: any) {
      console.error('Failed to update status:', err.message);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAssignLead = async (agentId: string) => {
    if (!selectedClaim?.id) return;
    setIsAssigning(true);
    const assignedValue = agentId === 'unassigned' ? null : agentId;
    const nextCustomFields = { ...(selectedClaim.custom_fields || {}) };
    if (assignedValue) {
      nextCustomFields._assigned_at = new Date().toISOString();
    } else {
      delete nextCustomFields._assigned_at;
    }

    try {
      const { error } = await supabase
        .from('claims')
        .update({ assigned_to: assignedValue, custom_fields: nextCustomFields })
        .eq('id', selectedClaim.id);
      if (error) throw error;

      const updatedClaim = {
        ...selectedClaim,
        assigned_to: assignedValue,
        custom_fields: nextCustomFields,
      };
      setSelectedClaim(updatedClaim);
      setClaims((prev) =>
        sortClaimsForRole(
          prev.map((c) => (c.id === selectedClaim.id ? updatedClaim : c)),
          (profile?.role || '').trim().toLowerCase() === 'agent'
        )
      );
    } catch (err: any) {
      console.error('Failed to assign lead:', err.message);
    } finally {
      setIsAssigning(false);
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredClaims.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredClaims.map(c => c.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const openDeleteConfirm = (ids: string[]) => {
    setIdsToDelete(ids);
    setIsDeleteConfirmOpen(true);
  };

  const confirmDelete = async () => {
    if (idsToDelete.length === 0) return;
    setIsDeleting(true);

    try {
      await supabase.from('notes').delete().in('claim_id', idsToDelete);
      await supabase.from('contacts').delete().in('claim_id', idsToDelete);

      const { error } = await supabase.from('claims').delete().in('id', idsToDelete);
      if (error) throw error;

      setClaims(prev => prev.filter(c => !idsToDelete.includes(c.id)));
      setSelectedIds(prev => prev.filter(id => !idsToDelete.includes(id)));

      if (selectedClaim && idsToDelete.includes(selectedClaim.id)) {
        setSelectedClaim(null);
      }

      setIsDeleteConfirmOpen(false);
      setIdsToDelete([]);
    } catch (err: any) {
      console.error('Delete failed:', err.message);
      alert('Failed to delete: ' + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  // ===== CALL LOGIC =====
  const openCallModal = (
    phone: string,
    claim: any,
    contactName?: string,
    contactRole?: string
  ) => {
    setCallPhone(phone);
    setSelectedClaim(claim);
    setCallStatus('Idle');
    setCallSeconds(0);
    setCallNote('');
    setCallContactName(contactName || '');
    setCallContactRole(contactRole || '');

    const ownerName = `${claim.o1_fname || ''} ${claim.o1_lname || ''}`.trim() || 'the owner';
    const propertyAddress = claim.prop_address || 'the property';
    const county = claim.county || '';

    const dynamicScript = `Hi, I'm calling about your former property at ${propertyAddress}${county ? ` in ${county}` : ''}. Are you aware of the payout check that belongs to you from the sale of this property?

Ok I need to verify, am I speaking with ${contactName || ownerName}? Or are you somehow related to them or know how to get in touch with them?

Ok great! I'm David from Tessa Holdings Group. When your property was sold, it generated surplus proceeds — a payout cheque that goes to you after liens are paid off. Tessa Holdings helps you file a claim for it with zero upfront cost or risk to you because we handle all the fees, paperwork, and notary costs. This costs you absolutely $0 — meaning we don't get paid if we can't get you your money.

I'd like to send you more details with proof of the amount owed to you along with our company's information. Can I get your email address to do this?

OK got it!

────────────────────────
VOICEMAIL SCRIPT:
Hi, I'm calling about your former property at ${propertyAddress}${county ? ` in ${county}` : ''} to notify you about the payout check that belongs to you from the sale of this property. If this is ${contactName || ownerName}, the previous owner of this property, or you are somehow related to them, please give me a callback at (601) 603-2349 or (601) 685-4303 or text me at (704) 444-0874 for more details. Please pass this message on to them to contact me. My name is David calling from Tessa Holdings Group. Thank you.`;

    setCallScript(dynamicScript);
    setIsCallModalOpen(true);
  };

  const openEmailModal = (
    email: string,
    claim: any,
    type: 'owner' | 'relative',
    recipientName?: string
  ) => {
    setEmailTo(email);
    setEmailType(type);
    setEmailRecipientName(recipientName || '');
    setSelectedClaim(claim);

    const ownerName = `${claim.o1_fname || ''} ${claim.o1_lname || ''}`.trim() || 'the owner';
    const fullAddress = [
      claim.prop_address,
      claim.prop_city,
      claim.prop_state,
      claim.prop_zip
    ].filter(Boolean).join(', ') || 'the property';
    const county = claim.county || '';

    if (type === 'owner') {
      setEmailSubject(`Audited Property File for "${fullAddress}" In "${county}"`);
      setEmailBody(`Hi, this email is for the former owner of "${fullAddress}" located in ${county}.

Tessa Holdings Group LLC, recently conducted an audit of property records and uncovered a surplus balance that may be due to you.

When a property is sold through auction or foreclosures, surplus funds are often left behind; If they are not claimed within a specific period, they are permanently absorbed by government agencies.

We specialize in helping individuals legally recover these funds. We handle 100% of the research, paperwork, and all legal compliance fees with *zero risk or upfront cost to you*. We only get paid a percentage if and when we successfully recover your funds. If we don't recover anything, you owe us absolutely nothing.

Please contact us to discuss the details of the audit with you. You can reply directly to this email or give us a call back at (601) 603-2349 or (601) 685-4303 or text us at (704) 444-0874.

Warm regards,

Tessa Holdings Group LLC
(601) 603-2349
(601) 685-4303
(704) 444-0874
TessaHoldingsGroup@outlook.com
www.tessaholdingsgroup.com`);
    } else {
      setEmailSubject(`Contact Request Regarding "${ownerName}"`);
      setEmailBody(`Sir/Madam,

I am a payment distribution agent for TESSA HOLDINGS GROUP, LLC. Your name came up as a potential relative/associate of "${ownerName}".

Our company is trying to contact them regarding a payout check that belongs to them from a property they owned in ${county}. The county has sent notices to them at the address(es) they have on file, yet they have been returned.

If you have a way to reach them, please forward this email to them or have them give us a call at (601) 603-2349 or (601) 685-4303 or text us at (704) 444-0874. If you have any questions, please contact us or visit our website at www.tessaholdingsgroup.com.

Tessa Holdings Group LLC
(601) 603-2349
(601) 685-4303
(704) 444-0874
TessaHoldingsGroup@outlook.com
www.tessaholdingsgroup.com`);
    }

    setIsEmailModalOpen(true);
  };

  const sendEmail = async () => {
    if (!emailTo || !emailSubject || !emailBody) return;
    setIsSendingEmail(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();

      const res = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: emailTo,
          subject: emailSubject,
          html: emailBody,
          companyId: profile?.company_id,
          claimId: selectedClaim?.id,
          emailType: emailType,
          recipientName: emailRecipientName,
          sentBy: session?.user?.id
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send email');

      alert('Email sent successfully!');
      setIsEmailModalOpen(false);
      if (selectedClaim) {
        fetchAttemptsForClaim(selectedClaim);
      }
    } catch (err: any) {
      console.error(err);
      alert('Failed to send email: ' + err.message);
    } finally {
      setIsSendingEmail(false);
    }
  };

  const startCall = async () => {
    try {
      setCallStatus('Connecting');
      const cleanDigits = callPhone.replace(/\D/g, '');
      const formattedNumber = cleanDigits.startsWith('1')
        ? `+${cleanDigits}`
        : `+1${cleanDigits}`;

      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error('Please sign in again.');
      }

      const response = await fetch('/api/twilio/token', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      const data = await response.json();
      if (!response.ok || data.error) {
        throw new Error(data.error || 'Unable to initialize calling.');
      }

      const device = new Device(data.token, {
        logLevel: 1,
      });

      await device.register();

      const call = await device.connect({
        params: { To: formattedNumber },
      });

      call.on('accept', () => setCallStatus('In Call'));
      call.on('disconnect', () => {
        setCallStatus('Ended');
        setActiveCall(null);
      });
      call.on('error', (error: any) => {
        console.error('Voice connection error:', error);
        setCallStatus('Idle');
        const cleanMsg = (error?.message || 'Connection interrupted')
          .replace(/twilio/gi, 'Tessa Voice');
        alert(`Call failed: ${cleanMsg}`);
      });

      setActiveCall(call);
    } catch (error: any) {
      console.error('Voice setup error:', error);
      setCallStatus('Idle');
      const cleanMsg = (error?.message || 'Unable to start call')
        .replace(/twilio/gi, 'Tessa Voice');
      alert(`Could not start call: ${cleanMsg}`);
    }
  };

  const endCall = () => {
    if (activeCall) {
      activeCall.disconnect();
    }
    setCallStatus('Ended');
  };

  const closeCallModal = async () => {
    if (activeCall) {
      activeCall.disconnect();
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();

      if (callPhone && profile?.company_id) {
        const basePayload = {
          company_id: profile.company_id,
          agent_id: session?.user?.id || null,
          phone_number_dialed: callPhone,
          call_direction: 'Outbound',
          call_status: callSeconds > 0 ? 'Completed' : 'No Answer',
          duration_seconds: callSeconds || 0,
          billed_minutes: Math.ceil((callSeconds || 0) / 60),
          agent_notes: callNote.trim() || null,
        };

        const { error: insertWithClaimErr } = await supabase
          .from('call_logs')
          .insert({ ...basePayload, claim_id: selectedClaim?.id || null });

        if (insertWithClaimErr) {
          await supabase.from('call_logs').insert(basePayload);
        }
      }

      if (callNote.trim() && selectedClaim?.id) {
        await supabase.from('notes').insert({
          claim_id: selectedClaim.id,
          company_id: profile?.company_id,
          author_id: session?.user?.id,
          note_text: `[Call ${callPhone}] ${callNote.trim()}`
        });
        fetchNotesForClaim(selectedClaim.id);
      }

      if (selectedClaim) {
        fetchAttemptsForClaim(selectedClaim);
      }
    } catch (err) {
      console.error('Error saving call data:', err);
    }

    setIsCallModalOpen(false);
    setCallStatus('Idle');
    setCallSeconds(0);
    setActiveCall(null);
    setCallNote('');
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const renderAttemptBadge = (summary?: AttemptSummary) => {
    const count = summary?.count || 0;
    const label = count === 1 ? '1 Attempt' : `${count} Attempts`;

    let badgeStyle = 'bg-slate-800/80 text-slate-400 border-slate-700';
    if (count === 1) {
      badgeStyle = 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    } else if (count === 2) {
      badgeStyle = 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    } else if (count >= 3) {
      badgeStyle = 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    }

    const tooltip =
      count > 0 && summary?.lastAt
        ? `Company total: ${label} • Last by ${summary.lastBy} on ${new Date(summary.lastAt).toLocaleString()}`
        : 'Not attempted yet by anyone on the team';

    return (
      <span
        title={tooltip}
        className={`px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap ${badgeStyle}`}
      >
        {loadingAttempts ? '...' : label}
      </span>
    );
  };

  // Reusable Contact Card Renderer with Inline Add, Edit & Delete for Phones and Emails
  const renderEditableContactCard = (params: {
    cardKey: string;
    titleLabel: string;
    displayName: string;
    isOwner: boolean;
    phoneList: string[];
    emailList: string[];
    target: ContactTarget;
  }) => {
    const { cardKey, titleLabel, displayName, isOwner, phoneList, emailList, target } = params;
    const isAddingPhone = addingContactChannel?.cardKey === cardKey && addingContactChannel.channel === 'phone';
    const isAddingEmail = addingContactChannel?.cardKey === cardKey && addingContactChannel.channel === 'email';

    return (
      <div key={cardKey} className="bg-slate-950 p-4 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="text-xs font-semibold text-indigo-400 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5" /> {titleLabel}
            {displayName && (
              <span className="text-slate-300 font-medium ml-1">— {displayName}</span>
            )}
          </p>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAddingContactChannel({ cardKey, channel: 'phone' });
                setNewContactValue('');
                setEditingContactItem(null);
                setConfirmDeleteContactItem(null);
              }}
              className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 px-2 py-0.5 rounded-md flex items-center gap-1 transition"
            >
              <Plus className="w-3 h-3" /> Phone
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingContactChannel({ cardKey, channel: 'email' });
                setNewContactValue('');
                setEditingContactItem(null);
                setConfirmDeleteContactItem(null);
              }}
              className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/25 px-2 py-0.5 rounded-md flex items-center gap-1 transition"
            >
              <Plus className="w-3 h-3" /> Email
            </button>
          </div>
        </div>

        {/* Inline Add Phone Form */}
        {isAddingPhone && (
          <div className="flex items-center gap-2 mb-3 bg-slate-900 p-2 rounded-lg border border-emerald-500/40">
            <input
              type="text"
              autoFocus
              placeholder="Enter new phone number..."
              value={newContactValue}
              onChange={(e) => setNewContactValue(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              disabled={isSavingContactMutation || !newContactValue.trim()}
              onClick={async () => {
                await persistContactChannelList(target, 'phone', [...phoneList, newContactValue.trim()]);
                setAddingContactChannel(null);
                setNewContactValue('');
              }}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-2.5 py-1.5 rounded-md text-xs font-semibold"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingContactChannel(null);
                setNewContactValue('');
              }}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Phone Numbers List */}
        {phoneList.length > 0 ? (
          <div className="flex flex-col gap-2 mb-3">
            {phoneList.map((phone, idx) => {
              const attemptInfo = phoneAttempts[normalizePhoneDigits(phone)];
              const isEditingThis =
                editingContactItem?.cardKey === cardKey &&
                editingContactItem.channel === 'phone' &&
                editingContactItem.itemIndex === idx;
              const isConfirmingDelete =
                confirmDeleteContactItem?.cardKey === cardKey &&
                confirmDeleteContactItem.channel === 'phone' &&
                confirmDeleteContactItem.itemIndex === idx;

              if (isEditingThis) {
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2 bg-slate-900 p-2 rounded-lg border border-indigo-500/40"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingContactItem.value}
                      onChange={(e) =>
                        setEditingContactItem({ ...editingContactItem, value: e.target.value })
                      }
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isSavingContactMutation || !editingContactItem.value.trim()}
                      onClick={async () => {
                        const updated = [...phoneList];
                        updated[idx] = editingContactItem.value.trim();
                        await persistContactChannelList(target, 'phone', updated);
                        setEditingContactItem(null);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white p-1.5 rounded-md"
                      title="Save Phone"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingContactItem(null)}
                      className="text-slate-400 hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 bg-slate-900 p-2.5 rounded-lg border border-slate-800"
                >
                  <span className="text-sm font-medium text-slate-200 truncate">{phone}</span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderAttemptBadge(attemptInfo)}

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/40 px-2 py-1 rounded-md">
                        <span className="text-[11px] text-rose-300 font-semibold">Remove?</span>
                        <button
                          type="button"
                          disabled={isSavingContactMutation}
                          onClick={async () => {
                            const updated = phoneList.filter((_, i) => i !== idx);
                            await persistContactChannelList(target, 'phone', updated);
                            setConfirmDeleteContactItem(null);
                          }}
                          className="text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-500 px-1.5 py-0.5 rounded"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteContactItem(null)}
                          className="text-[11px] text-slate-300 hover:text-white px-1"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openCallModal(phone, selectedClaim, displayName, isOwner ? '' : titleLabel)
                          }
                          className="bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/40 px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1"
                        >
                          <PhoneCall className="w-3.5 h-3.5" /> Dial
                        </button>
                        <button
                          type="button"
                          title="Edit phone number"
                          onClick={() => {
                            setEditingContactItem({
                              cardKey,
                              channel: 'phone',
                              itemIndex: idx,
                              value: phone,
                            });
                            setConfirmDeleteContactItem(null);
                            setAddingContactChannel(null);
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete invalid phone number"
                          onClick={() => {
                            setConfirmDeleteContactItem({
                              cardKey,
                              channel: 'phone',
                              itemIndex: idx,
                            });
                            setEditingContactItem(null);
                            setAddingContactChannel(null);
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500 italic mb-2">No phones recorded</p>
        )}

        {/* Inline Add Email Form */}
        {isAddingEmail && (
          <div className="flex items-center gap-2 mb-3 bg-slate-900 p-2 rounded-lg border border-indigo-500/40">
            <input
              type="email"
              autoFocus
              placeholder="Enter new email address..."
              value={newContactValue}
              onChange={(e) => setNewContactValue(e.target.value)}
              className="flex-1 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
            <button
              type="button"
              disabled={isSavingContactMutation || !newContactValue.trim()}
              onClick={async () => {
                await persistContactChannelList(target, 'email', [...emailList, newContactValue.trim()]);
                setAddingContactChannel(null);
                setNewContactValue('');
              }}
              className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-2.5 py-1.5 rounded-md text-xs font-semibold"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingContactChannel(null);
                setNewContactValue('');
              }}
              className="text-slate-400 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Email Addresses List */}
        {emailList.length > 0 ? (
          <div className="flex flex-col gap-2">
            {emailList.map((email, idx) => {
              const attemptInfo = emailAttempts[email.toLowerCase()];
              const isEditingThis =
                editingContactItem?.cardKey === cardKey &&
                editingContactItem.channel === 'email' &&
                editingContactItem.itemIndex === idx;
              const isConfirmingDelete =
                confirmDeleteContactItem?.cardKey === cardKey &&
                confirmDeleteContactItem.channel === 'email' &&
                confirmDeleteContactItem.itemIndex === idx;

              if (isEditingThis) {
                return (
                  <div
                    key={idx}
                    className="flex items-center gap-2 bg-slate-900 p-2 rounded-lg border border-indigo-500/40"
                  >
                    <input
                      type="email"
                      autoFocus
                      value={editingContactItem.value}
                      onChange={(e) =>
                        setEditingContactItem({ ...editingContactItem, value: e.target.value })
                      }
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-md px-2.5 py-1 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isSavingContactMutation || !editingContactItem.value.trim()}
                      onClick={async () => {
                        const updated = [...emailList];
                        updated[idx] = editingContactItem.value.trim();
                        await persistContactChannelList(target, 'email', updated);
                        setEditingContactItem(null);
                      }}
                      className="bg-indigo-600 hover:bg-indigo-500 text-white p-1.5 rounded-md"
                      title="Save Email"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingContactItem(null)}
                      className="text-slate-400 hover:text-white p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 bg-slate-900 p-2.5 rounded-lg border border-slate-800"
                >
                  <span className="text-sm font-medium text-slate-200 truncate max-w-[155px]">
                    {email}
                  </span>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderAttemptBadge(attemptInfo)}

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/40 px-2 py-1 rounded-md">
                        <span className="text-[11px] text-rose-300 font-semibold">Remove?</span>
                        <button
                          type="button"
                          disabled={isSavingContactMutation}
                          onClick={async () => {
                            const updated = emailList.filter((_, i) => i !== idx);
                            await persistContactChannelList(target, 'email', updated);
                            setConfirmDeleteContactItem(null);
                          }}
                          className="text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-500 px-1.5 py-0.5 rounded"
                        >
                          Yes
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteContactItem(null)}
                          className="text-[11px] text-slate-300 hover:text-white px-1"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openEmailModal(email, selectedClaim, isOwner ? 'owner' : 'relative', displayName)
                          }
                          className="bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/40 px-2.5 py-1.5 rounded-md text-xs font-bold transition-colors flex items-center gap-1"
                        >
                          <Mail className="w-3.5 h-3.5" /> Email
                        </button>
                        <button
                          type="button"
                          title="Edit email address"
                          onClick={() => {
                            setEditingContactItem({
                              cardKey,
                              channel: 'email',
                              itemIndex: idx,
                              value: email,
                            });
                            setConfirmDeleteContactItem(null);
                            setAddingContactChannel(null);
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete invalid email address"
                          onClick={() => {
                            setConfirmDeleteContactItem({
                              cardKey,
                              channel: 'email',
                              itemIndex: idx,
                            });
                            setEditingContactItem(null);
                            setAddingContactChannel(null);
                          }}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500 italic">No emails recorded</p>
        )}
      </div>
    );
  };

  const renderPersonBlock = (prefix: 'o1' | 'o2', label: string, claim: any) => {
    const fname = claim[`${prefix}_fname`];
    const lname = claim[`${prefix}_lname`];
    const phones = claim[`${prefix}_phones`];
    const emails = claim[`${prefix}_emails`];

    if (!fname && !lname && !phones && !emails) return null;

    const fullName = `${fname || ''} ${lname || ''}`.trim();
    const phoneList = phones
      ? String(phones).split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const emailList = emails
      ? String(emails).split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    return renderEditableContactCard({
      cardKey: `owner-${prefix}`,
      titleLabel: label,
      displayName: fullName,
      isOwner: true,
      phoneList,
      emailList,
      target: {
        kind: 'owner',
        ownerPrefix: prefix,
      },
    });
  };

  const filteredClaims = claims.filter(c => {
    const matchesSearch =
      (c.o1_fname?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (c.o1_lname?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (c.prop_address?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (c.county?.toLowerCase() || '').includes(searchQuery.toLowerCase()) ||
      (c.lead_status?.toLowerCase() || '').includes(searchQuery.toLowerCase());

    const currentStatus = c.lead_status || 'New Lead';
    const matchesTab = activeFilter === 'All' || currentStatus === activeFilter;
    return matchesSearch && matchesTab;
  });

  // Strict Role Separation
  const normalizedRole = (profile?.role || '').trim().toLowerCase();
  const isStrictAdmin = normalizedRole === 'admin' || normalizedRole === 'owner';
  const isManager = normalizedRole === 'manager';
  const isAgent = normalizedRole === 'agent';
  const canManageLeads = isStrictAdmin || isManager;

  const totalSurplus = isStrictAdmin
    ? claims.reduce((acc, curr) => acc + (Number(curr.excess_funds) || 0), 0)
    : 0;

  const allSelected = filteredClaims.length > 0 && selectedIds.length === filteredClaims.length;

  const getAgentName = (agentId: string | null) => {
    if (!agentId) return 'Unassigned';
    const member = teamMembers.find((m) => m.id === agentId);
    return member?.full_name || (agentId === profile?.id ? profile?.full_name : 'Assigned');
  };

  const getStatusColor = (statusName: string) => {
    const match = STATUS_OPTIONS.find(s => s.label.toLowerCase() === (statusName || '').toLowerCase());
    return match ? match.color : 'bg-slate-800 text-slate-400 border-slate-700';
  };

  const getDealType = (claim: any): string => {
    if (!claim) return '';
    if (claim.deal_type && String(claim.deal_type).trim()) {
      return String(claim.deal_type).trim();
    }
    if (claim.surplus_type && String(claim.surplus_type).trim()) {
      return String(claim.surplus_type).trim();
    }
    if (claim.custom_fields && typeof claim.custom_fields === 'object') {
      for (const [key, val] of Object.entries(claim.custom_fields)) {
        if (val === null || val === undefined) continue;
        const normalized = key.replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
        if (normalized === 'deal type' || normalized === 'surplus type' || normalized === 'custom deal type') {
          const str = String(val).trim();
          if (str) return str;
        }
      }
    }
    return '';
  };

  const getDealTypeBadgeStyle = (dealType: string) => {
    if (/tax|^td$/i.test(dealType.trim())) {
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    }
    if (/foreclosure|^fc$/i.test(dealType.trim())) {
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    }
    return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        Loading Tessa CRM...
      </div>
    );
  }

  const selectedDealType = getDealType(selectedClaim);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      {/* SIDEBAR */}
      <aside className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-slate-900 border-r border-slate-800 flex flex-col transition-all duration-300 ease-in-out fixed h-full z-40`}>
        <div className="p-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600/20 p-2 rounded-lg border border-indigo-500/30 shrink-0">
              <ShieldCheck className="w-5 h-5 text-indigo-400" />
            </div>
            {sidebarOpen && (
              <div className="overflow-hidden">
                <p className="font-bold text-sm text-white truncate">{companyName || 'Company'}</p>
                <p className="text-xs text-slate-400 capitalize">{profile?.role || 'User'}</p>
              </div>
            )}
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          <SidebarItem icon={<LayoutDashboard className="w-5 h-5" />} label="Dashboard" active open={sidebarOpen} onClick={() => {}} />
          <SidebarItem icon={<BarChart3 className="w-5 h-5" />} label="Performance Record" open={sidebarOpen} onClick={() => router.push('/dashboard/performance')} />
          <SidebarItem icon={<PhoneIcon className="w-5 h-5" />} label="Call Logs" open={sidebarOpen} onClick={() => router.push('/dashboard/call-logs')} />
          <SidebarItem icon={<MailIcon className="w-5 h-5" />} label="Email Logs" open={sidebarOpen} onClick={() => router.push('/dashboard/email-logs')} />
          <SidebarItem icon={<CircleDollarSign className="w-5 h-5" />} label="Deals / Closed Won" open={sidebarOpen} onClick={() => router.push('/dashboard/deals')} />
          <SidebarItem
            icon={<PenTool className="w-5 h-5" />}
            label="Agreements / E-Sign"
            open={sidebarOpen}
            onClick={() => router.push('/dashboard/agreements')}
          />
          <SidebarItem
            icon={<MessageSquare className="w-5 h-5" />}
            label="Team Lounge"
            badge={unreadChatCount}
            open={sidebarOpen}
            onClick={() => {
              setIsChatOpen(true);
              setUnreadChatCount(0);
            }}
          />
          {isStrictAdmin && (
            <>
              <SidebarItem icon={<Wallet className="w-5 h-5" />} label="Wallet" open={sidebarOpen} onClick={() => setIsWalletOpen(true)} />
              <SidebarItem icon={<Settings className="w-5 h-5" />} label="Settings" open={sidebarOpen} onClick={() => router.push('/dashboard/settings')} />
            </>
          )}
        </nav>

        <div className="p-3 border-t border-slate-800">
          <SidebarItem icon={<LogOut className="w-5 h-5" />} label="Sign Out" open={sidebarOpen} onClick={() => setIsSignOutModalOpen(true)} danger />
        </div>

        <button
          onClick={() => setSidebarOpen(!sidebarOpen)}
          className="absolute -right-3 top-20 bg-slate-800 border border-slate-700 rounded-full p-1 text-slate-400 hover:text-white"
        >
          {sidebarOpen ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
      </aside>

      {/* MAIN CONTENT */}
      <div className={`flex-1 flex flex-col min-h-screen transition-all duration-300 ${sidebarOpen ? 'ml-64' : 'ml-20'}`}>
        <header className="h-16 bg-slate-900/80 backdrop-blur border-b border-slate-800 flex items-center justify-between px-6 sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="lg:hidden p-2 rounded-lg hover:bg-slate-800 text-slate-400">
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-300 font-bold text-sm">
                {profile?.full_name?.charAt(0)?.toUpperCase() || 'U'}
              </div>
              <div className="hidden sm:block">
                <p className="text-sm font-medium text-white">{profile?.full_name || 'User'}</p>
                <p className="text-xs text-slate-400 capitalize">{profile?.role}</p>
              </div>
            </div>
          </div>

          <h1 className="text-lg font-bold text-white absolute left-1/2 -translate-x-1/2 hidden md:block">
            {companyName}
          </h1>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-indigo-600/10 border border-indigo-500/30 px-3 py-1.5 rounded-lg">
              <ShieldCheck className="w-4 h-4 text-indigo-400" />
              <span className="text-sm font-semibold text-indigo-300">Tessa CRM</span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-auto">
          {isStrictAdmin && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
              <StatCard icon={<Database className="w-5 h-5" />} label="Total Database Records" value={claims.length} color="indigo" />
              <StatCard
                icon={<CircleDollarSign className="w-5 h-5" />}
                label="Total Identified Surplus"
                value={'$' + totalSurplus.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                color="emerald"
              />
              <StatCard icon={<Building2 className="w-5 h-5" />} label="Active Workspace" value={companyName} color="amber" />
            </div>
          )}

          {isManager && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-8">
              <StatCard icon={<Database className="w-5 h-5" />} label="Total Database Records" value={claims.length} color="indigo" />
              <StatCard icon={<Building2 className="w-5 h-5" />} label="Active Workspace" value={companyName} color="amber" />
            </div>
          )}

          {isAgent && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-8">
              <StatCard icon={<Database className="w-5 h-5" />} label="My Assigned Leads" value={claims.length} color="indigo" />
              <StatCard icon={<Building2 className="w-5 h-5" />} label="Active Workspace" value={companyName} color="amber" />
            </div>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl flex flex-col h-[calc(100vh-220px)] overflow-hidden">
            <div className="p-5 border-b border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="flex items-center gap-4">
                <h2 className="text-lg font-bold text-white">
                  {canManageLeads ? 'Active Claims Directory' : 'My Assigned Leads'}
                </h2>

                {canManageLeads && selectedIds.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsAssignModalOpen(true)}
                      className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Assign ({selectedIds.length})
                    </button>

                    <button
                      onClick={() => openDeleteConfirm(selectedIds)}
                      className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete ({selectedIds.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                {canManageLeads && (
                  <>
                    <button
                      onClick={() => setIsAddClaimOpen(true)}
                      className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                      Add Auction
                    </button>

                    <button
                      onClick={() => router.push('/dashboard/import')}
                      className="flex items-center gap-2 px-3 py-2 bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-400 border border-indigo-500/30 rounded-xl text-xs font-semibold transition"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      Import
                    </button>
                  </>
                )}
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search owner, address, county..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-lg pl-9 pr-4 py-2 text-sm text-white focus:outline-none focus:border-indigo-500 w-full"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-b border-slate-800 flex gap-2 overflow-x-auto">
              {FILTER_TABS.map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                    activeFilter === tab
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:bg-slate-700'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-950 text-slate-400 sticky top-0 z-10">
                  <tr>
                    {canManageLeads && (
                      <th className="px-4 py-3.5 w-10">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleSelectAll}
                          className="rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                        />
                      </th>
                    )}
                    <th className="px-4 py-3.5 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium text-slate-400">Assigned To</th>
                    <th className="px-4 py-3.5 font-medium">Owner Name</th>
                    <th className="px-4 py-3.5 font-medium">Property Address</th>
                    <th className="px-4 py-3.5 font-medium">County</th>
                    <th className="px-4 py-3.5 font-medium">Auction Date</th>
                    <th className="px-4 py-3.5 font-medium text-right">Surplus</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClaims.length === 0 ? (
                    <tr>
                      <td colSpan={canManageLeads ? 8 : 7} className="px-4 py-12 text-center text-slate-500">
                        No claims found.
                      </td>
                    </tr>
                  ) : (
                    filteredClaims.map((claim) => (
                      <tr
                        key={claim.id}
                        onClick={() => setSelectedClaim(claim)}
                        className={`border-t border-slate-800 hover:bg-slate-800/50 cursor-pointer transition ${
                          selectedIds.includes(claim.id) ? 'bg-indigo-950/20' : ''
                        }`}
                      >
                        {canManageLeads && (
                          <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(claim.id)}
                              onChange={() => toggleSelectOne(claim.id)}
                              className="rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500"
                            />
                          </td>
                        )}
                        <td className="px-4 py-3.5">
                          <span className={`inline-flex px-2.5 py-1 rounded-md text-xs font-medium border ${getStatusColor(claim.lead_status || 'New Lead')}`}>
                            {claim.lead_status || 'New Lead'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-sm">
                          <span className={`${claim.assigned_to ? 'text-indigo-300' : 'text-slate-500'}`}>
                            {getAgentName(claim.assigned_to)}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-medium text-white">
                          {claim.o1_fname || claim.o1_lname
                            ? `${claim.o1_fname || ''} ${claim.o1_lname || ''}`.trim()
                            : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-slate-300 max-w-[180px] truncate">
                          {claim.prop_address || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-slate-300">
                          {claim.county || '—'}
                        </td>
                        <td className="px-4 py-3.5 text-slate-300">
                          {claim.auction_date
                            ? new Date(claim.auction_date).toLocaleDateString('en-US', {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })
                            : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-medium text-emerald-400">
                          {claim.excess_funds
                            ? '$' + Number(claim.excess_funds).toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>

      {/* CLAIM DETAIL WINDOW */}
      {selectedClaim && !isCallModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
          <div className="w-full max-w-[96vw] xl:max-w-7xl h-[93vh] bg-slate-900 border-2 border-slate-700 rounded-none shadow-2xl flex flex-col overflow-hidden">
            {/* Sticky Top Bar */}
            <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/90 flex flex-wrap items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-4">
                <button
                  onClick={() => setSelectedClaim(null)}
                  title="Back to Dashboard"
                  className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white px-3.5 py-2 rounded-none text-sm font-semibold transition-colors"
                >
                  <ArrowLeft className="w-5 h-5 text-indigo-400" />
                  <span>Back</span>
                </button>

                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl font-bold text-white">
                      {selectedClaim.o1_fname || ''} {selectedClaim.o1_lname || ''}
                    </h2>
                    {selectedDealType && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-none text-xs font-semibold border ${getDealTypeBadgeStyle(selectedDealType)}`}
                      >
                        {selectedDealType}
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                    {selectedClaim.county} {selectedClaim.case_number ? `• Case #${selectedClaim.case_number}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {canManageLeads && !isEditingAuctionInfo && (
                  <button
                    onClick={startEditingAuctionInfo}
                    className="text-amber-300 hover:text-white bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 px-3.5 py-2 rounded-none text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit Auction Info
                  </button>
                )}

                <button
                  onClick={() => {
                    const fullName = `${selectedClaim.o1_fname || ''} ${selectedClaim.o1_lname || ''}`.trim();
                    const firstEmail = (selectedClaim.o1_emails || '').split(',')[0]?.trim() || '';
                    const params = new URLSearchParams();
                    if (selectedClaim.id) params.set('claimId', selectedClaim.id);
                    if (fullName) params.set('recipientName', fullName);
                    if (firstEmail) params.set('recipientEmail', firstEmail);
                    router.push(`/dashboard/agreements?${params.toString()}`);
                  }}
                  className="text-indigo-300 hover:text-white bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 px-3.5 py-2 rounded-none text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <PenTool className="w-4 h-4" /> Send Agreement
                </button>
                {canManageLeads && (
                  <button
                    onClick={() => openDeleteConfirm([selectedClaim.id])}
                    title="Delete Claim"
                    className="text-rose-400 hover:text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 p-2 rounded-none transition-colors"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="bg-slate-950 p-4 rounded-none border border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-indigo-400" /> Status
                  </span>
                  <select
                    value={selectedClaim.lead_status || 'New Lead'}
                    onChange={(e) => handleStatusChange(e.target.value)}
                    disabled={isUpdatingStatus}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-semibold text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    {STATUS_OPTIONS.map(opt => (
                      <option key={opt.label} value={opt.label}>{opt.label}</option>
                    ))}
                  </select>
                </div>

                {canManageLeads && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-emerald-400" /> Assign To
                    </span>
                    <select
                      value={selectedClaim.assigned_to || 'unassigned'}
                      onChange={(e) => handleAssignLead(e.target.value)}
                      disabled={isAssigning}
                      className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm font-semibold text-slate-200 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="unassigned">— Unassigned —</option>
                      {teamMembers.map(member => (
                        <option key={member.id} value={member.id}>
                          {member.full_name || 'Unnamed Agent'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* EDIT AUCTION & OWNER NAMES PANEL (Toggled via "Edit Auction Info") */}
              {isEditingAuctionInfo ? (
                <div className="bg-slate-950 p-5 border-2 border-amber-500/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-amber-300">Edit Auction & Property Details</h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingAuctionInfo(false)}
                        disabled={isSavingAuctionInfo}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveAuctionInfo}
                        disabled={isSavingAuctionInfo}
                        className="flex items-center gap-1.5 px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {isSavingAuctionInfo ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Deal Type</label>
                      <input
                        type="text"
                        value={editAuctionDraft.deal_type}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, deal_type: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">County</label>
                      <input
                        type="text"
                        value={editAuctionDraft.county}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, county: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Case / Parcel #</label>
                      <input
                        type="text"
                        value={editAuctionDraft.case_number}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, case_number: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Excess Funds ($)</label>
                      <input
                        type="text"
                        value={editAuctionDraft.excess_funds}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, excess_funds: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-emerald-300 font-semibold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="lg:col-span-2">
                      <label className="text-[11px] text-slate-400 block mb-1">Property Address</label>
                      <input
                        type="text"
                        value={editAuctionDraft.prop_address}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, prop_address: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">City</label>
                      <input
                        type="text"
                        value={editAuctionDraft.prop_city}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, prop_city: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">State</label>
                      <input
                        type="text"
                        value={editAuctionDraft.prop_state}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, prop_state: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">ZIP</label>
                      <input
                        type="text"
                        value={editAuctionDraft.prop_zip}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, prop_zip: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Auction Date</label>
                      <input
                        type="date"
                        value={editAuctionDraft.auction_date}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, auction_date: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Owner 1 First Name</label>
                      <input
                        type="text"
                        value={editAuctionDraft.o1_fname}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, o1_fname: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Owner 1 Last Name</label>
                      <input
                        type="text"
                        value={editAuctionDraft.o1_lname}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, o1_lname: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Owner 2 First Name</label>
                      <input
                        type="text"
                        value={editAuctionDraft.o2_fname}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, o2_fname: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Owner 2 Last Name</label>
                      <input
                        type="text"
                        value={editAuctionDraft.o2_lname}
                        onChange={(e) => setEditAuctionDraft({ ...editAuctionDraft, o2_lname: e.target.value })}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-slate-950 p-4 rounded-none border border-slate-800">
                    <p className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-amber-400" /> Deal Type
                    </p>
                    <p className={`text-sm font-bold ${
                      /tax|^td$/i.test(selectedDealType.trim())
                        ? 'text-amber-300'
                        : /foreclosure|^fc$/i.test(selectedDealType.trim())
                        ? 'text-sky-300'
                        : 'text-slate-200'
                    }`}>
                      {selectedDealType || 'Not Specified'}
                    </p>
                  </div>
                  <div className="bg-slate-950 p-4 rounded-none border border-slate-800">
                    <p className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-indigo-400" /> Full Property Address
                    </p>
                    <p className="text-sm text-slate-200">
                      {[
                        selectedClaim.prop_address,
                        selectedClaim.prop_city,
                        selectedClaim.prop_state,
                        selectedClaim.prop_zip,
                      ].filter(Boolean).join(', ') || 'No address listed'}
                    </p>
                  </div>
                  <div className="bg-slate-950 p-4 rounded-none border border-slate-800">
                    <p className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-amber-400" /> Auction Date
                    </p>
                    <p className="text-sm font-medium text-amber-400">
                      {selectedClaim.auction_date
                        ? new Date(selectedClaim.auction_date).toLocaleDateString('en-US', {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })
                        : 'Not Scheduled'}
                    </p>
                  </div>
                  <div className="bg-slate-950 p-4 rounded-none border border-slate-800">
                    <p className="text-xs text-slate-400 font-semibold mb-1 flex items-center gap-1.5">
                      <CircleDollarSign className="w-3.5 h-3.5 text-emerald-400" /> Excess Funds
                    </p>
                    <p className="text-sm font-bold text-emerald-400">
                      {selectedClaim.excess_funds
                        ? '$' + Number(selectedClaim.excess_funds).toLocaleString()
                        : '$0.00'}
                    </p>
                  </div>
                </div>
              )}

              {/* CONTACT INFORMATION SECTION */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Phone className="w-4 h-4 text-indigo-400" /> Contact Information
                  </h3>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setNewPersonForm({
                          role: 'Relative',
                          fname: '',
                          lname: '',
                          phone: '',
                          email: '',
                        })
                      }
                      className="text-xs font-semibold text-emerald-300 hover:text-white bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Add Relative
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNewPersonForm({
                          role: 'Associate',
                          fname: '',
                          lname: '',
                          phone: '',
                          email: '',
                        })
                      }
                      className="text-xs font-semibold text-amber-300 hover:text-white bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Add Associate
                    </button>
                  </div>
                </div>

                {/* Inline Form to Add a New Relative or Associate */}
                {newPersonForm && (
                  <form
                    onSubmit={handleSaveNewPersonToClaim}
                    className="bg-slate-950 border border-indigo-500/40 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-300">
                        New {newPersonForm.role} Contact
                      </span>
                      <button
                        type="button"
                        onClick={() => setNewPersonForm(null)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <input
                        type="text"
                        placeholder="First Name"
                        value={newPersonForm.fname}
                        onChange={(e) => setNewPersonForm({ ...newPersonForm, fname: e.target.value })}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="Last Name"
                        value={newPersonForm.lname}
                        onChange={(e) => setNewPersonForm({ ...newPersonForm, lname: e.target.value })}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="Phone Number"
                        value={newPersonForm.phone}
                        onChange={(e) => setNewPersonForm({ ...newPersonForm, phone: e.target.value })}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="email"
                        placeholder="Email Address"
                        value={newPersonForm.email}
                        onChange={(e) => setNewPersonForm({ ...newPersonForm, email: e.target.value })}
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setNewPersonForm(null)}
                        className="px-3 py-1.5 bg-slate-800 text-slate-300 text-xs font-semibold rounded-lg"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingContactMutation}
                        className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg"
                      >
                        {isSavingContactMutation ? 'Saving...' : `Save ${newPersonForm.role}`}
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {renderPersonBlock('o1', 'Owner', selectedClaim)}
                  {renderPersonBlock('o2', 'Owner 2', selectedClaim)}

                  {/* Unified Dynamic Contact Renderer for ALL Relatives (1..N) & Associates (1..N) */}
                  {(() => {
                    type ContactEntry = {
                      index: number;
                      fname: string;
                      lname: string;
                      fullName: string;
                      phones: { order: number; value: string }[];
                      emails: { order: number; value: string }[];
                    };

                    const relativesMap = new Map<number, ContactEntry>();
                    const associatesMap = new Map<number, ContactEntry>();

                    const getOrCreate = (map: Map<number, ContactEntry>, index: number): ContactEntry => {
                      if (!map.has(index)) {
                        map.set(index, {
                          index,
                          fname: '',
                          lname: '',
                          fullName: '',
                          phones: [],
                          emails: [],
                        });
                      }
                      return map.get(index)!;
                    };

                    for (let i = 1; i <= 5; i++) {
                      const fname = selectedClaim[`r${i}_fname`] ? String(selectedClaim[`r${i}_fname`]).trim() : '';
                      const lname = selectedClaim[`r${i}_lname`] ? String(selectedClaim[`r${i}_lname`]).trim() : '';
                      const phonesStr = selectedClaim[`r${i}_phones`] ? String(selectedClaim[`r${i}_phones`]).trim() : '';
                      const emailsStr = selectedClaim[`r${i}_emails`] ? String(selectedClaim[`r${i}_emails`]).trim() : '';

                      if (fname || lname || phonesStr || emailsStr) {
                        const entry = getOrCreate(relativesMap, i);
                        if (fname) entry.fname = fname;
                        if (lname) entry.lname = lname;
                        if (phonesStr) {
                          phonesStr.split(',').forEach((p, idx) => {
                            const trimmed = p.trim();
                            if (trimmed) entry.phones.push({ order: idx, value: trimmed });
                          });
                        }
                        if (emailsStr) {
                          emailsStr.split(',').forEach((e, idx) => {
                            const trimmed = e.trim();
                            if (trimmed) entry.emails.push({ order: idx, value: trimmed });
                          });
                        }
                      }
                    }

                    if (selectedClaim.custom_fields && typeof selectedClaim.custom_fields === 'object') {
                      Object.entries(selectedClaim.custom_fields).forEach(([rawKey, rawVal]) => {
                        if (rawVal === null || rawVal === undefined) return;
                        const valStr = String(rawVal).trim();
                        if (!valStr) return;

                        const normKey = rawKey
                          .replace(/[^a-zA-Z0-9]+/g, ' ')
                          .replace(/\s+/g, ' ')
                          .trim()
                          .toLowerCase();

                        const relMatch = normKey.match(/^(?:custom\s+)?(?:relative|rel|r)\s*(\d+)(?:\s+(.*))?$/i);
                        const assocMatch = !relMatch
                          ? normKey.match(/^(?:custom\s+)?(?:associate|assoc|a)\s*(\d+)(?:\s+(.*))?$/i)
                          : null;

                        const match = relMatch || assocMatch;
                        if (!match) return;

                        const isRelative = Boolean(relMatch);
                        const personIndex = parseInt(match[1], 10);
                        if (Number.isNaN(personIndex) || personIndex < 1) return;

                        const remainder = (match[2] || '').trim();
                        const targetMap = isRelative ? relativesMap : associatesMap;
                        const entry = getOrCreate(targetMap, personIndex);

                        if (/^(?:first\s*name|first|fname)$/i.test(remainder)) {
                          if (!entry.fname) entry.fname = valStr;
                          return;
                        }
                        if (/^(?:last\s*name|last|lname|surname)$/i.test(remainder)) {
                          if (!entry.lname) entry.lname = valStr;
                          return;
                        }
                        if (/^(?:full\s*name|name)$/i.test(remainder)) {
                          if (!entry.fullName) entry.fullName = valStr;
                          return;
                        }

                        if (
                          /\b(?:phone|phones|mobile|mobiles|cell|cells|tel|telephone)\b/i.test(remainder) &&
                          !/\b(?:type|status|carrier|line|score|dnc)\b/i.test(remainder)
                        ) {
                          const orderMatch = remainder.match(/(\d+)/);
                          const order = orderMatch ? parseInt(orderMatch[1], 10) : 999;

                          valStr.split(',').forEach((part) => {
                            const trimmed = part.trim();
                            const digits = trimmed.replace(/\D/g, '');
                            if (digits.length >= 7 && digits.length <= 15 && !/[a-zA-Z]/.test(trimmed)) {
                              entry.phones.push({ order, value: trimmed });
                            }
                          });
                          return;
                        }

                        if (
                          /\b(?:email|emails|e\s*mail)\b/i.test(remainder) &&
                          !/\b(?:type|status|score)\b/i.test(remainder)
                        ) {
                          const orderMatch = remainder.match(/(\d+)/);
                          const order = orderMatch ? parseInt(orderMatch[1], 10) : 999;

                          valStr.split(',').forEach((part) => {
                            const trimmed = part.trim();
                            if (trimmed.includes('@') && /\S+@\S+\.\S+/.test(trimmed)) {
                              entry.emails.push({ order, value: trimmed });
                            }
                          });
                          return;
                        }

                        if (remainder === '' && !valStr.includes('@') && /[a-zA-Z]/.test(valStr)) {
                          if (!entry.fullName && !entry.fname) {
                            entry.fullName = valStr;
                          }
                        }
                      });
                    }

                    const buildCards = (
                      map: Map<number, ContactEntry>,
                      roleLabel: 'Relative' | 'Associate'
                    ) => {
                      return Array.from(map.values())
                        .sort((a, b) => a.index - b.index)
                        .map((person) => {
                          const sortedPhones: string[] = [];
                          person.phones
                            .sort((a, b) => a.order - b.order)
                            .forEach((p) => {
                              if (!sortedPhones.includes(p.value)) sortedPhones.push(p.value);
                            });

                          const sortedEmails: string[] = [];
                          person.emails
                            .sort((a, b) => a.order - b.order)
                            .forEach((e) => {
                              if (!sortedEmails.includes(e.value)) sortedEmails.push(e.value);
                            });

                          if (
                            sortedPhones.length === 0 &&
                            sortedEmails.length === 0 &&
                            !person.fname &&
                            !person.lname &&
                            !person.fullName
                          ) {
                            return null;
                          }

                          const displayName =
                            [person.fname, person.lname].filter(Boolean).join(' ') || person.fullName;

                          return renderEditableContactCard({
                            cardKey: `${roleLabel}-${person.index}`,
                            titleLabel: `${roleLabel} ${person.index}`,
                            displayName,
                            isOwner: false,
                            phoneList: sortedPhones,
                            emailList: sortedEmails,
                            target: {
                              kind: 'dynamic',
                              role: roleLabel,
                              index: person.index,
                              fname: person.fname || person.fullName,
                              lname: person.lname,
                            },
                          });
                        });
                    };

                    return (
                      <>
                        {buildCards(relativesMap, 'Relative')}
                        {buildCards(associatesMap, 'Associate')}
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* CALL NOTES & ACTIVITY HISTORY */}
              <div className="bg-slate-950 p-5 rounded-none border border-slate-800 flex flex-col gap-4">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-indigo-400" /> Call Notes & Activity History
                </h3>
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Log a call result, email sent, or note..."
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    disabled={isSavingNote || !newNoteText.trim()}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold px-5 py-2.5 rounded-xl text-sm flex items-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    {isSavingNote ? 'Saving...' : 'Log Note'}
                  </button>
                </form>

                <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                  {isFetchingNotes ? (
                    <p className="text-xs text-slate-500 text-center py-4">Loading activity...</p>
                  ) : notes.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-4">No activity logged yet.</p>
                  ) : (
                    notes.map((note) => (
                      <div key={note.note_id || note.id} className="bg-slate-900 border border-slate-800 rounded-lg p-3 text-xs flex flex-col gap-1">
                        <div className="flex justify-between items-center text-slate-400">
                          <span className="font-medium text-indigo-300">Agent Note</span>
                          <span className="flex items-center gap-1 text-[10px]">
                            <Clock className="w-3 h-3" />
                            {new Date(note.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-slate-200 text-sm">{note.note_text}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL ADD AUCTION MODAL */}
      <AddClaimModal
        isOpen={isAddClaimOpen}
        onClose={() => setIsAddClaimOpen(false)}
        companyId={profile?.company_id || companyId}
        currentUserId={profile?.id || ''}
        canManageLeads={canManageLeads}
        teamMembers={teamMembers}
        onClaimCreated={(newClaim) => {
          const isAgentView = (profile?.role || '').trim().toLowerCase() === 'agent';
          setClaims((prev) => sortClaimsForRole([newClaim, ...prev], isAgentView));
        }}
      />

      {/* CALL MODAL */}
      {isCallModalOpen && selectedClaim && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">
                  {callContactName
                    ? `${callContactName}${callContactRole ? ` (${callContactRole} of ${selectedClaim.o1_fname} ${selectedClaim.o1_lname})` : ''}`
                    : `${selectedClaim.o1_fname} ${selectedClaim.o1_lname}`}
                </h2>
                <p className="text-sm text-slate-400 mt-0.5">{callPhone}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {selectedClaim.prop_address} • {selectedClaim.county}
                </p>
              </div>
              <button onClick={closeCallModal} className="text-slate-400 hover:text-white p-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={`text-2xl font-mono font-bold ${callStatus === 'In Call' ? 'text-emerald-400' : 'text-slate-300'}`}>
                  {formatTime(callSeconds)}
                </div>
                <div className="text-sm">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    callStatus === 'In Call' ? 'bg-emerald-900/40 text-emerald-400' :
                    callStatus === 'Connecting' ? 'bg-amber-900/40 text-amber-400' :
                    'bg-slate-800 text-slate-400'
                  }`}>
                    {callStatus}
                  </span>
                </div>
              </div>

              <div className="flex gap-2">
                {callStatus === 'Idle' || callStatus === 'Ended' ? (
                  <button
                    onClick={startCall}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold px-5 py-2.5 rounded-xl text-sm"
                  >
                    <PhoneCall className="w-4 h-4" />
                    Start Call
                  </button>
                ) : (
                  <button
                    onClick={endCall}
                    className="flex items-center gap-2 bg-rose-600 hover:bg-rose-500 text-white font-semibold px-5 py-2.5 rounded-xl text-sm"
                  >
                    End Call
                  </button>
                )}
              </div>
            </div>

            <div className="p-5 border-b border-slate-800">
              <label className="text-xs font-semibold text-slate-400 mb-2 block">Call Script</label>
              <textarea
                value={callScript}
                onChange={(e) => setCallScript(e.target.value)}
                rows={25}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <div className="p-5">
              <label className="text-xs font-semibold text-slate-400 mb-2 block">Call Notes</label>
              <textarea
                value={callNote}
                onChange={(e) => setCallNote(e.target.value)}
                placeholder="Type notes during or after the call..."
                rows={3}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
              />
              <p className="text-xs text-slate-500 mt-2">
                Notes will be automatically saved when you close this window.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* EMAIL MODAL */}
      {isEmailModalOpen && selectedClaim && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Send Email – {emailType === 'owner' ? 'Owner' : 'Relative / Associate'}
                </h2>
                <p className="text-sm text-slate-400 mt-0.5">{emailTo}</p>
                {emailRecipientName && (
                  <p className="text-xs text-slate-500 mt-1">{emailRecipientName}</p>
                )}
              </div>
              <button onClick={() => setIsEmailModalOpen(false)} className="text-slate-400 hover:text-white p-2">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-400 mb-1.5 block">Subject</label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-400 mb-1.5 block">Email Body</label>
                <textarea
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  rows={16}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  onClick={() => setIsEmailModalOpen(false)}
                  className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold rounded-xl"
                >
                  Cancel
                </button>
                <button
                  onClick={sendEmail}
                  disabled={isSendingEmail}
                  className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl"
                >
                  <Send className="w-4 h-4" />
                  {isSendingEmail ? 'Sending...' : 'Send Email'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION */}
      {isDeleteConfirmOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6">
            <div className="flex items-center gap-3 mb-4">
              <div className="bg-rose-500/15 p-3 rounded-xl text-rose-400">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Delete Claim{idsToDelete.length > 1 ? 's' : ''}</h3>
                <p className="text-sm text-slate-400">
                  {idsToDelete.length === 1
                    ? 'This claim will be permanently deleted.'
                    : `${idsToDelete.length} claims will be permanently deleted.`}
                </p>
              </div>
            </div>
            <p className="text-sm text-slate-300 mb-6">
              This action cannot be undone. Are you sure you want to continue?
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setIsDeleteConfirmOpen(false);
                  setIdsToDelete([]);
                }}
                disabled={isDeleting}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold rounded-xl transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold rounded-xl transition"
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BULK ASSIGN MODAL */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6">
            <h3 className="text-lg font-bold text-white mb-1">
              Assign {selectedIds.length} Claim{selectedIds.length > 1 ? 's' : ''}
            </h3>
            <p className="text-sm text-slate-400 mb-5">
              Choose an agent to assign the selected claims to.
            </p>

            <div className="mb-6">
              <label className="text-xs text-slate-400 block mb-1.5">Assign to</label>
              <select
                value={assignAgentId}
                onChange={(e) => setAssignAgentId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">Select agent...</option>
                <option value="unassigned">Unassigned</option>
                {teamMembers
                  .filter((m) => ['agent', 'manager'].includes((m.role || '').trim().toLowerCase()))
                  .map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.full_name || 'Unnamed'} ({member.role})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex justify-end gap-3">
              <button
                onClick={() => {
                  setIsAssignModalOpen(false);
                  setAssignAgentId('');
                }}
                disabled={isBulkAssigning}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleBulkAssign}
                disabled={isBulkAssigning || !assignAgentId}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl"
              >
                {isBulkAssigning ? 'Assigning...' : 'Assign Claims'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isStrictAdmin && (
        <WalletModal
          isOpen={isWalletOpen}
          onClose={() => setIsWalletOpen(false)}
          companyId={companyId}
          currentBalance={walletBalance}
          onBalanceUpdate={(newBalance) => setWalletBalance(newBalance)}
        />
      )}

      {companyId && profile?.id && (
        <TeamChatDrawer
          isOpen={isChatOpen}
          onClose={() => setIsChatOpen(false)}
          companyId={companyId}
          currentUserId={profile.id}
          currentUserName={profile.full_name || 'Team Member'}
          currentUserRole={profile.role || 'agent'}
          onUnreadChange={(inc) =>
            setUnreadChatCount((prev) => (inc === 0 ? 0 : prev + inc))
          }
        />
      )}

      {isSignOutModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-sm p-6">
            <h3 className="text-lg font-bold text-white mb-2">Sign Out</h3>
            <p className="text-sm text-slate-400 mb-6">Are you sure you want to sign out of Tessa CRM?</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setIsSignOutModalOpen(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={() => supabase.auth.signOut().then(() => router.push('/login'))}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-xl"
              >
                Yes, Sign Out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SidebarItem({
  icon, label, active = false, open, onClick, danger = false, badge = 0
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  open: boolean;
  onClick: () => void;
  danger?: boolean;
  badge?: number;
}) {
  return (
    <button
      onClick={onClick}
      title={!open ? label : undefined}
      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
        active
          ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/30'
          : danger
          ? 'text-rose-400 hover:bg-rose-500/10'
          : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
      }`}
    >
      <span className="flex items-center gap-3 min-w-0">
        <span className="shrink-0 relative">
          {icon}
          {!open && badge > 0 && (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400" />
          )}
        </span>
        {open && <span className="truncate">{label}</span>}
      </span>
      {open && badge > 0 && (
        <span className="bg-amber-500 text-slate-950 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
          {badge}
        </span>
      )}
    </button>
  );
}

function StatCard({
  icon, label, value, color
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  color: 'indigo' | 'emerald' | 'amber';
}) {
  const colors = {
    indigo: 'bg-indigo-900/40 text-indigo-400 border-indigo-500/20',
    emerald: 'bg-emerald-900/40 text-emerald-400 border-emerald-500/20',
    amber: 'bg-amber-900/40 text-amber-400 border-amber-500/20'
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex items-center gap-4">
      <div className={`p-3 rounded-xl border ${colors[color]}`}>{icon}</div>
      <div>
        <p className="text-sm text-slate-400 font-medium">{label}</p>
        <p className="text-xl font-bold text-white truncate">{value}</p>
      </div>
    </div>
  );
}