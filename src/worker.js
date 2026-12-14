// Contactformulier vanderwijk.nl: Turnstile-check + mail via Cloudflare Email Sending.
// Alle overige verzoeken worden als statische bestanden geserveerd.

const MAX = { naam: 200, email: 254, onderwerp: 200, bericht: 5000 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/contact") {
      if (request.method !== "POST") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      }
      return handleContact(request, env, url);
    }

    return env.ASSETS.fetch(request);
  },
};

async function handleContact(request, env, url) {
  const back = (status) => Response.redirect(new URL(`/contact?${status}=1#form`, url).toString(), 303);

  let form;
  try {
    form = await request.formData();
  } catch {
    return back("fout");
  }

  // Honeypot: echte bezoekers laten dit veld leeg.
  if ((form.get("website") || "").toString().trim() !== "") {
    return back("verzonden");
  }

  const field = (name) => (form.get(name) || "").toString().trim();
  const naam = field("naam");
  const email = field("email");
  const onderwerp = field("onderwerp");
  const bericht = field("bericht");

  const tooLong = Object.entries(MAX).some(([k, max]) => field(k).length > max);
  const emailOk = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email);
  if (!naam || !emailOk || !bericht || tooLong) {
    return back("fout");
  }

  // Turnstile-token server-side controleren.
  const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET || "",
      response: field("cf-turnstile-response"),
      remoteip: request.headers.get("CF-Connecting-IP") || "",
    }),
  })
    .then((r) => r.json())
    .catch(() => ({ success: false }));

  if (!verify.success) {
    return back("fout");
  }

  const clean = (s) => s.replace(/[\r\n]+/g, " ");
  const subject = clean(`Contactformulier: ${onderwerp || "nieuw bericht"} (${naam})`).slice(0, 250);
  const text = [
    `Naam: ${naam}`,
    `E-mail: ${email}`,
    `Onderwerp: ${onderwerp || "-"}`,
    "",
    bericht,
    "",
    "--",
    `Verzonden via ${url.host}/contact`,
  ].join("\n");

  try {
    await env.EMAIL.send({
      from: { email: "formulier@vanderwijk.nl", name: "Contactformulier vanderwijk.nl" },
      to: "info@vanderwijk.nl",
      replyTo: { email, name: clean(naam) },
      subject,
      text,
    });
  } catch (err) {
    console.error("Email send failed", err && err.code, err && err.message);
    return back("fout");
  }

  return back("verzonden");
}
