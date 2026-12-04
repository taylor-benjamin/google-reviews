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

  function findCards() {
    let cards = qsAll(document, S.reviewCard);
    if (!cards.length) {
      // Fallback when class names change: start from Reply buttons and walk up to
      // the nearest ancestor that also holds a star rating.
      const buttons = [...document.querySelectorAll("button, [role='button']")].filter(
        (b) => S.replyButtonText.some((p) => p.test(labelOf(b))),
      );
      for (const b of buttons) {
        let el = b.parentElement;
        while (el && el !== document.body && !qsFirst(el, S.stars)) el = el.parentElement;
        if (el && el !== document.body) cards.push(el);
      }
    }
    cards = [...new Set(cards)];
    return cards.filter((c) => !cards.some((o) => o !== c && o.contains(c)));
  }

  function hasOwnerReply(card) {
    if (qsFirst(card, S.ownerReply)) return true;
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

  function findReplyButton(card) {
    const ok = (b) => b && isVisible(b) && !nextToEditor(b, card);
    const bySelector = qsAll(card, S.replyButton).find(ok);
    if (bySelector) return bySelector;
    const byText = findButtonByText(card, S.replyButtonText);
    return ok(byText) ? byText : null;
  }

  function findEditor(card) {
    const inCard = qsAll(card, S.replyEditor).find(isVisible);
    if (inCard) return inCard;
    for (const dlg of qsAll(document, S.replyDialog)) {
      if (!isVisible(dlg)) continue;
      const ed = qsAll(dlg, S.replyEditor).find(isVisible);
      if (ed) return ed;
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

  const readReviewer = (card) => textOf(qsFirst(card, S.reviewer)).split("\n")[0];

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

  const extractText = (card) => textOf(qsFirst(card, S.reviewText)) || guessText(card);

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

  function reviewId(card) {
    let id = idCache.get(card);
    if (id) return id;
    for (const attr of S.reviewIdAttr) {
      id = card.getAttribute(attr);
      if (id) break;
    }
    if (!id) {
      const key = `${readReviewer(card)}|${readRating(card)}|${extractText(card).slice(0, 40)}`;
      let h = 0;
      for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
      id = `h${h}`;
    }
    idCache.set(card, id);
    return id;
  }

  self.GRR_countCards = () => findCards().filter((c) => canReply(c) || hasOwnerReply(c)).length;

  // ---------- Business name ----------

  // One key per business, so names stay separate when switching accounts.
  function placeKey() {
    const url = new URL(location.href);
    for (const p of ["lrd", "ludocid", "cid"]) {
      if (url.searchParams.get(p)) return `${p}:${url.searchParams.get(p)}`;
    }
    const maps = url.pathname.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i) || url.href.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (maps) return `maps:${maps[1]}`;
    return `${url.host}${url.pathname.replace(/\/u\/\d+/, "")}`;
  }

  function detectBusinessName() {
    let name = textOf(qsFirst(document, S.businessName));
    if (!name) {
      try {
        name = textOf(qsFirst(window.top.document, S.businessName));
      } catch {
        /* cross-origin parent */
      }
    }
    if (!name) name = document.title.replace(/\s+[-|·]\s+Google.*$/i, "");
    return name.split("\n")[0].trim();
  }

  function detectBusinessType() {
    let el = qsFirst(document, S.businessType);
    if (!el) {
      try {
        el = qsFirst(window.top.document, S.businessType);
      } catch {
        /* cross-origin parent */
      }
    }
    return textOf(el).split("\n")[0].trim();
  }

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

  const MAX_LEARNED = 25;
  const norm = (t) => (t || "").replace(/\s+/g, " ").trim();
  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // A reply the user changed before posting becomes a style example for future drafts.
  // Untouched drafts are not saved, so the model never learns from its own writing.
  async function learnFrom(review) {
    const posted = norm(review.finalText);
    if (!posted || posted === norm(review.draft)) return;
    let reply = review.finalText.trim();
    if (business) reply = reply.replace(new RegExp(escapeRe(business), "gi"), "{{BUSINESS}}");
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

  async function renderLearned() {
    if (!ui) return;
    const { learned = {} } = await chrome.storage.local.get("learned");
    const n = (learned[placeKey()] || []).length;
    ui.learned.hidden = !n;
    ui.learnedCount.textContent = `Learned from ${n} edited repl${n === 1 ? "y" : "ies"}`;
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
      if (current && !current.done && e.target === findEditor(current.card)) {
        current.finalText = editorValue(e.target);
        if (ui) {
          ui.response.value = current.finalText;
          ui.reply.disabled = !current.finalText.trim();
        }
      }
    },
    true,
  );

  // ---------- Reply box ----------

  async function openReplyBox(card) {
    let ed = findEditor(card);
    if (ed) return ed;
    const btn = findReplyButton(card);
    if (!btn) throw new Error("Couldn't find the Reply button. Selectors may need updating.");
    btn.click();
    for (let i = 0; i < 20; i++) {
      await sleep(200);
      ed = findEditor(card);
      if (ed) return ed;
    }
    throw new Error("Couldn't find the reply box. Selectors may need updating.");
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
      const ed = findEditor(current.card);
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
    renderLearned();
  }

  function hidePanel() {
    dismissed = true;
    gen++;
    if (ui) ui.host.hidden = true;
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

  // Unanswered reviews ahead: ones not shown yet, plus skipped ones after this one.
  const remaining = () =>
    findCards().filter((c) => {
      if (!canReply(c)) return false;
      const i = trail.indexOf(reviewId(c));
      return i === -1 || i > pos;
    }).length;

  async function loadMore() {
    const box = qsFirst(document, S.scrollContainer);
    const before = findCards().length;
    if (box) box.scrollTop = box.scrollHeight;
    else findCards().at(-1)?.scrollIntoView({ block: "end" });
    await sleep(1500);
    return findCards().length > before;
  }

  // Leave the current review: keep its reply text for later and close Google's box.
  function leaveCurrent() {
    if (!current || current.done) return;
    const text = ui ? ui.response.value : current.finalText;
    if (text.trim()) saved.set(current.id, { draft: current.draft, text });
    closeReplyBox(current.card);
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
    leaveCurrent();
    const my = ++gen;
    clearCurrent();
    setStatus("Finding the next review…", "busy");

    for (let i = pos + 1; i < trail.length; i++) {
      const c = openCard(trail[i]);
      if (c) {
        pos = i;
        return showCard(c, my);
      }
    }

    let card = null;
    for (let attempt = 0; attempt < 3 && !card; attempt++) {
      card = findCards().find((c) => canReply(c) && !trail.includes(reviewId(c)));
      if (!card && !(await loadMore())) break;
      if (my !== gen) return;
    }

    if (!card) {
      pos = trail.length;
      renderReview();
      const skippedCount = trail.filter(openCard).length;
      if (skippedCount) {
        setStatus(`No more unanswered reviews. You skipped ${skippedCount}.`, "done");
        ui.restart.hidden = false;
      } else if (!findCards().length) {
        setStatus("No reviews found on this page. Open the business's Reviews list.", "error");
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
    const ed = findEditor(current.card);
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
    const card = current.card.isConnected
      ? current.card
      : findCards().find((c) => reviewId(c) === current.id);
    if (card) {
      missingChecks = 0;
      current.card = card;
      if (!hasOwnerReply(card)) return;
    } else if (++missingChecks < 2) {
      return; // could be a re-render; check again before deciding
    }
    // The owner reply appeared (or the review left the list): the user posted it.
    current.done = true;
    missingChecks = 0;
    learnFrom(current);
    gen++;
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
