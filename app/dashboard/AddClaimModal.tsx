'use client';

import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import {
  X,
  Plus,
  Trash2,
  User,
  UserPlus,
  MapPin,
  CircleDollarSign,
  Save,
} from 'lucide-react';

type ExtraContactDraft = {
  id: string;
  role: 'Relative' | 'Associate';
  fname: string;
  lname: string;
  phones: string[];
  emails: string[];
};

type AddClaimModalProps = {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  currentUserId: string;
  canManageLeads: boolean;
  teamMembers: any[];
  onClaimCreated: (newClaim: any) => void;
};

const DEAL_TYPES = ['Tax Deed', 'Foreclosure', 'Mortgage Surplus', 'Other'];
const STATUS_LIST = [
  'New Lead',
  'Contacted',
  'In Negotiation',
  'Under Contract',
  'Closed Won',
  'Closed Lost',
];

export default function AddClaimModal({
  isOpen,
  onClose,
  companyId,
  currentUserId,
  canManageLeads,
  teamMembers,
  onClaimCreated,
}: AddClaimModalProps) {
  // Auction & Property Fields
  const [dealType, setDealType] = useState('Tax Deed');
  const [county, setCounty] = useState('');
  const [caseNumber, setCaseNumber] = useState('');
  const [auctionDate, setAuctionDate] = useState('');
  const [excessFunds, setExcessFunds] = useState('');
  const [propAddress, setPropAddress] = useState('');
  const [propCity, setPropCity] = useState('');
  const [propState, setPropState] = useState('');
  const [propZip, setPropZip] = useState('');
  const [leadStatus, setLeadStatus] = useState('New Lead');
  const [assignedTo, setAssignedTo] = useState(canManageLeads ? 'unassigned' : currentUserId);

  // Owner 1
  const [o1Fname, setO1Fname] = useState('');
  const [o1Lname, setO1Lname] = useState('');
  const [o1Phones, setO1Phones] = useState<string[]>(['']);
  const [o1Emails, setO1Emails] = useState<string[]>(['']);

  // Owner 2 (Optional)
  const [showOwner2, setShowOwner2] = useState(false);
  const [o2Fname, setO2Fname] = useState('');
  const [o2Lname, setO2Lname] = useState('');
  const [o2Phones, setO2Phones] = useState<string[]>(['']);
  const [o2Emails, setO2Emails] = useState<string[]>(['']);

  // Dynamic Relatives & Associates
  const [extraContacts, setExtraContacts] = useState<ExtraContactDraft[]>([]);

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const updateListItem = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    idx: number,
    value: string
  ) => {
    const next = [...list];
    next[idx] = value;
    setter(next);
  };

  const removeListItem = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    idx: number
  ) => {
    if (list.length <= 1) {
      setter(['']);
      return;
    }
    setter(list.filter((_, i) => i !== idx));
  };

  const addExtraContact = (role: 'Relative' | 'Associate') => {
    setExtraContacts((prev) => [
      ...prev,
      {
        id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role,
        fname: '',
        lname: '',
        phones: [''],
        emails: [''],
      },
    ]);
  };

  const removeExtraContact = (id: string) => {
    setExtraContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const updateExtraContactField = (
    id: string,
    field: 'fname' | 'lname',
    value: string
  ) => {
    setExtraContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: value } : c))
    );
  };

  const updateExtraContactList = (
    id: string,
    listKey: 'phones' | 'emails',
    idx: number,
    value: string
  ) => {
    setExtraContacts((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const next = [...c[listKey]];
        next[idx] = value;
        return { ...c, [listKey]: next };
      })
    );
  };

  const addExtraContactListItem = (id: string, listKey: 'phones' | 'emails') => {
    setExtraContacts((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [listKey]: [...c[listKey], ''] } : c))
    );
  };

  const removeExtraContactListItem = (
    id: string,
    listKey: 'phones' | 'emails',
    idx: number
  ) => {
    setExtraContacts((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (c[listKey].length <= 1) return { ...c, [listKey]: [''] };
        return { ...c, [listKey]: c[listKey].filter((_, i) => i !== idx) };
      })
    );
  };

  const cleanJoin = (items: string[]) =>
    items
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');

  const resetForm = () => {
    setDealType('Tax Deed');
    setCounty('');
    setCaseNumber('');
    setAuctionDate('');
    setExcessFunds('');
    setPropAddress('');
    setPropCity('');
    setPropState('');
    setPropZip('');
    setLeadStatus('New Lead');
    setAssignedTo(canManageLeads ? 'unassigned' : currentUserId);
    setO1Fname('');
    setO1Lname('');
    setO1Phones(['']);
    setO1Emails(['']);
    setShowOwner2(false);
    setO2Fname('');
    setO2Lname('');
    setO2Phones(['']);
    setO2Emails(['']);
    setExtraContacts([]);
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!o1Fname.trim() && !o1Lname.trim() && !propAddress.trim()) {
      setErrorMsg('Please enter at least Owner 1 name or the Property Address.');
      return;
    }

    setIsSaving(true);
    try {
      const parsedSurplus = excessFunds.trim()
        ? Number(excessFunds.replace(/[^0-9.-]/g, ''))
        : null;

      const resolvedAssignedTo = canManageLeads
        ? assignedTo === 'unassigned'
          ? null
          : assignedTo
        : currentUserId;

      const customFields: Record<string, any> = {};
      if (dealType.trim()) {
        customFields.deal_type = dealType.trim();
      }
      if (resolvedAssignedTo) {
        customFields._assigned_at = new Date().toISOString();
      }

      const payload: Record<string, any> = {
        company_id: companyId,
        assigned_to: resolvedAssignedTo,
        lead_status: leadStatus || 'New Lead',
        county: county.trim() || null,
        case_number: caseNumber.trim() || null,
        auction_date: auctionDate || null,
        excess_funds: parsedSurplus !== null && !Number.isNaN(parsedSurplus) ? parsedSurplus : null,
        prop_address: propAddress.trim() || null,
        prop_city: propCity.trim() || null,
        prop_state: propState.trim() || null,
        prop_zip: propZip.trim() || null,
        o1_fname: o1Fname.trim() || null,
        o1_lname: o1Lname.trim() || null,
        o1_phones: cleanJoin(o1Phones) || null,
        o1_emails: cleanJoin(o1Emails) || null,
        o2_fname: showOwner2 ? o2Fname.trim() || null : null,
        o2_lname: showOwner2 ? o2Lname.trim() || null : null,
        o2_phones: showOwner2 ? cleanJoin(o2Phones) || null : null,
        o2_emails: showOwner2 ? cleanJoin(o2Emails) || null : null,
      };

      // Map Relatives 1..5 to native r1_*..r5_* columns, and Relative 6+ / Associates to custom_fields
      let relCounter = 0;
      let assocCounter = 0;

      for (const contact of extraContacts) {
        const joinedPhones = cleanJoin(contact.phones);
        const joinedEmails = cleanJoin(contact.emails);
        const hasAnyData =
          contact.fname.trim() || contact.lname.trim() || joinedPhones || joinedEmails;
        if (!hasAnyData) continue;

        if (contact.role === 'Relative') {
          relCounter += 1;
          if (relCounter <= 5) {
            payload[`r${relCounter}_fname`] = contact.fname.trim() || null;
            payload[`r${relCounter}_lname`] = contact.lname.trim() || null;
            payload[`r${relCounter}_phones`] = joinedPhones || null;
            payload[`r${relCounter}_emails`] = joinedEmails || null;
          } else {
            if (contact.fname.trim()) customFields[`Relative ${relCounter} First Name`] = contact.fname.trim();
            if (contact.lname.trim()) customFields[`Relative ${relCounter} Last Name`] = contact.lname.trim();
            if (joinedPhones) customFields[`Relative ${relCounter} Phones`] = joinedPhones;
            if (joinedEmails) customFields[`Relative ${relCounter} Emails`] = joinedEmails;
          }
        } else {
          assocCounter += 1;
          if (contact.fname.trim()) customFields[`Associate ${assocCounter} First Name`] = contact.fname.trim();
          if (contact.lname.trim()) customFields[`Associate ${assocCounter} Last Name`] = contact.lname.trim();
          if (joinedPhones) customFields[`Associate ${assocCounter} Phones`] = joinedPhones;
          if (joinedEmails) customFields[`Associate ${assocCounter} Emails`] = joinedEmails;
        }
      }

      payload.custom_fields = customFields;

      const { data, error } = await supabase
        .from('claims')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      onClaimCreated(data);
      resetForm();
      onClose();
    } catch (err: any) {
      console.error('Failed to add auction claim:', err);
      setErrorMsg(err?.message || 'Failed to save auction record.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-slate-900 border-2 border-slate-700 w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <CircleDollarSign className="w-5 h-5 text-emerald-400" />
              Add Auction / Claim Manually
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter property auction details, surplus amount, owners, and relatives/associates
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-2 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {errorMsg && (
            <div className="bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-medium px-4 py-3 rounded-xl">
              {errorMsg}
            </div>
          )}

          {/* SECTION 1: AUCTION & PROPERTY DETAILS */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-indigo-400 flex items-center gap-2">
              <MapPin className="w-4 h-4" /> Auction & Property Information
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Deal / Surplus Type</label>
                <select
                  value={dealType}
                  onChange={(e) => setDealType(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                >
                  {DEAL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">County</label>
                <input
                  type="text"
                  placeholder="e.g. Fulton County"
                  value={county}
                  onChange={(e) => setCounty(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Case / Parcel #</label>
                <input
                  type="text"
                  placeholder="e.g. 2026-CV-01482"
                  value={caseNumber}
                  onChange={(e) => setCaseNumber(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Excess / Surplus Funds ($)</label>
                <input
                  type="text"
                  placeholder="e.g. 42500.00"
                  value={excessFunds}
                  onChange={(e) => setExcessFunds(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-emerald-300 font-semibold focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-2">
                <label className="text-xs text-slate-400 block mb-1">Property Street Address</label>
                <input
                  type="text"
                  placeholder="123 Oak Ridge Dr"
                  value={propAddress}
                  onChange={(e) => setPropAddress(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">City</label>
                <input
                  type="text"
                  placeholder="Atlanta"
                  value={propCity}
                  onChange={(e) => setPropCity(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">State</label>
                <input
                  type="text"
                  placeholder="GA"
                  value={propState}
                  onChange={(e) => setPropState(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">ZIP Code</label>
                <input
                  type="text"
                  placeholder="30301"
                  value={propZip}
                  onChange={(e) => setPropZip(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Auction Date</label>
                <input
                  type="date"
                  value={auctionDate}
                  onChange={(e) => setAuctionDate(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-xs text-slate-400 block mb-1">Initial Lead Status</label>
                <select
                  value={leadStatus}
                  onChange={(e) => setLeadStatus(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                >
                  {STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {canManageLeads && (
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Assign To</label>
                  <select
                    value={assignedTo}
                    onChange={(e) => setAssignedTo(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="unassigned">— Unassigned —</option>
                    {teamMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name || 'Unnamed'} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 2: PRIMARY OWNER & OPTIONAL OWNER 2 */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-indigo-400 flex items-center gap-2">
                <User className="w-4 h-4" /> Owner 1 (Primary Claimant)
              </h3>
              {!showOwner2 && (
                <button
                  type="button"
                  onClick={() => setShowOwner2(true)}
                  className="text-xs font-semibold text-indigo-300 hover:text-white bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Co-Owner (Owner 2)
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs text-slate-400 block mb-1">First Name</label>
                <input
                  type="text"
                  placeholder="First name"
                  value={o1Fname}
                  onChange={(e) => setO1Fname(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Last Name</label>
                <input
                  type="text"
                  placeholder="Last name"
                  value={o1Lname}
                  onChange={(e) => setO1Lname(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Owner 1 Phones */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-slate-400">Phone Numbers</label>
                  <button
                    type="button"
                    onClick={() => setO1Phones((prev) => [...prev, ''])}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Phone
                  </button>
                </div>
                {o1Phones.map((ph, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="(555) 123-4567"
                      value={ph}
                      onChange={(e) => updateListItem(o1Phones, setO1Phones, idx, e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                    />
                    {o1Phones.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeListItem(o1Phones, setO1Phones, idx)}
                        className="p-2 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Owner 1 Emails */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs text-slate-400">Email Addresses</label>
                  <button
                    type="button"
                    onClick={() => setO1Emails((prev) => [...prev, ''])}
                    className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Email
                  </button>
                </div>
                {o1Emails.map((em, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="email"
                      placeholder="owner@example.com"
                      value={em}
                      onChange={(e) => updateListItem(o1Emails, setO1Emails, idx, e.target.value)}
                      className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                    />
                    {o1Emails.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeListItem(o1Emails, setO1Emails, idx)}
                        className="p-2 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Optional Owner 2 */}
            {showOwner2 && (
              <div className="pt-4 mt-4 border-t border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" /> Owner 2 (Co-Owner)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowOwner2(false)}
                    className="text-xs text-rose-400 hover:text-rose-300"
                  >
                    Remove Owner 2
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    type="text"
                    placeholder="First name"
                    value={o2Fname}
                    onChange={(e) => setO2Fname(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                  <input
                    type="text"
                    placeholder="Last name"
                    value={o2Lname}
                    onChange={(e) => setO2Lname(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-400">Owner 2 Phones</label>
                      <button
                        type="button"
                        onClick={() => setO2Phones((prev) => [...prev, ''])}
                        className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Phone
                      </button>
                    </div>
                    {o2Phones.map((ph, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="(555) 123-4567"
                          value={ph}
                          onChange={(e) => updateListItem(o2Phones, setO2Phones, idx, e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500"
                        />
                        {o2Phones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeListItem(o2Phones, setO2Phones, idx)}
                            className="p-2 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs text-slate-400">Owner 2 Emails</label>
                      <button
                        type="button"
                        onClick={() => setO2Emails((prev) => [...prev, ''])}
                        className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Email
                      </button>
                    </div>
                    {o2Emails.map((em, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="email"
                          placeholder="coowner@example.com"
                          value={em}
                          onChange={(e) => updateListItem(o2Emails, setO2Emails, idx, e.target.value)}
                          className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                        />
                        {o2Emails.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeListItem(o2Emails, setO2Emails, idx)}
                            className="p-2 text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 3: RELATIVES & ASSOCIATES */}
          <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-indigo-400 flex items-center gap-2">
                  <UserPlus className="w-4 h-4" /> Relatives & Associates
                </h3>
                <p className="text-xs text-slate-500">
                  Add family members, heirs, or known associates with their phone numbers and emails
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => addExtraContact('Relative')}
                  className="text-xs font-semibold text-emerald-300 hover:text-white bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Relative
                </button>
                <button
                  type="button"
                  onClick={() => addExtraContact('Associate')}
                  className="text-xs font-semibold text-amber-300 hover:text-white bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/30 px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Associate
                </button>
              </div>
            </div>

            {extraContacts.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No relatives or associates added yet. Click &ldquo;Add Relative&rdquo; or &ldquo;Add Associate&rdquo; above if you have skip-traced contacts.
              </p>
            ) : (
              <div className="space-y-4">
                {extraContacts.map((person, index) => (
                  <div
                    key={person.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                          person.role === 'Relative'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {person.role} #{index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeExtraContact(person.id)}
                        className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        placeholder="First name"
                        value={person.fname}
                        onChange={(e) => updateExtraContactField(person.id, 'fname', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                      />
                      <input
                        type="text"
                        placeholder="Last name"
                        value={person.lname}
                        onChange={(e) => updateExtraContactField(person.id, 'lname', e.target.value)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-slate-400">Phones</label>
                          <button
                            type="button"
                            onClick={() => addExtraContactListItem(person.id, 'phones')}
                            className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> Add Phone
                          </button>
                        </div>
                        {person.phones.map((ph, pIdx) => (
                          <div key={pIdx} className="flex items-center gap-2">
                            <input
                              type="text"
                              placeholder="(555) 987-6543"
                              value={ph}
                              onChange={(e) =>
                                updateExtraContactList(person.id, 'phones', pIdx, e.target.value)
                              }
                              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                            />
                            {person.phones.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeExtraContactListItem(person.id, 'phones', pIdx)}
                                className="p-1.5 text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-slate-400">Emails</label>
                          <button
                            type="button"
                            onClick={() => addExtraContactListItem(person.id, 'emails')}
                            className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> Add Email
                          </button>
                        </div>
                        {person.emails.map((em, eIdx) => (
                          <div key={eIdx} className="flex items-center gap-2">
                            <input
                              type="email"
                              placeholder="relative@example.com"
                              value={em}
                              onChange={(e) =>
                                updateExtraContactList(person.id, 'emails', eIdx, e.target.value)
                              }
                              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-indigo-500"
                            />
                            {person.emails.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeExtraContactListItem(person.id, 'emails', eIdx)}
                                className="p-1.5 text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Buttons */}
          <div className="flex justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-semibold rounded-xl transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition"
            >
              <Save className="w-4 h-4" />
              {isSaving ? 'Saving Auction...' : 'Save Auction Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}