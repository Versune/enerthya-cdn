# Enerthya CDN

`cdn.enerthya.website` hands out the installer and the release packages of
[Enerthya Host](https://github.com/Versune/enerthya-host).

```sh
curl -fsSL https://cdn.enerthya.website/install.sh | sudo bash -s -- --with-runtime
```

To read the script before running it:

```sh
curl -fsSL https://cdn.enerthya.website/install.sh -o install.sh
less install.sh
sudo bash install.sh --with-runtime
```

## What it serves

| Address | File |
|---|---|
| `/` | a page with the commands, the versions and the catalog |
| `/install.sh` | the installer of the newest release |
| `/versions.json` | the newest version, its package and its checksum |
| `/releases.json` | the last three releases and their notes |
| `/packages/vX.Y.Z/enerthya-host-vX.Y.Z.tar.gz` | the package of one of those releases |
| `/packages/vX.Y.Z/SHA256SUMS` | its checksum |
| `/images/…` | logo and cover |
| `/enerthya-host/templates` | the service-template catalog |
| `/enerthya-host/templates/<id>.json` | one template |

Any other address is a 404. The catalog is what the panel reads: NGINX, Uptime Kuma, Grafana, n8n, Adminer, code-server, Gitea, Meilisearch, Vaultwarden, Forgejo, Mailpit, IT Tools, pgAdmin, RedisInsight and Whoami (fifteen templates). Each template lists the environment variables the panel can store, at most thirty-two.

## How it works

```
files/             what the CDN serves, on the main branch
page/              the page at /, its images, fonts and their licences
packages (branch)  the packages of the last three releases, in one commit without history
src/worker.js      the Cloudflare Worker that answers for cdn.enerthya.website
scripts/sync.sh    copies new releases of Enerthya Host into this repository
```

[A workflow](.github/workflows/sync.yml) copies each new release of Enerthya Host here, checking
its package against the checksum. When `CDN_SYNC_TOKEN` is set in Enerthya Host, its release workflow
starts it as soon as the package is attached; every ten minutes it also looks on its own, so a
release arrives without the token too. The Worker fetches files from this
repository and keeps copies in Cloudflare's cache: five minutes for `files/`, up to a year for a
package, because a published version never changes. There is no key to hold.

GitHub pauses scheduled workflows in a repository without activity for 60 days. The start from
Enerthya Host's release still arrives then; to bring the schedule back, enable the workflow again.

The page at `/` is `page/index.html`, filled in by the Worker with `versions.json`, `releases.json`
and the catalog, so a release or a new template shows up in it within five minutes and without a
deploy. What it loads is asked for as `/?asset=<name>`, from the list in `src/worker.js`, and takes
no other address; to change an image, give it a new name, because copies are kept for a day. When the
page cannot be made, `/` redirects to the site of Enerthya Host.

The checksum comes from the same place as the package. It catches a broken download; it does not
prove who made the file. The release page of Enerthya Host has the original `SHA256SUMS`.

## Development

```sh
npm test
node scripts/preview.mjs   # the Worker with the files of this working tree, on this computer
bash scripts/sync.sh      # needs gh; commits here, pushes only with --push
npx wrangler deploy        # manual deploy
```

Changes to `src/worker.js` or `wrangler.jsonc` merged into `main` deploy automatically through
[GitHub Actions](.github/workflows/deploy-worker.yml), once `npm test` passes there. The workflow
can also be run from the Actions tab with **Run workflow**.

Set these repository Actions secrets before the first automated deployment:

- `CLOUDFLARE_API_TOKEN`: an account API token with Workers Editor access scoped to this Worker
  and Workers Routes Write for the zone `enerthya.website` (needed for the custom domain).
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account ID that owns the Worker.

Keep the token in GitHub Actions secrets. Do not put it in the repository.

## License

[Apache 2.0](LICENSE)
