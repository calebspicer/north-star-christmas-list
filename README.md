# North Star Christmas List

One page for the whole family's Christmas lists, plus an adult name draw. Works on phones and computers. It runs on a Google Sheet and Apps Script, so there's no server to maintain and nothing to pay for.

<img src="docs/home-desktop.png" alt="Home screen on a laptop: your list, the adult exchange, what you're getting, and every household's lists" width="100%">

<p>
  <img src="docs/who-phone.png" alt="Tap your name. No accounts." width="24%">
  <img src="docs/home-phone.png" alt="Home screen on a phone" width="24%">
  <img src="docs/list-phone.png" alt="A kid's list, with one item claimed" width="24%">
  <img src="docs/list-phone-dark.png" alt="The same list in dark mode" width="24%">
</p>

Light or dark follows the device. The look is deliberately quiet: cream and evergreen, a serif for names, and one red for the year.

- `Code.gs`: backend. Paste it into Apps Script.
- `Index.html`: the app. Paste it into Apps Script, or host it on your own domain.
- `dev/`: local tests and preview. You don't need these to deploy.

## Make it yours

1. Edit `FAMILY` at the top of `Code.gs`. Each household lists its adults and kids. Spouses go in the same household so the draw never pairs them. The placeholder family has three households, six adults, and six kids.
2. Edit `ADMINS` below it. Admins can add to and edit every list.
3. Optional: search `Index.html` for `North Star` and change the name that shows at the top of the page.

Names turn into ids by first name, so give everyone a different first name.

## Set it up (about 10 minutes)

1. Go to [sheets.new](https://sheets.new) and name the sheet whatever you like.
2. **Extensions → Apps Script.**
3. Replace everything in `Code.gs` with this folder's `Code.gs`. In **Project Settings → Script Properties → Add script property**, add `FAMILY_PASSWORD` and set its value to the shared password. Save it. Passwords are case-sensitive and spaces count. Never paste the password into source code or GitHub. A missing or blank password blocks all access.
4. Click **+ → HTML**, name the file exactly `Index`, and paste in this folder's `Index.html`.
5. Pick `setup` in the function menu and click **Run**. Approve the permissions. If Google says the app isn't verified, click **Advanced → Go to project**. It's your own script. This step creates the `Items` and `Draw` tabs.
6. Click **Deploy → New deployment**, click the gear icon, and choose **Web app**. Set **Execute as: Me** and **Who has access: Anyone**, then click **Deploy**. Copy the URL that ends in `/exec`.
7. Open that URL on your phone and choose **Share → Add to Home Screen**. Then send the link and the shared password to everyone privately.

**When you change the code later:** go to **Deploy → Manage deployments**, click the pencil, set **Version: New version**, and click **Deploy**. The URL stays the same. If you save without redeploying, the live app won't change.

## Put it on your own domain (optional)

The Apps Script URL works on its own, but Google adds a "created by a Google Apps Script user" banner to the page. Hosting `Index.html` elsewhere removes the banner and keeps your own address in the browser. Apps Script stays the backend.

1. Set `API_URL` near the top of the script in `Index.html` to your `/exec` URL.
2. Host `Index.html` as `index.html` on any static host. `netlify.toml` already does this for Netlify: connect the repo, and it publishes only the page, so `Code.gs`, this README, and `dev/` stay private. It also asks search engines not to index the site.
3. Add your domain in the host's settings.

After that, a change to `Index.html` goes live when you merge it. A change to `Code.gs` still goes through Apps Script: paste it in and publish a new version. If you ever redeploy Apps Script as a *new* deployment, the URL changes, so update `API_URL`. **Manage deployments → New version** keeps the URL the same.

## How it works

- **No accounts.** People enter the shared password, then tap their name. Each device remembers the password for 24 hours and the name until someone switches. Anyone can switch from the name button in the corner.
- **Lists.** Each item can have a link, a price, notes, and a "really want this" star. You can edit your own list. Parents can also edit their kids' lists. Admins can add to and edit every list.
- **Claims.** Tap "I'll get this" so nobody buys the same thing twice. The list's owner never sees claims, so nothing gets spoiled. The server strips the claim before the data reaches the owner's device. Parents do see claims on their kids' lists, which helps avoid duplicates. "You're getting" on the home screen collects everything you've claimed.
- **Adult exchange.** Any adult can run the draw once. Names go around in one loop, and nobody draws themselves, their spouse, or the person who drew them. Each adult sees only their own name. Use "Redraw names" at the bottom only if the family agrees.
- **Data.** Everything lives in the Sheet's `Items` and `Draw` tabs. Removed items are kept and marked `deleted`. Each calendar year starts a fresh season, and older years stay in the Sheet.
- **Privacy.** The password keeps strangers out, and nobody's names reach the browser until the password is entered. Past that point it runs on trust: anyone with the password could pick someone else's name. That's fine for family. Don't use it for anything secret.
- **Changing people.** Edit `FAMILY` at the top of `Code.gs`, then redeploy. Spouses go in the same household so the draw never pairs them.

## Develop locally

```sh
node --test dev/test.mjs                  # backend tests, run against the real Code.gs
FAMILY_CODE=secret node dev/server.mjs    # preview at http://localhost:8787 (in-memory data)
```

## License

MIT. See `LICENSE`.
