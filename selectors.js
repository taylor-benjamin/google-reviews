/*
 * Every DOM selector the extension uses lives here.
 *
 * Google changes its layout often. When something stops working, this is the
 * only file that should need editing. Each field is a list tried in order: the
 * first selector that matches wins, so put the most specific ones first.
 *
 * Text patterns (the *Text fields) are a fallback for when class names change:
 * they match a button's or label's visible text or aria-label.
 */
(() => {
  // Shared defaults. Profiles below override individual fields.
  const base = {
    // One element per review. Matches from every selector are combined; only
    // visible ones that hold a star rating count, and nested matches collapse
    // to the outermost.
    reviewCard: [
      "div.jftiEf[data-review-id]",          // Google Maps review card
      "c-wiz[data-has-reply]",               // Search owner view: the "Reply to review" pop-up
      "div.kx2i0d",                          // Search owner view: one review in the reviews list
      "div[data-review-id]",
      ".gws-localreviews__google-review",    // Google Search reviews dialog
      "[data-grr-review]",
    ],

    // Stable id for a review, read from the card or, failing that, from an element
    // inside it. Falls back to a text hash.
    reviewIdAttr: ["data-review-id", "data-rid", "data-grr-review"],
    // Attributes that hold the id among other data (the Search pop-up's data-p).
    reviewIdData: [["data-p", /"(Ci[\w-]{20,})"/]],

    // Review body text. The first one with any text wins. Hidden ones count: on
    // Search the full text sits in a hidden element next to a shortened one.
    reviewText: [
      ".wiI7pd",
      "article [jsname='PBWx0c']",          // Search owner view: full text
      "article [jsname='lvvS4b']",          // Search owner view: shortened text
      ".review-full-text",
      "[data-expandable-section] span",
      "[data-grr-text]",
    ],
    // Left out when reading review text: sub-ratings ("Food: 5/5"), links like
    // "View full review", and icon glyphs.
    reviewTextDrop: [".fjB0Xb", "a[role='button']", "button", "[aria-hidden='true']", ".google-symbols"],

    // "More" link that expands truncated review text. Safe to click.
    moreButton: [
      "button.w8nwRe",
      "button[aria-label='See more']",
      "a.review-more-link",
    ],
    moreButtonText: [/^more$/i, /^see more$/i],

    // Star rating. The number is read from aria-label ("4 stars", "Rated 4.0 out of 5").
    stars: [
      "span.kvMYJc[role='img']",
      "[role='img'][aria-label*='star' i]",
      "[aria-label*='out of 5' i]",
      "[aria-label*='Rated' i]",
    ],

    // Reviewer display name.
    reviewer: [".d4r55", ".TSUbDb", "a[href*='/contrib/']", "[data-grr-reviewer]"],

    // Present inside a card (or on it) once the owner has replied.
    ownerReply: [".CDe7pd", ".LfKETd", "[data-owner-response]", "[data-has-reply='true']", ".uZ1mGe"],
    ownerReplyText: [/^response from the owner/i, /^your (reply|response)/i, /\(owner\)$/i],
    // The text of the owner's posted reply, used to learn from past replies.
    ownerReplyBody: [".uZ1mGe", ".CDe7pd .body", ".CDe7pd .wiI7pd", "[data-owner-response]"],

    // Buttons that only appear under a reply the owner already posted.
    ownerReplyButtonText: [/^edit$/i, /^delete$/i],

    // Button that OPENS the reply box. The extension never clicks a submit button.
    replyButton: [
      "button[aria-label^='Reply' i]",
      "button[data-grr-open-reply]",
    ],
    replyButtonText: [/^reply$/i, /^reply to review$/i, /^respond$/i],

    // The reply editor once open. Searched inside the card first, then in any open dialog.
    replyEditor: [
      "textarea",
      "[contenteditable='true'][role='textbox']",
      "[contenteditable='true']",
    ],
    replyDialog: ["[role='dialog']", "[aria-modal='true']"],

    // Google's button that posts the reply. Only pressed when the user clicks Reply
    // in the panel. Searched for next to the open reply box, nearest first.
    submitButton: ["button[data-grr-submit]"],
    submitButtonText: [/^reply$/i, /^post$/i, /^post reply$/i, /^submit$/i, /^publish$/i, /^send$/i],

    // Cancel button for the open reply box, used when skipping a review. On Search
    // the pop-up's Skip button moves it on to the next review.
    cancelButtonText: [/^cancel$/i, /^discard$/i, /^skip$/i],

    // "1 of 30 reviews" in the Search pop-up, used for the count of reviews left.
    counterText: /^(\d+) of (\d+) reviews?$/i,

    // Business name shown on the page. Read from the top page first, since on
    // Search the reviews sit in a frame of their own. Anything inside a pop-up
    // is skipped, and so are headings that are never a business name.
    businessName: ["h1.DUwDvf", "[data-attrid='title']", "h1"],
    businessNameIgnore: [/^(search results|accessibility links|reply to reviews?|reviews?|all reviews)$/i],

    // Business category ("Bakery", "Dentist"), used to pick matching example replies.
    // Optional: the user can type it in the panel instead.
    businessType: ["button.DkEaL", "[data-attrid='subtitle'] span", "[data-business-type]"],

    // Scrollable list of reviews, scrolled to load more when none are left.
    scrollContainer: ["div.m6QErb.DxyBCb", "[role='feed']", ".review-dialog-list"],
  };

  const profiles = [
    {
      id: "mock",
      test: (loc) => loc.protocol === "file:" || /\/mock\/reviews\.html$/.test(loc.pathname),
      // The mock imitates Google Maps markup, so it uses the defaults.
    },
    {
      id: "business",
      test: (loc) => loc.hostname === "business.google.com",
      businessName: ["[data-business-name]", "header h1", "h1", "h2"],
    },
    {
      id: "google",
      test: (loc) => /(^|\.)google\.[a-z.]+$/.test(loc.hostname),
    },
  ];

  self.GRR_SELECTORS = {
    profileFor(loc) {
      const p = profiles.find((x) => x.test(loc));
      return p ? { ...base, ...p } : null;
    },
  };
})();
