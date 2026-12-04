// Service worker: talks to the local Ollama server so the Google page never has to.

importScripts("examples.js");

const OLLAMA_URL = "http://localhost:11434/api/chat";
const MODEL = "llama3.1";
const TIMEOUT_MS = 120000;
const EXAMPLES_PER_DRAFT = 4;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "draft") {
    draftReply(msg)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // keep the channel open for the async reply
  }
});

// Toolbar icon: show the panel in whichever frame holds the reviews.
chrome.action.onClicked.addListener(async (tab) => {
  let results = [];
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: () => (self.GRR_countCards ? self.GRR_countCards() : -1),
    });
  } catch {
    // Not a page the extension runs on (chrome:// pages, the Web Store, etc.)
    return;
  }
  const best = results
    .filter((r) => typeof r.result === "number" && r.result > 0)
    .sort((a, b) => b.result - a.result)[0];
  const frameId = best ? best.frameId : 0;
  chrome.tabs.sendMessage(tab.id, { type: "show", noReviews: !best }, { frameId }).catch(() => {});
});

// ---------- Picking examples ----------

// Map a free-text business type ("Pizza restaurant", "Barber shop") to an example industry.
// The longest matching keyword wins, so "barber" beats "bar".
function industryOf(type) {
  const t = ` ${(type || "").toLowerCase()} `;
  let best = { industry: null, len: 0 };
  for (const [industry, words] of Object.entries(self.GRR_INDUSTRIES)) {
    for (const w of words) {
      if (w.length > best.len && t.includes(w)) best = { industry, len: w.length };
    }
  }
  return best.industry;
}

const band = (r) => (r == null ? "pos" : r >= 4 ? "pos" : r === 3 ? "mid" : "neg");

