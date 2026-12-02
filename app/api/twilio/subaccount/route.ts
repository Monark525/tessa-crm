import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import twilio from 'twilio';

export async function POST(req: Request) {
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

    // Verify the user
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      );
    }

    // Get profile
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('company_id, role')
      .eq('id', user.id)
      .single();

    if (profileError || !profile?.company_id) {
      return NextResponse.json(
        { error: 'Workspace profile not found.' },
        { status: 403 }
      );
    }

    if (profile.role === 'agent') {
      return NextResponse.json(
        { error: 'Only Admins can activate Tessa Voice calling.' },
        { status: 403 }
      );
    }

    // Get company
    const { data: company, error: companyError } = await supabase
      .from('companies')
      .select('id, company_name, twilio_subaccount_sid')
      .eq('id', profile.company_id)
      .single();

    if (companyError || !company) {
      return NextResponse.json(
        { error: 'Company workspace not found.' },
        { status: 404 }
      );
    }

    // Already activated
    if (company.twilio_subaccount_sid) {
      return NextResponse.json({
        success: true,
        voiceActive: true,
        message: 'Tessa Voice is already active for this workspace.',
      });
    }

    // Create isolated voice environment
    const masterClient = twilio(
      process.env.TWILIO_ACCOUNT_SID!,
      process.env.TWILIO_AUTH_TOKEN!
    );

    // Twilio requires a public HTTPS URL — never use localhost
    const envSiteUrl = process.env.NEXT_PUBLIC_SITE_URL || '';
    const origin =
      envSiteUrl && !envSiteUrl.includes('localhost') && !envSiteUrl.includes('127.0.0.1')
        ? envSiteUrl.replace(/\/$/, '')
        : 'https://tessa-crm-one.vercel.app';

    const subaccount = await masterClient.api.v2010.accounts.create({
      friendlyName: `Tessa Voice – ${company.company_name} (${company.id.slice(0, 8)})`,
    });

    const subClient = twilio(subaccount.sid, subaccount.authToken);

    // TwiML App for this company
    const twimlApp = await subClient.applications.create({
      friendlyName: `Tessa Voice App – ${company.company_name}`,
      voiceUrl: `${origin}/api/twilio/voice`,
      voiceMethod: 'POST',
    });

    // API Key for browser calling
    const apiKey = await subClient.newKeys.create({
      friendlyName: `Tessa Voice Key – ${company.company_name}`,
    });

    // Save everything on the company
    const { error: updateError } = await supabase
      .from('companies')
      .update({
        twilio_subaccount_sid: subaccount.sid,
        twilio_subaccount_token: subaccount.authToken,
        twilio_api_key_sid: apiKey.sid,
        twilio_api_key_secret: apiKey.secret,
        twilio_twiml_app_sid: twimlApp.sid,
      })
      .eq('id', company.id);

    if (updateError) {
      console.error('Failed to save voice config:', updateError);
      return NextResponse.json(
        { error: 'Could not save Tessa Voice configuration.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      voiceActive: true,
      message: 'Tessa Voice calling has been activated successfully.',
    });
  } catch (err: any) {
    console.error('Tessa Voice activation error:', err);
    return NextResponse.json(
      { error: 'Unable to activate Tessa Voice right now. Please try again.' },
      { status: 500 }
    );
  }
}