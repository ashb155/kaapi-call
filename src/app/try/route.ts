/**
 * The address to give a judge. It only leads to the button on /start: WhatsApp opens links too, to preview them,
 * and that must not make a sample.
 */
export const GET = () =>
  new Response(null, { status: 303, headers: { Location: "/start?sample=new", "Cache-Control": "no-store" } });