// Score every example: the user's own edited replies first, then same star band,
// then same industry. Random tiebreak keeps drafts from all sounding alike.
async function pickExamples({ rating, text, industry, placeKey }) {
  const { learned = {} } = await chrome.storage.local.get("learned");
  const pool = [
    ...self.GRR_EXAMPLES.map((e) => ({ ...e, source: "builtin" })),
    ...Object.entries(learned).flatMap(([key, list]) =>
      list.map((e) => ({ ...e, industry: industryOf(e.type), source: key === placeKey ? "mine" : "learned" })),
    ),
  ];
  const want = band(rating);
  const scored = pool.map((e) => {
    let s = Math.random() * 3;
    if (band(e.rating) === want) s += 20;
    if (e.rating === rating) s += 4;
    if (industry && e.industry === industry) s += 10;
    if (e.industry === "any") s += 2;
    if (!text === !e.review) s += 3; // rating-only reviews pair with rating-only examples
    if (e.source === "mine") s += 15; // still loses to a builtin with the right star band
    if (e.source === "learned") s += 6;
    return { e, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, EXAMPLES_PER_DRAFT).map((x) => x.e).reverse(); // best one last, nearest the real review
}

// ---------- Prompt ----------

function reviewMessage({ rating, reviewer, review }) {
  const stars = rating ? `${rating} star${rating === 1 ? "" : "s"}` : "Unknown rating";
  const body = review ? `"${review}"` : "(no text, rating only)";
  return `${stars} from ${reviewer || "a customer"}:\n${body}`;
}

function systemPrompt({ business, businessType: type, industry, signoff }) {
  const what = type ? `${business}, a ${type.toLowerCase()}` : business;
  const lines = [
    `You reply to Google reviews as the owner of ${what}.`,
    "Write like a real person who runs the place: plain, friendly words about what this reviewer actually said. Match the length and voice of the earlier replies in this conversation.",
    "",
    "Rules:",
    "- 1 to 3 short sentences, then the sign-off. A short review gets a short reply.",
    "- Mention one specific thing from the review in your own words. Don't repeat the review back.",
    "- Use the reviewer's first name once if you know it.",
    "- For a bad review: own the problem plainly, apologize once, and invite them to get in touch directly. Don't argue, explain or make excuses.",
    "- Never invent facts, policies, offers, refunds, discounts, staff names, phone numbers or emails. Only name staff the reviewer named.",
  ];
  if (self.GRR_PRIVATE_INDUSTRIES.includes(industry)) {
    lines.push("- Never confirm that the reviewer is a patient or client, and never mention details of their care or case.");
  }
  lines.push(
    `- Never use stock phrases like: ${self.GRR_SLOP.slice(0, 12).map((p) => `"${p.trim()}"`).join(", ")}.`,
    "- No emojis, hashtags or dashes. At most one exclamation mark.",
    `- End with this sign-off on its own line: ${signoff}`,
    "- Output only the reply.",
  );
  return lines.join("\n");
}

// Learned replies are stored with {{BUSINESS}} in place of the business name.
const fill = (s, business) => s.replaceAll("{{BUSINESS}}", business);

function buildMessages(input, examples) {
  const signoff = `The ${input.business} Team`;
  const industry = industryOf(input.businessType);
  const messages = [{ role: "system", content: systemPrompt({ ...input, industry, signoff }) }];
  for (const e of examples) {
    messages.push({ role: "user", content: reviewMessage(e) });
    const reply = fill(e.reply, input.business);
    // Built-in examples have no sign-off; learned ones keep whatever the user posted.
    messages.push({ role: "assistant", content: e.source === "builtin" ? `${reply}\n\n${signoff}` : reply });
  }
  let last = reviewMessage({ rating: input.rating, reviewer: input.reviewer, review: input.text });
  if (input.previousDraft) {
    last += `\n\nA previous reply was rejected. Write a noticeably different, better one.\nRejected reply: "${input.previousDraft}"`;
  }
  if (input.direction) last += `\n\nDirection for this reply: ${input.direction}`;
  messages.push({ role: "user", content: last });
  return messages;
}

// ---------- Ollama ----------

async function callOllama(messages, temperature) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({ model: MODEL, messages, stream: false, options: { temperature } }),
    });
  } catch (err) {
    if (err.name === "AbortError") throw new Error("Ollama took too long to answer. Try again.");
    throw new Error("Can't reach Ollama. Is it running?");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 403) {
    throw new Error("Ollama blocked the request. Set OLLAMA_ORIGINS (see README) and restart Ollama.");
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 404 || /not found/i.test(body)) {
      throw new Error(`Model ${MODEL} not found. Run: ollama pull ${MODEL}`);
    }
    throw new Error(`Ollama error ${res.status}. ${body.slice(0, 120)}`);
  }
  const data = await res.json();
  return cleanDraft(data.message?.content || "");
}

const slopIn = (text) => self.GRR_SLOP.filter((p) => text.toLowerCase().includes(p));

async function draftReply(input) {
  const examples = await pickExamples({ ...input, industry: industryOf(input.businessType) });
  const messages = buildMessages(input, examples);
  let text = await callOllama(messages, input.previousDraft ? 0.95 : 0.75);

  // One rewrite if it slipped into stock phrases.
  const found = slopIn(text);
  if (text && found.length) {
    const retry = [
      ...messages,
      { role: "assistant", content: text },
      { role: "user", content: `Rewrite that reply without these phrases: ${found.map((p) => `"${p.trim()}"`).join(", ")}. Keep it plain and human, and keep the sign-off.` },
    ];
    text = (await callOllama(retry, 0.75)) || text;
  }
  if (!text) throw new Error("Ollama returned an empty draft. Try Rethink.");
  return text;
}

// Strip preambles, wrapping quotes and dashes that small models like to add.
function cleanDraft(raw) {
  let t = raw.trim();
  t = t.replace(/^(here('s| is)[^\n]*?:)\s*/i, "");
  t = t.replace(/^(reply|response)\s*:\s*/i, "");
  if (/^["“].*["”]$/s.test(t)) t = t.slice(1, -1).trim();
  t = t.replace(/\s+[-–—]\s+/g, ", ").replace(/(\w)—(\w)/g, "$1, $2");
  return t;
}
