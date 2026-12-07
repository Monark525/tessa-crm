import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import twilio from 'twilio';

export async function POST(req: Request) {
  const VoiceResponse = twilio.twiml.VoiceResponse;
  const twiml = new VoiceResponse();

  try {
    const formData = await req.formData();
    const rawTo = formData.get('To')?.toString() || '';
    const accountSid = formData.get('AccountSid')?.toString() || '';

    if (!rawTo || !accountSid) {
      twiml.say('Missing destination number or workspace identifier.');
      return new NextResponse(twiml.toString(), {
        headers: { 'Content-Type': 'text/xml' },
      });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: company } = await supabaseAdmin
      .from('companies')
      .select('id, wallet_balance, twilio_subaccount_sid, twilio_subaccount_token')
      .eq('twilio_subaccount_sid', accountSid)
      .single();

    if (!company || Number(company.wallet_balance || 0) <= 0) {
      twiml.say('Your workspace wallet balance is insufficient to place this call.');
      return new NextResponse(twiml.toString(), {
        headers: { 'Content-Type': 'text/xml' },
      });
    }

    // 1. Look up tenant phone lines (excluding the main account number)
    const mainAccountNumber = process.env.TWILIO_PHONE_NUMBER || '';
    const { data: phoneRecords } = await supabaseAdmin
      .from('company_phone_numbers')
      .select('phone_number')
      .eq('company_id', company.id);

    const validDbNumbers = (phoneRecords || [])
      .map((r) => r.phone_number)
      .filter((num) => num && num !== mainAccountNumber);

    let callerId = validDbNumbers[validDbNumbers.length - 1] || '';

    // 2. Fallback: fetch the purchased line directly from the tenant's subaccount
    if (!callerId) {
      let subToken = company.twilio_subaccount_token;
      if (!subToken) {
        const masterClient = twilio(
          process.env.TWILIO_ACCOUNT_SID!,
          process.env.TWILIO_AUTH_TOKEN!
        );
        const subAccount = await masterClient.api.v2010
          .accounts(accountSid)
          .fetch();
        subToken = subAccount.authToken;
      }

      const subClient = twilio(accountSid, subToken);
      const subNumbers = await subClient.incomingPhoneNumbers.list({ limit: 1 });

      if (subNumbers.length > 0) {
        callerId = subNumbers[0].phoneNumber;
        await supabaseAdmin.from('company_phone_numbers').insert({
          company_id: company.id,
          phone_number: callerId,
        });
      }
    }

    if (!callerId) {
      twiml.say('No outbound phone line is assigned to this workspace.');
      return new NextResponse(twiml.toString(), {
        headers: { 'Content-Type': 'text/xml' },
      });
    }

    const cleanDigits = rawTo.replace(/\D/g, '');
    const formattedTo = rawTo.startsWith('+')
      ? rawTo
      : cleanDigits.startsWith('1')
      ? `+${cleanDigits}`
      : `+1${cleanDigits}`;

    // Build status callback URL dynamically from current host
    const hostOrigin =
      new URL(req.url).origin ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://tessa-crm-one.vercel.app';
    const statusCallbackUrl = `${hostOrigin.replace(/\/$/, '')}/api/twilio/status`;

    const dial = twiml.dial({ callerId });
    dial.number(
      {
        statusCallback: statusCallbackUrl,
        statusCallbackEvent: ['completed'],
        statusCallbackMethod: 'POST',
      },
      formattedTo
    );

    return new NextResponse(twiml.toString(), {
      headers: { 'Content-Type': 'text/xml' },
    });
  } catch (err) {
    console.error('Voice router error:', err);
    twiml.say('An application error occurred while connecting your call.');
    return new NextResponse(twiml.toString(), {
      headers: { 'Content-Type': 'text/xml' },
    });
  }
}