# Website photos and videos (the slots)

The website (builderpro-os.com, source `site/market.html`) has 21 named slots for photos and videos.
Until a slot has a file, it shows a soft tinted placeholder with an icon.

**See every slot:** open https://builderpro-os.com/?slots=1. Each slot is then labeled with its name.

## How to fill a slot

1. Make the picture or video (for example with Higgsfield).
2. Save it in `assets/market/media/` and name it after the slot:
   - `trade-roofing.jpg`
   - `home-film.mp4`
   - `home-film.poster.jpg`, a still frame shown before the video plays
3. Run `python3 site/assemble.py`. The build picks up every file in that folder.

- Formats: jpg, png, webp or avif for pictures; mp4 or webm for videos.
- Videos play muted, on a loop, with no controls, like a moving background.
- Keep each video under about 8 MB and 8 to 15 seconds long.
- Keep each picture under about 400 KB.
- No text inside the pictures, no brand logos and no real company names.

## The slots

| Slot | Type | Shape | Where it shows | Idea |
|---|---|---|---|---|
| `home-film` | video | wide, 21:9 (4:3 on phones) | Home, under the search | A friendly contractor and a homeowner walking up to a finished home at golden hour; slow camera move |
| `trade-roofing` | photo | 4:3 | Home tiles, and the picture on every licensed roofer's card and page | Roofer laying shingles on a sunny day |
| `trade-plumbing` | photo | 4:3 | same, for plumbers | Clean new water heater install, copper pipes |
| `trade-electrical` | photo | 4:3 | same | Electrician at a tidy new panel |
| `trade-hvac` | photo | 4:3 | same | Technician servicing an outdoor AC unit |
| `trade-remodeling` | photo | 4:3 | same | Bright finished kitchen remodel |
| `trade-painting` | photo | 4:3 | same | Painter rolling a fresh wall color |
| `trade-landscaping` | photo | 4:3 | same | Green front yard with new plants and irrigation |
| `trade-concrete` | photo | 4:3 | same | New concrete driveway being finished |
| `trade-flooring` | photo | 4:3 | same | Hardwood floor install, warm light |
| `trade-windows-and-doors` | photo | 4:3 | same | New front door and windows on a house |
| `trade-solar` | photo | 4:3 | same | Solar panels on a home roof, blue sky |
| `trade-pool` | photo | 4:3 | same | Backyard pool, clear water |
| `trade-tree-service` | photo | 4:3 | same | Arborist trimming a tree safely |
| `trade-fencing` | photo | 4:3 | same | New wood fence along a yard |
| `trade-general-contractor` | photo | 4:3 | same, and any pro whose trade isn't one of the above | House framing or an addition going up |
| `how-search` | photo | 16:10 | Home, "How it works" step 1 | A homeowner on a phone at the kitchen table |
| `how-compare` | photo | 16:10 | step 2 | Homeowner talking with a contractor in the driveway |
| `how-track` | photo | 16:10 | step 3 | Homeowner smiling at progress photos on a phone |
| `project-demo` | video | 4:5 (4:3 on phones) | Home, "Your project, all in one place" | A phone showing a project page (schedule, photos, payments) being scrolled |
| `pros-film` | video | 16:11 | Home, "For contractors" | A contractor in a truck taking a new job on their phone |

The trade photos matter most. Licensed contractors who aren't on BuilderPro have no photos of their own,
so their trade photo is the picture on their card and page.
