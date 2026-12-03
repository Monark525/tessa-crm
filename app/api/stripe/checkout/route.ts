import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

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

    const body = await req.json();
    const amountUsd = Number(body.amount);

    if (!Number.isFinite(amountUsd) || amountUsd < 10 || amountUsd > 5000) {
      return NextResponse.json(
        { error: 'Please enter a top-up amount between $10 and $5,000.' },
        { status: 400 }
      );
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Invalid or expired session.' },
        { status: 401 }
      );
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('company_id, role')
      .eq('id', user.id)
      .single();

    if (!profile?.company_id) {
      return NextResponse.json(
        { error: 'Workspace profile not found.' },
        { status: 403 }
      );
    }

    if (profile.role === 'agent') {
      return NextResponse.json(
        { error: 'Only workspace Admins can add funds to the wallet.' },
        { status: 403 }
      );
    }

    const { data: company } = await supabaseAdmin
      .from('companies')
      .select('id, company_name')
      .eq('id', profile.company_id)
      .single();

    if (!company) {
      return NextResponse.json(
        { error: 'Company workspace not found.' },
        { status: 404 }
      );
    }

    const origin = (
      req.headers.get('origin') ||
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://tessa-crm-one.vercel.app'
    ).replace(/\/$/, '');

    const amountCents = Math.round(amountUsd * 100);

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: user.email || undefined,
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Tessa CRM Wallet Top-Up',
              description: `Calling & phone line credits for ${company.company_name}`,
            },
            unit_amount: amountCents,
          },
          quantity: 1,
        },
      ],
      metadata: {
        company_id: company.id,
        user_id: user.id,
        amount_usd: amountUsd.toFixed(2),
      },
      success_url: `${origin}/dashboard?wallet=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/dashboard?wallet=cancelled`,
    });

    if (!session.url) {
      return NextResponse.json(
        { error: 'Unable to initialize payment session.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ url: session.url });
  } catch (err: any) {
    console.error('Wallet checkout error:', err);
    return NextResponse.json(
      { error: 'Unable to start wallet top-up right now. Please try again.' },
      { status: 500 }
    );
  }
}