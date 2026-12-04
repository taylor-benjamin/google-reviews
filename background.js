// Service worker: talks to the local Ollama server so the Google page never has to.

const OLLAMA_URL = "http://localhost:11434/api/generate";
const MODEL = "llama3.1";
const TIMEOUT_MS = 120000;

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

function buildPrompt({ business, rating, reviewer, text, previousDraft, direction }) {
  const firstName = (reviewer || "").trim().split(/\s+/)[0] || "";
  const tone =
    rating >= 4
      ? "Thank them warmly and mention something specific they liked."
      : rating === 3
        ? "Thank them, acknowledge what could have been better, and say you'd like to do better next time."
        : "Apologize sincerely without making excuses or arguing, and invite them to get in touch so you can make it right.";

  const lines = [
    `You write replies to Google reviews on behalf of the business "${business}".`,
    "",
    `Star rating: ${rating ?? "unknown"} out of 5`,
    `Reviewer: ${reviewer || "unknown"}`,
    `Review text: ${text ? `"${text}"` : "(no text, rating only)"}`,
    "",
    "Write the reply. Rules:",
    "- 2 to 3 sentences, under 60 words.",
    "- Warm, professional and human, like a friendly owner wrote it. No emojis, hashtags or dashes.",
    firstName
      ? `- Open naturally, e.g. "Thank you, ${firstName}!" or "Hi ${firstName},". Never start with "Dear".`
      : "- Do not guess the reviewer's name. Never start with \"Dear\".",
    `- ${tone}`,
    "- Never invent facts, offers, discounts, phone numbers, emails or names of staff.",
    "- Never use placeholders like [phone] or [name].",
    `- End with the sign-off on its own line: The ${business} Team`,
    "- Output only the reply text, nothing else.",
  ];

  if (previousDraft) {
    lines.push(
      "",
      "A previous draft was rejected. Write a noticeably different and better reply.",
      `Previous draft: "${previousDraft}"`,
    );
  }
  if (direction) {
    lines.push("", `Direction from the user for this reply: ${direction}`);
  }
  return lines.join("\n");
}

async function draftReply(input) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: MODEL,
        prompt: buildPrompt(input),
        stream: false,
        options: { temperature: input.previousDraft ? 0.9 : 0.6 },
      }),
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
  const text = cleanDraft(data.response || "");
  if (!text) throw new Error("Ollama returned an empty draft. Try Rethink.");
  return text;
}

// Strip the preambles and wrapping quotes small models like to add.
function cleanDraft(raw) {
  let t = raw.trim();
  t = t.replace(/^(here('s| is)[^\n]*?:)\s*/i, "");
  t = t.replace(/^(reply|response)\s*:\s*/i, "");
  if (/^["“].*["”]$/s.test(t)) t = t.slice(1, -1).trim();
  return t;
}
