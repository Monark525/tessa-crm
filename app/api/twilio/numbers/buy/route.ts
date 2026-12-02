import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import twilio from 'twilio';

const MONTHLY_LINE_PRICE = 2.00; // Monthly workspace line charge in USD

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized: Please sign in again.' }, { status: 401 });
    }

    const body = await req.json();
    const { phoneNumber, friendlyName, locality, region } = body;

    if (!phoneNumber) {
      return NextResponse.json({ error: 'Please select a phone number to purchase.' }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Verify Admin session
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json({ error: 'Invalid or expired session.' }, { status: 401 });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('company_id, role')
      .eq('id', user.id)
      .single();

    if (!profile?.company_id || profile.role === 'agent') {
      return NextResponse.json({ error: 'Only workspace Admins can purchase phone lines.' }, { status: 403 });
    }

    // 2. Fetch company workspace credentials & wallet balance
    const { data: company, error: companyError } = await supabaseAdmin
      .from('companies')
      .select('id, wallet_balance, twilio_subaccount_sid, twilio_subaccount_token, twilio_twiml_app_sid')
      .eq('id', profile.company_id)
      .single();

    if (companyError || !company) {
      return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
    }

    if (!company.twilio_subaccount_sid || !company.twilio_subaccount_token) {
      return NextResponse.json(
        { error: 'Tessa Voice is not activated yet. Activate calling in Settings → Company first.' },
        { status: 400 }
      );
    }

    const currentBalance = Number(company.wallet_balance || 0);
    if (currentBalance < MONTHLY_LINE_PRICE) {
      return NextResponse.json(
        {
          error: `Insufficient wallet balance ($${currentBalance.toFixed(2)}). At least $${MONTHLY_LINE_PRICE.toFixed(2)} is required to activate a new line.`,
        },
        { status: 402 }
      );
    }

    // 3. Purchase the phone line inside the tenant's isolated voice environment
    const client = twilio(company.twilio_subaccount_sid, company.twilio_subaccount_token);
    const origin =
      req.headers.get('origin') ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://tessa-crm-one.vercel.app';

    const purchased = await client.incomingPhoneNumbers.create({
      phoneNumber,
      friendlyName: friendlyName || phoneNumber,
      ...(company.twilio_twiml_app_sid
        ? { voiceApplicationSid: company.twilio_twiml_app_sid }
        : { voiceUrl: `${origin}/api/twilio/voice`, voiceMethod: 'POST' }),
    });

    // 4. Deduct monthly line cost from workspace wallet
    const newBalance = Number((currentBalance - MONTHLY_LINE_PRICE).toFixed(2));
    const { error: walletError } = await supabaseAdmin
      .from('companies')
      .update({ wallet_balance: newBalance })
      .eq('id', company.id);

    if (walletError) {
      console.error('Wallet deduction error:', walletError);
    }

    // 5. Save the active phone line to company_phone_numbers
    const locationLabel = [locality, region].filter(Boolean).join(', ');
    const displayLabel = locationLabel
      ? `${purchased.friendlyName || phoneNumber} (${locationLabel})`
      : purchased.friendlyName || phoneNumber;

    const { data: insertedRow, error: insertError } = await supabaseAdmin
      .from('company_phone_numbers')
      .insert({
        company_id: company.id,
        phone_number: purchased.phoneNumber,
        friendly_name: displayLabel,
        status: 'active',
      })
      .select()
      .single();

    // Fallback insert if optional columns (friendly_name / status) differ in your table
    let savedRecord = insertedRow;
    if (insertError) {
      const { data: fallbackRow, error: fallbackError } = await supabaseAdmin
        .from('company_phone_numbers')
        .insert({
          company_id: company.id,
          phone_number: purchased.phoneNumber,
        })
        .select()
        .single();

      if (fallbackError) {
        return NextResponse.json(
          { error: 'Line activated, but failed to save to workspace directory.' },
          { status: 500 }
        );
      }
      savedRecord = fallbackRow;
    }

    return NextResponse.json({
      success: true,
      phoneNumber: savedRecord,
      newBalance,
      message: `${purchased.friendlyName || purchased.phoneNumber} is now active in your workspace.`,
    });
  } catch (err: any) {
    console.error('Buy number error:', err);
    return NextResponse.json(
      { error: 'Unable to complete line purchase right now. Please try another number or try again.' },
      { status: 500 }
    );
  }
}