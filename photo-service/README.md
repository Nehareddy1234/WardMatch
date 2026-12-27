# WardMatch photo service

A small Cloudflare Worker that turns clothing photos into shop photos with Workers AI (FLUX.2 klein 4B).
It also names the type, colour and pattern of clothes in a photo (Gemma 4), at about 7 neurons a photo.
It can also draw a whole outfit on a person, from one picture of the person and up to three of clothes.
It runs on your own free Cloudflare account and stores nothing. The free allowance is 10,000 neurons a day,
about 75 pictures by Cloudflare's listed prices, and starts again at 00:00 UTC.

```
npx wrangler login
npx wrangler deploy
npx wrangler secret put ACCESS_CODE
```

Use a long random code (20 or more letters, digits, `-` or `_`). Requests without it are refused.
If the app runs somewhere else, change `ORIGINS` in `wrangler.toml`.

Connect the app under You, Shop photos with a link of this form, where the last part is base64url of
`{"url":"https://<worker>.<account>.workers.dev","code":"<ACCESS_CODE>"}`:

`https://nehareddy1234.github.io/WardMatch/ai-photos#photos=<that>`

Anyone with the link can use up your daily pictures, so keep it private. To cancel old links, set a new `ACCESS_CODE`.
