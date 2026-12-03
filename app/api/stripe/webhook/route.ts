import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const signature = req.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const secretKey = process.env.STRIPE_SECRET_KEY;

  if (!signature || !webhookSecret || !secretKey) {
    return NextResponse.json(
      { error: 'Missing Stripe configuration or signature.' },
      { status: 400 }
    );
  }

  const stripe = new Stripe(secretKey);

  let event: Stripe.Event;
  try {
    const rawBody = await req.text();
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err: any) {
    console.error('Webhook signature verification failed:', err.message);
    return NextResponse.json(
      { error: `Webhook Error: ${err.message}` },
      { status: 400 }
    );
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;

    if (session.payment_status !== 'paid') {
      return NextResponse.json({ received: true });
    }

    const companyId = session.metadata?.company_id;
    const userId = session.metadata?.user_id || null;
    const amountUsd = Number(
      session.metadata?.amount_usd ||
        (session.amount_total ? session.amount_total / 100 : 0)
    );

    if (!companyId || !Number.isFinite(amountUsd) || amountUsd <= 0) {
      return NextResponse.json({ received: true });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Prevent duplicate credits using existing reference_id column
    const { data: existingTx } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id')
      .eq('reference_id', session.id)
      .maybeSingle();

    if (existingTx) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    // 2. Fetch current wallet balance
    const { data: company, error: fetchError } = await supabaseAdmin
      .from('companies')
      .select('wallet_balance')
      .eq('id', companyId)
      .single();

    if (fetchError || !company) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    const currentBalance = Number(company.wallet_balance || 0);
    const updatedBalance = Number((currentBalance + amountUsd).toFixed(2));

    // 3. Insert ledger row using your existing wallet_transactions columns
    const { error: txError } = await supabaseAdmin
      .from('wallet_transactions')
      .insert({
        company_id: companyId,
        type: 'credit',
        category: 'topup',
        amount: Number(amountUsd.toFixed(2)),
        balance_after: updatedBalance,
        description: `Wallet top-up of $${amountUsd.toFixed(2)}`,
        reference_id: session.id,
        created_by: userId,
      });

    if (txError) {
      console.error('Failed to record wallet transaction:', txError);
      return NextResponse.json({ error: 'Database ledger error' }, { status: 500 });
    }

    // 4. Update company wallet balance
    const { error: updateError } = await supabaseAdmin
      .from('companies')
      .update({ wallet_balance: updatedBalance })
      .eq('id', companyId);

    if (updateError) {
      console.error('Failed to update wallet_balance:', updateError);
      return NextResponse.json({ error: 'Balance update failed' }, { status: 500 });
    }
  }

  return NextResponse.json({ received: true });
}