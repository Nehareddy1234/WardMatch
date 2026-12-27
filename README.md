# WardMatch — local-first wardrobe

The core app works without an account, API key, Python backend or AI subscription.

## Start the app

For local background removal and automatic clothing labels on Windows, run
`./start-local.ps1` from the project root. This starts Python on port 8000 before
opening the web app on port 8081. If Expo is already running, use
`./start-local.ps1 -BackendOnly`. Service errors are recorded in
`backend/local-service-error.log`. First use downloads the public segmentation
and CLIP model weights; subsequent processing works offline. Photos stay on
the configured Python service and do not go to a paid provider.

New imports automatically show a cleaned preview and editable category/color/type
suggestions. **Clean & auto-classify** retries pending images. **Use original photo**
restores the source. If the service is unavailable, disable cleanup, enter labels,
and save manually. Uncertain predictions are marked for review.

```powershell
cd frontend
npm install --legacy-peer-deps
npx expo start
```

Press `w` for web or `a` for Android. Existing installations only need `npx expo start`.
The development server serves the app bundle; it is not an AI backend.
A built native app runs the core features offline. The web app needs its assets loaded
from the development server or static host; offline page reload/PWA caching is not implemented.

## Install as an app

The web app is published at <https://nehareddy1234.github.io/WardMatch/> by `.github/workflows/pages.yml` on every
push to `main` (the repository must be public and Pages set to **GitHub Actions**). Open it in Chrome and press
**Install**. Each device keeps its own closet.

Photos work there without the Python service (`frontend/public/photo/`): the photo goes to the free Hugging Face demo for
an ironed shop photo, and when that is off or its daily limit is used up, the background is removed on the device. The
small models are downloaded once from Hugging Face and run with ONNX Runtime Web from jsDelivr. On `localhost` the Python
service is used when it is running.

For many more shop photos a day, run [`photo-service/`](photo-service/README.md) on your own free Cloudflare account and
connect it under You, Shop photos.

## No-key features

- Import or photograph garments. Review automatic local labels, or enter category, color and tags manually.
- Edit and delete pieces; the wardrobe remains accessible after removing an AI key.
- Create outfits for occasions such as office, casual or sport. Matching uses the labels
  you supplied, neutral color combinations and recent outfit history. It requires a top
  plus bottom or a complete dress; kurtis/tunics also require a bottom.
- View outfits as collages of the actual garment photos and bookmark them.
- See an outfit on a mannequin. Your photos are cut out by the local Python service and layered
  in place; nothing is redrawn by AI unless you ask. Each cutout is made once, then stored with the piece.
- See an outfit really worn, on one of five made-up people of different builds (needs your own
  `photo-service/`). It shows the look and drape, not whether a size fits. Finished pictures stay on the device.
- Optionally turn mannequin clothes into ironed shop photos with AI (opt-in; sends those photos to the
  configured image service). They then show in the closet too; the real photos are kept
  and **Use my real photo** switches back.
- Outfits follow built-in styling formulas and colour pairings (`frontend/src/style-looks.ts`), not live Pinterest data.
- Mix and match: step through pieces, hold the ones you like, shuffle the rest, tuck the top in.
- Match for hot, mild, cold or rainy weather, which you choose. No location is used.
- Plan outfits for the coming week, and track wears and cost per wear.
- Ask the local styling guide for simple wardrobe or color suggestions. This is a rule-based
  helper, not a language model or photo interpreter.
- Read built-in style ideas. These are explicitly labeled offline guidance, not live trends.

## Optional online AI

Open **Optional AI settings** and enter an Emergent LLM key. The key is validated before
saving. The default backend is an Emergent proxy; arbitrary provider keys are not interchangeable.

AI is used for opt-in photo tagging/background removal, open-ended chat, live trend styling,
selfie color analysis and photorealistic try-on. These capabilities are not implemented as
on-device models. Ordinary outfit generation remains local even with a key configured.

```powershell
cd backend
pip install -r requirements.txt
python server.py
```

Health check: `http://localhost:8000/api/`.
On a phone, set `EXPO_PUBLIC_BACKEND_URL` to a reachable backend before building. For USB
Android development, `adb reverse tcp:8000 tcp:8000` maps the phone's localhost to the host.
Use HTTPS for a remotely hosted backend, because AI requests carry the key and photos.

On Windows PowerShell, configure variables before launching:

```powershell
$env:EXPO_PUBLIC_BACKEND_URL='http://YOUR-LAN-IP:8000'
npx expo start
```

## Storage and privacy

- Native: SQLite metadata and image files in the app's documents directory. Keys use SecureStore.
- Web: IndexedDB records including image data. Existing AsyncStorage/localStorage collections
  migrate on first access and are removed only after their copy commits successfully.
