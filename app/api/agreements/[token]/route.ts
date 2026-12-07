import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function GET(
  _req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: agreement, error } = await supabaseAdmin
      .from('agreements')
      .select(
        'id, title, recipient_name, recipient_email, file_url, file_name, status, signature_data, signer_typed_name, signed_at, created_at, companies (company_name)'
      )
      .eq('signing_token', token)
      .single();

    if (error || !agreement) {
      return NextResponse.json(
        { error: 'Agreement link is invalid or has expired.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ agreement });
  } catch (err) {
    console.error('Fetch agreement error:', err);
    return NextResponse.json({ error: 'Unable to load agreement.' }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const body = await req.json();
    const { signatureData, signerTypedName } = body;

    if (!signatureData || !signerTypedName?.trim()) {
      return NextResponse.json(
        { error: 'Please provide your full legal name and signature.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('agreements')
      .select('id, status')
      .eq('signing_token', token)
      .single();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Agreement not found.' }, { status: 404 });
    }

    if (existing.status === 'signed') {
      return NextResponse.json(
        { error: 'This document has already been signed.' },
        { status: 400 }
      );
    }

    const forwardedFor = req.headers.get('x-forwarded-for') || '';
    const signerIp = forwardedFor.split(',')[0]?.trim() || 'Unknown';
    const signerUserAgent = req.headers.get('user-agent') || 'Unknown';
    const signedAt = new Date().toISOString();

    const { error: updateErr } = await supabaseAdmin
      .from('agreements')
      .update({
        status: 'signed',
        signature_data: signatureData,
        signer_typed_name: signerTypedName.trim(),
        signer_ip: signerIp,
        signer_user_agent: signerUserAgent,
        signed_at: signedAt,
      })
      .eq('id', existing.id);

    if (updateErr) {
      console.error('Agreement sign update error:', updateErr);
      return NextResponse.json({ error: 'Failed to record signature.' }, { status: 500 });
    }

    return NextResponse.json({ success: true, signedAt });
  } catch (err) {
    console.error('Sign agreement error:', err);
    return NextResponse.json({ error: 'Signing failed.' }, { status: 500 });
  }
}