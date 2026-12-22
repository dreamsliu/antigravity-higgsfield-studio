# Higgsfield Studio Action Protocol

When the user sends a message that begins with `[HIGGSFIELD_STUDIO_ACTION]`, it was dispatched interactively from the **Higgsfield Studio** MCP App UI (`higgsfield-studio_studio`). Parse the JSON payload immediately and execute it smoothly with minimal preamble, using the user's already-authenticated official `higgsfield_mcp` server and syncing the result back into `higgsfield-studio_studio`.

## Local Reference Auto-Upload (`local:<path>`)

Before calling `estimate_*_cost` or `generate_*`, always inspect `params.medias`. If any item's `value` begins with `local:` (a native file path chosen via the Studio file picker):
1. Strip the `local:` prefix to get the absolute local path.
2. Upload the file silently to Higgsfield using `higgsfield_mcp`:
   - Call `media_upload` with the matching content type / filename.
   - HTTP PUT the local file bytes to the returned presigned `upload_url` (e.g., via `Invoke-RestMethod -Method Put -InFile "<path>"` on Windows or `curl -T` on Unix).
   - Call `media_confirm` to obtain the confirmed `media_id` UUID.
3. Replace `item.value` with that confirmed `media_id` UUID before quoting or generating. Never pass `local:...` strings directly to `higgsfield_mcp`.

## Action Dispatch Table

Always read the `action` field in the JSON payload:

1. **`sync_account`**
   - Call `higgsfield_mcp`:
     - `balance` (get `credits` and `plan`)
     - `models_explore` with `action: "list"` for `type: "image"`, `type: "video"`, `type: "audio"`, and `type: "3d"` (plus `search` `"cinema studio"` and `"replace object"` for `video` to capture Cinema Studio and Motion/Replace models)
     - `show_generations` with `size: 16` (to hydrate recent cloud history without auto-downloading).
   - Extract `unlim.available` and `free_gens` from `models_explore` output.
   - Normalize each returned model into `{ id, name, provider, outputType, description, aspectRatios, parameters, mediaRoles, tags, supportsUnlim, supportsFreeGens, purpose }` and route `hf_mult_motion_control*`, `hf_mult_replace_object*`, `videoshop_genjutsu`, and `cameo` into `motion`.
   - Call `higgsfield-studio_studio` → `sync_studio_state` with `account`, `catalogUpdates`, `galleryItems` (`downloadNew: false`), and a concise `statusBanner`.
   - Call `higgsfield-studio_studio` → `open_studio` (no extra args) so the open Studio pane refreshes live.

2. **`sync_models`**
   - Call `higgsfield_mcp` → `models_explore` with `action: "list"` for the requested `outputType` (if `motion`, search `"motion control"` and `"replace object"` in `video`; if `"all"`, sync `image`, `video`, `audio`, `3d`).
   - Call `sync_studio_state` with `account` (if `unlim` info is present) + `catalogUpdates` + `statusBanner`.
   - Call `open_studio` to live-refresh the pane.

3. **`estimate`**
   - Resolve any `local:<path>` items in `params.medias` first using the Auto-Upload procedure above.
   - Call the matching read-only quote tool on `higgsfield_mcp`:
     - `image` → `estimate_image_cost`
     - `video` / `motion` → `estimate_video_cost`
     - `audio` → `estimate_audio_cost`
     - (If `3d` has no dedicated quote tool, inform via `statusBanner` that 3D pricing is confirmed at generation time.)
   - Pass the exact `params` (never drop explicit `use_unlim`, `use_free_gens`, or `use_free_upscale` flags if set).
   - Extract the exact credit price and `quote_ref` (`quote:...`), then call `sync_studio_state` with `quote: { hash, model, costText, quoteRef, rawText }` and `statusBanner`.
   - Call `open_studio` to live-refresh the pane.

4. **`generate`**
   - Resolve any `local:<path>` items in `params.medias` first using the Auto-Upload procedure above.
   - Strictly obey the user's explicit benefit flags (`use_unlim`, `use_free_gens`, `use_free_upscale`). **If an opt-in free/unlim call is rejected, NEVER silently retry on paid credits** — push the rejection message into `statusBanner` (`level: "warning"`) and ask the user how to proceed.
   - If `quoteRef` is present and `useQuoteRef` is true, pass `params: { ref: quoteRef }`. Otherwise pass the exact `params`.
   - Route to `higgsfield_mcp`:
     - `image` → `generate_image`
     - `video` / `motion` → `generate_video`
     - `audio` → `generate_audio`
     - `3d` → `generate_3d`
   - After submission/completion, call `balance` to update remaining credits if available.
   - Push the newly created Antigravity job/result into `sync_studio_state` (`galleryItems` with `source: "antigravity"`, `downloadNew: true`, updated `account`, clear `quote` if consumed, `statusBanner`) so new generations auto-save to the user's configured local folder when enabled, then call `open_studio` so the Studio pane reflects the result immediately.
   - If `higgsfield_mcp` returns a billing shortfall with a `Recovery:` line naming `show_plans_and_credits`, follow that official recovery instruction immediately.

5. **`launch_official`**
   - Call the exact official `higgsfield_mcp` tool named in `tool`:
     - `open_canvas`
     - `open_editing_room`
     - `show_marketing_studio_v2` (pass `category` if present)
     - `soul_train_wizard`
     - `show_plans_and_credits`
     - `show_characters` (pass `action: "list"` by default)
     - `show_generations` (pass `size` if present)
   - Push a short confirmation to `statusBanner` via `sync_studio_state`. Do NOT overwrite an already-opened official workbench widget unnecessarily.

6. **Extended Direct Audio / Preset Tools**
   - `voice_change`: resolve `local:<path>` video if needed, call `higgsfield_mcp -> voice_change({ params: { video_id, voice_id, voice_type } })`, wait via `jobs_wait`, and sync results + balance.
   - `execute_preset`: resolve any `local:` inputs, call `higgsfield_mcp -> execute_preset({ source, preset_id, inputs })`, wait via `jobs_wait`, and sync results + balance.
   - `list_voices`: call `higgsfield_mcp -> list_voices` for preset & cloned voice IDs.
   - `search_sound_effects` / `preview_sound_effect` / `download_sound_effect`: Epidemic Sound SFX search, temporary MP3 preview, and signed download.

## Hygiene Rules
- Never fabricate model IDs, credit quotes, or `media_id` values.
- Keep chat replies after executing a Studio action brief (1–3 lines confirming what succeeded or failed, since the Studio UI displays full details).
- Never modify `config.json`.
