import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import twilio from 'twilio';

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const rawAreaCode = (searchParams.get('areaCode') || '').replace(/\D/g, '');
    const areaCodeNumber = rawAreaCode ? parseInt(rawAreaCode, 10) : undefined;
    const country = (searchParams.get('country') || 'US').toUpperCase();

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from('profiles')
      .select('company_id, role')
      .eq('id', user.id)
      .single();

    if (!profile?.company_id || profile.role === 'agent') {
      return NextResponse.json({ error: 'Only Admins can search numbers' }, { status: 403 });
    }

    const { data: company } = await supabase
      .from('companies')
      .select('twilio_subaccount_sid, twilio_subaccount_token')
      .eq('id', profile.company_id)
      .single();

    if (!company?.twilio_subaccount_sid || !company?.twilio_subaccount_token) {
      return NextResponse.json(
        { error: 'Tessa Voice is not activated yet. Activate it in Settings → Company first.' },
        { status: 400 }
      );
    }

    // Search available numbers using the company's isolated subaccount
    const client = twilio(company.twilio_subaccount_sid, company.twilio_subaccount_token);

    const numbers = await client.availablePhoneNumbers(country).local.list({
      ...(areaCodeNumber ? { areaCode: areaCodeNumber } : {}),
      limit: 10,
      voiceEnabled: true,
    });

    const results = numbers.map((n) => ({
      phoneNumber: n.phoneNumber,
      friendlyName: n.friendlyName,
      locality: n.locality,
      region: n.region,
      capabilities: n.capabilities,
    }));

    return NextResponse.json({ numbers: results });
  } catch (err: any) {
    console.error('Number search error:', err);
    return NextResponse.json(
      { error: 'Unable to search phone numbers right now.' },
      { status: 500 }
    );
  }
}