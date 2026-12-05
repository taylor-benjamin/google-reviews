// Service worker: talks to the local Ollama server so the Google page never has to.

importScripts("examples.js");

const OLLAMA_URL = "http://localhost:11434/api/chat";
const MODEL = "llama3.1";
const TIMEOUT_MS = 120000;
const EXAMPLES_PER_DRAFT = 4;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "draft") {
    chrome.storage.local.set({ lastUsed: Date.now() });
    draftReply(msg)
      .then((text) => sendResponse({ ok: true, text }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // keep the channel open for the async reply
  }
});

// ---------- Updates ----------

// On a computer set up with install-mac.sh, a background job pulls new versions from
// GitHub into this folder. Chrome keeps running the code it loaded until the extension
// reloads, so reload when manifest.json on disk has a different version. Only when
// it hasn't drafted anything for a while, so a review in progress is never cut off.
const IDLE_BEFORE_RELOAD_MS = 15 * 60 * 1000;

async function reloadIfUpdated() {
  let onDisk;
  try {
    const res = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
    onDisk = (await res.json()).version;
  } catch {
    return; // mid-update or unreadable: try again next time
  }
  if (!onDisk || onDisk === chrome.runtime.getManifest().version) return;
  const { lastUsed = 0 } = await chrome.storage.local.get("lastUsed");
  if (Date.now() - lastUsed < IDLE_BEFORE_RELOAD_MS) return;
  chrome.runtime.reload();
}

const scheduleUpdateChecks = () => chrome.alarms.create("update-check", { periodInMinutes: 30 });
chrome.runtime.onInstalled.addListener(scheduleUpdateChecks);
chrome.runtime.onStartup.addListener(scheduleUpdateChecks);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "update-check") reloadIfUpdated();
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

