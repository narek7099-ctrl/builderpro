# Website photos and videos (the slots)

The website (builderpro-os.com, source `site/market.html`) has 17 named slots for photos and videos.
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

| Slot | Type | Where it shows | Idea |
|---|---|---|---|
| `trade-roofing` | photo | Home "Browse by trade", and the picture for every licensed roofer in results and on their page | Roofer laying shingles on a sunny day |
| `trade-plumbing` | photo | same, for plumbers | Clean new water heater install, copper pipes |
| `trade-electrical` | photo | same | Electrician at a tidy new panel |
| `trade-hvac` | photo | same | Technician servicing an outdoor AC unit |
| `trade-remodeling` | photo | same | Bright finished kitchen remodel |
| `trade-painting` | photo | same | Painter rolling a fresh wall color |
| `trade-landscaping` | photo | same | Green front yard with new plants and irrigation |
| `trade-concrete` | photo | same | New concrete driveway being finished |
| `trade-flooring` | photo | same | Hardwood floor install, warm light |
| `trade-windows-and-doors` | photo | same | New front door and windows on a house |
| `trade-solar` | photo | same | Solar panels on a home roof, blue sky |
| `trade-pool` | photo | same | Backyard pool, clear water |
| `trade-tree-service` | photo | same | Arborist trimming a tree safely |
| `trade-fencing` | photo | same | New wood fence along a yard |
| `trade-general-contractor` | photo | same, and any pro whose trade isn't one of the above | House framing or an addition going up |
| `project-demo` | video | Home, "Your project, all in one place" card (2:1) | A phone showing a project page (schedule, photos, payments) being scrolled |
| `pros-film` | video | Home, "For contractors" card (2:1) | A contractor in a truck taking a new job on their phone |

Trade photos are cropped three ways: wide on the home page, square in results, and a wide banner on a pro's
page. Make them landscape (3:2) and keep the subject in the middle.

The trade photos matter most. Licensed contractors who aren't on BuilderPro have no photos of their own,
so their trade photo is the picture in their result and on their page.
