import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createClient } from '@supabase/supabase-js';

const resend = new Resend(process.env.RESEND_API_KEY);

console.log('SERVICE ROLE KEY exists?', !!process.env.SUPABASE_SERVICE_ROLE_KEY);

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { to, subject, html, companyId, claimId, emailType, recipientName, sentBy } = body;

    console.log('Looking for companyId:', companyId);

    if (!to || !subject || !html || !companyId) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, company_name, contact_email, verified_sending_domain')
      .eq('id', companyId)
      .single();

    console.log('Company query result:', { company, companyError });

    if (companyError) {
      return NextResponse.json({ 
        error: `Database error: ${companyError.message}` 
      }, { status: 500 });
    }

    if (!company) {
      return NextResponse.json({ 
        error: `Company not found for ID: ${companyId}` 
      }, { status: 404 });
    }

    // 2. Get Email Settings (this is the source of truth)
    const { data: emailSettings } = await supabase
      .from('company_email_settings')
      .select('sender_name, sender_email')
      .eq('company_id', companyId)
      .maybeSingle();

    // Prefer Email Settings → fallback to company → final fallback
    const displayName =
      emailSettings?.sender_name?.trim() ||
      company.company_name ||
      'Tessa Holdings Group';

    const replyEmail =
      emailSettings?.sender_email?.trim() ||
      company.contact_email ||
      'TessaHoldingsGroup@outlook.com';

    // 3. From address (always use a verified domain)
    const fromAddress = company.verified_sending_domain
      ? `${displayName} <claims@${company.verified_sending_domain}>`
      : `${displayName} <outreach@mail.tessaholdingsgroup.com>`;

    // 4. Send
    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: [to],
      replyTo: replyEmail,
      subject: subject,
      html: html.replace(/\n/g, '<br>'),
    });

    if (error) {
      console.error('Resend error:', error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // 5. Log the email
const { error: logError } = await supabase.from('email_logs').insert({
      company_id: companyId,
      claim_id: claimId || null,
      recipient_email: to,
      recipient_name: recipientName || null,
      subject_line: subject,
      body_preview: html.substring(0, 200),
      email_type: emailType || 'owner',
      email_status: 'Sent',
      sent_by: sentBy || null,
    });

    if (logError) {
      console.error('Failed to log email:', logError);
      // Still return success because the email itself was already delivered
    }

    return NextResponse.json({ success: true, id: data?.id });
  } catch (err: any) {
    console.error('Send email route error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}