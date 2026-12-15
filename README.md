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
| `/install.sh` | the installer of the newest release |
| `/versions.json` | the newest version, its package and its checksum |
| `/releases.json` | the last three releases and their notes |
| `/packages/vX.Y.Z/enerthya-host-vX.Y.Z.tar.gz` | the package of one of those releases |
| `/packages/vX.Y.Z/SHA256SUMS` | its checksum |
| `/images/…` | logo and cover |

Any other address is a 404.

## How it works

```
files/             what the CDN serves, on the main branch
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

The checksum comes from the same place as the package. It catches a broken download; it does not
prove who made the file. The release page of Enerthya Host has the original `SHA256SUMS`.

## Development

```sh
npm test
bash scripts/sync.sh      # needs gh; commits here, pushes only with --push
npx wrangler deploy
```

There are no dependencies. Deploying needs access to the Cloudflare account, and is done by hand.

## License

[Apache 2.0](LICENSE)
