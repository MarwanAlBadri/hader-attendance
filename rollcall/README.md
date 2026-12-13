# RollCall — face check-in

A browser app that recognises enrolled faces, asks to enrol new ones, and records attendance per class and session.

- 4-second hold before a face is accepted
- Live roster next to the camera
- Turnout figures and CSV export
- Sound cues for each result

## Run

The camera needs `localhost` or `https`:

```
npx serve .
```

## Files

| File | Role |
|---|---|
| `index.html` | Page structure |
| `theme.css` | Design system |
| `core.js` | Matching, hold timer, attendance, CSV |
| `main.js` | Screen, camera, sound, storage |

## Limits

Data is stored only in this browser. A photo held up to the camera may be accepted. Enrol people only with their consent.
