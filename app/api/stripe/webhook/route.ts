import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import Stripe from 'stripe';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  try {
    const signature = req.headers.get('stripe-signature');
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

    if (!signature || !webhookSecret || !secretKey || !supabaseUrl || !serviceRoleKey) {
      console.error('Stripe webhook missing required env vars or signature:', {
        hasSignature: Boolean(signature),
        hasWebhookSecret: Boolean(webhookSecret),
        hasSecretKey: Boolean(secretKey),
        hasSupabaseUrl: Boolean(supabaseUrl),
        hasServiceRoleKey: Boolean(serviceRoleKey),
      });
      return NextResponse.json(
        { error: 'Missing Stripe or database configuration.' },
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
        return NextResponse.json({ received: true, status: session.payment_status });
      }

      const companyId = session.metadata?.company_id;
      const userId = session.metadata?.user_id || null;
      const amountUsd = Number(
        session.metadata?.amount_usd ||
          (session.amount_total ? session.amount_total / 100 : 0)
      );

      if (!companyId || !Number.isFinite(amountUsd) || amountUsd <= 0) {
        console.warn('Checkout session missing company_id or valid amount:', session.id);
        return NextResponse.json({ received: true, skipped: 'missing_metadata' });
      }

      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // 1. Prevent duplicate credits if Stripe retries this session
      const { data: existingTx } = await supabaseAdmin
        .from('wallet_transactions')
        .select('id')
        .eq('reference_id', session.id)
        .maybeSingle();

      if (existingTx) {
        return NextResponse.json({ received: true, duplicate: true });
      }

      // 2. Fetch current company wallet balance
      const { data: company, error: fetchError } = await supabaseAdmin
        .from('companies')
        .select('wallet_balance')
        .eq('id', companyId)
        .single();

      if (fetchError || !company) {
        console.error('Company not found for wallet credit:', companyId, fetchError);
        return NextResponse.json({ error: 'Company not found' }, { status: 404 });
      }

      const currentBalance = Number(company.wallet_balance || 0);
      const updatedBalance = Number((currentBalance + amountUsd).toFixed(2));

      // 3. Insert ledger row (with fallback if created_by FK differs)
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
        console.error('Primary ledger insert failed, retrying without created_by:', txError);
        const { error: fallbackError } = await supabaseAdmin
          .from('wallet_transactions')
          .insert({
            company_id: companyId,
            type: 'credit',
            category: 'topup',
            amount: Number(amountUsd.toFixed(2)),
            balance_after: updatedBalance,
            description: `Wallet top-up of $${amountUsd.toFixed(2)}`,
            reference_id: session.id,
          });

        if (fallbackError) {
          console.error('Fallback ledger insert failed:', fallbackError);
          return NextResponse.json(
            { error: `Database ledger error: ${fallbackError.message}` },
            { status: 500 }
          );
        }
      }

      // 4. Credit company wallet balance
      const { error: updateError } = await supabaseAdmin
        .from('companies')
        .update({ wallet_balance: updatedBalance })
        .eq('id', companyId);

      if (updateError) {
        console.error('Failed to update wallet_balance:', updateError);
        return NextResponse.json(
          { error: `Balance update failed: ${updateError.message}` },
          { status: 500 }
        );
      }

      return NextResponse.json({
        received: true,
        credited: amountUsd,
        newBalance: updatedBalance,
      });
    }

    return NextResponse.json({ received: true });
  } catch (err: any) {
    console.error('Unhandled Stripe webhook error:', err);
    return NextResponse.json(
      { error: err?.message || 'Internal webhook error' },
      { status: 500 }
    );
  }
}