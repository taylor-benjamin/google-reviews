# Review Reply Helper

A Chrome extension that drafts replies to Google reviews with an AI model that runs on your own computer.

Open a business's Google reviews and it does three things:

1. Finds the first review with no reply.
2. Opens Google's reply box and writes a draft into it.
3. Waits for you. **You read the draft, edit it if you like, and click Reply**, either in the extension's panel or Google's own button. Nothing is ever posted without that click, and each click posts only the one reply you're looking at.

Once you post, it moves to the next unanswered review.

Nothing goes to an outside service. Drafts come from Ollama, which runs on this computer.

---

## Quick install on a Mac (with automatic updates)

1. Install Ollama: download it from [ollama.com/download](https://ollama.com/download), drag it into Applications and open it once.
2. Open **Terminal** and run:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/taylor-benjamin/google-reviews/main/install-mac.sh | bash
   ```

   It downloads the extension to `Documents/review-reply-helper`, lets it talk to Ollama (permanently), turns on automatic updates and downloads the AI model (about 5 GB, so this takes a while the first time). If it asks you to install Apple's command line tools, click Install and run the command again when that finishes.
3. In Chrome, go to `chrome://extensions`, turn on **Developer mode** (top right), click **Load unpacked** and choose the `review-reply-helper` folder in Documents.

That's it: skip to [Daily use](#daily-use). Updates arrive on their own (see [Updating](#updating-the-extension)). Each business's template and rules are saved in Chrome on that computer, so set them up there in **Tone and rules**.

The numbered steps below are the same setup done by hand, for Windows or if you'd rather not run a script.

## 1. Install Ollama

Ollama runs the AI model locally.

**Mac:** download it from [ollama.com/download](https://ollama.com/download), open the file and drag Ollama into Applications. Open it once. A llama icon appears in the menu bar.

**Windows:** download it from [ollama.com/download](https://ollama.com/download) and run the installer. Alternatively, in PowerShell:

```powershell
winget install Ollama.Ollama
```

A llama icon appears in the system tray, near the clock.

## 2. Download the model

Open **Terminal** (Mac) or **PowerShell** (Windows) and run:

```
ollama pull llama3.1
```

It's about 5 GB, so it takes a few minutes. You only do this once.

## 3. Let the extension talk to Ollama

Ollama turns away requests from browser extensions unless you allow them. Run the command for your computer, then **quit Ollama and open it again** so it picks up the setting.

**Mac** (Terminal):

```bash
launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"
```

Then click the llama in the menu bar, choose **Quit Ollama**, and open Ollama from Applications again.

This setting resets when the Mac restarts. To make it permanent, run this once:

```bash
mkdir -p ~/Library/LaunchAgents
cat > ~/Library/LaunchAgents/ollama.origins.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>ollama.origins</string>
  <key>ProgramArguments</key><array>
    <string>launchctl</string><string>setenv</string>
    <string>OLLAMA_ORIGINS</string><string>chrome-extension://*</string>
  </array>
  <key>RunAtLoad</key><true/>
</dict></plist>
EOF
launchctl load ~/Library/LaunchAgents/ollama.origins.plist
```

**Windows** (PowerShell):

```powershell
setx OLLAMA_ORIGINS "chrome-extension://*"
```

Then right-click the llama in the system tray, choose **Quit Ollama**, and open Ollama from the Start menu again. On Windows this setting is permanent.

**Check it worked.** This should print a list that includes `llama3.1`:

Mac:
```bash
curl -H "Origin: chrome-extension://test" http://localhost:11434/api/tags
```

Windows:
```powershell
curl.exe -H "Origin: chrome-extension://test" http://localhost:11434/api/tags
```

If it prints nothing or says `403`, Ollama hasn't picked up the setting. Quit it fully and open it again.

## 4. Install the extension in Chrome

1. Put this folder somewhere permanent, such as `Documents/review-reply-helper`. Chrome loads it from that spot, so don't delete or move it later.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose this folder (the one containing `manifest.json`).
5. On the extension's card, click **Details** and turn on **Allow access to file URLs**. This is only needed for the test page in step 5.
6. Optional: click the puzzle piece in Chrome's toolbar and pin **Review Reply Helper**.

Chrome may show a "developer mode extensions" warning when it starts. That's normal for extensions loaded this way, so click away.

## 5. Try it on the test page first

Drag `mock/reviews.html` into a Chrome tab. It's a fake review list for a made-up bakery, so nothing there reaches Google.

The panel appears in the bottom right corner and the first draft shows up in a few seconds. Click **Reply** in the panel to "post" it, and the extension moves to the next one.

## Daily use

1. Open a client's reviews. Either of these works:
   - In Google Search, search the business name and open **Reviews** from the business panel.
   - On [business.google.com](https://business.google.com), open **Reviews**.
2. The panel appears when the page shows reviews with Reply buttons. If it doesn't, click the extension's toolbar icon.
3. Read the draft in the panel's Response box (it's also in Google's reply box), edit it if needed, and click **Reply** in the panel or on Google.

**Panel controls**

| Control | What it does |
|---|---|
| **Signed as** | The name replies are signed with. It's read from the page; correct it if it's wrong and it's remembered for that business. |
| **Type** | What kind of business it is, such as `Dentist` or `Pizza restaurant`. Used to pick example replies from the same industry. Filled in from the page when Google shows it. |
| **Tone and rules** | Click to open. A reply template and rules for this business. Click **Save**. See below. |
| **Response** | The draft. Edits here are copied into Google's reply box as you type, and edits in Google's box show up here. |
| **Rethink** | Writes a different draft. Type a direction first if you like, such as `more apologetic` or `mention the new menu`. |
| **Previous** | Goes back to a review you skipped. Whatever was in its reply box comes back too. |
| **Next** | Skips this review for now and closes its reply box. Previous brings it back. |
| **Reply** | Posts the response by pressing Google's Reply button for you, then moves to the next review. |
| **Start over** | Appears at the end. Goes back through the reviews you skipped. |
| **Forget** | Appears once replies have been learned. Clears what was learned for this business. |

Drag the panel by its blue header to move it. Click **−** to shrink it to the header.

### Tone and rules for each business

Open **Tone and rules** in the panel. It has two boxes, both saved for that business only. Fill in either or both, then click **Save** (or press Ctrl+Enter). The review on screen is redrafted right away, unless you've already edited its reply. The summary line says what's set, for example `(template, skips 3★ or less, 1 rule)`.

**Reply template** makes every reply follow your own wording. Leave it empty to have the AI write each reply. With a template, each reply is built like this:

1. Sentences containing `{review}` or `{name}` are kept exactly as you wrote them, filled in for the review.
2. The other sentences are reworded a little for each review by the AI, in the same tone and about the same length, so replies don't all read the same. It may mention one thing the reviewer said. If a rewording strays (too long, stock phrases), your sentences are used as written.
3. The reply is signed `The <business> Team` on its own line, followed by the emoji your template ends with.

These parts are filled in for each review:

| In the template | Becomes |
|---|---|
| `{review}` | `5-star review` for 5 stars; for 4 stars `great review`, or a synonym such as `wonderful review` (words your template already uses are skipped, so it won't say "great" twice); just `review` otherwise |
| `{name}` | The reviewer's first name. Left out, with its comma, when their Google name is a username |
| `{business}` | The business name from **Signed as** |

For example: `Thank you so much for the {review}, {name}! We're happy to hear you had a great experience at {business}. We truly appreciate your support and look forward to welcoming you back again soon! 🧡`

With a template, **Rethink** rewords the middle again and picks another word for a 4-star review. To steer one reply, type a direction first (such as `mention the eggrolls`).

**Rules** are plain sentences, for example:

```
Skip reviews of 3 stars or less.
End every reply with 🧡
Casual and upbeat, like talking to a regular.
```

A sentence about skipping reviews by stars (`Skip reviews of 3 stars or less`, `skip anything below 4 stars`) is handled by the extension: those reviews are never drafted. In Google's "Reply to reviews" pop-up it presses Skip for you, and in the reviews list it moves past them. After saving, the panel says what it understood, such as `Skipping reviews of 3 stars or less`. The other rules go to the AI when it writes a reply, and when one conflicts with a built-in rule (the built-in rules say no emojis, for example), yours wins.

Short, concrete rules work best. The model runs on this computer and is small, so it follows `End every reply with 🧡` reliably but can drift on vague ones like `be more fun`. If a draft misses a rule, click **Rethink**. A rule to end every reply with an emoji is always applied, and emoji named in words (`orange heart`, `thumbs up`, `smiley`) are turned into the emoji itself.

Names are handled for you: a reply only ever uses the reviewer's first name when their Google name looks like a real name (`Tiffany M.`, `Gage Cotter`). Usernames like `jdog2003` or `WingLover99` are never used, with or without a rule.

Rules are stored in this Chrome profile. With one Chrome profile per business (below), set each business's rules in its own profile.

### How it keeps replies sounding human

- **Example replies.** Every draft request includes four short example replies, chosen to match the review's star rating and the business type. They cover restaurants, health, auto, salons, home services, hotels, retail, gyms, professional services and pets. They live in `examples.js`, so add or edit them freely.
- **It learns from your edits.** When you change a draft before posting, the reply you posted is saved and used as an example for that business's future drafts. It's also used, less often, for other businesses in the same industry. Drafts you post unchanged aren't saved, so it never learns from its own writing. The panel shows how many replies it has learned.
- **Stock phrases are blocked.** Drafts containing phrases like "we're thrilled" or "we take all feedback seriously" are rewritten automatically. The list is at the bottom of `examples.js`.
- **Privacy for health and legal businesses.** For dentists, doctors, lawyers, accountants and similar businesses, replies never confirm that the reviewer is a patient or client.

Learned replies are stored in this Chrome profile only.

### Several business accounts in one Chrome

If you're signed into several Google accounts, **check the account picture at the top right before posting.** Google sometimes opens a link under your first account instead of the one you meant. The extension works with whichever account is showing in that tab.

### Optional: one Chrome profile per business

A separate Chrome profile for each business keeps logins apart, so you can't reply from the wrong account. Each profile has its own color and name in the toolbar.

To set it up, click your picture at the top right of Chrome, then **Add**, and sign into that business's Google account. Then repeat step 4 (Load unpacked) in that profile, pointing to **the same folder**. You don't need to repeat the Ollama steps.

## When something goes wrong

The panel says what happened:

| Message | Fix |
|---|---|
| Can't reach Ollama. Is it running? | Open Ollama. Look for the llama icon in the menu bar or system tray. |
| Ollama blocked the request… | Do step 3 again, then quit and reopen Ollama. |
| Model llama3.1 not found… | Run `ollama pull llama3.1`. |
| Ollama took too long to answer | The first draft after starting the computer is slow while the model loads. Click Rethink. |
| No reviews found on this page | Open the business's reviews list, then click the extension icon. |
| No unanswered reviews found | Every review on the page already has a reply. |
| Couldn't find this review's Reply button / no reply box opened | The extension waits a few seconds for Google to finish redrawing before saying this. Click **Next** to move on, or reply on Google directly. If it happens on every review, Google changed its layout: see below. |
| The extension was reloaded. Refresh this page. | Refresh the tab. |

## Updating the extension

**Installed with the Mac script:** nothing to do. The Mac checks GitHub for a new version every 4 hours and at login. When one arrives, the extension reloads itself the next time it hasn't drafted anything for 15 minutes, so a review in progress is never cut off; restarting Chrome also picks it up. Refresh any Google review page that was already open. The update log is in `~/Library/Logs/review-reply-helper-update.log`. Don't edit files in that folder, since each update replaces them.

**Installed by hand:** after replacing files in this folder, go to `chrome://extensions` and click the reload icon on the extension's card. If you use several Chrome profiles, do this in each one. Then refresh any open review pages.

**Publishing an update** (for whoever maintains the code): raise `version` in `manifest.json`, for example `0.2.0` to `0.2.1`, and push to `main`. Computers set up with the Mac script reload only when that number changes.

To turn automatic updates off on a Mac, run `launchctl unload ~/Library/LaunchAgents/review-reply-helper.update.plist`.

## When Google changes its layout

Every page selector lives in **`selectors.js`**, with a comment explaining each field. If drafts stop appearing, that file is usually the only one that needs updating.

If the review text selector stops matching, the extension falls back to reading the longest block of text in the review card, skipping the name, date, stars and buttons. So the review usually still comes through after a Google change. A review with only stars shows as "Stars only, no written review" in the panel.

To find new selectors:

1. On the reviews page, right-click a review and choose **Inspect**.
2. Find the element for the whole review, its text, its stars, and its Reply button.
3. Add a selector for each one to the **top** of the matching list in `selectors.js`.

## Changing the model

The model name is at the top of `background.js` (`const MODEL = "llama3.1"`). Pull the new model with `ollama pull <name>`, change that line, and reload the extension.
