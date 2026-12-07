'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import {
  ShieldCheck, CheckCircle2, FileText, RotateCcw, PenTool, ExternalLink, Loader2
} from 'lucide-react';

export default function PublicSignPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token;

  const [agreement, setAgreement] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typedName, setTypedName] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signedSuccess, setSignedSuccess] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/agreements/${token}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.error) {
          setError(data.error);
        } else {
          setAgreement(data.agreement);
          setTypedName(data.agreement.recipient_name || '');
          if (data.agreement.status === 'signed') {
            setSignedSuccess(true);
          }
        }
      })
      .catch(() => setError('Unable to load document.'))
      .finally(() => setLoading(false));
  }, [token]);

  // Initialize signature pad canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
  }, [agreement, signedSuccess]);

  const getCoordinates = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    if ('touches' in e) {
      const touch = e.touches[0];
      return {
        x: (touch.clientX - rect.left) * scaleX,
        y: (touch.clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
    isDrawingRef.current = true;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoordinates(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawingRef.current) return;
    if ('touches' in e) e.preventDefault();
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoordinates(e);
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawn(true);
  };

  const stopDrawing = () => {
    isDrawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleSubmitSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasDrawn) {
      alert('Please draw your signature inside the signature box.');
      return;
    }
    if (!typedName.trim()) {
      alert('Please enter your full legal name.');
      return;
    }
    if (!agreedTerms) {
      alert('Please check the consent box to sign electronically.');
      return;
    }

    setSubmitting(true);
    try {
      const signatureData = canvasRef.current?.toDataURL('image/png');
      const res = await fetch(`/api/agreements/${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signatureData,
          signerTypedName: typedName.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit signature.');

      setSignedSuccess(true);
      setAgreement((prev: any) => ({
        ...prev,
        status: 'signed',
        signature_data: signatureData,
        signer_typed_name: typedName.trim(),
        signed_at: data.signedAt,
      }));
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-300 gap-2">
        <Loader2 className="w-5 h-5 animate-spin" /> Loading document...
      </div>
    );
  }

  if (error || !agreement) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 max-w-md text-center text-white">
          <h1 className="text-lg font-bold mb-2">Document Unavailable</h1>
          <p className="text-sm text-slate-400">{error || 'This signing link is invalid.'}</p>
        </div>
      </div>
    );
  }

  const companyTitle = agreement.companies?.company_name || 'Document Portal';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Header */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs text-indigo-400 font-semibold uppercase tracking-wider">
                {companyTitle}
              </p>
              <h1 className="text-lg font-bold text-white">{agreement.title}</h1>
            </div>
          </div>

          <a
            href={agreement.file_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 rounded-xl transition"
          >
            <ExternalLink className="w-4 h-4" /> Open Full PDF
          </a>
        </div>

        {/* Embedded PDF Viewer */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-800 flex items-center gap-2 text-xs text-slate-400">
            <FileText className="w-4 h-4 text-indigo-400" />
            <span>{agreement.file_name}</span>
          </div>
          <iframe
            src={agreement.file_url}
            title={agreement.title}
            className="w-full h-[520px] bg-white"
          />
        </div>

        {/* Signature Section or Completed Certificate */}
        {signedSuccess ? (
          <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-white">Document Electronically Signed</h2>
                <p className="text-xs text-slate-300">
                  Signed by <span className="font-semibold">{agreement.signer_typed_name}</span> on{' '}
                  {agreement.signed_at ? new Date(agreement.signed_at).toLocaleString() : 'Today'}
                </p>
              </div>
            </div>
            {agreement.signature_data && (
              <div className="bg-white rounded-xl p-4 inline-block">
                <img
                  src={agreement.signature_data}
                  alt="Captured Signature"
                  className="max-h-24"
                />
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={handleSubmitSignature}
            className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5"
          >
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <PenTool className="w-4 h-4 text-indigo-400" />
              Complete Electronic Signature
            </h2>

            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1.5">
                Full Legal Name
              </label>
              <input
                type="text"
                required
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Enter your full legal name"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-400">
                  Draw Your Signature Below (Mouse or Finger)
                </label>
                <button
                  type="button"
                  onClick={clearSignature}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Clear
                </button>
              </div>
              <div className="bg-white rounded-xl border-2 border-dashed border-slate-400 overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={700}
                  height={180}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  className="w-full h-44 touch-none cursor-crosshair block"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={agreedTerms}
                onChange={(e) => setAgreedTerms(e.target.checked)}
                className="mt-0.5 rounded border-slate-600 bg-slate-950 text-indigo-600"
              />
              <span>
                I agree to be legally bound by this document and consent to using an electronic
                signature in accordance with the U.S. ESIGN Act.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm rounded-xl transition"
            >
              {submitting ? 'Submitting Signature...' : 'Adopt & Sign Document'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}