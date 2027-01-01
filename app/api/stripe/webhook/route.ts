import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// The App Router gives the raw body via request.text() (needed for the signature check),
// so no bodyParser config is needed (the old `export const config` was ignored and only caused a build warning).

// Billing details shown on the account page: next payment (or end) date and monthly/yearly.
// Since Stripe API "Basil" (2025-03-31) current_period_end lives on the subscription item.
function billingDetails(subscription: Stripe.Subscription) {
  const item = subscription.items?.data?.[0] as (Stripe.SubscriptionItem & { current_period_end?: number }) | undefined;
  const periodEnd = item?.current_period_end ?? (subscription as unknown as { current_period_end?: number }).current_period_end;
  return {
    subscription_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    subscription_interval: item?.price?.recurring?.interval ?? null, // "month" | "year"
    // "active", "past_due" (a renewal payment failed, Stripe retries), "unpaid", … — the account page
    // shows a "payment failed" warning for past_due / unpaid
    subscription_status: subscription.status ?? null,
  };
}

// A plan change planned for later (the portal schedules yearly → monthly for the end of the paid year).
// Shown on the account page as "Switches to Monthly on …".
async function scheduledChange(stripe: Stripe, subscription: Stripe.Subscription) {
  const none = { subscription_next_interval: null, subscription_next_change_at: null };
  const scheduleId = typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule?.id;
  if (!scheduleId) return none;

  const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
  const now = Math.floor(Date.now() / 1000);
  const nextPhase = schedule.phases.find((phase) => phase.start_date > now);
  const item = nextPhase?.items?.[0];
  if (!nextPhase || !item) return none;

  const priceId = typeof item.price === 'string' ? item.price : item.price.id;
  const price = await stripe.prices.retrieve(priceId);
  const nextInterval = price.recurring?.interval ?? null;
  // Only a real change counts (the schedule may also just repeat the current plan)
  if (!nextInterval || nextInterval === billingDetails(subscription).subscription_interval) return none;
  return {
    subscription_next_interval: nextInterval,
    subscription_next_change_at: new Date(nextPhase.start_date * 1000).toISOString(),
  };
}

// Renewals charge the subscription's own payment method before the customer's default one.
// Checkout stores the card on the subscription, while the portal's "update payment method"
// changes the customer's default, so a new card would never be charged. Keep ONE card: the
// customer's default (moved there from the subscription if needed), and no override on the subscription.
async function useCustomerDefaultCard(stripe: Stripe, subscription: Stripe.Subscription): Promise<Stripe.Subscription> {
  const override =
    typeof subscription.default_payment_method === 'string'
      ? subscription.default_payment_method
      : subscription.default_payment_method?.id ?? null;
  if (!override) return subscription;

  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  const customer = await stripe.customers.retrieve(customerId);
  if (customer.deleted) return subscription;

  const current = customer.invoice_settings?.default_payment_method;
  const customerDefault = typeof current === 'string' ? current : current?.id ?? null;
  // No customer default yet (right after checkout): the subscription's card becomes it
  if (!customerDefault) {
    await stripe.customers.update(customerId, { invoice_settings: { default_payment_method: override } });
  }
  // An empty string removes the subscription's own card, so the customer's default is used
  try {
    return await stripe.subscriptions.update(subscription.id, { default_payment_method: '' });
  } catch (error) {
    // Never fail the webhook for this: the page then shows the card that will really be charged
    console.error('Could not remove the subscription card override:', error);
    return subscription;
  }
}

// Payment method shown on the account page: a card ("Visa •••• 4242, expires 5/2027") or Link
// (Stripe's saved-payment service, identified by email, no card digits). Saved here when the
// subscription starts or the payment method changes, so the page itself never calls Stripe.
// Stripe never gives us the full card number: only brand, last 4 digits and expiry.
async function saveCardDetails(stripe: Stripe, userId: string, subscription: Stripe.Subscription) {
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  let paymentMethodId =
    typeof subscription.default_payment_method === 'string'
      ? subscription.default_payment_method
      : subscription.default_payment_method?.id ?? null;
  if (!paymentMethodId) {
    const customer = await stripe.customers.retrieve(customerId);
    if (!customer.deleted) {
      const fallback = customer.invoice_settings?.default_payment_method;
      paymentMethodId = typeof fallback === 'string' ? fallback : fallback?.id ?? null;
    }
  }
  if (!paymentMethodId) return;

  const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
  const card = paymentMethod.card;
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  const { error } = await supabase
    .from('profiles')
    .update({
      card_brand: card?.brand ?? paymentMethod.type, // "visa", "mastercard"… or "link"
      card_last4: card?.last4 ?? null,
      card_exp: card ? `${card.exp_month}/${card.exp_year}` : null,
      payment_email: paymentMethod.type === 'link' ? paymentMethod.link?.email ?? null : null,
    })
    .eq('id', userId);
  if (error) console.error('Error saving card details:', error);
}

