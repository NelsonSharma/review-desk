# Review Desk

Review Desk is a self-hosted literature review workspace. Collect papers and PDFs, compare methods against your proposal, link evidence to positioning claims, write LaTeX drafts, and keep Markdown notes. Each review has its own tags, relation categories, and fields. Review Desk runs on Node.js and stores its data locally.

## Quick start

Install [Node.js 24 LTS](https://nodejs.org/en/download) (24.14 or later). From the cloned or unzipped project folder, 

* run one of these:

    ```sh
    npm ci --omit=dev
    ```
    or
    ```sh
    npm ci --include=dev
    ```
    or
    ```sh
    npm ci --include=dev --include=optional --ignore-scripts
    ```

* do build

    ```sh
    npm run build
    ```

* create admin account

    ```sh
    npm run admin -- create
    ```

* start the app

    ```sh
    npm start
    ```

Open [http://127.0.0.1:8080/](http://127.0.0.1:8080/), sign in with the owner account you created.

Run the owner creation command once per database. Use `npm run admin -- reset` to reset the existing owner's password.

The dependency install includes esbuild's platform binary. The browser build uses that binary with dependency install scripts disabled. To change the server port, run `npm start -- --port 8090`. For shared access, use the HTTPS setup below.

## Review workflow

1. **Collect** papers in the library. Enter metadata manually, add tags and a relation, and attach PDFs up to 25 MiB each. Paste a BibTeX entry or generate one from the paper details.
2. **Customize** your review in **Review settings**. Create and rename tags or relations. Choose which fields appear on papers, on the reference profile, or on both.
3. **Compare** up to six selected papers alongside your reference profile. Edit the profile on its own page and export the table as CSV.
4. **Position** your contribution with categorized claims. Use the claim editor to link papers and record what they support or qualify.
5. **Write** in a single LaTeX editor with preview, citation insertion, and LaTeX and BibTeX exports. Add, switch between, and remove named drafts.
6. **Take notes** in Markdown with a rendered preview. Save a note to add attachments, and remove notes and individual attachments as needed.

The theme selector has five light and five dark themes. The comparison table keeps row labels visible when you scroll horizontally.

## Accounts and visibility

The owner creates accounts in **Admin → Accounts**. Editors can update reviews, attach PDFs, and comment. Commenters can read and comment. Viewers can read. Every active account can read private reviews.

New reviews start private. **Admin → Review access** lets you enable signed-out viewing for a particular review. Public viewing includes paper notes, claims, drafts, Markdown notes, and comments. The separate attachment option controls whether signed-out visitors can download paper PDFs and note attachments. This setting applies to your app. GitHub repository visibility controls who can see the source code.

## Serve over HTTPS with Nginx

Review Desk provides its own HTTP server. To expose it through Nginx on the same machine, keep it on `127.0.0.1:8080` and start it with the proxy and secure-cookie settings:

```sh
LITERATURE_TRUST_PROXY=1 LITERATURE_SECURE_COOKIES=1 npm start
```

Add [the sample location block](deploy/nginx-location.conf) to your existing HTTPS virtual host. Serve it at the root of its hostname, such as `https://review.example.com/`. Check the configuration with `nginx -t` before reloading Nginx.

## Storage, backup, and migration

The app creates `data/literature.sqlite3` on first use. It holds reviews, accounts, comments, attachments, and recovery copies of draft and note files. The app manages `.tex` draft files and `.md` note files under `data/writing/`. To keep runtime data outside the repository, set `LITERATURE_DATA_DIR` to an absolute path and use that setting for the server, owner account commands, and backups.

```sh
npm run backup -- /path/to/backups/review-desk.sqlite3
```

The destination must be a new file. To restore it, stop Review Desk, preserve a copy of the current data directory, and put the backup in a fresh data directory as `literature.sqlite3`. Point `LITERATURE_DATA_DIR` at that directory before restarting. Review Desk recreates the draft and note files from the database.

The JSON option under **Paper library → Export** exports a single review with its draft and note text for import into another installation. To move the original MAPO review, use its **Full review (.json)** export, then select **Import review** in Review Desk. Use a SQLite backup to migrate attachments, comments, and accounts along with the reviews.

## Development

```sh
npm run check
npm test
npm run build
```

| Path | Contents |
| --- | --- |
| `src/` | React frontend, shared review model, and styles |
| `server/` | HTTP API, authentication, and SQLite storage |
| `scripts/` | Browser build, owner account setup, and backup |
| `public/` | Fonts, bundled font licenses, and the app icon |
| `deploy/` | Sample Nginx configuration |
| `test/` | Model and HTTP API tests |

---

## Paper editor and metadata lookup

**Add paper** and **Edit paper** open a full-page editor. Paper links open the full paper details, including attachments and comments. Library filters and selection stay in place when returning from the editor. Unsaved paper changes are protected when navigating away.

In **Find paper metadata**, enter a rough title, DOI, or DOI link, select **Crossref**, **arXiv**, or both, and click **Find paper**. There are no automatic searches. Results identify their sources and link to the original record. Select **Review metadata**, choose the fields to fill, then save the paper. Title, authors, year, venue, DOI, and source URL can be filled; missing metadata never clears a field. Existing values are unchecked by default when editing. Notes, custom fields, and tags stay unchanged. Selecting a result with a DOI also requests its BibTeX entry from Crossref. The preview offers the entry and its citation key together; empty citation fields are selected by default, while replacing an existing entry or key requires selecting the replacement. Duplicate keys are adjusted in both the entry and the citation key. If the result has no DOI or Crossref cannot supply a valid entry, other metadata remains usable and you can paste BibTeX manually. No fallback entry is generated. BibTeX takes precedence when exporting the bibliography. Custom review fields can also be added in the editor.

The server calls only the Crossref REST API (`api.crossref.org`) and the arXiv Atom API (`export.arxiv.org`); no API keys are required. Deployments with restricted egress must allow HTTPS to these two hosts. Standard HTTP(S) proxy environment settings are supported. Metadata lookup does not scrape pages, request abstracts, or download PDFs. Only the query is sent to selected search services; a selected paper’s DOI is sent to Crossref for BibTeX lookup. Attach PDFs yourself as before.

Requests have a 12-second timeout, bounded response size, and no automatic retries. Results are cached in server memory for 15 minutes (up to 100 searches); this cache disappears on restart. Search is limited to once every three seconds per account, with additional server-wide arXiv pacing. One source failing does not hide another source's results. You can always enter details manually. Title matching is approximate and source-dependent; verify authors and publication versions before importing.
