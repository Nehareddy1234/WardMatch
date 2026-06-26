# AltaAI — Product Requirements Document

## Vision
A combined AI fashion stylist + digital wardrobe mobile app (Alle AI × Alta Daily clone). Editorial design, magazine-like polish.

## Core Features (MVP — Built)
1. **Auth** — Email/password JWT (register, login, /me, logout).
2. **Digital Wardrobe** — Add items via camera/library. AI background removal (Nano Banana) → clean cutout. Auto-classified (category, color, tags) by Claude vision. Browse by category (tops, bottoms, dresses, outerwear, shoes, accessories). Edit/delete items.
3. **AI Outfit Generator** — Combines wardrobe items into looks. Generates editorial flat-lay composite (Nano Banana). Provides AI stylist rationale.
4. **Virtual Try-On** — Two modes:
   - On a generic model figure (Nano Banana)
   - On the user (upload selfie)
5. **AI Stylist Chat** — Multi-turn chat with image attachments. Choose Claude / GPT-5.2 / Gemini per message.
6. **Color Analysis** — Upload selfie → seasonal palette (best colors + avoid colors) via Claude vision.
7. **Shop** — Curated mock catalog (Toteme, The Row, Khaite, etc.) with category filtering.
8. **Profile** — User stats (item count, outfit count), color palette card, logout.

## Architecture
- Backend: FastAPI + MongoDB + Emergent LLM (Claude Sonnet 4.6, GPT-5.2, Gemini 3.1 Pro, Nano Banana for images).
- Frontend: React Native Expo SDK 54, expo-router file-based routing, 5 bottom tabs.

## Design
Editorial Mobile personality — Cormorant Garamond display + Satoshi/System body, Paper White (#FDFBF7) + Deep Charcoal + Muted Rust accent. Generous spacing, sharp 0–4px radii.

## Next Steps (Future)
- Outfit history grouping (week view)
- Smart outfit suggestion based on weather/calendar
- Real product API integration
- Real-time streaming for stylist chat
- Push notifications for "outfit of the day"
