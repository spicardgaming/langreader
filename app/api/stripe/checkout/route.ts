import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { getRequestUser } from '@/lib/security/getRequestUser';

export async function POST(request: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: 'Stripe not configured' }, { status: 500 });
  }

  // The subscription is attached to the signed-in user, never to an id sent in the body
  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  try {
    const body = await request.json();
    const { priceId } = body;

    if (!priceId) {
      return NextResponse.json(
        { error: 'Price ID is required' },
        { status: 400 }
      );
    }

    const isProPrice =
      priceId === process.env.NEXT_PUBLIC_STRIPE_PRO_MONTHLY_PRICE_ID ||
      priceId === process.env.NEXT_PUBLIC_STRIPE_PRO_YEARLY_PRICE_ID;
    const mode = isProPrice ? 'subscription' : 'payment';

    // A second Pro subscription would charge the person twice
    if (mode === 'subscription') {
      const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
      );
      const { data: profile } = await supabase
        .from('profiles')
        .select('plan, stripe_subscription_id')
        .eq('id', user.id)
        .single();
      if (profile?.plan === 'pro' && profile.stripe_subscription_id) {
        return NextResponse.json(
          { error: 'You already have Pro. You can manage it in your account.' },
          { status: 409 }
        );
      }
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode,
      line_items: [
        {
          price: priceId,
          quantity: 1,
        },
      ],
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/account/profile?success=true`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/pricing?canceled=true`,
      metadata: {
        userId: user.id,
      },
      subscription_data: mode === 'subscription' ? {
        metadata: {
          userId: user.id,
        },
      } : undefined,
      customer_email: user.email,
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error('Error creating checkout session:', JSON.stringify(error));
    return NextResponse.json(
      { error: 'Failed to create checkout session' },
      { status: 500 }
    );
  }
}