- Web keys are memory-only and disappear on reload. Credentials persisted by older builds are
  removed on first key access; they are deliberately not migrated into the current session.
- Local wardrobe entry and matching do not upload photos. Optional AI sends requests and relevant
  photos through the backend to the configured provider. Trend-aware AI outfit requests currently
  send the full wardrobe to the backend, which forwards selected images to the image model.
- Deleting a piece removes its ID from stored outfits and invalidates their generated previews.
  Native image files are removed for deleted pieces and invalidated/replaced outfit previews.
- No cloud sync or backup/export UI is implemented. Browser data is tied to its origin/profile;
  clearing browser storage or uninstalling the native app can remove the wardrobe.

## Verification

```powershell
cd frontend
node --test tests/local-first.test.cjs
npx tsc --noEmit

cd ../backend
python -m pytest tests/test_reliability.py tests/test_trends.py -q -k "not endpoint"
```

Frontend regression tests cover outfit completeness, occasion-aware selection, repeat avoidance,
web credential lifecycle and zero-network local flows. Backend regressions cover complete-outfit
validation, honest failure handling, AI selection and retaining all six outfit images.

HTTP integration tests need a running backend. Live AI tests additionally need
`WARDMATCH_TEST_LLM_KEY`; no paid AI calls are required by the offline tests.

Browser smoke verification (2026-10-25): no-key launch, two-photo manual import,
local outfit collage, bookmark/reload persistence and local styling response passed
with the AI backend stopped. TypeScript and a production web export also passed.
Physical-device and paid-provider tests have not been run for this revision.

## Architecture

- `frontend/src/local-stylist.ts`: pure local matching and advice rules.
- `frontend/src/OutfitCollage.tsx`: photo-based local previews.
- `frontend/app/studio.tsx`, `frontend/src/Mannequin.tsx`, `frontend/src/mannequin-fit.ts`: mix and match, and garment placement.
- `frontend/src/OnPerson.tsx`, `frontend/public/people/`: the outfit on a person. The people are AI-made.
- `frontend/scripts/make_mannequin.py`: draws the mannequin image; keep its landmarks in step with `BODY`.
- `backend/garment_cutout.py`: transparent cutouts and proportions. If Windows blocks a `rembg` dependency,
  `product_photo.py` runs the downloaded model directly with ONNX Runtime.
- `frontend/src/api.ts`: local orchestration plus optional backend requests.
- `frontend/src/utils/local-db.ts`: native SQLite and image storage.
- `frontend/src/utils/local-db.web.ts`: IndexedDB storage and legacy migration.
- `frontend/src/settings.tsx`: optional AI key state.
- `backend/server.py`: stateless AI proxy, RSS trends, demo product catalog.

Keep native and web record types in sync. SQLite initialization is shared by concurrent callers;
web mutations use IndexedDB read/write transactions rather than whole-collection overwrites.
Do not convert provider failures into fabricated tags or color analyses.

## Development mock

```powershell
python backend/dev/mock_llm_server.py
# Separate terminal:
$env:EMERGENT_PROXY_URL='http://127.0.0.1:8123'
python backend/server.py
```

The mock accepts any nonempty key. Its images and text are canned development fixtures.
Remove `backend/trends_cache.json` after mock testing so the 24-hour cache does not retain mock trends.

## Android builds

```powershell
cd frontend/android
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

The pre-existing native project uses `com.anonymous.frontend`. The installed APK must be rebuilt
to include these changes. Android/iOS device runtime behavior still needs physical-device testing.
On this machine the Android SDK is at `C:/Users/Nehar/AppData/Local/Android/Sdk` and
`android.builder.sdkDownload=false` avoids the existing SDK download issue.

## Remaining limitations

- Local rules depend on accurate manual labels and do not understand arbitrary natural-language
  preferences, garment fit, weather or photos.
- The shop is explicitly labeled a demo: static sample products, no purchasing or personalization.
- AI service availability, model support and image quality depend on the configured provider.
- The backend is for development/personal use; hosted deployment needs separate operational hardening.
- The pre-existing `frontend.backup-20260804-182319` and `.kilo` folders are unrelated backups/scratch files.

## Product photo cleanup (no paid API)

Enable **Add items → Product photo cleanup** with the Python backend running.
The first use downloads a local ISNet model. Output is 1600×1600 sRGB on white;
low-area masks go to `needs_review/`. Hangers connected to clothing may need a
reviewed exclusion mask. Perspective correction requires reference-plane corners.

```powershell
cd backend
pip install -r requirements.txt
python product_photo.py raw.jpg product.png
python product_photo.py ./raw ./clean --jpeg --shadow
python -m pytest tests/test_product_photo.py -q
```

Python entry point: `clean_product_photo(input_path, output_path, CleanupOptions())`.
See [options, limitations and wrinkle-plugin interface](backend/PRODUCT_PHOTO.md).
