#!/bin/bash
# main is the public website: everything on it can be opened at builderpro-os.com/<file>.
# Internal notes, server code (supabase/, workers/) and build tools live only on the working branch. This takes them out of the main checkout
# (it stages the removal; the caller commits). tools/preflight.js fails on main if one gets back.
set -e
cd "$(git rev-parse --show-toplevel)"
git ls-files | sort -u | grep -E '^(docs|supabase|workers|embed-src|tools)/|\.md$|^skills-lock\.json$|^test-system\.html$' | grep -vE '^\.(claude|agents)/skills/|CREDITS\.md$|^tools/(preflight|site-check)\.js$|^tools/data-refresh\.cjs$|^tools/permit-outcomes\.py$|^tools/hide-internal\.sh$' | tr '\n' '\0' \
  | xargs -0 -r git rm -rqf --ignore-unmatch --
