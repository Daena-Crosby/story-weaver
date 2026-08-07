import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const allowedOrigin = Deno.env.get("FRONTEND_ORIGIN") ?? "http://localhost:5173";
const baseHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function headers(request: Request) {
  return { ...baseHeaders, "Access-Control-Allow-Origin": request.headers.get("Origin") === allowedOrigin ? allowedOrigin : "null" };
}

Deno.serve(async (request) => {
  const responseHeaders = headers(request);
  if (request.method === "OPTIONS") return new Response("ok", { headers: responseHeaders });
  if (request.headers.get("Origin") !== allowedOrigin) return Response.json({ error: "Origin not allowed." }, { status: 403, headers: responseHeaders });

  const authorization = request.headers.get("Authorization");
  if (!authorization) return Response.json({ error: "Authentication is required." }, { status: 401, headers: responseHeaders });

  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: authorization } } });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Authentication is required." }, { status: 401, headers: responseHeaders });

  const { prompt } = await request.json();
  if (typeof prompt !== "string" || !prompt.trim()) {
    return Response.json({ error: "A prompt is required." }, { status: 400, headers: responseHeaders });
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: "gpt-4.1-mini", instructions: "You are a concise creative-writing assistant.", input: prompt.trim().slice(0, 12000) }),
  });

  if (!response.ok) return Response.json({ error: "The AI request failed." }, { status: response.status, headers: responseHeaders });
  const result = await response.json();
  return Response.json({ text: result.output_text ?? "" }, { headers: responseHeaders });
});
