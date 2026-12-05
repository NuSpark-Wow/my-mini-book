// My Mini Book Builder — makes one book picture with Google's Gemini picture AI when the author taps
// "Make this picture". The picture prompt comes from Mr. Paul (already in the book's picture style).
// Nothing is saved: the picture goes straight to the page and into the book download.
//
// Vercel settings:
//   GEMINI_API_KEY        required (your Google AI Studio key)
//   GEMINI_IMAGE_MODEL    optional (default gemini-2.5-flash-image)

const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";
const BAD = /\b(nude|naked|nsfw|sex|sexy|erotic|lingerie|undress|corpse|gore|blood|weapon|gun|bomb|explosive|execution|torture|drug)\b/i;
const STYLE = {
  storybook: "a soft, painted watercolor picture-book illustration with gentle colors",
  cartoon: "a bright, friendly cartoon illustration with clean outlines",
  realistic: "a realistic, true-to-life picture in full natural color",
};

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (!(await require("./_lwgate")(req, res, "my-mini-book"))) return;
  if (!allowedRequest(req)) return json(res, 403, { error: "not_allowed", message: "This tool only works on NuSpark websites." });
  if (!process.env.GEMINI_API_KEY) return json(res, 500, { error: "Making pictures here isn't set up yet." });

  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const prompt = String(body.prompt || "").replace(/\s+/g, " ").trim().slice(0, 1500);
  if (prompt.length < 10) return json(res, 400, { error: "This spot needs a picture prompt first." });
  if (BAD.test(prompt)) return json(res, 400, { error: "That picture can't be made here. Try a new idea." });
  const look = STYLE[String(body.style || "")] || STYLE.storybook;
  const rules = `Make it ${look}, for a family-friendly book. Wholesome and age-appropriate; everyone fully clothed. Absolutely no text, words, letters, numbers, captions, signatures, logos or watermarks anywhere in the picture. No real, famous people and no characters from movies, TV, games or other books.`;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt + "\n\n" + rules }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }),
    });
    const data = await r.json();
    if (!r.ok) { console.error("gemini error:", JSON.stringify(data).slice(0, 400)); return json(res, 502, { error: "The picture couldn't be made this time. Please try again." }); }
    const outParts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const img = outParts.map(p => p.inlineData || p.inline_data).find(d => d && d.data);
    if (!img) return json(res, 200, { declined: true, error: "The picture AI couldn't make this one. Tap New idea for a different prompt and try again." });
    return json(res, 200, { type: img.mimeType || img.mime_type || "image/png", data: img.data });
  } catch (e) {
    console.error("picture error:", e && e.message);
    return json(res, 502, { error: "The picture couldn't be made this time. Please try again." });
  }
};

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(obj));
}

// ---------- website lock (same as the rest of this tool) ----------
function allowedRequest(req) {
  if (String(process.env.LOCK_OFF || "") === "1") return true;
  const sites = ["nusparkpublishing.com", "nusparkmarketing.com", "nusparklearnwow.com"]
    .concat(String(process.env.ALLOWED_SITES || "").split(",").map(s => s.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean));
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase().split(":")[0];
  const ok = u => {
    try {
      const h = new URL(u).hostname.toLowerCase();
      return h === host || h === "localhost" || h === "127.0.0.1" || sites.some(d => h === d || h.endsWith("." + d));
    } catch (e) { return false; }
  };
  const origin = req.headers.origin, ref = req.headers.referer || req.headers.referrer;
  if (origin && origin !== "null") return ok(origin);
  if (ref) return ok(ref);
  return false;
}
