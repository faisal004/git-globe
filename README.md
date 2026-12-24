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

## GitHub data

No token or sign-in is needed. Everything comes from public GitHub:

- the contribution calendar on the profile page
- the list of public repos, for stars and languages
- commit search, for commits and their dates in any public repo, including other people's
- pull request search, for the train's carriages

GitHub allows each address 10 searches a minute and 60 other requests an hour. A globe usually takes 3 to 6 searches and a few
of the others. The server only reads the calendar, cached for 6 hours. The visitor's browser loads
everything else with its own allowance and keeps complete globes for 6 hours. Commit search leaves out forks. Years with more than 500 commits are read from the user's own repos only.

Setting `GITHUB_TOKEN` is optional. It raises those limits and adds code reviews and a count of private contributions.

Private repos are only ever counted. Their names are dropped in `src/lib/normalise.ts`, and a test covers it.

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

- `src/lib/github.ts`: the calendar and caching
- `src/lib/public-github.ts`: repos and commits, loaded in the browser
- `src/components/fill-in.tsx`: loads the repos, then shows the globe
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
- `public/preview.jpg`, `src/lib/preview.ts`: the picture in link previews

## Deploy to Cloudflare Workers

`npm run preview` builds the site and runs it in Cloudflare's runtime on your machine.

1. Sign in with `npx wrangler login`.
2. Run `npm run deploy`. To use another address, change `NEXT_PUBLIC_SITE_URL` in that script in `package.json`. It goes into share links
   and preview images at build time.

The settings are in `wrangler.jsonc` and `open-next.config.ts`. Calendars are cached in Workers KV. The server does little
enough work to fit the free plan.
