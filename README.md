# Git Globe

Type a GitHub username and watch their year grow into a tiny 3D city inside a snow globe. Then step inside and walk around it.

## Run it

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. `npm test` checks the data, the city layout and the walking.

## Inside the globe

| | Keyboard | Touch |
| --- | --- | --- |
| Walk | WASD or arrows | Thumbstick |
| Run | Shift | Push the stick all the way |
| Look around | Drag | Drag |
| Jump | Space | Jump |
| Take the lift or return to street level | R | Lift / Street level |
| Jump from the terrace | J | Jump off |
| Deploy and steer the parachute | P, then WASD or arrows | Open parachute, then thumbstick |
| Get on or off the train | E | Button by the train |
| Shake the globe, with you in it | Q | Shake it |
| Leave | Esc | Leave the globe |

Each gift holds a real fact about the year. Finding all of them sets off fireworks.

Lit entrances mark rooftop lifts. Walk into the open lobbies to meet residents. On a terrace, use **Jump off** to clear the edge, then open your parachute while airborne. You can land on a lower roof or return to the street.

You play the hero: goggles, red scarf, and a parachute pack with a contribution graph on the back. The neighbours are dressed down so the hero stands out. The clock tower shows your own time and strikes the hour.

The cast, train, trees and parachute are Blender models. `assets/blender/build_cast.py` sculpts, rigs and animates every character, and `assets/blender/build_street.py` makes the cafe, stalls, benches and lamps. The [model credits](public/models/THIRD_PARTY_NOTICES.md) and [Blender export scripts](assets/blender/) are included.

## GitHub token

Copy `.env.example` to `.env.local` and set `GITHUB_TOKEN`. A token with no scopes is enough.

| | With a token | Without |
| --- | --- | --- |
| Repos | Up to 100, including other people's | The 12 most recently pushed of the user's own |
| Building growth | Follows each repo's own commit dates | Follows the overall calendar |
| Extra carriages and lamps, ice blocks | Yes | No |
| Limits | GitHub's hourly GraphQL allowance | A few new users per hour |

Private repos are only ever counted. Their names are dropped in `src/lib/normalise.ts`, and a test covers it.
Each year is cached for 6 hours.

## What the city means

| In the globe | On GitHub |
| --- | --- |
| Building | A repo. Height is commits; shape and colour are its main language |
| Gold stars | One for each digit of its star count |
| Clock tower | Longest streak. The clock shows the viewer's own time |
| Trees | Active weeks |
| Train | Always running. Pull requests add carriages |
| Street lamps | Code reviews add extra ones around the railway |
| Cafes, market, fountain, parks | The lots without a building |
| Ice blocks | Private contributions |

## Where things are

- `src/lib/github.ts`: fetching and caching
- `src/lib/city.ts`: turns a year into a layout. The same person and year always give the same city
- `src/lib/architecture.ts`: the building shapes
- `src/lib/clock-tower.ts`, `src/components/clock-tower.tsx`: the clock tower, and its hands and bell
- `src/lib/street.ts`, `src/components/street.tsx`: cafes, markets, benches and who sits where
- `src/lib/seasons.ts`: colours for each month
- `src/lib/walk.ts`: walls, floors and where the gifts go
- `src/lib/facts.ts`: what the gifts say
- `src/lib/audio.ts`: every sound, made in the browser
- `src/components/scene.tsx`: the 3D globe and the camera
- `src/components/inside.tsx`: the visitor, gifts, townsfolk and fireworks
- `src/components/globe.tsx`: the page around it, and the controls
- `src/lib/postcard.ts`: the drawing in link previews

## Before you deploy

Set `GITHUB_TOKEN` and `NEXT_PUBLIC_SITE_URL`. Every new username costs a GitHub request, so add rate limiting per visitor at your host.
