# current-time

LM Studio plugin that gives the model access to the current date and time.

Without it, models reply *"I don't have access to real time."* With it, they can answer *"What time is it?"* or *"What time is it in Tokyo?"* with an actual answer.

## Tools

- **`get_current_time()`** — returns the current date and time in the user's configured timezone (or the system timezone if none is set).
- **`get_date_in(timezone, format?)`** — returns the current date and time in a specific IANA timezone (e.g. `Asia/Tokyo`, `America/New_York`, `Europe/London`).

Both tools return a structured object:

```json
{
  "local_datetime": "2026-05-05 10:28:00",
  "weekday": "Tuesday",
  "timezone": "Europe/Paris",
  "locale": "fr-FR",
  "iso_utc": "2026-05-05T08:28:00.000Z",
  "unix_seconds": 1778041680,
  "formatted": "2026-05-05T10:28:00+02:00"
}
```

The `formatted` field follows the plugin's configured format.

## Configuration

Per-chat settings, configurable from the plugin panel in LM Studio:

| Field | Type | Default | Notes |
|---|---|---|---|
| Default timezone | string | (system) | IANA name, e.g. `Europe/Paris`. Empty = system timezone. |
| Default locale | string | (system) | BCP 47 tag, e.g. `fr-FR`. Empty = system locale. |
| Default format | select | `iso` | Format for the `formatted` field: `iso`, `human`, or `unix`. |

## Install

**One-click (macOS, Windows):** [Run in LM Studio](https://lmstudio.ai/zexigh/current-time)

**Linux (AppImage):** the `lmstudio://` deep link doesn't work out of the box because the AppImage doesn't register a scheme handler. Use the CLI instead:

```bash
lms clone zexigh/current-time
cd current-time
lms dev -i          # -i / --install: install the plugin into LM Studio
```

To fix the deep link permanently, create `~/.local/share/applications/lmstudio.desktop`:

```ini
[Desktop Entry]
Name=LM Studio
Exec=/absolute/path/to/LM-Studio.AppImage %u
Type=Application
MimeType=x-scheme-handler/lmstudio;
Categories=Development;
```

Then:

```bash
update-desktop-database ~/.local/share/applications/
xdg-mime default lmstudio.desktop x-scheme-handler/lmstudio
```

**After install:** the plugin isn't enabled in chats by default. In any chat, click the **tools** button (bottom right of the chat input) and enable `current-time`.

## License

MIT
