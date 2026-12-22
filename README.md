# Hamster Friend

A talking 3D hamster in your phone camera.

## Run it
The phone needs **https**, so host it (Render, Railway, Fly or any Node host):

1. Upload this folder to a private GitHub repository.
2. Create a Node web service from it. Build command: none. Start command: `node server.js`.
3. Set the environment variables below, then open the https address in Safari.

On a computer: `cp .env.example .env`, fill it in, `node server.js`, open http://localhost:3000.

| Variable | Needed for | Where |
|---|---|---|
| `ANTHROPIC_API_KEY` | conversation (without it: pet mode, no talk) | Claude Console; paid per use |
| `APP_PASSCODE` | stops strangers spending your credit. Set it | you choose |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` | optional natural voice and better lip sync | ElevenLabs; paid/free tiers |

## iPhone notes
- Use Safari. Turn on Dictation (Settings > General > Keyboard) for speech recognition.
- Turn the silent switch off if you hear nothing.
- Add to Home Screen if you want to; test the mic there, as Safari is the safer choice for voice.
- Memory lives on the phone. Safari can erase site data after long non-use.

## What works, and how far
| Feature | Status |
|---|---|
| Camera front/rear, 3D hamster, animations, moods | built |
| Placement: tap the floor; stays put when you rotate the phone | built; does not track you walking around |
| Voice, interruption | tap him to interrupt; talking over him needs headphones mode |
| English / French | built |
| Moroccan Darija | best effort: depends on the phone's `ar-MA` recognition and Arabic voice |
| Hand gestures, high five, handshake, follow, copy, rock-paper-scissors | built; camera-based, no physical touch |
| Objects (chair, table, cup, phone...) | comments, points, hops to them on screen. No true surfaces; doors are not recognised |
| Walking around obstacles, sitting on furniture in 3D | **not built**: iPhone Safari has no WebXR AR |
| Lip sync | from audio with ElevenLabs, approximated with the phone voice |
| Memory | name, facts, last 30 messages; view and delete in settings |

Camera frames and hand tracking stay on the phone. Speech recognition is done by the browser's service; text goes to the AI provider.

## Files
`server.js` backend · `public/js/hamster.js` his look and animation · `main.js` behaviour · `voice.js` · `brain.js` · `vision.js` · `memory.js`. His personality is `PERSONA` in `server.js`.