// The reviewer's first name if their display name looks like a real person's
// ("Tiffany M.", "gage cotter"), or "" for usernames ("jdog2003", "WingLover99",
// "xXsauceBossXx") and placeholders ("A Google User"). The model is told which,
// because a small model can't reliably tell a name from a username.
function firstName(reviewer) {
  const name = (reviewer || "").trim();
  if (!name || /^a google user$/i.test(name)) return "";
  if (/[\d_@#|]|\p{Extended_Pictographic}/u.test(name)) return "";
  const words = name.split(/\s+/);
  if (words.length > 4) return "";
  for (const w of words) {
    if (!/^\p{L}[\p{L}'’-]*\.?$/u.test(w)) return "";
    // camelCase ("WingLover") is a username; surnames like McDonald or DeShawn are not.
    if (/\p{Ll}\p{Lu}/u.test(w) && !/^(Mc|Mac|De|Di|Da|La|Le|Van|Von|O['’])\p{Lu}/u.test(w)) return "";
    if (w.length > 3 && w === w.toUpperCase()) return "";
  }
  // One lowercase word ("jdog") reads as a handle; "gage cotter" reads as a name.
  if (words.length === 1 && words[0] === words[0].toLowerCase()) return "";
  const first = words[0].replace(/\.$/, "");
  if (first.length < 2) return ""; // just an initial
  return first[0].toUpperCase() + first.slice(1);
}

function reviewMessage({ rating, reviewer, review }) {
  const stars = rating ? `${rating} star${rating === 1 ? "" : "s"}` : "Unknown rating";
  const body = review ? `"${review}"` : "(no text, rating only)";
  const first = firstName(reviewer);
  const who = !reviewer
    ? "a customer"
    : first
      ? `${reviewer} (first name: ${first})`
      : `${reviewer} (a username, not a real name: don't use it)`;
  return `${stars} from ${who}:\n${body}`;
}

// Emoji people name in words. Given only the words, the small model types them out
// ("Orange heart") or picks the wrong one, so the emoji is added next to the name.
const EMOJI_NAMES = [
  [/\bred hearts?\b/i, "❤️"],
  [/\borange hearts?\b/i, "🧡"],
  [/\byellow hearts?\b/i, "💛"],
  [/\bgreen hearts?\b/i, "💚"],
  [/\bblue hearts?\b/i, "💙"],
  [/\bpurple hearts?\b/i, "💜"],
  [/\bpink hearts?\b/i, "🩷"],
  [/\bblack hearts?\b/i, "🖤"],
  [/\bwhite hearts?\b/i, "🤍"],
  [/\bbrown hearts?\b/i, "🤎"],
  [/\ban? heart( emoji)?\b/i, "❤️"],
  [/\bsmiley( face)?\b|\bsmiling face\b/i, "😊"],
  [/\bthumbs?[- ]up\b/i, "👍"],
];
const EMOJI_CHARS = /[\p{Extended_Pictographic}♥️‍]+/gu;

function withEmoji(rule) {
  for (const [re, emoji] of EMOJI_NAMES) {
    if (re.test(rule) && !rule.includes(emoji)) return rule.replace(re, (m) => `${m} ${emoji}`);
  }
  return rule;
}

// The owner's tone and rules for this business: one per line in the panel.
const ownerRules = (rules) =>
  (rules || "")
    .split("\n")
    .map((l) => withEmoji(l.replace(/^\s*[-*•\d.)]+\s*/, "").trim()))
    .filter(Boolean);

// The emoji a rule says every reply must end with ("End every reply with 🧡"), or "".
function requiredEnding(rules) {
  for (const r of ownerRules(rules)) {
    const m = r.match(/\bend(?:s|ing)?\b[^.;]*?\bwith\b([^.;]*)/i);
    const emoji = m && (m[1].match(EMOJI_CHARS) || []).join("");
    if (emoji) return emoji;
  }
  return "";
}

// Make sure the draft ends with that emoji. A last line that only names it in
// words, or a stray emoji the model put there instead, is replaced.
function enforceEnding(text, rules) {
  const emoji = requiredEnding(rules);
  if (!emoji || text.trimEnd().endsWith(emoji)) return text;
  const lines = text.trimEnd().split("\n");
  const last = lines.at(-1).trim();
  if (EMOJI_NAMES.some(([re]) => re.test(last) && last.replace(re, "").replace(/\bemoji\b/i, "").trim() === "")) lines.pop();
  const body = lines.join("\n").trimEnd().replace(/[\s\p{Extended_Pictographic}♥️‍]+$/u, "");
  return `${body} ${emoji}`;
}

function systemPrompt({ business, businessType: type, industry, signoff, rules }) {
  const what = type ? `${business}, a ${type.toLowerCase()}` : business;
  const lines = [
    `You reply to Google reviews as the owner of ${what}.`,
    "Write like a real person who runs the place: plain, friendly words about what this reviewer actually said. Match the length and voice of the earlier replies in this conversation.",
    "",
    "Rules:",
    "- 1 to 3 short sentences, then the sign-off. A short review gets a short reply.",
    "- Mention one specific thing from the review in your own words. Don't repeat the review back.",
    "- If a first name is given, use it once (the first name only). If the name is a username, use no name.",
    "- For a bad review: own the problem plainly, apologize once, and invite them to get in touch directly. Don't argue, explain or make excuses.",
    "- Never invent facts, policies, offers, refunds, discounts, staff names, phone numbers or emails. Only name staff the reviewer named.",
  ];
  if (self.GRR_PRIVATE_INDUSTRIES.includes(industry)) {
    lines.push("- Never confirm that the reviewer is a patient or client, and never mention details of their care or case.");
  }
  // A small model obeys "no emojis" over an owner's "end with 🧡", so drop it when they clash.
  const wantsEmoji = ownerRules(rules).some((r) => /emoji|emoticon|smiley|heart|\p{Extended_Pictographic}/iu.test(r));
  lines.push(
    `- Never use stock phrases like: ${self.GRR_SLOP.slice(0, 12).map((p) => `"${p.trim()}"`).join(", ")}.`,
    wantsEmoji ? "- No hashtags or dashes. At most one exclamation mark." : "- No emojis, hashtags or dashes. At most one exclamation mark.",
    `- End with this sign-off on its own line: ${signoff}`,
  );
  const own = ownerRules(rules);
  if (own.length) {
    lines.push(
      "",
      "The owner's own rules for this business. Follow every one of them in every reply. Where one conflicts with a rule above, the owner's rule wins:",
      ...own.map((r) => `- ${r}`),
    );
  }
  lines.push("", "Output only the reply.");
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
  // Repeated here because a small model follows what's next to the review far
  // better than the end of a long system prompt.
  const own = ownerRules(input.rules);
  if (own.length) last += `\n\nThe owner's rules for this reply:\n${own.map((r) => `- ${r}`).join("\n")}`;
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
    throw new Error("Ollama blocked the request. Click the reload arrow on Review Reply Helper in chrome://extensions, then refresh this page.");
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

// ---------- Reply template ----------

// Words for {review} on 4-star reviews ("the wonderful review"), so it doesn't read
// the same every time. Words the template already uses elsewhere are left out.
const REVIEW_WORDS = ["great", "wonderful", "awesome", "amazing", "fantastic", "kind"];

// Fill a business's reply template:
//   {review}   "5-star review" for 5 stars, "great review" (or a synonym) for 4,
//              "review" otherwise
//   {name}     the reviewer's first name; left out, with its comma, for usernames
//   {business} the business name
function fillTemplate(template, { rating, reviewer, business, avoid = "", context = "" }) {
  const rest = `${template} ${context}`.replace(/\{[^}]*\}/g, " ").toLowerCase();
  let words = REVIEW_WORDS.filter((w) => !new RegExp(`\\b${w}\\b`).test(rest));
  if (!words.length) words = REVIEW_WORDS;
  // On Rethink, pick a different word than the one in the previous draft.
  const fresh = words.filter((w) => !new RegExp(`\\b${w} review\\b`, "i").test(avoid));
  if (fresh.length) words = fresh;
  const word = words[Math.floor(Math.random() * words.length)];
  const review = rating === 5 ? "5-star review" : rating === 4 ? `${word} review` : "review";

  let t = template.replace(/\{review\}/gi, review).replace(/\{business\}/gi, business || "");
  const first = firstName(reviewer);
  if (first) {
    t = t.replace(/\{name\}/gi, first);
  } else {
    // "{name}, thanks" -> "Thanks";  "Thanks, {name}!" -> "Thanks!"
    t = t.replace(/^\s*\{name\}\s*[,!.]?\s*(\p{L})/iu, (_, c) => c.toUpperCase());
    t = t.replace(/[ \t]*,?[ \t]*\{name\}/gi, "");
  }
  return t.trim();
}

const TRAILING_EMOJI = /[\s\p{Extended_Pictographic}♥️‍]+$/u;

// A reply built from the business's template:
//   - sentences with {review} or {name} are kept word for word, filled in
//   - the other sentences are reworded a little by the model for each review
//   - then the sign-off, "The <business> Team", and the template's closing emoji
async function draftFromTemplate(template, input) {
  let body = template.trim();
  const emoji = (body.match(TRAILING_EMOJI) || [""])[0].trim();
  body = body.replace(TRAILING_EMOJI, "");
  body = body.replace(/\n+\s*the [^\n]* team\s*$/i, ""); // a sign-off written into the template
  const parts = body.split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter(Boolean);

  // Reword each run of sentences that aren't kept as written.
  const pieces = [];
  let run = [];
  const flush = async () => {
    if (!run.length) return;
    const base = fillTemplate(run.join(" "), input);
    pieces.push({ text: await reword(base, input) });
    run = [];
  };
  for (const p of parts) {
    if (/\{(review|name)\}/i.test(p)) {
      await flush();
      pieces.push({ keep: p });
    } else {
      run.push(p);
    }
  }
  await flush();

  // Fill the kept sentences last, so {review} doesn't pick a word the rest now uses.
  const reworded = pieces.filter((x) => x.text).map((x) => x.text).join(" ");
  const opts = { ...input, avoid: input.previousDraft, context: reworded };
  const text = pieces.map((x) => x.text ?? fillTemplate(x.keep, opts)).join(" ");
  const signed = `${text}\n\nThe ${input.business} Team${emoji ? ` ${emoji}` : ""}`;
  return enforceEnding(signed, input.rules);
}

// Reword the owner's standard sentences for one review, keeping the tone. Falls back
// to the sentences as written if the model is unavailable or strays.
async function reword(base, input) {
  const stars = input.rating ? `${input.rating} stars` : "rating unknown";
  // Rules about names and endings are handled around this text, not in it.
  const own = ownerRules(input.rules).filter((r) => !/\b(end|ending|sign[- ]?off|name)\b/i.test(r));
  const words = base.split(/\s+/).length;
  const system = [
    `You help the owner of ${input.business} reply to Google reviews. Every reply includes the owner's standard text. Reword it a little for this review so replies don't all read the same.`,
    "",
    "Rules:",
    `- Keep the same meaning, warmth and tone. Use at most ${words + 6} words.`,
    "- Change some words and phrases, but keep it simple and close to the original. Plain words, like the owner's.",
    "- You may briefly mention one thing the reviewer actually said. Never add facts, promises, offers, prices or staff names.",
    "- Don't thank them at the start and don't use their name. The reply already opens with both.",
    `- Never use these phrases: ${self.GRR_SLOP.map((p) => `"${p.trim()}"`).join(", ")}.`,
    "- No sign-off, emojis, hashtags, dashes or quotation marks.",
    ...own.map((r) => `- ${r}`),
    "- Output only the reworded text.",
  ].join("\n");
  let user = `Standard text: ${base}\n\nThe review (${stars}): ${input.text ? `"${input.text}"` : "(no text, rating only)"}`;
  if (input.direction) user += `\n\nDirection for this reply: ${input.direction}`;
  if (input.previousDraft) user += `\n\nWord it differently from this earlier version: ${input.previousDraft}`;

  for (let i = 0; i < 3; i++) {
    let out;
    try {
      out = await callOllama([{ role: "system", content: system }, { role: "user", content: user }], 0.8);
    } catch {
      return base;
    }
    out = out.replace(/\s*\n+\s*/g, " ").replace(TRAILING_EMOJI, "").trim();
    const ok =
      out.length >= base.length * 0.5 &&
      out.length <= base.length * 1.5 + 30 &&
      !/^thank/i.test(out) &&
      !/\bteam\s*$/i.test(out) &&
      !slopIn(out).length;
    if (ok) return /[.!?]$/.test(out) ? out : `${out}.`;
  }
  return base;
}

async function draftReply(input) {
  const template = (input.template || "").trim();
  if (template) return draftFromTemplate(template, input);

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
  return enforceEnding(text, input.rules);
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
