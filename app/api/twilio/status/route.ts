import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const callSid = formData.get('CallSid')?.toString() || '';
    const accountSid = formData.get('AccountSid')?.toString() || '';
    const callStatus = formData.get('CallStatus')?.toString() || '';
    const toNumber = formData.get('To')?.toString() || 'Unknown';
    const durationSec = Number(
      formData.get('CallDuration') || formData.get('DialCallDuration') || 0
    );

    // Only bill completed calls that actually connected (> 0 seconds)
    if (callStatus !== 'completed' || !callSid || !accountSid || durationSec <= 0) {
      return NextResponse.json({ received: true, billed: false });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // 1. Prevent duplicate charges if Twilio retries the webhook
    const { data: existingTx } = await supabaseAdmin
      .from('wallet_transactions')
      .select('id')
      .eq('reference_id', callSid)
      .maybeSingle();

    if (existingTx) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    // 2. Look up the tenant workspace by subaccount SID
    const { data: company, error: companyError } = await supabaseAdmin
      .from('companies')
      .select('id, wallet_balance')
      .eq('twilio_subaccount_sid', accountSid)
      .single();

    if (companyError || !company) {
      console.error('Billing callback: company not found for subaccount', accountSid);
      return NextResponse.json({ received: true, error: 'Workspace not found' });
    }

    // 3. Calculate billed minutes (rounded up to nearest minute) & cost
    const ratePerMinute = Number(process.env.CALL_RATE_PER_MINUTE || 0.04);
    const billedMinutes = Math.max(1, Math.ceil(durationSec / 60));
    const callCost = Number((billedMinutes * ratePerMinute).toFixed(2));

    const currentBalance = Number(company.wallet_balance || 0);
    const updatedBalance = Number((currentBalance - callCost).toFixed(2));

    // 4. Record debit in wallet_transactions (shows as "Call Minutes" in WalletModal)
    const { error: txError } = await supabaseAdmin
      .from('wallet_transactions')
      .insert({
        company_id: company.id,
        type: 'debit',
        category: 'call',
        amount: callCost,
        balance_after: updatedBalance,
        description: `Outbound call to ${toNumber} (${billedMinutes} min • ${durationSec}s)`,
        reference_id: callSid,
      });

    if (txError) {
      console.error('Failed to insert call billing transaction:', txError);
      return NextResponse.json({ error: 'Ledger write failed' }, { status: 500 });
    }

    // 5. Deduct cost from company's live wallet_balance
    const { error: updateError } = await supabaseAdmin
      .from('companies')
      .update({ wallet_balance: updatedBalance })
      .eq('id', company.id);

    if (updateError) {
      console.error('Failed to deduct call cost from wallet_balance:', updateError);
      return NextResponse.json({ error: 'Balance deduction failed' }, { status: 500 });
    }

    return NextResponse.json({
      received: true,
      billed: true,
      minutes: billedMinutes,
      cost: callCost,
      newBalance: updatedBalance,
    });
  } catch (err) {
    console.error('Twilio status callback error:', err);
    return NextResponse.json({ error: 'Callback processing error' }, { status: 500 });
  }
}