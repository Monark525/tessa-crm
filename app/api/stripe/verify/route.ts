import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { sessionId } = await req.json();
    if (!sessionId || typeof sessionId !== 'string') {
      return NextResponse.json({ error: 'Missing sessionId' }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json({ error: 'Invalid session' }, { status: 401 });
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('company_id')
      .eq('id', user.id)
      .single();

    if (!profile?.company_id) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 403 });
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
    const checkoutSession = await stripe.checkout.sessions.retrieve(sessionId);

    if (checkoutSession.payment_status !== 'paid') {
      return NextResponse.json({ error: 'Payment not completed yet.' }, { status: 400 });
    }

    if (checkoutSession.metadata?.company_id !== profile.company_id) {
      return NextResponse.json({ error: 'Workspace mismatch.' }, { status: 403 });
    }

    // Check if already credited (by webhook or previous verify call)
    const { data: existingTx } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id, balance_after')
      .eq('reference_id', checkoutSession.id)
      .maybeSingle();

    const { data: company } = await supabaseAdmin
      .from('companies')
      .select('wallet_balance')
      .eq('id', profile.company_id)
      .single();

    if (existingTx) {
      return NextResponse.json({
        success: true,
        alreadyCredited: true,
        newBalance: Number(company?.wallet_balance ?? existingTx.balance_after ?? 0),
      });
    }

    const amountUsd = Number(
      checkoutSession.metadata?.amount_usd ||
        (checkoutSession.amount_total ? checkoutSession.amount_total / 100 : 0)
    );

    const currentBalance = Number(company?.wallet_balance || 0);
    const updatedBalance = Number((currentBalance + amountUsd).toFixed(2));

    const { error: txError } = await supabaseAdmin
      .from('wallet_transactions')
      .insert({
        company_id: profile.company_id,
        type: 'credit',
        category: 'topup',
        amount: Number(amountUsd.toFixed(2)),
        balance_after: updatedBalance,
        description: `Wallet top-up of $${amountUsd.toFixed(2)}`,
        reference_id: checkoutSession.id,
        created_by: user.id,
      });

    if (txError) {
      console.error('Verify ledger insert error:', txError);
      return NextResponse.json({ error: 'Failed to log transaction.' }, { status: 500 });
    }

    await supabaseAdmin
      .from('companies')
      .update({ wallet_balance: updatedBalance })
      .eq('id', profile.company_id);

    return NextResponse.json({
      success: true,
      amountAdded: amountUsd,
      newBalance: updatedBalance,
    });
  } catch (err: any) {
    console.error('Stripe verify error:', err);
    return NextResponse.json(
      { error: 'Unable to verify payment right now.' },
      { status: 500 }
    );
  }
}