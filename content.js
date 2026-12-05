// Finds unanswered reviews, opens Google's reply box, fills in a draft, and runs the panel.
// Google's submit button is only pressed when the user clicks Reply in the panel, one review per click.

(() => {
  if (self.GRR_loaded) return;
  self.GRR_loaded = true;

  const S = self.GRR_SELECTORS && self.GRR_SELECTORS.profileFor(location);
  if (!S) return;

  // ---------- DOM helpers ----------

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function qsFirst(root, sels) {
    for (const s of sels) {
      try {
        const el = root.querySelector(s);
        if (el) return el;
      } catch {
        /* bad selector: skip it */
      }
    }
    return null;
  }

  function qsAll(root, sels) {
    for (const s of sels) {
      try {
        const els = [...root.querySelectorAll(s)];
        if (els.length) return els;
      } catch {
        /* bad selector: skip it */
      }
    }
    return [];
  }

  const isVisible = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  const textOf = (el) => (el ? (el.innerText || el.textContent || "").trim() : "");
  const labelOf = (el) => (el.getAttribute("aria-label") || textOf(el)).trim();

  function findButtonByText(root, patterns) {
    const candidates = root.querySelectorAll("button, [role='button'], a");
    for (const b of candidates) {
      if (!isVisible(b)) continue;
      const label = labelOf(b);
      if (label.length < 40 && patterns.some((p) => p.test(label))) return b;
    }
    return null;
  }

  // ---------- Reading reviews ----------

  // Text of an element without the parts listed in `drop` (icons, links, sub-ratings).
  // Works on hidden elements too, unlike innerText.
  function cleanText(el, drop = S.reviewTextDrop) {
    if (!el) return "";
    const copy = el.cloneNode(true);
    for (const br of copy.querySelectorAll("br")) br.replaceWith("\n");
    for (const s of drop) {
      try {
        for (const x of copy.querySelectorAll(s)) x.remove();
      } catch {
        /* bad selector: skip it */
      }
    }
    return (copy.textContent || "").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
  }

  // A review card is visible and shows a star rating. This keeps out hidden lists
  // and small wrappers that only carry a review id.
  const looksLikeCard = (el) => isVisible(el) && !!qsFirst(el, S.stars);

  function findCards() {
    let cards = [];
    for (const s of S.reviewCard) {
      try {
        cards.push(...document.querySelectorAll(s));
      } catch {
        /* bad selector: skip it */
      }
    }
    cards = cards.filter(looksLikeCard);
    if (!cards.length) {
      // Fallback when class names change: start from Reply buttons and walk up to
      // the nearest ancestor that also holds a star rating.
      const buttons = [...document.querySelectorAll("button, [role='button']")].filter(
        (b) => S.replyButtonText.some((p) => p.test(labelOf(b))),
      );
      for (const b of buttons) {
        let el = b.parentElement;
        while (el && el !== document.body && !qsFirst(el, S.stars)) el = el.parentElement;
        if (el && el !== document.body && isVisible(el)) cards.push(el);
      }
    }
    cards = [...new Set(cards)];
    return cards.filter((c) => !cards.some((o) => o !== c && o.contains(c)));
  }

  // The review card an element (such as a reply box) belongs to, if any.
  const cardOf = (el) => findCards().find((c) => c.contains(el)) || null;

  function hasOwnerReply(card) {
    if (S.ownerReply.some((s) => card.matches(s)) || qsFirst(card, S.ownerReply)) return true;
    for (const b of card.querySelectorAll("button, [role='button']")) {
      if (S.ownerReplyButtonText.some((p) => p.test(labelOf(b)))) return true;
    }
    for (const el of card.querySelectorAll("*")) {
      const t = (el.textContent || "").trim();
      if (t && t.length < 60 && S.ownerReplyText.some((p) => p.test(t))) return true;
    }
    return false;
  }

  // A button that shares a container with a reply editor is the submit button,
  // which also says "Reply" on Google. Those are never returned.
  function nextToEditor(btn, card) {
    for (let el = btn.parentElement; el && el !== card; el = el.parentElement) {
      if (qsFirst(el, S.replyEditor)) return true;
    }
    return false;
  }

  // A button that sits beside Cancel or Skip is the one that posts ("Reply | Cancel"
  // in a reply box, "Skip | Reply" in the Search pop-up), even while the box itself is
  // briefly gone during a redraw. Buttons that open a reply box stand alone.
  function besideCancel(btn) {
    const row = btn.parentElement;
    if (!row) return false;
    return [...row.querySelectorAll("button, [role='button']")].some(
      (b) => b !== btn && S.cancelButtonText.some((p) => p.test(labelOf(b))),
    );
  }

  function findReplyButton(card) {
    const ok = (b) => b && isVisible(b) && !nextToEditor(b, card) && !besideCancel(b);
    const bySelector = qsAll(card, S.replyButton).find(ok);
    if (bySelector) return bySelector;
    const byText = findButtonByText(card, S.replyButtonText);
    return ok(byText) ? byText : null;
  }

  // The card's own reply box, or one in an open pop-up. A pop-up's box only counts
  // if it isn't showing a different review: on Search the pop-up holds a review
  // of its own, and its box must never be filled with a reply to another one.
  function findEditor(card) {
    const inCard = qsAll(card, S.replyEditor).find(isVisible);
    if (inCard) return inCard;
    const id = reviewId(card);
    for (const dlg of qsAll(document, S.replyDialog)) {
      if (!isVisible(dlg)) continue;
      for (const ed of qsAll(dlg, S.replyEditor)) {
        if (!isVisible(ed)) continue;
        const owner = cardOf(ed);
        if (!owner || reviewId(owner) === id) return ed;
      }
    }
    return null;
  }

  // A card we can act on: the owner hasn't replied, and there's a way to reply.
  const canReply = (card) => !hasOwnerReply(card) && !!(findReplyButton(card) || findEditor(card));

  function readRating(card) {
    const el = qsFirst(card, S.stars);
    if (!el) return null;
    const label = el.getAttribute("aria-label") || el.getAttribute("title") || textOf(el);
    const m = label.match(/\b([1-5])(?:[.,]\d)?\b/);
    return m ? Number(m[1]) : null;
  }

  const readReviewer = (card) => cleanText(qsFirst(card, S.reviewer)).split("\n")[0];

  // Short bits of a card that are never the review itself.
  const NOISE = [
    /^(new\s+)?(edited\s+)?(a|an|one|\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago(\s+on\s+\w+)?$/i,
    /^(yesterday|today|just now|new|edited)$/i,
    /local guide/i,
    /^\d+\s+(reviews?|photos?|videos?)\b/i,
    /^[\d.,\s·•|/★☆]+$/,
    /^(service|meal type|price per person|food|atmosphere|recommended dishes|parking|wait time|noise level|group size|reservation|vegetarian options|dietary restrictions|kid-friendliness|wheelchair accessibility)\b/i,
    /^(dine in|take ?out|takeaway|delivery|breakfast|brunch|lunch|dinner|other|drive[- ]through)$/i,
    /^[$€£¥]/,
    /^\(?(translated by google|original|see original|see translation|show original)\)?$/i,
  ];

  // Backup for when Google renames the review text's class: the review is the
  // longest run of plain text in the card that isn't the name, date, a button,
  // the stars, the owner's reply or the reply box.
  function guessText(card) {
    const exclude = [
      ...qsAll(card, S.stars),
      qsFirst(card, S.reviewer),
      ...qsAll(card, S.ownerReply),
      ...qsAll(card, S.replyEditor),
    ].filter(Boolean);
    const name = readReviewer(card);
    const blocks = new Map();
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const el = n.parentElement;
      const bad = el?.closest(
        "button, [role='button'], a, textarea, script, style, [contenteditable='true'], [aria-hidden='true']",
      );
      if (!el || (bad && card.contains(bad)) || !isVisible(el)) continue;
      if (exclude.some((x) => x.contains(el))) continue;
      let block = el;
      while (block !== card && getComputedStyle(block).display.startsWith("inline")) block = block.parentElement;
      const prev = blocks.get(block) || "";
      // Pieces in separate elements ("NEW" + "1 week ago") read as separate words.
      const sep = n.previousSibling?.nodeName === "BR" ? "\n" : /\w$/.test(prev) && /^\w/.test(n.nodeValue) ? " " : "";
      blocks.set(block, prev + sep + n.nodeValue);
    }
    let best = "";
    for (const raw of blocks.values()) {
      const t = raw.replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
      if (t.length < 2 || t === name) continue;
      if (t.length < 60 && NOISE.some((p) => p.test(t))) continue;
      if (t.length > best.length) best = t;
    }
    return best;
  }

  // The first review-text element with any text wins. If some were found but all
  // are empty, the review has stars only; guessing is left for when none were found.
  function extractText(card) {
    let found = false;
    for (const s of S.reviewText) {
      let els;
      try {
        els = card.querySelectorAll(s);
      } catch {
        continue;
      }
      for (const el of els) {
        found = true;
        const t = cleanText(el);
        if (t) return t;
      }
    }
    return found ? "" : guessText(card);
  }

  // Expands truncated text ("More"), waits for it to render, then reads it.
  async function readText(card) {
    const more =
      qsAll(card, S.moreButton).find(isVisible) || findButtonByText(card, S.moreButtonText);
    if (more) {
      const before = extractText(card).length;
      more.click(); // expands the text; never posts anything
      for (let i = 0; i < 10; i++) {
        await sleep(100);
        if (!isVisible(more) || extractText(card).length > before) break;
      }
    }
    return extractText(card);
  }

  const idCache = new WeakMap();

  // Ids read from the page are read fresh each time: Google can reuse one element
  // for the next review (the Search pop-up does). Only text hashes are cached.
  function pageId(card) {
    for (const attr of S.reviewIdAttr) {
      const id = card.getAttribute(attr) || card.querySelector(`[${attr}]`)?.getAttribute(attr);
      if (id) return id;
    }
    for (const [attr, re] of S.reviewIdData) {
      const m = (card.getAttribute(attr) || "").match(re);
      if (m) return m[1];
    }
    return null;
  }

  function reviewId(card) {
    const id = pageId(card);
    if (id) return id;
    let hash = idCache.get(card);
    if (hash) return hash;
    const key = `${readReviewer(card)}|${readRating(card)}|${extractText(card).slice(0, 40)}`;
    let h = 0;
    for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
    hash = `h${h}`;
    idCache.set(card, hash);
    return hash;
  }

  self.GRR_countCards = () => findCards().filter((c) => canReply(c) || hasOwnerReply(c)).length;

  // ---------- Business name ----------

  // One key per business, so names stay separate when switching accounts.
  function placeKey() {
    const url = new URL(location.href);
    // Search's review frame: /local/business/<listing id>/...
    const listing = url.pathname.match(/\/local\/business\/(\d+)/);
    if (listing) return `listing:${listing[1]}`;
    for (const p of ["lrd", "ludocid", "cid"]) {
      if (url.searchParams.get(p)) return `${p}:${url.searchParams.get(p)}`;
    }
    const maps = url.pathname.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i) || url.href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (maps) return `maps:${maps[1]}`;
    return `${url.host}${url.pathname.replace(/\/u\/\d+/, "")}`;
  }

  // The top page first (on Search the reviews are in a frame of their own), then this one.
  function pageDocs() {
    const docs = [];
    try {
      if (window.top !== window && window.top.document) docs.push(window.top.document);
    } catch {
      /* cross-origin parent */
    }
    docs.push(document);
    return docs;
  }

  // First text, for each selector in turn, that passes `ok` and isn't inside a pop-up.
  function pickText(sels, ok) {
    const popup = S.replyDialog.join(",");
    for (const s of sels) {
      for (const doc of pageDocs()) {
        let els;
        try {
          els = doc.querySelectorAll(s);
        } catch {
          continue;
        }
        for (const el of els) {
          if (el.closest(popup)) continue;
          const t = textOf(el).split("\n")[0].trim();
          if (t && ok(t)) return t;
        }
      }
    }
    return "";
  }

  function detectBusinessName() {
    const ok = (t) => !S.businessNameIgnore.some((p) => p.test(t));
    let name = pickText(S.businessName, ok);
    if (!name) {
      name = document.title.replace(/\s+[-|·]\s+Google.*$/i, "").trim();
      if (!ok(name)) name = "";
    }
    return name;
  }

  // A category has letters and isn't the rating ("4.7"), a count ("(361)") or a reviews link.
  const detectBusinessType = () =>
    pickText(S.businessType, (t) => /\p{L}{3}/u.test(t) && t.length < 60 && !/\breviews?\b/i.test(t));

  // Per-business values (name, type), keyed by place so businesses stay separate.
  async function loadSetting(store, detect) {
    const { [store]: map = {} } = await chrome.storage.local.get(store);
    return map[placeKey()] || detect();
  }

  async function saveSetting(store, value) {
    const { [store]: map = {} } = await chrome.storage.local.get(store);
    map[placeKey()] = value;
    await chrome.storage.local.set({ [store]: map });
  }

  // ---------- Learning from edits ----------

  const MAX_LEARNED = 40;
  const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // A reply the user changed before posting becomes a style example for future drafts.
  // Untouched drafts are not saved, so the model never learns from its own writing.
  async function learnFrom(review) {
    const posted = norm(review.finalText);
    if (!posted || posted === norm(review.draft)) return;
    const reply = asTemplate(review.finalText);
    const { learned = {} } = await chrome.storage.local.get("learned");
    const list = (learned[placeKey()] || []).filter((e) => e.id !== review.id);
    list.unshift({
      id: review.id,
      type: businessType,
      rating: review.rating,
      reviewer: review.reviewer,
      review: (review.text || "").slice(0, 500),
      reply,
      at: Date.now(),
    });
    learned[placeKey()] = list.slice(0, MAX_LEARNED);
    await chrome.storage.local.set({ learned });
    renderLearned();
  }

  // Stored with {{BUSINESS}} in place of the business name, so a renamed business still fits.
  function asTemplate(reply) {
    reply = reply.trim();
    // Whole words only, so a short or odd name can't eat parts of other words.
    if (business.length < 3) return reply;
    return reply.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(business)}(?![\\p{L}\\p{N}])`, "giu"), "{{BUSINESS}}");
  }

  async function renderLearned() {
    if (!ui) return;
    const { learned = {} } = await chrome.storage.local.get("learned");
    const n = (learned[placeKey()] || []).length;
    ui.learned.hidden = !n;
    ui.learnedCount.textContent = `Learned from ${n} of your repl${n === 1 ? "y" : "ies"}`;
  }

  async function forgetLearned() {
    if (!confirm("Forget the replies learned for this business?")) return;
    const { learned = {} } = await chrome.storage.local.get("learned");
    delete learned[placeKey()];
    await chrome.storage.local.set({ learned });
    renderLearned();
  }

  // Track what's in the reply box, since it's gone by the time the post shows up.
  document.addEventListener(
    "input",
    (e) => {
      if (current && !current.done && e.target === findEditor(liveCard(current.card))) {
        current.finalText = editorValue(e.target);
        if (ui) {
          ui.response.value = current.finalText;
          ui.reply.disabled = !current.finalText.trim();
        }
      }
    },
    true,
  );

  // Note when the user clicks Google's own Reply button. In the Search pop-up a
  // posted review just gives way to the next one, the same as Google's Skip, so
  // this is how the two are told apart. The extension's own clicks aren't trusted
  // events; postReply() marks those itself.
  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted || !current || current.done) return;
      const b = e.target.closest?.("button, [role='button']");
      const ed = b && findEditor(liveCard(current.card));
      if (ed && b === findSubmitButton(ed, current.card)) {
        current.submitted = true;
        current.finalText = editorValue(ed);
      }
    },
    true,
  );

  // ---------- Reply box ----------

  // Google redraws review lists (after a post, a cancel or a skip), replacing the
  // elements, and its pop-up fades each review in. So a card we hold may be gone or
  // not shown yet: find the same review on the page again by its id.
  function liveCard(card) {
    if (card.isConnected && isVisible(card)) return card;
    const id = reviewId(card);
    return findCards().find((c) => reviewId(c) === id) || card;
  }

  // Open the review's reply box, waiting out redraws. Clicks Reply at most twice,
  // a few seconds apart, in case the first click landed on an element being replaced.
  async function openReplyBox(card) {
    let clickedAt = -1;
    for (let i = 0; i < 30; i++) {
      const c = liveCard(card);
      const ed = findEditor(c);
      if (ed) return ed;
      // The Search pop-up always shows its reply box; while it's being rebuilt, wait.
      // Nothing in the pop-up is ever clicked to open it.
      if (popupCounter(c)) {
        await sleep(200);
        continue;
      }
      if (clickedAt < 0 || (i - clickedAt >= 12 && clickedAt < 12)) {
        const btn = findReplyButton(c);
        if (btn) {
          btn.click();
          clickedAt = i;
        }
      }
      await sleep(200);
    }
    throw new Error(
      clickedAt < 0
        ? "Couldn't find this review's Reply button. Click Next to move on, or reply on Google directly."
        : "Clicked Reply, but no reply box opened. Click Next to move on, or reply on Google directly.",
    );
  }

  // After a redraw, keep working with the review's current element.
  function followCard(target, ed) {
    const owner = cardOf(ed);
    if (owner) target.card = owner;
    else target.card = liveCard(target.card);
  }

  // Copy text into Google's box without moving focus out of the panel.
  function syncEditor(ed, text) {
    if (ed instanceof HTMLTextAreaElement || ed instanceof HTMLInputElement) {
      const proto = ed instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(ed, text);
    } else {
      ed.textContent = text;
    }
    ed.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    ed.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Google's submit button for an open reply box: the nearest matching button
  // that shares a container with the editor.
  function findSubmitButton(ed, card) {
    for (let el = ed.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const buttons = [
        ...qsAll(el, S.submitButton),
        ...el.querySelectorAll("button, [role='button']"),
      ];
      const btn = buttons.find((b) => isVisible(b) && S.submitButtonText.some((p) => p.test(labelOf(b))));
      if (btn) return btn;
      if (el === card) break;
    }
    return null;
  }

  const isDisabled = (b) => b.disabled || b.getAttribute("aria-disabled") === "true";

  function setEditorText(ed, text) {
    ed.focus();
    const isField = ed instanceof HTMLTextAreaElement || ed instanceof HTMLInputElement;
    if (isField) ed.select();
    else {
      const range = document.createRange();
      range.selectNodeContents(ed);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    // insertText fires real input events, so Google's page sees the change.
    let ok = false;
    try {
      ok = document.execCommand("insertText", false, text);
    } catch {
      ok = false;
    }
    const current = isField ? ed.value : ed.innerText;
    if (ok && current.trim() === text.trim()) return;

    if (isField) {
      const proto = ed instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(ed, text);
    } else {
      ed.textContent = text;
    }
    ed.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    ed.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const editorValue = (ed) =>
    ed instanceof HTMLTextAreaElement || ed instanceof HTMLInputElement ? ed.value : ed.innerText;

  function closeReplyBox(card) {
    const ed = findEditor(card);
    if (!ed) return;
    const scope = card.contains(ed) ? card : ed.closest(S.replyDialog.join(",")) || card;
    const cancel = findButtonByText(scope, S.cancelButtonText);
    if (cancel) cancel.click();
    else setEditorText(ed, "");
  }

  // ---------- State ----------

  const trail = []; // ids of the reviews shown, in order, for Previous and Next
  let pos = -1; // where the current review sits in trail
  const saved = new Map(); // id -> { draft, text } of reviews left without posting
  let current = null; // { card, id, rating, reviewer, text, draft, done }
  let gen = 0; // bumps on every new draft request, so stale answers are dropped
  let dismissed = false;
  let business = "";
  let businessType = "";
  let rules = ""; // the owner's tone and rules for this business, one per line
  let template = ""; // this business's reply template, used word for word when set
  let skipAtOrBelow = 0; // skip reviews with this many stars or fewer (0: skip none)
  let rulesLoaded = false;
  let ui = null;

  // ---------- Panel ----------

  function buildPanel() {
    if (ui) return ui;
    const host = document.createElement("div");
    host.id = "grr-host";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <link rel="stylesheet" href="${chrome.runtime.getURL("styles.css")}">
      <div class="panel" role="region" aria-label="Review replies">
        <header>
          <span class="title">Review replies</span>
          <button class="icon" data-act="min" title="Minimize" aria-label="Minimize">&#8722;</button>
          <button class="icon" data-act="close" title="Close" aria-label="Close">&#215;</button>
        </header>
        <div class="body">
          <label class="biz">Signed as
            <input class="biz-input" type="text" spellcheck="false">
          </label>
          <label class="biz">Type
            <input class="type-input" type="text" spellcheck="false" placeholder="e.g. Dentist, Pizza restaurant">
          </label>
          <details class="rules">
            <summary>Tone and rules <span class="rules-state"></span></summary>
            <label class="field-label">Reply template
              <textarea class="template-input" rows="3" aria-label="Reply template for this business"
                placeholder="Empty: the AI writes each reply"></textarea>
            </label>
            <p class="hint">Sentences with {review} or {name} stay as written; the rest is reworded a little each time, then signed "The … Team". {review}: "5-star review" or "great review" · {name}: first name · {business}: business name</p>
            <label class="field-label">Rules
              <textarea class="rules-input" rows="3" aria-label="Rules for this business"
                placeholder="For example: Skip reviews of 3 stars or less."></textarea>
            </label>
            <div class="rules-actions">
              <span class="rules-saved" role="status"></span>
              <button data-act="save-rules">Save</button>
            </div>
          </details>
          <div class="review" hidden>
            <div class="meta"><span class="stars"></span><span class="who"></span></div>
            <div class="snippet"></div>
          </div>
          <textarea class="response" rows="5" placeholder="Response" aria-label="Response"></textarea>
          <div class="status" role="status"></div>
          <div class="row">
            <input class="direction" type="text" placeholder="Direction (optional)">
            <button data-act="rethink">Rethink</button>
          </div>
          <div class="row">
            <button data-act="prev" disabled>Previous</button>
            <button data-act="next">Next</button>
            <button data-act="restart" hidden>Start over</button>
            <span class="left"></span>
            <button data-act="reply" class="primary" disabled>Reply</button>
          </div>
          <p class="learned" hidden><span class="learned-count"></span><button class="link" data-act="forget">Forget</button></p>
        </div>
      </div>`;
    document.documentElement.appendChild(host);

    const $ = (s) => root.querySelector(s);
    ui = {
      host,
      panel: $(".panel"),
      biz: $(".biz-input"),
      type: $(".type-input"),
      rules: $(".rules-input"),
      rulesState: $(".rules-state"),
      rulesSaved: $(".rules-saved"),
      template: $(".template-input"),
      learned: $(".learned"),
      learnedCount: $(".learned-count"),
      review: $(".review"),
      stars: $(".stars"),
      who: $(".who"),
      snippet: $(".snippet"),
      response: $(".response"),
      reply: $("[data-act=reply]"),
      status: $(".status"),
      direction: $(".direction"),
      rethink: $("[data-act=rethink]"),
      prev: $("[data-act=prev]"),
      next: $("[data-act=next]"),
      restart: $("[data-act=restart]"),
      left: $(".left"),
    };

    root.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (act === "min") ui.panel.classList.toggle("collapsed");
      if (act === "close") hidePanel();
      if (act === "rethink") rethink();
      if (act === "prev") goPrev();
      if (act === "next") goNext();
      if (act === "reply") postReply();
      if (act === "forget") forgetLearned();
      if (act === "save-rules") saveRules(true);
      if (act === "restart") {
        pos = -1;
        goNext();
      }
    });
    ui.direction.addEventListener("keydown", (e) => {
      if (e.key === "Enter") rethink();
    });
    // Edits in the panel's Response box are copied into Google's reply box as you type.
    ui.response.addEventListener("input", () => {
      if (!current || current.done) return;
      current.finalText = ui.response.value;
      const ed = findEditor(liveCard(current.card));
      if (ed) syncEditor(ed, ui.response.value);
      ui.reply.disabled = !ui.response.value.trim();
    });
    ui.biz.addEventListener("change", () => {
      business = ui.biz.value.trim();
      saveSetting("names", business);
    });
    ui.type.addEventListener("change", () => {
      businessType = ui.type.value.trim();
      saveSetting("types", businessType);
    });
    // Rules are saved by the Save button (which also redrafts), by Ctrl+Enter, and
    // quietly whenever the box loses focus, so nothing typed is lost.
    const unsaved = () => (ui.rulesSaved.textContent = "Not saved yet");
    ui.rules.addEventListener("input", unsaved);
    ui.template.addEventListener("input", unsaved);
    ui.template.addEventListener("change", () => saveRules(false));
    ui.rules.addEventListener("change", () => saveRules(false));
    for (const box of [ui.rules, ui.template]) {
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) saveRules(true);
      });
    }
    makeDraggable(ui.panel, root.querySelector("header"));
    // Keep Google's keyboard shortcuts from firing while typing in the panel.
    for (const ev of ["keydown", "keyup", "keypress"]) {
      root.addEventListener(ev, (e) => e.stopPropagation());
    }
    return ui;
  }

  // Drag the panel by its header. The position is remembered.
  function makeDraggable(panel, handle) {
    const place = (x, y) => {
      x = Math.max(0, Math.min(x, innerWidth - panel.offsetWidth));
      y = Math.max(0, Math.min(y, innerHeight - 40));
      Object.assign(panel.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto" });
    };
    chrome.storage.local.get("panelPos").then(({ panelPos }) => {
      if (panelPos) place(panelPos.x, panelPos.y);
    });
    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      const r = panel.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => place(ev.clientX - dx, ev.clientY - dy);
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        const p = panel.getBoundingClientRect();
        chrome.storage.local.set({ panelPos: { x: p.left, y: p.top } });
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }

  // If the reply box (and the Reply button under it) sits behind the panel, scroll it clear.
  function keepClearOfPanel(ed) {
    if (!ui || ui.host.hidden) return;
    // The part that must stay visible: the right side of the box and the button row
    // under it, where Google puts Reply.
    const overlaps = () => {
      const box = ed.getBoundingClientRect();
      const p = ui.panel.getBoundingClientRect();
      const left = Math.max(box.left, box.right - 260);
      return left < p.right && box.right > p.left && box.bottom + 60 > p.top && box.top < p.bottom;
    };
    if (!overlaps()) return;
    const box = ed.getBoundingClientRect();
    const p = ui.panel.getBoundingClientRect();
    const spaceAbove = p.top - 20;
    // Scroll so the button row ends just above the panel, or the box sits near the top.
    scrollAllBy(ed, spaceAbove > box.height + 60 ? box.bottom + 60 - spaceAbove : box.top - 80);

    // Still covered (e.g. the last review can't scroll further): move the panel to
    // the left edge, and if that doesn't help either, minimize it.
    if (overlaps()) Object.assign(ui.panel.style, { left: "20px", right: "auto" });
    if (overlaps()) {
      ui.panel.classList.add("collapsed");
      ui.panel.dataset.autoCollapsed = "1";
    }
  }

  // Scroll whichever ancestor actually scrolls (Google lists scroll inside a div).
  function scrollAllBy(el, dy) {
    for (let n = el.parentElement; n; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
        n.scrollBy({ top: dy });
        return;
      }
    }
    scrollBy({ top: dy });
  }

  async function showPanel() {
    dismissed = false;
    buildPanel();
    ui.host.hidden = false;
    if (!business) {
      business = await loadSetting("names", detectBusinessName);
      ui.biz.value = business;
    }
    if (!businessType) {
      businessType = await loadSetting("types", detectBusinessType);
      ui.type.value = businessType;
    }
    if (!rulesLoaded) {
      rulesLoaded = true;
      rules = await loadSetting("rules", () => "");
      // Older versions kept the star filter in a separate setting: write it into the rules.
      const oldSkip = Number(await loadSetting("skips", () => 0)) || 0;
      if (oldSkip && !readSkip(rules)) {
        rules = `${rules}\nSkip reviews of ${oldSkip} star${oldSkip === 1 ? "" : "s"} or less.`.trim();
        await saveSetting("rules", rules);
        await saveSetting("skips", 0);
      }
      skipAtOrBelow = readSkip(rules);
      template = await loadSetting("templates", () => "");
      ui.template.value = template;
      ui.rules.value = rules;
      renderRules();
    }
    renderLearned();
  }

  function hidePanel() {
    dismissed = true;
    gen++;
    if (ui) ui.host.hidden = true;
  }

  // Rules split into sentences, each line on its own.
  const sentences = (text) =>
    (text || "")
      .split("\n")
      .flatMap((line) => line.split(/(?<=[.!?])\s+/))
      .map((x) => x.trim())
      .filter(Boolean);

  // A sentence asking to skip reviews by stars: "Skip any reviews that are 3 stars
  // or less", "skip reviews below 4 stars", "skip 1-star reviews".
  function skipOf(sentence) {
    if (!/\bskip/i.test(sentence)) return 0;
    let m = sentence.match(/\b([1-4])[\s-]*stars?\b.*?\b(?:or|and)\s+(?:less|fewer|lower|below|under)\b/i);
    if (m) return Number(m[1]);
    m = sentence.match(/\b(?:below|under|less than|fewer than|lower than)\s+([2-5])[\s-]*stars?\b/i);
    if (m) return Number(m[1]) - 1;
    m = sentence.match(/\b1[\s-]*star\b/i);
    return m ? 1 : 0;
  }

  // The star filter the rules ask for (0: none). The highest one wins.
  const readSkip = (text) => Math.max(0, ...sentences(text).map(skipOf));

  // The rules the AI gets: skip sentences are handled by the extension, not the writing.
  const rulesForAI = (text) =>
    (text || "")
      .split("\n")
      .map((line) => line.split(/(?<=[.!?])\s+/).filter((x) => !skipOf(x)).join(" ").trim())
      .filter(Boolean)
      .join("\n");

  // The summary line says what's set for this business, in words, so it's clear what
  // the extension understood.
  function renderRules() {
    if (!ui) return;
    const parts = [];
    if (template) parts.push("template");
    if (skipAtOrBelow) parts.push(`skips ${skipAtOrBelow}★${skipAtOrBelow < 5 && skipAtOrBelow > 1 ? " or less" : ""}`);
    const n = sentences(rulesForAI(rules)).length;
    if (n) parts.push(`${n} rule${n === 1 ? "" : "s"}`);
    ui.rulesState.textContent = parts.length ? `(${parts.join(", ")})` : "(none)";
  }

  // Save this business's template and rules. With `redraft`, apply them to the review
  // on screen: move past it if it's now skipped, or redraft it unless the user edited it.
  async function saveRules(redraft) {
    rules = ui.rules.value.trim();
    skipAtOrBelow = readSkip(rules);
    template = ui.template.value.trim();
    await saveSetting("templates", template);
    await saveSetting("rules", rules);
    renderRules();
    ui.rulesSaved.textContent = skipAtOrBelow
      ? `Saved. Skipping reviews of ${skipAtOrBelow} star${skipAtOrBelow === 1 ? "" : "s"}${skipAtOrBelow > 1 ? " or less" : ""}.`
      : "Saved";
    if (!redraft || !current || current.done) return;
    if (skippedByRating(current.card)) {
      setStatus(`Saved. Skipping this ${current.rating}-star review…`, "ok");
      return goNext();
    }
    if (norm(ui.response.value) === norm(current.draft)) {
      generate();
    } else {
      setStatus("Saved. You've edited this reply, so click Rethink to redraft it with the new rules.", "ok");
    }
  }

  // Reviews the business's Skip setting passes over. Unknown ratings are never skipped.
  function skippedByRating(card) {
    if (!skipAtOrBelow) return false;
    const r = readRating(card);
    return r != null && r <= skipAtOrBelow;
  }

  function setStatus(msg, kind = "info") {
    if (!ui) return;
    ui.status.textContent = msg;
    ui.status.className = `status ${kind}`;
  }

  function renderReview() {
    if (!ui) return;
    ui.restart.hidden = true;
    ui.prev.disabled = !trail.slice(0, Math.max(pos, 0)).some(openCard);
    if (!current) {
      ui.review.hidden = true;
      ui.left.textContent = "";
      return;
    }
    ui.review.hidden = false;
    const r = current.rating;
    ui.stars.textContent = r ? "★".repeat(r) + "☆".repeat(5 - r) : "No rating";
    ui.who.textContent = current.reviewer || "";
    ui.snippet.textContent = current.text || "Stars only, no written review";
    const left = remaining();
    ui.left.textContent = left ? `${left} more` : "Last one";
  }

  const setBusy = (busy) => {
    if (!ui) return;
    ui.rethink.disabled = busy;
    ui.reply.disabled = busy || !ui.response.value.trim();
  };

  // ---------- Flow ----------

  // The card for a review id, if it's still on the page and unanswered.
  function openCard(id) {
    const c = findCards().find((x) => reviewId(x) === id);
    return c && canReply(c) ? c : null;
  }

  // "3 of 30 reviews" in the Search pop-up, as [3, 30].
  function popupCounter(card) {
    for (const el of card.querySelectorAll("div, span")) {
      if (el.children.length) continue;
      const m = textOf(el).match(S.counterText);
      if (m) return [Number(m[1]), Number(m[2])];
    }
    return null;
  }

  // Unanswered reviews ahead: ones not shown yet, plus skipped ones after this one.
  // The Search pop-up shows one review at a time, so there its own counter is used.
  function remaining() {
    const counter = current && popupCounter(current.card);
    if (counter) return Math.max(0, counter[1] - counter[0]);
    return findCards().filter((c) => {
      if (!canReply(c) || skippedByRating(c)) return false;
      const i = trail.indexOf(reviewId(c));
      return i === -1 || i > pos;
    }).length;
  }

  async function loadMore() {
    const box = qsFirst(document, S.scrollContainer);
    const before = findCards().length;
    if (box) box.scrollTop = box.scrollHeight;
    else findCards().at(-1)?.scrollIntoView({ block: "end" });
    await sleep(1500);
    return findCards().length > before;
  }

  // Leave the current review: keep its reply text for later and close Google's box.
  // Returns what to wait for when the page needs a moment to move on.
  function leaveCurrent() {
    if (!current || current.done) return null;
    const text = ui ? ui.response.value : current.finalText;
    if (text.trim()) saved.set(current.id, { draft: current.draft, text });
    closeReplyBox(liveCard(current.card));
    // In the Search pop-up, Skip swaps the next review into the same place.
    return popupCounter(current.card) ? { card: current.card, id: current.id } : null;
  }

  // Wait (up to a few seconds) for the pop-up to stop showing the review just left.
  async function waitToMoveOn(left) {
    for (let i = 0; i < 30; i++) {
      if (!left.card.isConnected || !isVisible(left.card) || reviewId(left.card) !== left.id) return;
      await sleep(100);
    }
  }

  function clearCurrent() {
    current = null;
    renderReview();
    if (!ui) return;
    ui.direction.value = "";
    ui.response.value = "";
    ui.reply.disabled = true;
    if (ui.panel.dataset.autoCollapsed) {
      ui.panel.classList.remove("collapsed");
      delete ui.panel.dataset.autoCollapsed;
    }
  }

  // Next: a skipped review further along, else a new one further down the list.
  async function goNext() {
    const left = leaveCurrent();
    const my = ++gen;
    clearCurrent();
    setStatus("Finding the next review…", "busy");
    if (left) {
      await waitToMoveOn(left);
      if (my !== gen) return;
    }

    for (let i = pos + 1; i < trail.length; i++) {
      const c = openCard(trail[i]);
      if (c && !skippedByRating(c)) {
        pos = i;
        return showCard(c, my);
      }
    }

    let card = null;
    let passed = 0; // reviews passed over by the Skip setting
    for (let attempt = 0; attempt < 3 && !card; ) {
      const cards = findCards();
      card = cards.find((c) => canReply(c) && !trail.includes(reviewId(c)) && !skippedByRating(c));
      if (card) break;
      // The Search pop-up shows one review at a time: press its Skip to get past
      // a review the setting skips. Skip never posts anything.
      const popup = cards.find((c) => canReply(c) && skippedByRating(c) && popupCounter(c));
      const skipBtn = popup && findButtonByText(popup, S.cancelButtonText);
      if (skipBtn && passed < 200) {
        passed++;
        setStatus(`Skipping reviews of ${skipAtOrBelow} star${skipAtOrBelow === 1 ? "" : "s"} or less (${passed})…`, "busy");
        const id = reviewId(popup);
        skipBtn.click();
        await waitToMoveOn({ card: popup, id });
        if (my !== gen) return;
        continue;
      }
      attempt++;
      if (!(await loadMore())) break;
      if (my !== gen) return;
    }

    if (!card) {
      pos = trail.length;
      renderReview();
      const skippedCount = trail.filter((id) => {
        const c = openCard(id);
        return c && !skippedByRating(c);
      }).length;
      const lowRated = findCards().some((c) => canReply(c) && skippedByRating(c));
      if (skippedCount) {
        setStatus(`No more unanswered reviews. You skipped ${skippedCount}.`, "done");
        ui.restart.hidden = false;
      } else if (!findCards().length) {
        setStatus("No reviews found on this page. Open the business's Reviews list.", "error");
      } else if (lowRated || passed) {
        setStatus("No unanswered reviews left that this business's Skip setting allows.", "done");
      } else {
        setStatus("No unanswered reviews found. All caught up.", "done");
      }
      return;
    }

    trail.push(reviewId(card));
    pos = trail.length - 1;
    return showCard(card, my);
  }

  // Previous: the closest earlier review that is still unanswered.
  async function goPrev() {
    for (let i = Math.min(pos, trail.length) - 1; i >= 0; i--) {
      const c = openCard(trail[i]);
      if (!c) continue;
      leaveCurrent();
      const my = ++gen;
      clearCurrent();
      setStatus("Going back…", "busy");
      pos = i;
      return showCard(c, my);
    }
  }

  async function showCard(card, my) {
    card.scrollIntoView({ block: "center", behavior: "smooth" });
    const text = await readText(card);
    if (my !== gen) return;
    current = {
      card,
      id: reviewId(card),
      rating: readRating(card),
      reviewer: readReviewer(card),
      text,
      draft: "",
      finalText: "",
      done: false,
    };
    renderReview();

    let ed;
    try {
      ed = await openReplyBox(card);
    } catch (err) {
      setStatus(err.message, "error");
      return;
    }
    if (my !== gen) return;
    // Follow the review to the element its reply box is in: a redrawn copy, or on
    // Search a pop-up of its own when Reply was clicked in the reviews list.
    followCard(current, ed);

    // Coming back to a review: restore what was in the box instead of drafting again.
    const prior = saved.get(current.id);
    if (prior) {
      setEditorText(ed, prior.text);
      current.draft = prior.draft;
      current.finalText = editorValue(ed);
      ui.response.value = current.finalText;
      ui.reply.disabled = !current.finalText.trim();
      keepClearOfPanel(ed);
      setStatus("Ready", "ok");
      return;
    }
    await generate();
  }

  async function generate(previousDraft = "", direction = "") {
    if (!current) return;
    const my = ++gen;
    const target = current;
    setBusy(true);
    setStatus("Thinking…", "busy");

    let resp;
    try {
      resp = await chrome.runtime.sendMessage({
        type: "draft",
        business: business || "our business",
        businessType,
        rules: rulesForAI(rules),
        template,
        placeKey: placeKey(),
        rating: target.rating,
        reviewer: target.reviewer,
        text: target.text,
        previousDraft,
        direction,
      });
    } catch {
      resp = { ok: false, error: "The extension was reloaded. Refresh this page." };
    }
    if (my !== gen || target !== current) return;
    setBusy(false);

    if (!resp?.ok) {
      setStatus(resp?.error || "Something went wrong getting a draft.", "error");
      return;
    }
    try {
      const ed = await openReplyBox(target.card);
      followCard(target, ed);
      setEditorText(ed, resp.text);
      target.draft = resp.text;
      target.finalText = editorValue(ed);
      ui.response.value = target.finalText;
      ui.reply.disabled = false;
      keepClearOfPanel(ed);
      setStatus("Ready", "ok");
    } catch (err) {
      setStatus(err.message, "error");
    }
  }

  function rethink() {
    if (!current) return;
    const ed = findEditor(liveCard(current.card));
    const previous = ui.response.value.trim() || (ed && editorValue(ed).trim()) || current.draft;
    generate(previous, ui.direction.value.trim());
  }

  // Panel Reply button: one click posts this one reply by pressing Google's own button.
  async function postReply() {
    if (!current || current.done || current.posting) return;
    const target = current;
    const text = ui.response.value.trim();
    if (!text) return setStatus("The response is empty.", "error");
    target.posting = true;
    ui.reply.disabled = true;
    setStatus("Posting…", "busy");
    try {
      const ed = await openReplyBox(target.card);
      followCard(target, ed);
      if (norm(editorValue(ed)) !== norm(text)) setEditorText(ed, text);
      target.finalText = text;
      let btn = null;
      for (let i = 0; i < 10; i++) {
        btn = findSubmitButton(ed, target.card);
        if (btn && !isDisabled(btn)) break;
        await sleep(150);
      }
      if (!btn) throw new Error("Couldn't find Google's Reply button. Selectors may need updating.");
      if (isDisabled(btn)) throw new Error("Google's Reply button is disabled. Try typing in its box.");
      btn.click();
    } catch (err) {
      target.posting = false;
      ui.reply.disabled = false;
      return setStatus(err.message, "error");
    }
    // checkPosted() sees the reply appear and moves on. If it never does, let the user retry.
    setTimeout(() => {
      if (target === current && !target.done) {
        target.posting = false;
        ui.reply.disabled = false;
        setStatus("The reply didn't show up on the page. Check it, then try again.", "error");
      }
    }, 15000);
  }

  // ---------- Watching the page ----------

  let missingChecks = 0;

  function checkPosted() {
    if (!current || current.done) return;
    // The Search pop-up reuses its element for the next review, so the card must
    // still show this review, not just still be on the page.
    const card =
      current.card.isConnected && isVisible(current.card) && reviewId(current.card) === current.id
        ? current.card
        : findCards().find((c) => reviewId(c) === current.id);
    if (card) {
      missingChecks = 0;
      current.card = card;
      if (!hasOwnerReply(card)) return;
    } else if (++missingChecks < 2) {
      // Could be a re-render. Look again shortly, even if the page goes quiet.
      setTimeout(checkPosted, 800);
      return;
    }
    current.done = true;
    missingChecks = 0;
    gen++;
    // The review left the page without a post: the user pressed Google's Skip.
    if (!card && !current.posting && !current.submitted) {
      setStatus("Skipped. Moving to the next review…", "info");
      setTimeout(goNext, 300);
      return;
    }
    // The owner reply appeared (or the review left after a post): the user posted it.
    learnFrom(current);
    setStatus("Posted. Moving to the next review…", "ok");
    setTimeout(goNext, 1200);
  }

  let pending = null;
  const observer = new MutationObserver((mutations) => {
    if (ui && mutations.every((m) => ui.host.contains(m.target))) return;
    clearTimeout(pending);
    pending = setTimeout(onPageChange, 500);
  });

  function onPageChange() {
    if (ui && !ui.host.hidden) {
      checkPosted();
      return;
    }
    // Auto-start the first time reviews with Reply buttons show up (owner view).
    if (!dismissed && !ui && findCards().some(canReply)) {
      showPanel().then(goNext);
    }
  }

  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  onPageChange();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "show") return;
    showPanel().then(() => {
      if (msg.noReviews && !findCards().length) {
        setStatus("No reviews found on this page. Open the business's Reviews list.", "error");
      } else if (!current || current.done) {
        goNext();
      }
    });
  });
})();
