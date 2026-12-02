import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import twilio from 'twilio';

const AccessToken = twilio.jwt.AccessToken;
const VoiceGrant = AccessToken.VoiceGrant;

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '').trim();

    if (!token) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in again.' },
        { status: 401 }
      );
    }

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      );
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('company_id, full_name')
      .eq('id', user.id)
      .single();

    if (!profile?.company_id) {
      return NextResponse.json(
        { error: 'Workspace profile not found.' },
        { status: 403 }
      );
    }

    const { data: company } = await supabase
      .from('companies')
      .select(`
        id,
        company_name,
        wallet_balance,
        twilio_subaccount_sid,
        twilio_subaccount_token,
        twilio_api_key_sid,
        twilio_api_key_secret,
        twilio_twiml_app_sid
      `)
      .eq('id', profile.company_id)
      .single();

    if (!company) {
      return NextResponse.json(
        { error: 'Company workspace not found.' },
        { status: 404 }
      );
    }

    // 1. Tessa Voice must be activated
    if (
      !company.twilio_subaccount_sid ||
      !company.twilio_api_key_sid ||
      !company.twilio_api_key_secret ||
      !company.twilio_twiml_app_sid
    ) {
      return NextResponse.json(
        {
          error:
            'Tessa Voice is not activated yet. Ask an Admin to activate it in Settings → Company.',
        },
        { status: 400 }
      );
    }

    // 2. Wallet must have funds
    if (Number(company.wallet_balance || 0) <= 0) {
      return NextResponse.json(
        {
          error:
            'Insufficient wallet balance. Please add funds to your Tessa CRM wallet to place calls.',
        },
        { status: 402 }
      );
    }

    // 3. Ensure the voice app always points to the live HTTPS URL (never localhost)
    const envSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || '';
    const origin =
      envSiteUrl && !envSiteUrl.includes('localhost') && !envSiteUrl.includes('127.0.0.1')
        ? envSiteUrl.replace(/\/$/, '')
        : 'https://tessa-crm-one.vercel.app';

    if (company.twilio_subaccount_token) {
      const subClient = twilio(
        company.twilio_subaccount_sid,
        company.twilio_subaccount_token
      );
      await subClient.applications(company.twilio_twiml_app_sid).update({
        voiceUrl: `${origin}/api/twilio/voice`,
        voiceMethod: 'POST',
      });
    }

    // 4. Create access token using the company's private credentials
    const safeIdentity =
      (profile.full_name || user.id).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 64) ||
      user.id;

    const accessToken = new AccessToken(
      company.twilio_subaccount_sid,
      company.twilio_api_key_sid,
      company.twilio_api_key_secret,
      { identity: safeIdentity, ttl: 3600 }
    );

    const voiceGrant = new VoiceGrant({
      outgoingApplicationSid: company.twilio_twiml_app_sid,
      incomingAllow: true,
    });

    accessToken.addGrant(voiceGrant);

    return NextResponse.json({
      token: accessToken.toJwt(),
    });
  } catch (err: any) {
    console.error('Tessa Voice token error:', err);
    return NextResponse.json(
      { error: 'Unable to start calling right now. Please try again.' },
      { status: 500 }
    );
  }
}