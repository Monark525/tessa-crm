import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

export const runtime = 'nodejs';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function POST(req: Request) {
  const signature = req.headers.get('stripe-signature');
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!signature || !webhookSecret) {
    return NextResponse.json(
      { error: 'Missing webhook signature or configuration.' },
      { status: 400 }
    );
  }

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
      console.error('Invalid metadata on completed checkout session:', session.id);
      return NextResponse.json({ received: true });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Fetch current wallet balance
    const { data: company, error: fetchError } = await supabaseAdmin
      .from('companies')
      .select('wallet_balance')
      .eq('id', companyId)
      .single();

    if (fetchError || !company) {
      console.error('Company not found for wallet credit:', companyId);
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    const currentBalance = Number(company.wallet_balance || 0);
    const updatedBalance = Number((currentBalance + amountUsd).toFixed(2));

    // 2. Insert into wallet_transactions (unique stripe_session_id blocks duplicate credits)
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
        stripe_session_id: session.id,
        created_by: userId,
      });

    if (txError) {
      if (txError.code === '23505') {
        return NextResponse.json({ received: true, duplicate: true });
      }
      console.error('Failed to record wallet transaction:', txError);
      return NextResponse.json({ error: 'Database ledger error' }, { status: 500 });
    }

    // 3. Update the company's live wallet balance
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