export async function POST(request: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: 'Stripe not configured' }, { status: 500 });
  }
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  try {
    const body = await request.text();
    const signature = request.headers.get('stripe-signature');

    if (!signature) {
      return NextResponse.json(
        { error: 'Missing stripe-signature header' },
        { status: 400 }
      );
    }

    const event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.userId;

        if (userId && session.mode === 'subscription') {
          const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
          );

          const subscription = await useCustomerDefaultCard(
            stripe,
            await stripe.subscriptions.retrieve(session.subscription as string)
          );

          const { error } = await supabase
            .from('profiles')
            .update({
              plan: 'pro',
              period_start: new Date().toISOString(),
              chars_used: 0,
              stripe_subscription_id: session.subscription as string,
              subscription_cancel_at: null,
              ...billingDetails(subscription),
            })
            .eq('id', userId);

          if (error) {
            console.error('Error updating profile:', error);
          }
          await saveCardDetails(stripe, userId, subscription);
        }
        break;
      }

      // Fires whenever the subscription object changes — including when
      // cancel_at_period_end is toggled (whether via our /api/stripe/cancel
      // route or directly in the Stripe dashboard). This is the authoritative
      // source for "is this subscription scheduled to cancel, and when."
      case 'customer.subscription.updated': {
        // Events can arrive late, out of order or be resent; the event's copy of the subscription
        // may be older than what we already saved. Always read the subscription's current state.
        const eventSubscription = event.data.object as Stripe.Subscription;
        const subscription = await stripe.subscriptions.retrieve(eventSubscription.id);
        const userId = subscription.metadata?.userId;

        if (userId) {
          const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
          );

          // Also fires on every renewal (new period) and on a monthly/yearly switch in the portal
          const details = billingDetails(subscription);
          const cancelAt = subscription.cancel_at_period_end ? details.subscription_period_end : null;
          const planned = await scheduledChange(stripe, subscription);

          const { error } = await supabase
            .from('profiles')
            .update({ subscription_cancel_at: cancelAt, ...details, ...planned })
            .eq('id', userId);

          if (error) {
            console.error('Error updating profile:', error);
          }
          // A card changed in the portal can also arrive here (subscription default payment method)
          await saveCardDetails(stripe, userId, subscription);
        }
        break;
      }

      // Fires when a subscription actually ends — either it was cancelled
      // immediately, or (the normal path now) it was scheduled to cancel at
      // period end via cancel_at_period_end and that period has now passed.
      // This is the single place where the downgrade to 'free' actually
      // happens, so the person keeps Pro access for any time they already paid for.
      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;

        // Retrieve the subscription to get metadata
        const fullSubscription = await stripe.subscriptions.retrieve(subscription.id);
        const userId = fullSubscription.metadata?.userId;

        if (userId) {
          const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!
          );

          const { error } = await supabase
            .from('profiles')
            .update({
              plan: 'free',
              stripe_subscription_id: null,
              subscription_cancel_at: null,
              subscription_period_end: null,
              subscription_interval: null,
              subscription_next_interval: null,
              subscription_next_change_at: null,
              subscription_status: null,
              card_brand: null,
              card_last4: null,
              card_exp: null,
              payment_email: null,
            })
            .eq('id', userId);

          if (error) {
            console.error('Error updating profile:', error);
          }
        }
        break;
      }

      // A new default card set in the portal (customer settings): update the card shown
      // for each of this customer's subscriptions
      case 'customer.updated': {
        const customer = event.data.object as Stripe.Customer;
        const subscriptions = await stripe.subscriptions.list({ customer: customer.id, status: 'all', limit: 10 });
        for (const subscription of subscriptions.data) {
          const userId = subscription.metadata?.userId;
          if (userId && subscription.status !== 'canceled') {
            // A card changed in the portal is the customer's default: drop the old card left on the subscription
            await saveCardDetails(stripe, userId, await useCustomerDefaultCard(stripe, subscription));
          }
        }
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Webhook error:', error);
    return NextResponse.json(
      { error: 'Webhook handler failed' },
      { status: 400 }
    );
  }
}
