'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '../../../lib/supabase';
import {
  ArrowLeft, Upload, PenTool, Copy, Check, Mail, ExternalLink,
  CheckCircle2, Clock, FileText, Loader2, Eye, X
} from 'lucide-react';

function AgreementsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [profile, setProfile] = useState<any>(null);
  const [companyName, setCompanyName] = useState('');
  const [agreements, setAgreements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Upload & Create Form
  const [title, setTitle] = useState('');
  const [recipientName, setRecipientName] = useState(searchParams.get('recipientName') || '');
  const [recipientEmail, setRecipientEmail] = useState(searchParams.get('recipientEmail') || '');
  const [claimId] = useState(searchParams.get('claimId') || null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [emailingId, setEmailingId] = useState<string | null>(null);
  const [viewingCertificate, setViewingCertificate] = useState<any>(null);

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return router.push('/login');

      const { data: prof } = await supabase
        .from('profiles')
        .select('id, full_name, role, company_id, companies (company_name)')
        .eq('id', session.user.id)
        .single();

      if (prof) {
        setProfile(prof);
        // @ts-ignore
        setCompanyName(prof.companies?.company_name || 'Workspace');
        await fetchAgreements(prof.company_id);
      }
      setLoading(false);
    };
    init();
  }, [router]);

  const fetchAgreements = async (compId: string) => {
    const { data } = await supabase
      .from('agreements')
      .select('*')
      .eq('company_id', compId)
      .order('created_at', { ascending: false });

    if (data) setAgreements(data);
  };

  const getSigningUrl = (token: string) => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://tessa-crm-one.vercel.app';
    return `${origin}/sign/${token}`;
  };

  const handleCreateAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile || !title.trim() || !recipientName.trim() || !profile?.company_id) {
      alert('Please enter a title, signer name, and upload your PDF document.');
      return;
    }

    setCreating(true);
    try {
      const safeFileName = pdfFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${profile.company_id}/${Date.now()}_${safeFileName}`;

      const { error: uploadError } = await supabase.storage
        .from('agreements')
        .upload(storagePath, pdfFile, { contentType: pdfFile.type || 'application/pdf' });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage
        .from('agreements')
        .getPublicUrl(storagePath);

      const signingToken =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().replace(/-/g, '')
          : `${Date.now()}${Math.random().toString(36).slice(2)}`;

      const { data: created, error: insertError } = await supabase
        .from('agreements')
        .insert({
          company_id: profile.company_id,
          claim_id: claimId || null,
          created_by: profile.id,
          title: title.trim(),
          recipient_name: recipientName.trim(),
          recipient_email: recipientEmail.trim() || null,
          file_url: publicUrlData.publicUrl,
          file_name: pdfFile.name,
          signing_token: signingToken,
          status: 'pending',
        })
        .select()
        .single();

      if (insertError) throw insertError;

      setAgreements((prev) => [created, ...prev]);
      setTitle('');
      setRecipientName('');
      setRecipientEmail('');
      setPdfFile(null);
    } catch (err: any) {
      alert('Failed to prepare agreement: ' + err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = (id: string, token: string) => {
    navigator.clipboard.writeText(getSigningUrl(token));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleEmailSigningLink = async (item: any) => {
    if (!item.recipient_email) {
      alert('No email address was entered for this recipient. Copy the signing link instead.');
      return;
    }

    setEmailingId(item.id);
    try {
      const link = getSigningUrl(item.signing_token);
      const res = await fetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: item.recipient_email,
          subject: `${companyName}: Please Review & Sign "${item.title}"`,
          html: `Hello ${item.recipient_name},\n\n${companyName} has prepared "${item.title}" for your review and electronic signature.\n\nPlease open the secure link below to review the document and sign electronically:\n${link}\n\nThank you,\n${companyName}`,
          companyId: profile.company_id,
          claimId: item.claim_id || undefined,
          emailType: 'owner',
          recipientName: item.recipient_name,
          sentBy: profile.id,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Email failed');
      alert(`Signing link emailed to ${item.recipient_email}!`);
    } catch (err: any) {
      alert('Failed to send email: ' + err.message);
    } finally {
      setEmailingId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        Loading Agreements...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/dashboard')}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-slate-300"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-bold text-white flex items-center gap-2">
                <PenTool className="w-5 h-5 text-indigo-400" />
                Agreements & E-Signature
              </h1>
              <p className="text-xs text-slate-400">
                Upload your custom agreement documents and send secure e-signature links
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Upload & Send Form */}
          <form
            onSubmit={handleCreateAgreement}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <h2 className="text-base font-bold text-white">Prepare Document for Signing</h2>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Document Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. Recovery Service Agreement"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Recipient / Signer Name *</label>
              <input
                type="text"
                required
                placeholder="Claimant full name"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Recipient Email (Optional)</label>
              <input
                type="email"
                placeholder="claimant@email.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1.5">
                Upload Your Agreement Document (PDF) *
              </label>
              <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-indigo-500 rounded-xl p-4 cursor-pointer bg-slate-950 transition">
                <Upload className="w-6 h-6 text-indigo-400 mb-1.5" />
                <span className="text-xs font-medium text-slate-300 text-center">
                  {pdfFile ? pdfFile.name : 'Click to select PDF agreement'}
                </span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-sm rounded-xl flex items-center justify-center gap-2 transition"
            >
              {creating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Uploading...
                </>
              ) : (
                <>
                  <PenTool className="w-4 h-4" /> Generate Signing Link
                </>
              )}
            </button>
          </form>

          {/* Agreements List */}
          <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-bold text-white">Workspace Agreements</h2>

            {agreements.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-sm">
                No agreements uploaded yet. Upload your first PDF agreement on the left to generate a client signing link.
              </div>
            ) : (
              <div className="space-y-3">
                {agreements.map((item) => (
                  <div
                    key={item.id}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white text-sm">{item.title}</span>
                        {item.status === 'signed' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" /> Signed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Signer: <span className="text-slate-200">{item.recipient_name}</span>
                        {item.recipient_email ? ` (${item.recipient_email})` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                        <FileText className="w-3 h-3" /> {item.file_name} •{' '}
                        {new Date(item.created_at).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => handleCopyLink(item.id, item.signing_token)}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 rounded-lg flex items-center gap-1.5"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copy Link
                          </>
                        )}
                      </button>

                      {item.recipient_email && item.status !== 'signed' && (
                        <button
                          onClick={() => handleEmailSigningLink(item)}
                          disabled={emailingId === item.id}
                          className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600/35 text-indigo-300 border border-indigo-500/30 text-xs font-semibold rounded-lg flex items-center gap-1.5"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          {emailingId === item.id ? 'Sending...' : 'Email Link'}
                        </button>
                      )}

                      {item.status === 'signed' ? (
                        <button
                          onClick={() => setViewingCertificate(item)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" /> View Signed Record
                        </button>
                      ) : (
                        <a
                          href={`/sign/${item.signing_token}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Preview
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Signed Audit Certificate Modal */}
      {viewingCertificate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-base font-bold text-white">Signed Agreement & Audit Trail</h3>
              <button
                onClick={() => setViewingCertificate(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-xs text-slate-300 bg-slate-950 p-4 rounded-xl border border-slate-800">
              <p><span className="text-slate-400">Document:</span> {viewingCertificate.title}</p>
              <p><span className="text-slate-400">Signed By:</span> {viewingCertificate.signer_typed_name}</p>
              <p><span className="text-slate-400">Signed At:</span> {new Date(viewingCertificate.signed_at).toLocaleString()}</p>
              <p><span className="text-slate-400">Signer IP:</span> {viewingCertificate.signer_ip}</p>
            </div>

            {viewingCertificate.signature_data && (
              <div className="bg-white rounded-xl p-4 flex justify-center">
                <img
                  src={viewingCertificate.signature_data}
                  alt="Signature"
                  className="max-h-28"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <a
                href={viewingCertificate.file_url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-xl"
              >
                Open Original PDF
              </a>
              <button
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl"
              >
                Print / Save Certificate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgreementsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950 p-6 text-slate-400">Loading...</div>}>
      <AgreementsContent />
    </Suspense>
  );
}