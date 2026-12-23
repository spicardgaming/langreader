import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getRequestUser } from "@/lib/security/getRequestUser";

// Opens the Stripe Customer Portal for the signed-in person: payment method, invoices.
// Optional body { flow: "payment_method_update" } opens the "update card" screen directly,
// { flow: "subscription_update" } opens the monthly/yearly switch.
export async function POST(request: NextRequest) {
  if (!process.env.STRIPE_SECRET_KEY) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 500 });
  }

  const user = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
  const { data: profile } = await supabase
    .from("profiles")
    .select("stripe_subscription_id")
    .eq("id", user.id)
    .single();

  if (!profile?.stripe_subscription_id) {
    return NextResponse.json({ error: "No subscription found" }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

  try {
    // The Stripe customer is taken from the subscription, so no extra column is needed
    const subscription = await stripe.subscriptions.retrieve(profile.stripe_subscription_id);
    const customer = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;

    const session = await stripe.billingPortal.sessions.create({
      customer,
      return_url: `${process.env.NEXT_PUBLIC_APP_URL}/account/profile`,
      ...(body.flow === "payment_method_update"
        ? { flow_data: { type: "payment_method_update" as const } }
        : body.flow === "subscription_update"
          ? { flow_data: { type: "subscription_update" as const, subscription_update: { subscription: subscription.id } } }
          : {}),
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Error creating portal session:", error);
    return NextResponse.json({ error: "Could not open billing settings. Please try again." }, { status: 500 });
  }
}
